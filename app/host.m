/*
 * AppKit and WebKit host called by main.blood. It starts desma, mounts the page in
 * Blood's window, and implements the bridge, menus, and sheets that the page uses.
 */
#import <AppKit/AppKit.h>
#import <WebKit/WebKit.h>
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <stdio.h>
#include <string.h>
#include <unistd.h>

#import "policy.h"

extern void *blood_mac_nswindow(uint64_t handle);

// WebKit's transparent page backing is separate from its public overscroll color.
@interface WKWebViewConfiguration (DesmaPageBacking)
- (void)_setDrawsBackground:(BOOL)drawsBackground;
@end

static int wakePipe[2] = {-1, -1};
enum { ReplyLimit = 4096 };
static NSString *const SupportFolder = @"Library/Application Support/Desma";

static void wakeBlood(void) {
    // A full pipe is already readable. All sends and receives happen on the main thread.
    if (wakePipe[1] < 0) return;
    ssize_t result;
    do {
        result = write(wakePipe[1], "w", 1);
    } while (result < 0 && errno == EINTR);
}

// The look belongs to the app: dark unless the page said light (web/look.js). The last one is kept, so that the window
// opens in it before the page has loaded.
static NSString *const LookKey = @"look";
static BOOL darkAppearance(void) {
    return ![[NSUserDefaults.standardUserDefaults stringForKey:LookKey] isEqualToString:@"light"];
}

static void wearLook(void) {
    // Menus, sheets and the page's own form controls all take their look from the application.
    NSApp.appearance = [NSAppearance appearanceNamed:darkAppearance() ? NSAppearanceNameDarkAqua : NSAppearanceNameAqua];
}

static NSColor *groundColor(void) {
    // The --ground of web/style.css, so that the window opens in the colour of the page it is about to show.
    if (darkAppearance()) {
        return [NSColor colorWithSRGBRed:10.0/255 green:12.0/255 blue:32.0/255 alpha:1];
    }
    return [NSColor colorWithSRGBRed:218.0/255 green:220.0/255 blue:227.0/255 alpha:1];
}

@interface DesmaSurface : NSView
@property (nonatomic, copy) void (^appearanceChanged)(void);
@end

@implementation DesmaSurface
- (void)viewDidChangeEffectiveAppearance {
    [super viewDidChangeEffectiveAppearance];
    if (self.appearanceChanged) self.appearanceChanged();
}
@end

@interface DesmaDownload : NSObject
@property (nonatomic, strong) NSURL *destination;
@property (nonatomic, strong) NSURL *stagingDirectory;
@property (nonatomic, strong) NSURL *stagingFile;
@property (nonatomic) BOOL replaceExisting;
@end

@implementation DesmaDownload
@end

@interface DesmaHost : NSObject <WKScriptMessageHandler, WKNavigationDelegate, WKUIDelegate, WKDownloadDelegate>
@property (nonatomic, weak) NSWindow *window;
@property (nonatomic, strong) DesmaSurface *surface;
@property (nonatomic, strong) WKWebView *web;
@property (nonatomic, strong) NSMenu *menuBar;
@property (nonatomic, strong) NSEvent *press;
@property (nonatomic, strong) id pressMonitor;
@property (nonatomic, strong) NSMapTable<WKDownload *, DesmaDownload *> *downloads;
@property (nonatomic, strong) NSData *reply;
@property (nonatomic) BOOL replyFailed;
@property (nonatomic) BOOL ensuring;
@property (nonatomic) BOOL stopped;
@property (nonatomic) BOOL waitsForPage;
@property (nonatomic) int32_t serverPort;
// A page that "desma open" asked for before the server had answered.
@property (nonatomic, copy) NSString *wanted;
- (void)mount:(NSWindow *)window;
- (void)ensureServer;
- (void)connectPort:(int32_t)port token:(NSString *)token;
- (void)hearAddresses;
- (void)tearDown;
@end

static DesmaHost *host;

// Read both pipes to EOF and keep only a bounded response in memory.
static NSData *readReply(NSFileHandle *reader) {
    NSMutableData *data = [NSMutableData data];
    for (;;) {
        NSError *error;
        NSData *chunk = [reader readDataUpToLength:ReplyLimit error:&error];
        if (error) return nil;
        if (chunk.length == 0) break;
        NSUInteger count = MIN(chunk.length, ReplyLimit + 1 - data.length);
        [data appendBytes:chunk.bytes length:count];
    }
    return data;
}

static NSURL *serverExecutable(void) {
    // The override takes precedence. An unbundled development build also finds a sibling desma.
    NSString *override = NSProcessInfo.processInfo.environment[@"DESMA_PATH"];
    if (override.length) return [NSURL fileURLWithPath:override];
    return [NSBundle.mainBundle.executableURL.URLByDeletingLastPathComponent
        URLByAppendingPathComponent:@"desma"];
}

static int32_t urlPort(NSURL *url) {
    // Keep an out-of-range URL port from narrowing into the active server port.
    NSNumber *explicit = url.port;
    if (!explicit) return 80;
    long long port = explicit.longLongValue;
    return port > 0 && port <= 65535 ? (int32_t)port : 0;
}

static enum DesmaNavigation navigationPolicy(int32_t port, NSURL *url) {
    // Supply parsed URL components to the same policy that the headless tests exercise.
    const char *scheme = url.scheme.UTF8String ?: "";
    const char *hostname = url.host.UTF8String ?: "";
    return (enum DesmaNavigation)desma_navigation(port, scheme, strlen(scheme), hostname,
        strlen(hostname), urlPort(url));
}

static BOOL localFrame(int32_t serverPort, WKFrameInfo *frame) {
    WKSecurityOrigin *origin = frame.securityOrigin;
    int32_t port = origin.port == 0 ? 80 : (int32_t)origin.port;
    return frame.isMainFrame &&
        desma_same_origin(serverPort, origin.protocol.UTF8String, origin.host.UTF8String, port);
}

static NSURL *localURL(int32_t port, NSURL *previous) {
    // Carry the encoded path, query and fragment across a server move.
    NSURLComponents *url = [NSURLComponents new];
    url.scheme = @"http";
    url.host = @"127.0.0.1";
    url.port = @(port);
    NSURLComponents *old = previous ? [NSURLComponents componentsWithURL:previous resolvingAgainstBaseURL:NO] : nil;
    url.percentEncodedPath = old.percentEncodedPath.length ? old.percentEncodedPath : @"/";
    url.percentEncodedQuery = old.percentEncodedQuery;
    url.percentEncodedFragment = old.percentEncodedFragment;
    return url.URL;
}

@implementation DesmaHost

- (void)ensureServer {
    // Startup, retry, and reconnect share one attempt, including cookie installation.
    if (self.ensuring || self.stopped) return;
    self.ensuring = YES;
    NSURL *executable = serverExecutable();
    __weak DesmaHost *weakSelf = self;
    dispatch_queue_t worker = dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0);
    dispatch_async(worker, ^{
        @autoreleasepool {
            NSTask *task = [NSTask new];
            task.executableURL = executable;
            task.arguments = @[@"ensure"];
            NSPipe *outPipe = [NSPipe pipe];
            NSPipe *errorPipe = [NSPipe pipe];
            task.standardInput = NSFileHandle.fileHandleWithNullDevice;
            task.standardOutput = outPipe;
            task.standardError = errorPipe;

            NSData *output = nil;
            NSString *failure = nil;
            if ([task launchAndReturnError:nil]) {
                // Drain concurrently so a full stderr pipe cannot block stdout or child exit.
                dispatch_group_t drains = dispatch_group_create();
                __block NSData *errors;
                dispatch_group_async(drains, worker, ^{
                    errors = readReply(errorPipe.fileHandleForReading);
                });
                output = readReply(outPipe.fileHandleForReading);
                [task waitUntilExit];
                dispatch_group_wait(drains, DISPATCH_TIME_FOREVER);
                if (task.terminationReason != NSTaskTerminationReasonExit || task.terminationStatus != 0) {
                    if (errors.length <= ReplyLimit) {
                        failure = [[[NSString alloc] initWithData:errors encoding:NSUTF8StringEncoding]
                            stringByTrimmingCharactersInSet:NSCharacterSet.whitespaceAndNewlineCharacterSet];
                    }
                    if (!failure.length) failure = @"desma ensure exited without a server.";
                } else if (output.length == 0 || output.length > ReplyLimit) {
                    failure = @"desma ensure returned an invalid server reply.";
                }
            } else {
                failure = @"The desma executable could not be started.";
            }

            // The process reply is consumed once by Blood. Stdout is never logged or displayed.
            dispatch_async(dispatch_get_main_queue(), ^{
                DesmaHost *self = weakSelf;
                if (!self || self.stopped) return;
                self.replyFailed = failure != nil;
                self.reply = failure ? [failure dataUsingEncoding:NSUTF8StringEncoding] : output;
                wakeBlood();
            });
        }
    });
}

- (void)connectPort:(int32_t)port token:(NSString *)token {
    // Keep the token in the default store and wait for the cookie before navigating.
    NSHTTPCookie *cookie = [NSHTTPCookie cookieWithProperties:@{
        NSHTTPCookieName: @"desma", NSHTTPCookieValue: token,
        NSHTTPCookieDomain: @"127.0.0.1", NSHTTPCookiePath: @"/",
        @"HttpOnly": @YES, NSHTTPCookieSameSitePolicy: NSHTTPCookieSameSiteStrict
    }];
    if (!cookie.isHTTPOnly || ![cookie.sameSitePolicy isEqualToString:NSHTTPCookieSameSiteStrict]) {
        self.replyFailed = YES;
        self.reply = [@"The server cookie could not be set." dataUsingEncoding:NSUTF8StringEncoding];
        wakeBlood();
        return;
    }
    __weak DesmaHost *weakSelf = self;
    [self.web.configuration.websiteDataStore.httpCookieStore setCookie:cookie completionHandler:^{
        DesmaHost *self = weakSelf;
        if (!self || self.stopped) return;
        int32_t previousPort = self.serverPort;
        self.serverPort = port;
        self.ensuring = NO;
        // A same-origin reconnect leaves the live page and its unsent edits in memory.
        if (port != previousPort || self.wanted) {
            NSURL *previous = previousPort > 0 ? self.web.URL : nil;
            // The server moved or has just come up, so there is no live page to ask first.
            if (self.wanted) previous = [NSURL URLWithString:self.wanted relativeToURL:localURL(port, nil)].absoluteURL;
            self.wanted = nil;
            [self.web loadRequest:[NSURLRequest requestWithURL:localURL(port, previous)]];
        }
    }];
}

- (void)refreshGround {
    // Keep AppKit and the Blood startup surface on the same look.
    NSColor *ground = groundColor();
    self.window.backgroundColor = ground;
    self.surface.layer.backgroundColor = ground.CGColor;
    self.web.underPageBackgroundColor = ground;
    wakeBlood();
}

#pragma mark - Addresses from "desma open"

- (void)hearAddresses {
    [NSAppleEventManager.sharedAppleEventManager setEventHandler:self andSelector:@selector(openAddress:reply:)
        forEventClass:kInternetEventClass andEventID:kAEGetURL];
}

- (void)openAddress:(NSAppleEventDescriptor *)event reply:(NSAppleEventDescriptor *)reply {
    NSData *address = [[event paramDescriptorForKeyword:keyDirectObject].stringValue dataUsingEncoding:NSUTF8StringEncoding];
    char page[128];
    if (!address || !desma_page(address.bytes, address.length, page, sizeof(page))) return;
    NSString *path = @(page);
    if (self.window.miniaturized) [self.window deminiaturize:nil];
    if (self.serverPort <= 0 || self.ensuring) { self.wanted = path; return; }
    // The open page saves what is not saved yet and then goes there (web/shell.js). Without such a page, go at once.
    NSURL *target = [NSURL URLWithString:path relativeToURL:localURL(self.serverPort, nil)].absoluteURL;
    __weak DesmaHost *weakSelf = self;
    [self.web evaluateJavaScript:[NSString stringWithFormat:@"globalThis.visit ? (globalThis.visit(\"%@\"), true) : false", path]
               completionHandler:^(id went, NSError *error) {
        if (![went isEqual:@YES]) [weakSelf.web loadRequest:[NSURLRequest requestWithURL:target]];
    }];
}

- (void)warmWebKit {
    // Asking for the cookies starts the network process, and an empty document starts the one that draws the page. The first
    // real page then takes over the same process.
    WKWebViewConfiguration *config = [WKWebViewConfiguration new];
    config.websiteDataStore = WKWebsiteDataStore.defaultDataStore;
    [config.userContentController addScriptMessageHandler:self name:@"app"];
    self.waitsForPage = ![config respondsToSelector:@selector(_setDrawsBackground:)];
    if (!self.waitsForPage) [config _setDrawsBackground:NO];
    self.web = [[WKWebView alloc] initWithFrame:NSMakeRect(0, 0, 1440, 900) configuration:config];
    [config.websiteDataStore.httpCookieStore getAllCookies:^(NSArray<NSHTTPCookie *> *cookies) { (void)cookies; }];
    [self.web loadHTMLString:@"" baseURL:nil];
}

- (void)mount:(NSWindow *)window {
    self.window = window;
    window.appearance = nil;
    window.contentMinSize = NSMakeSize(900, 600);
    // Restore a saved frame before assigning the name that tracks future changes.
    [window setFrameUsingName:@"Desma"];
    NSSize restored = window.contentView.bounds.size;
    if (restored.width < 900 || restored.height < 600) {
        [window setContentSize:NSMakeSize(MAX(restored.width, 900), MAX(restored.height, 600))];
    }
    [window setFrameAutosaveName:@"Desma"];

    // A native sibling fills Blood's sole surface. Autoresizing keeps up during live resize.
    self.surface = [[DesmaSurface alloc] initWithFrame:window.contentView.bounds];
    self.surface.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    self.surface.wantsLayer = YES;
    self.surface.clipsToBounds = YES;
    __weak DesmaHost *weakSelf = self;
    self.surface.appearanceChanged = ^{ [weakSelf refreshGround]; };
    [window.contentView addSubview:self.surface positioned:NSWindowAbove relativeTo:nil];

    self.web.frame = self.surface.bounds;
    self.web.autoresizingMask = NSViewWidthSizable | NSViewHeightSizable;
    self.web.hidden = self.waitsForPage;
    self.web.navigationDelegate = self;
    self.web.UIDelegate = self;
    self.web.inspectable = [NSProcessInfo.processInfo.environment[@"DESMA_DEV"] isEqualToString:@"1"];
    self.web.allowsBackForwardNavigationGestures = NO;
    self.web.allowsMagnification = NO;
    [self.surface addSubview:self.web];

    // The page's "drag" message arrives after the press, when AppKit can already be on a later event. Keep the press.
    self.pressMonitor = [NSEvent addLocalMonitorForEventsMatchingMask:NSEventMaskLeftMouseDown
        handler:^NSEvent *(NSEvent *event) {
            weakSelf.press = event;
            return event;
        }];

    self.downloads = [NSMapTable strongToStrongObjectsMapTable];
    [self refreshGround];
    [self installMenus];
    if (!self.web.hidden) [window makeFirstResponder:self.web];
    // The server may have answered before there was a window. Its answer waited in `reply`.
    wakeBlood();
}

- (void)tearDown {
    // Break the message handler's retain of the host before releasing the window view.
    self.stopped = YES;
    [NSNotificationCenter.defaultCenter removeObserver:self];
    [NSAppleEventManager.sharedAppleEventManager removeEventHandlerForEventClass:kInternetEventClass andEventID:kAEGetURL];
    if (self.pressMonitor) [NSEvent removeMonitor:self.pressMonitor];
    self.pressMonitor = nil;
    self.web.navigationDelegate = nil;
    self.web.UIDelegate = nil;
    [self.web.configuration.userContentController removeScriptMessageHandlerForName:@"app"];
    [self.web stopLoading];
    [self.surface removeFromSuperview];

    // Cancel unfinished writes. They can only have touched their staging directory.
    for (WKDownload *download in self.downloads.keyEnumerator) {
        DesmaDownload *save = [self.downloads objectForKey:download];
        download.delegate = nil;
        [download cancel:nil];
        [NSFileManager.defaultManager removeItemAtURL:save.stagingDirectory error:nil];
    }
    if (NSApp.mainMenu == self.menuBar) {
        NSApp.windowsMenu = nil;
        NSApp.mainMenu = nil;
    }
}

#pragma mark - Navigation and page messages

- (void)webView:(WKWebView *)webView decidePolicyForNavigationAction:(WKNavigationAction *)action
    decisionHandler:(void (^)(WKNavigationActionPolicy))decisionHandler {
    NSURL *url = action.request.URL;
    BOOL trusted = localFrame(self.serverPort, action.sourceFrame);

    // An anchor can download a blob created by the editor. Other blob navigations stay blocked.
    if (trusted && action.shouldPerformDownload && [url.scheme isEqualToString:@"blob"]) {
        NSURL *creatorURL = [NSURL URLWithString:[url.absoluteString substringFromIndex:5]];
        if (navigationPolicy(self.serverPort, creatorURL) == DesmaLoad) {
            decisionHandler(WKNavigationActionPolicyDownload);
            return;
        }
    }
    BOOL popup = action.targetFrame == nil;
    enum DesmaNavigation policy = navigationPolicy(self.serverPort, url);
    decisionHandler(policy == DesmaLoad && !popup ? WKNavigationActionPolicyAllow : WKNavigationActionPolicyCancel);
    if (trusted && popup) {
        [self openInExistingWindowOrBrowser:action.request];
    } else if (trusted && action.targetFrame.isMainFrame && policy == DesmaExternal) {
        [NSWorkspace.sharedWorkspace openURL:url];
    }
}

- (void)webView:(WKWebView *)webView decidePolicyForNavigationResponse:(WKNavigationResponse *)navigation
    decisionHandler:(void (^)(WKNavigationResponsePolicy))decisionHandler {
    // Check the final response origin as well, including redirects.
    BOOL local = navigationPolicy(self.serverPort, navigation.response.URL) == DesmaLoad;
    decisionHandler(local && navigation.canShowMIMEType ? WKNavigationResponsePolicyAllow
                                                       : WKNavigationResponsePolicyCancel);
}

- (WKWebView *)webView:(WKWebView *)webView createWebViewWithConfiguration:(WKWebViewConfiguration *)config
    forNavigationAction:(WKNavigationAction *)action windowFeatures:(WKWindowFeatures *)features {
    // WebKit can also route a new-window action directly to its UI delegate.
    if (localFrame(self.serverPort, action.sourceFrame)) [self openInExistingWindowOrBrowser:action.request];
    return nil;
}

- (void)openInExistingWindowOrBrowser:(NSURLRequest *)request {
    // A popup to the editor uses the existing window. Outbound HTTPS uses the default browser.
    switch (navigationPolicy(self.serverPort, request.URL)) {
        case DesmaLoad: [self.web loadRequest:request]; break;
        case DesmaExternal: [NSWorkspace.sharedWorkspace openURL:request.URL]; break;
        case DesmaBlock: break;
    }
}

- (void)webView:(WKWebView *)webView didCommitNavigation:(WKNavigation *)navigation {
    // A design supplies its title through the bridge. The home page uses the app title.
    if ([webView.URL.path isEqualToString:@"/"]) self.window.title = @"Desma";
}

- (void)webView:(WKWebView *)webView didFinishNavigation:(WKNavigation *)navigation {
    if (self.waitsForPage && self.serverPort > 0) {
        // The fallback keeps the first WebKit frame covered until its document has loaded.
        self.waitsForPage = NO;
        webView.hidden = NO;
        if (!self.surface.hidden) [self.window makeFirstResponder:webView];
    }
}

- (void)webViewWebContentProcessDidTerminate:(WKWebView *)webView {
    // The current cookie remains in the persistent store, so reload the same document.
    if (self.serverPort > 0) [webView reload];
}

- (void)dragWindow {
    // AppKit tracks the drag from the press the page is reporting. Each press is used once.
    NSEvent *event = self.press;
    NSWindow *window = self.window;
    self.press = nil;
    if (!event || event.window != window) return;
    if (event.clickCount == 2) {
        NSString *action = [NSUserDefaults.standardUserDefaults stringForKey:@"AppleActionOnDoubleClick"].lowercaseString;
        if ([action isEqualToString:@"minimize"]) {
            [window performMiniaturize:nil];
        } else if (!action || [action isEqualToString:@"maximize"] || [action isEqualToString:@"zoom"]) {
            [window performZoom:nil];
        }
    } else if (event.clickCount == 1 && (NSEvent.pressedMouseButtons & 1)) {
        // A quick click can be over by now, and a drag without a held button would stick to the pointer.
        [window performWindowDragWithEvent:event];
    }
}

- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if (!localFrame(self.serverPort, message.frameInfo) || ![message.body isKindOfClass:NSDictionary.class]) return;
    NSDictionary *body = message.body;
    NSString *type = body[@"type"];
    if (![type isKindOfClass:NSString.class]) return;

    // Only these five commands can cross the bridge, with string payloads where required.
    if ([type isEqualToString:@"drag"]) {
        [self dragWindow];
    } else if ([type isEqualToString:@"title"]) {
        NSString *title = body[@"title"];
        if ([title isKindOfClass:NSString.class]) self.window.title = title;
    } else if ([type isEqualToString:@"lost"]) {
        [self ensureServer];
    } else if ([type isEqualToString:@"look"]) {
        // Anything but "light" is dark, so a value the app does not know cannot be stored.
        BOOL light = [body[@"look"] isEqual:@"light"];
        if (light != darkAppearance()) return; // It has this look already.
        [NSUserDefaults.standardUserDefaults setObject:light ? @"light" : @"dark" forKey:LookKey];
        wearLook();
        [self refreshGround];
    } else if ([type isEqualToString:@"reveal"]) {
        NSString *path = body[@"path"];
        if (![path isKindOfClass:NSString.class]) return;
        NSString *root = [NSHomeDirectory() stringByAppendingPathComponent:SupportFolder];
        char resolved[PATH_MAX];
        NSUInteger rootLength = [root lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
        NSUInteger pathLength = [path lengthOfBytesUsingEncoding:NSUTF8StringEncoding];
        if (desma_reveal_directory(root.UTF8String, rootLength, path.UTF8String, pathLength, resolved)) {
            NSURL *folder = [NSURL fileURLWithFileSystemRepresentation:resolved isDirectory:YES relativeToURL:nil];
            [NSWorkspace.sharedWorkspace activateFileViewerSelectingURLs:@[folder]];
        }
    }
}

#pragma mark - Sheets and downloads

static NSAlert *pageAlert(NSString *message, BOOL canCancel) {
    NSAlert *alert = [NSAlert new];
    alert.messageText = message;
    [alert addButtonWithTitle:@"OK"];
    if (canCancel) [alert addButtonWithTitle:@"Cancel"];
    return alert;
}

- (void)webView:(WKWebView *)webView runJavaScriptAlertPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(void))completionHandler {
    NSAlert *alert = pageAlert(message, NO);
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response __unused) {
        completionHandler();
    }];
}

- (void)webView:(WKWebView *)webView runJavaScriptConfirmPanelWithMessage:(NSString *)message
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(BOOL))completionHandler {
    NSAlert *alert = pageAlert(message, YES);
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        completionHandler(response == NSAlertFirstButtonReturn);
    }];
}

- (void)webView:(WKWebView *)webView runJavaScriptTextInputPanelWithPrompt:(NSString *)prompt
    defaultText:(NSString *)defaultText initiatedByFrame:(WKFrameInfo *)frame
    completionHandler:(void (^)(NSString *))completionHandler {
    // The field gets focus when the sheet opens and returns nil when the user cancels.
    NSAlert *alert = pageAlert(prompt, YES);
    NSTextField *field = [[NSTextField alloc] initWithFrame:NSMakeRect(0, 0, 300, 24)];
    field.stringValue = defaultText ?: @"";
    alert.accessoryView = field;
    alert.window.initialFirstResponder = field;
    [alert beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        completionHandler(response == NSAlertFirstButtonReturn ? field.stringValue : nil);
    }];
}

- (void)webView:(WKWebView *)webView runOpenPanelWithParameters:(WKOpenPanelParameters *)parameters
    initiatedByFrame:(WKFrameInfo *)frame completionHandler:(void (^)(NSArray<NSURL *> *))completionHandler {
    NSOpenPanel *panel = [NSOpenPanel openPanel];
    panel.allowsMultipleSelection = parameters.allowsMultipleSelection;
    panel.canChooseDirectories = parameters.allowsDirectories;
    panel.canChooseFiles = !parameters.allowsDirectories;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse response) {
        completionHandler(response == NSModalResponseOK ? panel.URLs : nil);
    }];
}

- (void)webView:(WKWebView *)webView navigationAction:(WKNavigationAction *)action didBecomeDownload:(WKDownload *)download {
    download.delegate = self;
}

- (void)download:(WKDownload *)download decideDestinationUsingResponse:(NSURLResponse *)response
    suggestedFilename:(NSString *)filename completionHandler:(void (^)(NSURL *))completionHandler {
    NSSavePanel *panel = [NSSavePanel savePanel];
    panel.directoryURL = [NSFileManager.defaultManager URLsForDirectory:NSDownloadsDirectory inDomains:NSUserDomainMask].firstObject;
    panel.nameFieldStringValue = filename.lastPathComponent;
    [panel beginSheetModalForWindow:self.window completionHandler:^(NSModalResponse result) {
        if (result != NSModalResponseOK || self.stopped) {
            completionHandler(nil);
            return;
        }

        // WKDownload requires a fresh file. Stage beside the destination so a cancelled or
        // failed download cannot delete an existing file that the save sheet let the user replace.
        NSURL *parent = panel.URL.URLByDeletingLastPathComponent;
        NSURL *pattern = [parent URLByAppendingPathComponent:@".desma-download.XXXXXX" isDirectory:NO];
        char directory[PATH_MAX];
        if (![pattern getFileSystemRepresentation:directory maxLength:sizeof(directory)] || !mkdtemp(directory)) {
            completionHandler(nil);
            [self showDownloadError:@"A temporary file could not be created in the chosen folder."];
            return;
        }
        DesmaDownload *save = [DesmaDownload new];
        save.destination = panel.URL;
        save.replaceExisting = [NSFileManager.defaultManager fileExistsAtPath:save.destination.path];
        save.stagingDirectory = [NSURL fileURLWithFileSystemRepresentation:directory isDirectory:YES relativeToURL:nil];
        save.stagingFile = [save.stagingDirectory URLByAppendingPathComponent:@"download"];
        [self.downloads setObject:save forKey:download];
        completionHandler(save.stagingFile);
    }];
}

- (void)showDownloadError:(NSString *)message {
    if (!self.window || self.stopped) return;
    NSAlert *alert = pageAlert(@"Desma could not save the download.", NO);
    alert.informativeText = message;
    [alert beginSheetModalForWindow:self.window completionHandler:nil];
}

- (void)downloadDidFinish:(WKDownload *)download {
    DesmaDownload *save = [self.downloads objectForKey:download];
    if (!save) return;
    NSFileManager *files = NSFileManager.defaultManager;
    NSError *error;
    BOOL saved = save.replaceExisting
        ? [files replaceItemAtURL:save.destination withItemAtURL:save.stagingFile backupItemName:nil
                         options:0 resultingItemURL:nil error:&error]
        : [files moveItemAtURL:save.stagingFile toURL:save.destination error:&error];
    [files removeItemAtURL:save.stagingDirectory error:nil];
    [self.downloads removeObjectForKey:download];
    if (!saved) [self showDownloadError:error.localizedDescription];
}

- (void)download:(WKDownload *)download didFailWithError:(NSError *)error resumeData:(NSData *)resumeData {
    DesmaDownload *save = [self.downloads objectForKey:download];
    // A cancelled save sheet never created a staging directory or started a write.
    if (!save) return;
    [NSFileManager.defaultManager removeItemAtURL:save.stagingDirectory error:nil];
    [self.downloads removeObjectForKey:download];
    [self showDownloadError:error.localizedDescription];
}

#pragma mark - Menu bar

static NSMenu *addMenu(NSMenu *bar, NSString *title) {
    NSMenuItem *heading = [[NSMenuItem alloc] initWithTitle:title action:nil keyEquivalent:@""];
    NSMenu *menu = [[NSMenu alloc] initWithTitle:title];
    [bar addItem:heading];
    heading.submenu = menu;
    return menu;
}

static NSMenuItem *item(NSMenu *menu, NSString *title, SEL selector, NSString *key,
                       NSEventModifierFlags modifiers, id target) {
    NSMenuItem *item = [menu addItemWithTitle:title action:selector keyEquivalent:key];
    item.keyEquivalentModifierMask = modifiers;
    item.target = target;
    return item;
}

- (void)pageMenu:(NSMenuItem *)sender {
    // Command names are fixed by installMenus. WebKit handles page key equivalents first.
    if (self.serverPort <= 0 || self.surface.hidden) return;
    [self.web evaluateJavaScript:[NSString stringWithFormat:@"globalThis.menu?.(\"%@\")", sender.representedObject]
               completionHandler:nil];
}

- (void)addPageItem:(NSMenu *)menu title:(NSString *)title name:(NSString *)name key:(NSString *)key
    modifiers:(NSEventModifierFlags)modifiers {
    item(menu, title, @selector(pageMenu:), key, modifiers, self).representedObject = name;
}

- (void)installMenus {
    const NSEventModifierFlags cmd = NSEventModifierFlagCommand;
    const NSEventModifierFlags shift = cmd | NSEventModifierFlagShift;
    const NSEventModifierFlags option = cmd | NSEventModifierFlagOption;
    NSMenu *bar = [[NSMenu alloc] initWithTitle:@""];
    self.menuBar = bar;

    // App and window management use AppKit actions. Text editing uses the responder chain.
    NSMenu *appMenu = addMenu(bar, @"Desma");
    item(appMenu, @"About Desma", @selector(orderFrontStandardAboutPanel:), @"", 0, NSApp);
    [appMenu addItem:NSMenuItem.separatorItem];
    item(appMenu, @"Hide Desma", @selector(hide:), @"h", cmd, NSApp);
    item(appMenu, @"Hide Others", @selector(hideOtherApplications:), @"h", option, NSApp);
    item(appMenu, @"Show All", @selector(unhideAllApplications:), @"", 0, NSApp);
    [appMenu addItem:NSMenuItem.separatorItem];
    item(appMenu, @"Quit Desma", @selector(terminate:), @"q", cmd, NSApp);

    NSMenu *file = addMenu(bar, @"File");
    [self addPageItem:file title:@"New Design" name:@"new" key:@"n" modifiers:cmd];
    [self addPageItem:file title:@"All Designs" name:@"home" key:@"o" modifiers:shift];
    [self addPageItem:file title:@"Download…" name:@"download" key:@"e" modifiers:shift];
    [self addPageItem:file title:@"Show in Finder" name:@"reveal" key:@"" modifiers:0];
    [file addItem:NSMenuItem.separatorItem];
    item(file, @"Close", @selector(performClose:), @"w", cmd, nil);

    NSMenu *edit = addMenu(bar, @"Edit");
    [self addPageItem:edit title:@"Undo" name:@"undo" key:@"z" modifiers:cmd];
    [self addPageItem:edit title:@"Redo" name:@"redo" key:@"z" modifiers:shift];
    [edit addItem:NSMenuItem.separatorItem];
    item(edit, @"Cut", @selector(cut:), @"x", cmd, nil);
    item(edit, @"Copy", @selector(copy:), @"c", cmd, nil);
    item(edit, @"Paste", @selector(paste:), @"v", cmd, nil);
    [self addPageItem:edit title:@"Delete" name:@"delete" key:@"" modifiers:0];
    item(edit, @"Select All", @selector(selectAll:), @"a", cmd, nil);
    [self addPageItem:edit title:@"Duplicate" name:@"duplicate" key:@"d" modifiers:cmd];

    NSMenu *arrange = addMenu(bar, @"Arrange");
    [self addPageItem:arrange title:@"Group or Ungroup" name:@"group" key:@"g" modifiers:cmd];
    [self addPageItem:arrange title:@"Lock or Unlock" name:@"lock" key:@"l" modifiers:cmd];
    [arrange addItem:NSMenuItem.separatorItem];
    [self addPageItem:arrange title:@"Bring to Front" name:@"front" key:@"]" modifiers:option];
    [self addPageItem:arrange title:@"Bring Forward" name:@"forward" key:@"]" modifiers:cmd];
    [self addPageItem:arrange title:@"Send Backward" name:@"backward" key:@"[" modifiers:cmd];
    [self addPageItem:arrange title:@"Send to Back" name:@"back" key:@"[" modifiers:option];

    NSMenu *view = addMenu(bar, @"View");
    [self addPageItem:view title:@"Zoom In" name:@"zoom-in" key:@"=" modifiers:cmd];
    [self addPageItem:view title:@"Zoom Out" name:@"zoom-out" key:@"-" modifiers:cmd];
    [self addPageItem:view title:@"Actual Size" name:@"zoom-1" key:@"1" modifiers:cmd];
    [self addPageItem:view title:@"Fit the Page" name:@"zoom-fit" key:@"0" modifiers:cmd];
    [view addItem:NSMenuItem.separatorItem];
    item(view, @"Enter Full Screen", @selector(toggleFullScreen:), @"f", cmd | NSEventModifierFlagControl, nil);

    // AppKit adds and updates the windows list after this menu becomes the system Window menu.
    NSMenu *window = addMenu(bar, @"Window");
    item(window, @"Minimise", @selector(performMiniaturize:), @"m", cmd, nil);
    item(window, @"Zoom", @selector(performZoom:), @"", 0, nil);
    [window addItem:NSMenuItem.separatorItem];
    item(window, @"Bring All to Front", @selector(arrangeInFront:), @"", 0, NSApp);
    NSApp.mainMenu = bar;
    NSApp.windowsMenu = window;
    [NSApp addWindowsItem:self.window title:self.window.title filename:NO];
}

@end

#pragma mark - Blood runner interface

int32_t desma_open(void) {
    @autoreleasepool {
        // Put the kept look on before Blood creates its first frame.
        [NSApplication sharedApplication];
        wearLook();
        if (pipe(wakePipe) != 0) return -1;
        for (int i = 0; i < 2; i++) {
            if (fcntl(wakePipe[i], F_SETFL, O_NONBLOCK) < 0 ||
                fcntl(wakePipe[i], F_SETFD, FD_CLOEXEC) < 0) {
                close(wakePipe[0]);
                close(wakePipe[1]);
                wakePipe[0] = wakePipe[1] = -1;
                return -1;
            }
        }
        host = [DesmaHost new];
        // The server and WebKit's two helper processes start here, next to AppKit and the window. Nothing waits for them yet.
        [host ensureServer];
        [host warmWebKit];
        // AppKit puts handlers of its own in place while it starts, so take this one again right after that.
        [host hearAddresses];
        [NSNotificationCenter.defaultCenter addObserver:host selector:@selector(hearAddresses)
            name:NSApplicationWillFinishLaunchingNotification object:nil];
        wakeBlood();
        return wakePipe[0];
    }
}

bool desma_is_dark(void) {
    @autoreleasepool { return darkAppearance(); }
}

void desma_place(uint64_t handle, float x, float y, float w, float h, bool visible) {
    @autoreleasepool {
        NSWindow *window = (__bridge NSWindow *)blood_mac_nswindow(handle);
        if (!window) return;
        if (!host.window) [host mount:window];
        if (window.appearance) window.appearance = nil;

        // Blood measures from the top left of the content view. AppKit measures from the bottom.
        NSRect bounds = window.contentView.bounds;
        NSRect placement = NSMakeRect(x, NSMaxY(bounds) - y - h, w, h);
        // Restoring the autosaved frame can resize the window before Blood's next layout.
        if (visible && NSEqualSizes(placement.size, bounds.size)) host.surface.frame = placement;
        BOOL wasHidden = host.surface.hidden;
        host.surface.hidden = !visible;
        if (wasHidden && visible && !host.web.hidden) [window makeFirstResponder:host.web];
    }
}

int32_t desma_receive(uint8_t *bytes, size_t capacity) {
    @autoreleasepool {
        // A wake can signal appearance only. Process replies carry length with a signed status.
        char buffer[256];
        for (;;) {
            ssize_t count = read(wakePipe[0], buffer, sizeof(buffer));
            if (count <= 0 && !(count < 0 && errno == EINTR)) break;
        }
        // Before the window is there, nothing can load a page. mount wakes this again.
        if (!host.window) return 0;
        NSData *reply = host.reply;
        host.reply = nil;
        if (!reply.length || reply.length > capacity) return 0;
        memcpy(bytes, reply.bytes, reply.length);
        if (host.replyFailed) {
            host.ensuring = NO;
            return -(int32_t)reply.length;
        }
        // A malformed reply ends this attempt even if Blood never calls connect.
        host.ensuring = NO;
        return (int32_t)reply.length;
    }
}

void desma_connect(int32_t port, const uint8_t *token, size_t length) {
    @autoreleasepool {
        host.ensuring = YES;
        NSString *value = [[NSString alloc] initWithBytes:token length:length encoding:NSUTF8StringEncoding];
        [host connectPort:port token:value];
    }
}

void desma_retry(void) {
    @autoreleasepool { [host ensureServer]; }
}

void desma_close(void) {
    @autoreleasepool {
        [host tearDown];
        close(wakePipe[0]);
        close(wakePipe[1]);
        wakePipe[0] = wakePipe[1] = -1;
        host = nil;
    }
}
