/* "desma draw URL": holds one web view that is in no window, so that web/draw.js can draw pages where nobody has a design open.
   server/renderer.blood starts it as a process of its own and main.blood calls desma_draw in it. AppKit and WebKit take 100 ms
   and more to load, and every other command would pay for them, so they are loaded here and nothing else links to them.

   There is no NSApplication on purpose. Inside the Mac app this binary has the app's bundle ID, and an NSApplication here would
   make the system take the renderer for the app itself: opening the app would then only have woken the renderer. */
#import <Foundation/Foundation.h>
#import <WebKit/WebKit.h>
#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <unistd.h>

// Everything the web view reports. The process ends with whatever its page was for, and the server starts another when it needs one.
@interface DesmaDrawHost : NSObject <WKNavigationDelegate, WKScriptMessageHandler>
@end

@implementation DesmaDrawHost
// The page asks to stop when the server tells it to, or when the server is gone.
- (void)userContentController:(WKUserContentController *)controller didReceiveScriptMessage:(WKScriptMessage *)message {
    if ([message.body isEqual:@"stop"]) exit(0);
}
static void lost(NSString *why) {
    fprintf(stderr, "%s\n", why.UTF8String);
    exit(1);
}
- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    lost(@"The page that draws could not be loaded.");
}
- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    lost(@"The page that draws could not be loaded.");
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view { lost(@"The page that draws ended."); }
// A one-time address that was used before answers 401, and the page behind it would never ask for work.
- (void)webView:(WKWebView *)view decidePolicyForNavigationResponse:(WKNavigationResponse *)answer
        decisionHandler:(void (^)(WKNavigationResponsePolicy))decide {
    NSHTTPURLResponse *response = (NSHTTPURLResponse *)answer.response;
    if ([response isKindOfClass:NSClassFromString(@"NSHTTPURLResponse")] && response.statusCode >= 400) lost(@"Run desma picture to draw a page.");
    decide(WKNavigationResponsePolicyAllow);
}
@end

// WebKit announces this process to the system as an application, with what the bundle around the binary says about itself. Inside
// the Mac app that is a second Desma with an icon in the Dock. So before WebKit reads them, the process's own copy of
// those facts gets another ID and says that it runs in the background. The file on disk stays as it is.
static void background(void) {
    CFMutableDictionaryRef facts = (CFMutableDictionaryRef)CFBundleGetInfoDictionary(CFBundleGetMainBundle());
    if (!facts) return;
    NSString *name = (__bridge NSString *)CFDictionaryGetValue(facts, kCFBundleIdentifierKey);
    if (name) CFDictionarySetValue(facts, kCFBundleIdentifierKey, (__bridge CFStringRef)[name stringByAppendingString:@".draw"]);
    CFDictionarySetValue(facts, CFSTR("LSBackgroundOnly"), kCFBooleanTrue);
}

// WebKit needs a graphical login session. Someone who is only connected over SSH does not have one.
static int graphical(void) {
    CFDictionaryRef (*session)(void) = (CFDictionaryRef (*)(void))dlsym(RTLD_DEFAULT, "CGSessionCopyCurrentDictionary");
    CFDictionaryRef found = session ? session() : NULL;
    if (!found) return 0;
    CFRelease(found);
    return 1;
}

// Keep the source alive even after ARC can release the registering function's local reference.
static dispatch_source_t parentWatch;
// Ends this process when the one that started it ends. cut.m uses it as well.
int desma_watch_parent(void);
int desma_watch_parent(void) {
    // Watch before loading the frameworks and off the UI thread, which may be busy inside WebKit when the server dies.
    pid_t parent = getppid();
    if (parent == 1) return 0;
    dispatch_source_t watch = dispatch_source_create(DISPATCH_SOURCE_TYPE_PROC, (uintptr_t)parent,
        DISPATCH_PROC_EXIT, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0));
    if (!watch) return -1;
    parentWatch = watch;
    dispatch_source_set_event_handler(watch, ^{ _exit(0); });
    dispatch_resume(watch);
    return getppid() == parent;
}

// Load the frameworks and see that a page can be drawn at all. Answers NULL, or the reason why not. read.m and press.m, which
// hold a web view as well, begin with it too.
const char *desma_web_kit(void);
const char *desma_web_kit(void) {
    background();
    if (!dlopen("/System/Library/Frameworks/AppKit.framework/AppKit", RTLD_NOW)
        || !dlopen("/System/Library/Frameworks/WebKit.framework/WebKit", RTLD_NOW)) return "desma could not load WebKit, which draws the pages.";
    return graphical() ? NULL : "Pictures need a graphical login session. Log in on this Mac's own screen and try again.";
}

// Draw until the parent goes away, the page asks to stop, or a signal ends the process. Returns only when nothing could start.
int32_t desma_draw(const char *address) {
    int watched = desma_watch_parent();
    if (watched <= 0) return watched < 0;
    @autoreleasepool {
        const char *why = desma_web_kit();
        if (why) {
            fprintf(stderr, "%s\n", why);
            return 1;
        }
        NSURL *url = [NSURL URLWithString:@(address)];
        if (![url.host isEqualToString:@"127.0.0.1"]) {
            fprintf(stderr, "Run desma picture to draw a page.\n");
            return 1;
        }

        // Nothing of ours is ever visible, and the system slows such a process down unless it says that it is working for someone.
        [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep reason:@"Drawing pages"];
        // The classes come by name because the binary is not linked to WebKit. Nothing the page keeps is written to disk.
        WKWebViewConfiguration *setup = [NSClassFromString(@"WKWebViewConfiguration") new];
        setup.websiteDataStore = [NSClassFromString(@"WKWebsiteDataStore") nonPersistentDataStore];
        // Without this, WebKit suspends a page that is in no window.
        if (@available(macOS 14.0, *)) setup.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone;
        DesmaDrawHost *host = [DesmaDrawHost new];
        [setup.userContentController addScriptMessageHandler:host name:@"draw"];
        WKWebView *view = [[NSClassFromString(@"WKWebView") alloc] initWithFrame:NSMakeRect(0, 0, 800, 600) configuration:setup];
        view.navigationDelegate = host;
        [view loadRequest:[NSURLRequest requestWithURL:url]];
        CFRunLoopRun();
    }
    return 1;
}
