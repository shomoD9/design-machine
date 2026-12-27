/* Reads one page of the web and fetches the files it names. desma_read_site opens an address in a web view that is in no window and
   runs web/read-site.js in it, and desma_fetch gets the logos, pictures and font files. server/kitwork.blood calls both in the
   hidden process "desma work", and server/check.blood calls desma_read_site for "desma check ADDRESS". Both leave their answer as JSON
   for desma_web_take.

   The page is a stranger's. The view keeps nothing on disk, has no window for a dialog, plays nothing and downloads nothing.
   Every address is looked up first, and one on this Mac or on a private network is refused unless the caller allows it: before
   the page is loaded, at every redirect, and for every file. AppKit and WebKit are loaded here only, by name, as in draw.m. */
#import <CoreText/CoreText.h>
#import <Foundation/Foundation.h>
#import <WebKit/WebKit.h>
#include <arpa/inet.h>
#include <dlfcn.h>
#include <libproc.h>
#include <netdb.h>
#include <netinet/in.h>
#include <signal.h>
#include <stdint.h>
#include <string.h>

// In draw.m.
const char *desma_web_kit(void);

// What Safari says of itself. Nothing in it is about the person, the Mac or desma.
static NSString *const AGENT = @"Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.5 Safari/605.1.15";
static const double PAGE_SECONDS = 12, QUIET_SECONDS = 0.5;
static const long long PAGE_BYTES = 20 * 1024 * 1024, FILE_BYTES = 10 * 1024 * 1024, ALL_BYTES = 60 * 1024 * 1024;
static const uint64_t PAGE_MEMORY = 700 * 1024 * 1024;
static NSString *const HEAVY = @"That page takes too much memory to be read.";

/* ---- The answer ---- */

static NSData *answer;
uint64_t desma_web_size(void);
uint64_t desma_web_size(void) { return answer.length; }
void desma_web_take(uint8_t *out, size_t size);
void desma_web_take(uint8_t *out, size_t size) {
    if (size == answer.length) memcpy(out, answer.bytes, size);
    answer = nil;
}
static void answered(NSDictionary *facts) { answer = [NSJSONSerialization dataWithJSONObject:facts options:0 error:nil]; }

/* ---- Which addresses may be asked ---- */

// This Mac, the networks around it, and addresses that belong to nobody.
static bool closed4(uint32_t ip) {
    uint8_t a = ip >> 24, b = ip >> 16 & 255;
    return a == 0 || a == 10 || a == 127 || a >= 224 || (a == 100 && b >= 64 && b < 128) || (a == 169 && b == 254)
        || (a == 172 && b >= 16 && b < 32) || (a == 192 && b == 168) || (a == 192 && ip >> 8 == 0xC00000);
}
static bool closed6(const uint8_t *ip) {
    static const uint8_t zero[12], mapped[12] = {0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0xFF, 0xFF}, nat[12] = {0, 0x64, 0xFF, 0x9B};
    uint32_t last = (uint32_t)ip[12] << 24 | (uint32_t)ip[13] << 16 | (uint32_t)ip[14] << 8 | ip[15];
    // Three ways to write an IPv4 address in an IPv6 one. ::1 is among the first.
    if (!memcmp(ip, zero, 12) || !memcmp(ip, mapped, 12) || !memcmp(ip, nat, 12)) return closed4(last);
    if (ip[0] == 0x20 && ip[1] == 0x02) return closed4((uint32_t)ip[2] << 24 | (uint32_t)ip[3] << 16 | (uint32_t)ip[4] << 8 | ip[5]);
    return (ip[0] & 0xFE) == 0xFC || (ip[0] == 0xFE && (ip[1] & 0x80)) || ip[0] == 0xFF;
}
static bool closedText(NSString *ip) {
    struct in_addr four;
    struct in6_addr six;
    const char *text = [ip componentsSeparatedByString:@"%"].firstObject.UTF8String;
    if (inet_pton(AF_INET, text, &four) == 1) return closed4(ntohl(four.s_addr));
    return inet_pton(AF_INET6, text, &six) == 1 && closed6(six.s6_addr);
}

// Why an address may not be asked, or nil. It waits for the name to be looked up, so it is never called on the main thread.
static NSString *refusal(NSURL *url, bool local) {
    NSString *scheme = url.scheme.lowercaseString, *host = url.host;
    if (![scheme isEqual:@"http"] && ![scheme isEqual:@"https"]) return @"Give the address of a website. It begins with http:// or https://.";
    if (!host.length) return @"That is no address of a website.";
    if (url.user.length || url.password.length) return @"Give the address without a user name or a password.";
    if (local) return nil;
    if ([host hasPrefix:@"["] && [host hasSuffix:@"]"]) host = [host substringWithRange:NSMakeRange(1, host.length - 2)];
    struct addrinfo hints = {.ai_socktype = SOCK_STREAM}, *found = NULL;
    if (getaddrinfo(host.UTF8String, NULL, &hints, &found) || !found) return @"That address was not found.";
    bool shut = false;
    // One closed address among several is enough, because nobody can say which of them is asked.
    for (struct addrinfo *one = found; one; one = one->ai_next) {
        if (one->ai_family == AF_INET) shut |= closed4(ntohl(((struct sockaddr_in *)one->ai_addr)->sin_addr.s_addr));
        else if (one->ai_family == AF_INET6) shut |= closed6(((struct sockaddr_in6 *)one->ai_addr)->sin6_addr.s6_addr);
    }
    freeaddrinfo(found);
    return shut ? @"That address is on this Mac or in a private network, so it was not read." : nil;
}
static void judged(NSURL *url, bool local, dispatch_queue_t queue, void (^then)(NSString *why)) {
    dispatch_async(dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        NSString *why = refusal(url, local);
        dispatch_async(queue, ^{ then(why); });
    });
}

static NSString *failure(NSError *error) {
    if (![error.domain isEqual:NSURLErrorDomain]) return @"That page could not be loaded.";
    if (error.code == NSURLErrorCannotFindHost || error.code == NSURLErrorDNSLookupFailed) return @"That address was not found.";
    if (error.code == NSURLErrorNotConnectedToInternet) return @"This Mac is not connected to the internet.";
    if (error.code <= NSURLErrorSecureConnectionFailed && error.code >= NSURLErrorClientCertificateRequired) return @"The certificate of that address is not valid.";
    if (error.code == NSURLErrorHTTPTooManyRedirects) return @"That address leads round in a circle.";
    return @"That address did not answer.";
}

/* ---- The page ---- */

@interface DesmaReader : NSObject <WKNavigationDelegate>
@property bool local, loaded, begun, reading;
@property(copy) NSString *why;
@property long status;
@end

@implementation DesmaReader
- (void)webView:(WKWebView *)view decidePolicyForNavigationAction:(WKNavigationAction *)action
        decisionHandler:(void (^)(WKNavigationActionPolicy))decide {
    NSURL *url = action.request.URL;
    bool main = action.targetFrame.isMainFrame;
    // A page that is being read stays where it is, and no page opens a window or keeps a file.
    if (self.reading || !action.targetFrame || action.shouldPerformDownload) return decide(WKNavigationActionPolicyCancel);
    if (!main && ([url.scheme isEqual:@"about"] || [url.scheme isEqual:@"data"] || [url.scheme isEqual:@"blob"])) return decide(WKNavigationActionPolicyAllow);
    // WebKit asks here before the first request and again after every redirect.
    judged(url, self.local, dispatch_get_main_queue(), ^(NSString *why) {
        if (why && main) self.why = why;
        decide(why ? WKNavigationActionPolicyCancel : WKNavigationActionPolicyAllow);
    });
}
- (void)webView:(WKWebView *)view decidePolicyForNavigationResponse:(WKNavigationResponse *)given
        decisionHandler:(void (^)(WKNavigationResponsePolicy))decide {
    if (!given.isForMainFrame) return decide(given.canShowMIMEType ? WKNavigationResponsePolicyAllow : WKNavigationResponsePolicyCancel);
    NSHTTPURLResponse *response = (NSHTTPURLResponse *)given.response;
    long status = [response isKindOfClass:NSClassFromString(@"NSHTTPURLResponse")] ? response.statusCode : 200;
    NSString *type = response.MIMEType.lowercaseString ?: @"";
    if (status == 401 || status == 407) self.why = @"That page needs a sign-in.";
    else if (status == 404 || status == 410) self.why = @"There is no page at that address.";
    else if (status == 403 || status == 429 || status == 451) self.why = [NSString stringWithFormat:@"That website does not let its page be read (%ld).", status];
    else if (status >= 400) self.why = [NSString stringWithFormat:@"That website answered with an error (%ld).", status];
    else if (![type isEqual:@"text/html"] && ![type isEqual:@"application/xhtml+xml"]) self.why = @"There is a file at that address, and no page.";
    else if (response.expectedContentLength > PAGE_BYTES) self.why = @"That page is larger than 20 MB, so it was not read.";
    decide(self.why ? WKNavigationResponsePolicyCancel : WKNavigationResponsePolicyAllow);
}
- (void)webView:(WKWebView *)view didReceiveAuthenticationChallenge:(NSURLAuthenticationChallenge *)challenge
        completionHandler:(void (^)(NSURLSessionAuthChallengeDisposition, NSURLCredential *))done {
    // Without a name and a password the website answers 401, which the method above puts into words.
    bool trust = [challenge.protectionSpace.authenticationMethod isEqual:NSURLAuthenticationMethodServerTrust];
    done(trust ? NSURLSessionAuthChallengePerformDefaultHandling : NSURLSessionAuthChallengeRejectProtectionSpace, nil);
}
- (void)webView:(WKWebView *)view didStartProvisionalNavigation:(WKNavigation *)navigation { self.loaded = false; }
- (void)webView:(WKWebView *)view didCommitNavigation:(WKNavigation *)navigation { self.begun = true; }
- (void)webView:(WKWebView *)view didFinishNavigation:(WKNavigation *)navigation { self.loaded = true; }
- (void)webView:(WKWebView *)view didFailProvisionalNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    // A page that has replaced itself before it was there reports the first one as cancelled.
    if (error.code != NSURLErrorCancelled && !self.why) self.why = failure(error);
}
- (void)webView:(WKWebView *)view didFailNavigation:(WKNavigation *)navigation withError:(NSError *)error {
    if (error.code != NSURLErrorCancelled) self.loaded = true;
}
- (void)webViewWebContentProcessDidTerminate:(WKWebView *)view { if (!self.why) self.why = HEAVY; }
@end

// The parts of a page that name a closed address outright are not asked for either. The page's own scripts could look around the
// network with them. WebKit gives no hook for looking up the names in between.
static NSString *rules(bool local) {
    NSMutableArray *all = [NSMutableArray arrayWithObject:@{@"trigger": @{@"url-filter": @".*", @"resource-type": @[@"media"]}, @"action": @{@"type": @"block"}}];
    NSString *start = @"^[a-z]+://", *end = @"[:/]", *part = @"\\.[0-9]+";
    NSMutableArray *hosts = [NSMutableArray array];
    for (NSString *name in @[@"localhost", @"[^/:]*\\.localhost", @"[^/:]*\\.local"]) [hosts addObject:name];
    for (NSString *two in @[@"192\\.168", @"169\\.254", @"172\\.1[6-9]", @"172\\.2[0-9]", @"172\\.3[01]"]) [hosts addObject:[NSString stringWithFormat:@"%@%@%@", two, part, part]];
    for (NSString *one in @[@"0", @"10", @"127"]) [hosts addObject:[NSString stringWithFormat:@"%@%@%@%@", one, part, part, part]];
    [hosts addObject:@"\\[[^/]*\\]"];
    if (!local) for (NSString *host in hosts)
        [all addObject:@{@"trigger": @{@"url-filter": [NSString stringWithFormat:@"%@%@%@", start, host, end]}, @"action": @{@"type": @"block"}}];
    return [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:all options:0 error:nil] encoding:NSUTF8StringEncoding];
}

/* WebKit says how large a page is only when the website does, and a page can go on for ever or fill the memory by itself. WebKit's own
   limit is several gigabytes, and a Mac with 8 stands still before that. So the memory of the two processes that hold the page is
   looked at all the time, and over the limit both end. Their numbers come from WebKit under private names. Without the names
   nothing is watched, and the limits of time are left. */
static bool heavy(WKWebView *view) {
    uint64_t all = 0;
    pid_t pids[2] = {0, 0};
    if ([view respondsToSelector:NSSelectorFromString(@"_webProcessIdentifier")]) pids[0] = [[view valueForKey:@"_webProcessIdentifier"] intValue];
    WKWebsiteDataStore *store = view.configuration.websiteDataStore;
    if ([store respondsToSelector:NSSelectorFromString(@"_networkProcessIdentifier")]) pids[1] = [[store valueForKey:@"_networkProcessIdentifier"] intValue];
    for (int i = 0; i < 2; i++) {
        struct rusage_info_v2 use;
        if (pids[i] > 1 && !proc_pid_rusage(pids[i], RUSAGE_INFO_V2, (rusage_info_t *)&use)) all += use.ri_phys_footprint;
    }
    if (all <= PAGE_MEMORY) return false;
    for (int i = 0; i < 2; i++) if (pids[i] > 1) kill(pids[i], SIGKILL);
    return true;
}

static void turn(double seconds) { CFRunLoopRunInMode(kCFRunLoopDefaultMode, seconds, true); }

/* `script` is the text of readSite from web/read-site.js. The answer is { status, record, late } or { status, error }. */
void desma_read_site(const char *address, const char *script, bool local);
void desma_read_site(const char *address, const char *script, bool local) {
    @autoreleasepool {
        const char *no = desma_web_kit();
        if (no) return answered(@{@"status": @503, @"error": @(no)});
        NSURL *url = [NSURL URLWithString:@(address)];
        if (!url) return answered(@{@"status": @400, @"error": @"That is no address of a website."});
        CFAbsoluteTime until = CFAbsoluteTimeGetCurrent() + PAGE_SECONDS;
        [NSProcessInfo.processInfo beginActivityWithOptions:NSActivityUserInitiatedAllowingIdleSystemSleep reason:@"Reading a website"];

        WKWebViewConfiguration *setup = [NSClassFromString(@"WKWebViewConfiguration") new];
        // Cookies and everything else the page keeps are gone when this process ends.
        setup.websiteDataStore = [NSClassFromString(@"WKWebsiteDataStore") nonPersistentDataStore];
        if (@available(macOS 14.0, *)) setup.preferences.inactiveSchedulingPolicy = WKInactiveSchedulingPolicyNone;
        setup.preferences.javaScriptCanOpenWindowsAutomatically = NO;
        setup.mediaTypesRequiringUserActionForPlayback = WKAudiovisualMediaTypeAll;
        __block int ruled = 0;
        NSURL *folder = [NSURL fileURLWithPath:[NSTemporaryDirectory() stringByAppendingPathComponent:[@"desma-read-" stringByAppendingString:NSUUID.UUID.UUIDString]]];
        WKContentRuleListStore *store = [NSClassFromString(@"WKContentRuleListStore") storeWithURL:folder];
        [store compileContentRuleListForIdentifier:@"desma" encodedContentRuleList:rules(local) completionHandler:^(WKContentRuleList *list, NSError *error) {
            if (list) [setup.userContentController addContentRuleList:list];
            ruled = list ? 1 : -1;
        }];
        while (!ruled && CFAbsoluteTimeGetCurrent() < until) turn(0.05);
        [NSFileManager.defaultManager removeItemAtURL:folder error:nil];
        // Without the rules a page could ask this network, so it is not opened at all.
        if (ruled < 1) return answered(@{@"status": @500, @"error": @"The page could not be opened safely, so it was not read."});

        DesmaReader *reader = [DesmaReader new];
        reader.local = local;
        WKWebView *view = [[NSClassFromString(@"WKWebView") alloc] initWithFrame:NSMakeRect(0, 0, 1440, 1000) configuration:setup];
        view.navigationDelegate = reader;
        view.customUserAgent = AGENT;
        // A page that follows the system shows its light colours first, whatever this Mac is set to.
        [view setValue:[NSClassFromString(@"NSAppearance") performSelector:@selector(appearanceNamed:) withObject:@"NSAppearanceNameAqua"] forKey:@"appearance"];
        [view loadRequest:[NSURLRequest requestWithURL:url]];

        // Loaded, and then half a second in which the page asked for nothing new.
        __block long asked = -1;
        __block CFAbsoluteTime since = 0;
        __block bool counting = false;
        while (!reader.why && CFAbsoluteTimeGetCurrent() < until) {
            turn(0.05);
            if (heavy(view)) { reader.why = HEAVY; break; }
            if (!reader.loaded) { since = 0; asked = -1; continue; }
            if (since && CFAbsoluteTimeGetCurrent() - since >= QUIET_SECONDS) break;
            if (counting) continue;
            counting = true;
            [view evaluateJavaScript:@"performance.getEntriesByType('resource').length" completionHandler:^(id count, NSError *error) {
                counting = false;
                long now = [count isKindOfClass:NSClassFromString(@"NSNumber")] ? [count longValue] : 0;
                if (now != asked || !since) { asked = now; since = CFAbsoluteTimeGetCurrent(); }
            }];
        }
        if (reader.why) return answered(@{@"status": @422, @"error": reader.why});
        // WebKit opens no page on some ports, such as 1 and 4190, and shows an empty one without an error.
        if (reader.begun && ![view.URL.scheme hasPrefix:@"http"]) return answered(@{@"status": @422, @"error": @"WebKit does not open a page at that address."});
        if (!reader.begun) return answered(@{@"status": @504, @"error": @"That address did not answer."});
        bool late = !reader.loaded;
        reader.reading = true;

        // The reader runs apart from the page's own scripts, which could have changed what JavaScript does.
        NSString *body = [NSString stringWithFormat:@"const asked = %@;\nconst record = await (%s)();\n"
            "const door = [...document.querySelectorAll('input[type=password]')].some(field => field.getClientRects().length);\n"
            "const moved = new URL(asked).pathname !== location.pathname || new URL(asked).host !== location.host;\n"
            "return door && moved && /log-?in|sign-?in|sso|auth/i.test(location.href) ? '' : JSON.stringify(record);",
            [[NSString alloc] initWithData:[NSJSONSerialization dataWithJSONObject:url.absoluteString options:NSJSONWritingFragmentsAllowed error:nil] encoding:NSUTF8StringEncoding], script];
        __block NSString *text = nil;
        __block bool done = false;
        [view callAsyncJavaScript:body arguments:nil inFrame:nil inContentWorld:[NSClassFromString(@"WKContentWorld") worldWithName:@"desma"]
                completionHandler:^(id result, NSError *error) {
            if ([result isKindOfClass:NSClassFromString(@"NSString")]) text = result;
            done = true;
        }];
        // The reader stops itself before three seconds. A page that holds the thread for longer never lets it begin.
        until = CFAbsoluteTimeGetCurrent() + 4;
        while (!done && !reader.why && CFAbsoluteTimeGetCurrent() < until) {
            turn(0.05);
            if (heavy(view)) reader.why = HEAVY;
        }
        [view stopLoading];
        if (!text) return answered(@{@"status": reader.why ? @422 : @504, @"error": reader.why ?: !done ? @"That page is too busy to be read."
            : late ? @"That page did not finish loading." : @"That page could not be read."});
        if (!text.length) return answered(@{@"status": @422, @"error": @"That page needs a sign-in."});
        // The record is JSON already. It goes on as it is, because a page can hold half a letter that Foundation would refuse.
        answer = [[NSString stringWithFormat:@"{\"status\":200,\"late\":%s,\"record\":%@}", late ? "true" : "false", text] dataUsingEncoding:NSUTF8StringEncoding];
    }
}

/* ---- The files ---- */

static uint32_t big(const uint8_t *at, int count) { uint32_t value = 0; while (count--) value = value << 8 | *at++; return value; }

// What a font file says about itself. A website names its files as it likes, so weight and slant are read from the tables.
static NSDictionary *face(NSData *file) {
    __typeof__(&CTFontManagerCreateFontDescriptorsFromData) list = (__typeof__(list))dlsym(RTLD_DEFAULT, "CTFontManagerCreateFontDescriptorsFromData");
    __typeof__(&CTFontCreateWithFontDescriptor) open = (__typeof__(open))dlsym(RTLD_DEFAULT, "CTFontCreateWithFontDescriptor");
    __typeof__(&CTFontCopyTable) table = (__typeof__(table))dlsym(RTLD_DEFAULT, "CTFontCopyTable");
    __typeof__(&CTFontCopyName) naming = (__typeof__(naming))dlsym(RTLD_DEFAULT, "CTFontCopyName");
    __typeof__(&CTFontGetGlyphsForCharacters) glyphs = (__typeof__(glyphs))dlsym(RTLD_DEFAULT, "CTFontGetGlyphsForCharacters");
    CFStringRef *licence = (CFStringRef *)dlsym(RTLD_DEFAULT, "kCTFontLicenseNameKey");
    if (!list || !open || !table || !naming || !glyphs) return nil;
    NSArray *found = CFBridgingRelease(list((__bridge CFDataRef)file));
    if (!found.count) return nil;
    CTFontRef font = open((__bridge CTFontDescriptorRef)found[0], 16, NULL);
    if (!font) return nil;
    NSMutableDictionary *facts = [@{@"weight": @"400", @"italic": @NO} mutableCopy];
    NSData *os2 = CFBridgingRelease(table(font, 'OS/2', kCTFontTableOptionNoOptions));
    if (os2.length >= 64) {
        facts[@"weight"] = [NSString stringWithFormat:@"%u", big((const uint8_t *)os2.bytes + 4, 2)];
        facts[@"italic"] = (big((const uint8_t *)os2.bytes + 62, 2) & 1) ? @YES : @NO;
    }
    // A variable font has all the weights between two.
    NSData *fvar = CFBridgingRelease(table(font, 'fvar', kCTFontTableOptionNoOptions));
    if (fvar.length >= 16) {
        const uint8_t *bytes = fvar.bytes;
        uint32_t at = big(bytes + 4, 2), count = big(bytes + 8, 2), size = big(bytes + 10, 2);
        for (uint32_t i = 0; i < count && size >= 16 && at + (i + 1) * size <= fvar.length; i++) {
            const uint8_t *axis = bytes + at + i * size;
            if (!memcmp(axis, "wght", 4)) facts[@"weight"] = [NSString stringWithFormat:@"%u %u", big(axis + 4, 2), big(axis + 12, 2)];
        }
    }
    UniChar letters[4] = {'A', 'a', 'n', '1'};
    CGGlyph marks[4];
    facts[@"latin"] = glyphs(font, letters, marks, 4) ? @YES : @NO;
    NSString *terms = licence ? CFBridgingRelease(naming(font, *licence)) : nil;
    facts[@"open"] = [terms rangeOfString:@"Open Font License" options:NSCaseInsensitiveSearch].length > 0 ? @YES : @NO;
    CFRelease(font);
    return facts;
}

@interface DesmaFetcher : NSObject <NSURLSessionDataDelegate>
@property bool local;
@property long long all;
@property NSInteger left;
@property NSMutableDictionary<NSNumber *, NSMutableDictionary *> *jobs;
@end

@implementation DesmaFetcher
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task willPerformHTTPRedirection:(NSHTTPURLResponse *)response
        newRequest:(NSURLRequest *)request completionHandler:(void (^)(NSURLRequest *))follow {
    NSString *why = refusal(request.URL, self.local);
    if (why) self.jobs[@(task.taskIdentifier)][@"error"] = why;
    follow(why ? nil : request);
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didReceiveChallenge:(NSURLAuthenticationChallenge *)challenge
        completionHandler:(void (^)(NSURLSessionAuthChallengeDisposition, NSURLCredential *))done {
    bool trust = [challenge.protectionSpace.authenticationMethod isEqual:NSURLAuthenticationMethodServerTrust];
    done(trust ? NSURLSessionAuthChallengePerformDefaultHandling : NSURLSessionAuthChallengeRejectProtectionSpace, nil);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveResponse:(NSURLResponse *)response
        completionHandler:(void (^)(NSURLSessionResponseDisposition))go {
    NSMutableDictionary *job = self.jobs[@(task.taskIdentifier)];
    long status = [response isKindOfClass:NSClassFromString(@"NSHTTPURLResponse")] ? ((NSHTTPURLResponse *)response).statusCode : 200;
    if (status != 200 && !job[@"error"]) job[@"error"] = [NSString stringWithFormat:@"The website answered %ld.", status];
    if (response.expectedContentLength > FILE_BYTES) job[@"error"] = @"It is larger than 10 MB.";
    go(job[@"error"] ? NSURLSessionResponseCancel : NSURLSessionResponseAllow);
}
- (void)URLSession:(NSURLSession *)session dataTask:(NSURLSessionDataTask *)task didReceiveData:(NSData *)data {
    NSMutableDictionary *job = self.jobs[@(task.taskIdentifier)];
    NSMutableData *kept = job[@"data"];
    self.all += data.length;
    if (kept.length + data.length > FILE_BYTES || self.all > ALL_BYTES) {
        job[@"error"] = @"It is larger than 10 MB.";
        [task cancel];
    } else [kept appendData:data];
}
// The address that was really connected to. A name can lead somewhere else a moment after it was looked up.
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didFinishCollectingMetrics:(NSURLSessionTaskMetrics *)metrics {
    if (self.local) return;
    for (NSURLSessionTaskTransactionMetrics *one in metrics.transactionMetrics)
        if (!one.proxyConnection && one.remoteAddress && closedText(one.remoteAddress)) self.jobs[@(task.taskIdentifier)][@"error"] = @"It is on this Mac or in a private network.";
}
- (void)URLSession:(NSURLSession *)session task:(NSURLSessionTask *)task didCompleteWithError:(NSError *)error {
    NSMutableDictionary *job = self.jobs[@(task.taskIdentifier)];
    if (error && !job[@"error"]) job[@"error"] = failure(error);
    job[@"done"] = @YES;
    self.left--;
}
@end

/* `request` is JSON: { items: [{ url, font }], folder, seconds, local }. Each file is written into the folder under its number. The
   answer has one entry for each item, in order: { file, size, face } or { error }. */
void desma_fetch(const char *request);
void desma_fetch(const char *request) {
    @autoreleasepool {
        NSDictionary *what = [NSJSONSerialization JSONObjectWithData:[@(request) dataUsingEncoding:NSUTF8StringEncoding] options:0 error:nil];
        NSArray *items = what[@"items"];
        bool local = [what[@"local"] boolValue];
        double seconds = [what[@"seconds"] doubleValue];
        dlopen("/System/Library/Frameworks/CoreText.framework/CoreText", RTLD_NOW);
        DesmaFetcher *fetcher = [DesmaFetcher new];
        fetcher.local = local;
        fetcher.jobs = [NSMutableDictionary dictionary];
        // Nothing is kept, no cookie is sent, and a slow file is given up in time for the others.
        NSURLSessionConfiguration *setup = NSURLSessionConfiguration.ephemeralSessionConfiguration;
        setup.HTTPAdditionalHeaders = @{@"User-Agent": AGENT};
        setup.HTTPShouldSetCookies = NO;
        setup.timeoutIntervalForResource = setup.timeoutIntervalForRequest = seconds;
        // One queue takes all the calls, so nothing in the fetcher needs a lock.
        NSOperationQueue *queue = [NSOperationQueue new];
        queue.maxConcurrentOperationCount = 1;
        NSURLSession *session = [NSURLSession sessionWithConfiguration:setup delegate:fetcher delegateQueue:queue];
        NSMutableArray *jobs = [NSMutableArray array];
        dispatch_group_t names = dispatch_group_create();
        for (NSDictionary *item in items) {
            NSURL *url = [NSURL URLWithString:item[@"url"]];
            NSMutableDictionary *job = [@{@"data": [NSMutableData data]} mutableCopy];
            [jobs addObject:job];
            dispatch_group_async(names, dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
                NSString *why = url ? refusal(url, local) : @"It has no address that can be read.";
                if (why) { @synchronized(job) { job[@"error"] = why; } }
            });
        }
        CFAbsoluteTime until = CFAbsoluteTimeGetCurrent() + seconds;
        bool looked = dispatch_group_wait(names, dispatch_time(DISPATCH_TIME_NOW, (int64_t)(seconds * NSEC_PER_SEC))) == 0;
        if (looked) {
            // The first call can come before the last task is counted, so they are counted on the queue that takes the calls.
            [queue addOperationWithBlock:^{
                NSMutableArray *tasks = [NSMutableArray array];
                for (NSUInteger i = 0; i < jobs.count; i++) {
                    if (jobs[i][@"error"]) continue;
                    NSURLSessionDataTask *task = [session dataTaskWithURL:[NSURL URLWithString:items[i][@"url"]]];
                    fetcher.jobs[@(task.taskIdentifier)] = jobs[i];
                    [tasks addObject:task];
                }
                fetcher.left = tasks.count;
                [tasks makeObjectsPerformSelector:@selector(resume)];
            }];
        }
        __block bool finished = !looked;
        while (!finished && CFAbsoluteTimeGetCurrent() < until + 0.5) {
            [NSThread sleepForTimeInterval:0.02];
            [queue addOperationWithBlock:^{ if (fetcher.left == 0) finished = true; }];
            [queue waitUntilAllOperationsAreFinished];
        }
        NSMutableArray *list = [NSMutableArray array];
        [queue addOperationWithBlock:^{
            for (NSUInteger i = 0; i < jobs.count; i++) {
                NSData *data = jobs[i][@"data"];
                NSString *path = [what[@"folder"] stringByAppendingPathComponent:[NSString stringWithFormat:@"%lu", i]];
                if (jobs[i][@"error"] || !jobs[i][@"done"] || !data.length) {
                    [list addObject:@{@"error": jobs[i][@"error"] ?: @"It did not arrive in time."}];
                    continue;
                }
                NSDictionary *facts = [items[i][@"font"] boolValue] ? face(data) : @{};
                if (!facts) { [list addObject:@{@"error": @"It is no font file."}]; continue; }
                if (![data writeToFile:path atomically:NO]) { [list addObject:@{@"error": @"It could not be stored."}]; continue; }
                [list addObject:@{@"file": path, @"size": @(data.length), @"face": facts}];
            }
        }];
        [queue waitUntilAllOperationsAreFinished];
        [session invalidateAndCancel];
        answered(@{@"status": @200, @"files": list});
    }
}
