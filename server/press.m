/* Two jobs for a brand's guidelines, which are one file with everything in it. desma_shrink makes a smaller copy of a picture, so
   that the file does not hold posters at their full size, and desma_print makes guidelines.pdf out of guidelines.html. Both run in
   the hidden process "desma work" (server/kitwork.blood), and the frameworks are loaded there only, by name, as in draw.m. */
#import <AppKit/AppKit.h>
#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#import <WebKit/WebKit.h>
#include <dlfcn.h>
#include <stdint.h>
#include <stdio.h>

// In draw.m.
const char *desma_web_kit(void);

#define FUNCTION(name) __typeof__(&name) name##_ = (__typeof__(&name))dlsym(RTLD_DEFAULT, #name)
#define CONSTANT(name) ({ void *found = dlsym(RTLD_DEFAULT, #name); found ? *(CFStringRef *)found : CFSTR(""); })

/* Writes a copy of `from` that is at most `longest` pixels long. The answer is 1 for a PNG, which keeps transparency, 2 for a
   JPEG, and 0 when there is no smaller copy: an SVG, an animation, or a picture that is small already. */
int32_t desma_shrink(const char *from, const char *to, int32_t longest);
int32_t desma_shrink(const char *from, const char *to, int32_t longest) {
    @autoreleasepool {
        if (!dlopen("/System/Library/Frameworks/ImageIO.framework/ImageIO", RTLD_NOW)) return 0;
        FUNCTION(CGImageSourceCreateWithURL);
        FUNCTION(CGImageSourceGetCount);
        FUNCTION(CGImageSourceCreateThumbnailAtIndex);
        FUNCTION(CGImageGetAlphaInfo);
        FUNCTION(CGImageDestinationCreateWithURL);
        FUNCTION(CGImageDestinationAddImage);
        FUNCTION(CGImageDestinationFinalize);
        FUNCTION(CGImageRelease);
        CGImageSourceRef source = CGImageSourceCreateWithURL_((__bridge CFURLRef)[NSURL fileURLWithPath:@(from)], NULL);
        if (!source) return 0;
        size_t count = CGImageSourceGetCount_(source);
        NSDictionary *how = @{
            (__bridge id)CONSTANT(kCGImageSourceCreateThumbnailFromImageAlways): @YES,
            (__bridge id)CONSTANT(kCGImageSourceCreateThumbnailWithTransform): @YES,
            (__bridge id)CONSTANT(kCGImageSourceThumbnailMaxPixelSize): @(longest),
        };
        CGImageRef image = count == 1 ? CGImageSourceCreateThumbnailAtIndex_(source, 0, (__bridge CFDictionaryRef)how) : NULL;
        CFRelease(source);
        if (!image) return 0;
        CGImageAlphaInfo alpha = CGImageGetAlphaInfo_(image);
        bool solid = alpha == kCGImageAlphaNone || alpha == kCGImageAlphaNoneSkipLast || alpha == kCGImageAlphaNoneSkipFirst;
        CGImageDestinationRef out = CGImageDestinationCreateWithURL_((__bridge CFURLRef)[NSURL fileURLWithPath:@(to)],
            solid ? CFSTR("public.jpeg") : CFSTR("public.png"), 1, NULL);
        bool made = false;
        if (out) {
            CGImageDestinationAddImage_(out, image, (__bridge CFDictionaryRef)@{(__bridge id)CONSTANT(kCGImageDestinationLossyCompressionQuality): @0.86});
            made = CGImageDestinationFinalize_(out);
            CFRelease(out);
        }
        CGImageRelease_(image);
        return !made ? 0 : solid ? 2 : 1;
    }
}

/* WebKit cuts through the items of a grid or a row that wraps when it prints, whatever the page asks for. As blocks beside each
   other they move to the next sheet whole. This is for paper only, so it is not in guidelines.html. */
static NSString *const SHEET = @"const style = document.createElement('style'); style.textContent = `"
    "@page{size:A4 landscape;margin:0}"
    ".cover{height:1px;min-height:742px!important}"
    "section{display:block!important;border:0!important;padding:14mm 14mm 6mm!important;overflow:hidden}"
    "section>h2{float:left;width:19%;padding-top:10px}.words,.style{padding-top:14px}section>div{display:block!important;margin-left:22%}section>div>*{margin-bottom:28px!important}"
    ".uses,.colours,.pairs,.shelf{display:block!important}"
    ".uses figure,.colours figure,.pairs>div,.shelf figure{display:inline-block!important;vertical-align:top;padding-top:14px;margin:0 12px 10px 0;max-width:none!important}"
    ".uses figure{width:min(calc(var(--r) * 300px),100%)}.colours figure,.pairs>div{width:150px}.shelf figure{width:236px}"
    ".colours button{display:block!important;height:120px!important}.colours button i{height:100%}.colours button i+i{margin-top:-40px;height:40px;position:relative}"
    "`; document.head.append(style);"
    // A picture that is not decoded yet would be printed as an empty box.
    "await document.fonts.ready; await Promise.all([...document.images].map(image => image.decode().catch(() => 0)))";

@interface DesmaPress : NSObject <WKNavigationDelegate>
@property int state;
@end
@implementation DesmaPress
- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation { self.state = 1; }
- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error { self.state = -1; }
- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error { self.state = -1; }
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view { self.state = -1; }
- (void)printed:(NSPrintOperation *)operation success:(BOOL)success contextInfo:(void *)info { self.state = success ? 2 : -1; }
@end

// Print a file of our own on A4, lying on its side as the page asks for. True when the PDF is there.
bool desma_print(const char *from, const char *to);
bool desma_print(const char *from, const char *to) {
    @autoreleasepool {
        const char *no = desma_web_kit();
        if (no) {
            fprintf(stderr, "%s\n", no);
            return false;
        }
        CFAbsoluteTime until = CFAbsoluteTimeGetCurrent() + 15;
        WKWebViewConfiguration *setup = [NSClassFromString(@"WKWebViewConfiguration") new];
        setup.websiteDataStore = [NSClassFromString(@"WKWebsiteDataStore") nonPersistentDataStore];
        if (@available(macOS 14.0, *)) setup.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone;
        // A brand's words could hold anything, and paper needs no scripts.
        setup.defaultWebpagePreferences.allowsContentJavaScript = NO;
        NSRect sheet = NSMakeRect(0, 0, 1123, 794);
        WKWebView *view = [[NSClassFromString(@"WKWebView") alloc] initWithFrame:sheet configuration:setup];
        view.appearance = [NSClassFromString(@"NSAppearance") appearanceNamed:@"NSAppearanceNameAqua"];
        DesmaPress *press = [DesmaPress new];
        view.navigationDelegate = press;
        NSURL *page = [NSURL fileURLWithPath:@(from)];
        [view loadFileURL:page allowingReadAccessToURL:page];
        while (!press.state && CFAbsoluteTimeGetCurrent() < until) CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.05, true);
        if (press.state != 1) return false;
        __block bool laid = false;
        [view callAsyncJavaScript:SHEET arguments:@{} inFrame:nil inContentWorld:[NSClassFromString(@"WKContentWorld") worldWithName:@"desma"] completionHandler:^(id value, NSError *error) { laid = true; }];
        while (!laid && CFAbsoluteTimeGetCurrent() < until) CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.01, true);

        // WebKit prints into a window's sheet. This window is never ordered in, so nobody sees it.
        NSWindow *window = [[NSClassFromString(@"NSWindow") alloc] initWithContentRect:sheet styleMask:NSWindowStyleMaskBorderless backing:NSBackingStoreBuffered defer:YES];
        window.releasedWhenClosed = NO;
        window.contentView = view;
        NSPrintInfo *paper = [[NSClassFromString(@"NSPrintInfo") alloc] initWithDictionary:@{@"NSJobDisposition": @"NSPrintSaveJob", @"NSJobSavingURL": [NSURL fileURLWithPath:@(to)]}];
        paper.paperSize = NSMakeSize(841.89, 595.28);
        paper.orientation = NSPaperOrientationLandscape;
        paper.topMargin = paper.bottomMargin = paper.leftMargin = paper.rightMargin = 0;
        NSPrintOperation *operation = [view printOperationWithPrintInfo:paper];
        operation.showsPrintPanel = NO;
        operation.showsProgressPanel = NO;
        operation.view.frame = sheet;
        [operation runOperationModalForWindow:window delegate:press didRunSelector:@selector(printed:success:contextInfo:) contextInfo:NULL];
        while (press.state == 1 && CFAbsoluteTimeGetCurrent() < until) CFRunLoopRunInMode(kCFRunLoopDefaultMode, 0.05, true);
        return press.state == 2;
    }
}
