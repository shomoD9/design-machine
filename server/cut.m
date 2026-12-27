/* "desma cut-out-worker IN OUT [X,Y]": takes the background out of one picture with the Vision framework of macOS and writes what is
   left as a PNG with transparency. server/cutout.blood starts it as a process of its own and main.blood calls desma_cut in it.
   Vision, CoreImage and ImageIO are loaded here, so that no other command waits for them or holds them in memory. Vision brings
   CoreImage with it. No network is used.

   It prints the crop as "x,y,w,h" in pixels of the source on the first line, and then a line each for the size of the source, the
   size of the file, the number of subjects, and the SHA-256 of the file, by which the server names it. When there is nothing to
   cut out it ends with 2 and one sentence on stderr. It ends with 1 and a sentence when it could not work. */
#import <CoreVideo/CoreVideo.h>
#import <Foundation/Foundation.h>
#import <ImageIO/ImageIO.h>
#import <Vision/Vision.h>
#include <CommonCrypto/CommonDigest.h>
#include <dlfcn.h>
#include <fcntl.h>
#include <math.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <unistd.h>

// In draw.m. The process ends with the server that started it.
int desma_watch_parent(void);

// The longest side of a result, which is also the longest that the app draws.
#define LONGEST 4096
// The server stores and serves files up to this size.
#define MOST_BYTES (40u * 1024 * 1024)
// The same as CUT_MS in cutout.blood, where the reason is.
#define SECONDS 60

enum { DONE = 0, FAILED = 1, NOTHING = 2 };

static int say(int code, NSString *why) {
    fprintf(stderr, "%s\n", why.UTF8String);
    return code;
}

// The binary is not linked to these frameworks, so each of their functions and constants is looked up by its name.
#define FUNCTION(name) __typeof__(&name) name##_ = (__typeof__(&name))dlsym(RTLD_DEFAULT, #name)
#define CONSTANT(name) ({ void *found = dlsym(RTLD_DEFAULT, #name); found ? *(CFStringRef *)found : CFSTR(""); })

// The pixels of one picture: red, green, blue and alpha, 8 bits each, in sRGB, with the colours as they are without their alpha.
typedef struct {
    size_t w, h;
    uint8_t *px;
} Pixels;

// A part of a picture in whole pixels, counted from its top left corner.
typedef struct {
    size_t x, y, w, h;
} Part;

// Draws a picture into new pixels in sRGB. With `ground` it lies on mid grey and has no transparency.
static Pixels drawn(CGImageRef image, size_t w, size_t h, bool ground) {
    FUNCTION(CGColorSpaceCreateWithName);
    FUNCTION(CGColorSpaceRelease);
    FUNCTION(CGBitmapContextCreate);
    FUNCTION(CGContextSetRGBFillColor);
    FUNCTION(CGContextFillRect);
    FUNCTION(CGContextSetInterpolationQuality);
    FUNCTION(CGContextDrawImage);
    FUNCTION(CGContextRelease);
    Pixels made = {w, h, calloc(w * h, 4)};
    if (!made.px) return made;
    CGColorSpaceRef srgb = CGColorSpaceCreateWithName_(CONSTANT(kCGColorSpaceSRGB));
    CGContextRef page = CGBitmapContextCreate_(made.px, w, h, 8, w * 4, srgb,
        (CGBitmapInfo)(ground ? kCGImageAlphaNoneSkipLast : kCGImageAlphaPremultipliedLast));
    CGColorSpaceRelease_(srgb);
    if (!page) {
        free(made.px);
        made.px = NULL;
        return made;
    }
    if (ground) {
        CGContextSetRGBFillColor_(page, 0.5, 0.5, 0.5, 1);
        CGContextFillRect_(page, CGRectMake(0, 0, w, h));
    }
    CGContextSetInterpolationQuality_(page, kCGInterpolationHigh);
    CGContextDrawImage_(page, CGRectMake(0, 0, w, h), image);
    CGContextRelease_(page);
    // The page holds each colour multiplied by its alpha. A PNG holds them apart.
    if (!ground) for (size_t i = 0; i < w * h; i++) {
        uint8_t *p = made.px + i * 4;
        if (p[3] == 0 || p[3] == 255) continue;
        for (int c = 0; c < 3; c++) p[c] = (uint8_t)MIN(255, (p[c] * 255 + p[3] / 2) / p[3]);
    }
    return made;
}

// A picture made of some of the pixels. It reads them in place, so they have to outlive it.
static CGImageRef picture(Pixels from, Part part, CGImageAlphaInfo alpha) {
    FUNCTION(CGColorSpaceCreateWithName);
    FUNCTION(CGColorSpaceRelease);
    FUNCTION(CGDataProviderCreateWithData);
    FUNCTION(CGDataProviderRelease);
    FUNCTION(CGImageCreate);
    size_t row = from.w * 4;
    CGDataProviderRef bytes = CGDataProviderCreateWithData_(NULL, from.px + part.y * row + part.x * 4, (part.h - 1) * row + part.w * 4, NULL);
    CGColorSpaceRef srgb = CGColorSpaceCreateWithName_(CONSTANT(kCGColorSpaceSRGB));
    CGImageRef made = CGImageCreate_(part.w, part.h, 8, 32, row, srgb, (CGBitmapInfo)alpha, bytes, NULL, true, kCGRenderingIntentDefault);
    CGColorSpaceRelease_(srgb);
    CGDataProviderRelease_(bytes);
    return made;
}

// Reads the first picture of a file, upright and no longer than LONGEST. `full` gets its size before that, upright as well.
static CGImageRef opened(NSData *file, Part *full) {
    FUNCTION(CGImageSourceCreateWithData);
    FUNCTION(CGImageSourceCopyPropertiesAtIndex);
    FUNCTION(CGImageSourceCreateThumbnailAtIndex);
    CGImageSourceRef source = CGImageSourceCreateWithData_((__bridge CFDataRef)file, NULL);
    if (!source) return NULL;
    NSDictionary *facts = CFBridgingRelease(CGImageSourceCopyPropertiesAtIndex_(source, 0, NULL));
    size_t w = [facts[(__bridge id)CONSTANT(kCGImagePropertyPixelWidth)] unsignedLongValue];
    size_t h = [facts[(__bridge id)CONSTANT(kCGImagePropertyPixelHeight)] unsignedLongValue];
    // The orientations from 5 to 8 lie on their side.
    bool turned = [facts[(__bridge id)CONSTANT(kCGImagePropertyOrientation)] intValue] >= 5;
    *full = turned ? (Part){0, 0, h, w} : (Part){0, 0, w, h};
    CGImageRef image = NULL;
    if (w > 0 && h > 0) {
        // This way ImageIO turns the picture upright, and it never holds a large JPEG in memory at its full size.
        NSDictionary *how = @{
            (__bridge id)CONSTANT(kCGImageSourceCreateThumbnailFromImageAlways): @YES,
            (__bridge id)CONSTANT(kCGImageSourceCreateThumbnailWithTransform): @YES,
            (__bridge id)CONSTANT(kCGImageSourceThumbnailMaxPixelSize): @(MIN(MAX(w, h), LONGEST)),
        };
        image = CGImageSourceCreateThumbnailAtIndex_(source, 0, (__bridge CFDictionaryRef)how);
    }
    CFRelease(source);
    return image;
}

// Encodes some of the pixels as PNG, `scale` times their size.
static NSData *encoded(Pixels from, Part part, double scale, Part *size) {
    FUNCTION(CGImageDestinationCreateWithData);
    FUNCTION(CGImageDestinationAddImage);
    FUNCTION(CGImageDestinationFinalize);
    FUNCTION(CGImageRelease);
    *size = (Part){0, 0, part.w, part.h};
    CGImageRef image = picture(from, part, kCGImageAlphaLast);
    Pixels smaller = {0, 0, NULL};
    if (image && scale < 1) {
        *size = (Part){0, 0, MAX(1, (size_t)(part.w * scale)), MAX(1, (size_t)(part.h * scale))};
        smaller = drawn(image, size->w, size->h, false);
        CGImageRelease_(image);
        image = smaller.px ? picture(smaller, *size, kCGImageAlphaLast) : NULL;
    }
    if (!image) return nil;
    NSMutableData *file = [NSMutableData data];
    CGImageDestinationRef sheet = CGImageDestinationCreateWithData_((__bridge CFMutableDataRef)file, CFSTR("public.png"), 1, NULL);
    bool written = false;
    if (sheet) {
        CGImageDestinationAddImage_(sheet, image, NULL);
        written = CGImageDestinationFinalize_(sheet);
        CFRelease(sheet);
    }
    CGImageRelease_(image);
    free(smaller.px);
    return written ? file : nil;
}

// Where each subject lies, in parts of the picture from 0 to 1. Vision numbers the subjects from 1 in a small map of the picture.
static NSString *places(CVPixelBufferRef map, NSIndexSet *all) {
    FUNCTION(CVPixelBufferGetBaseAddress);
    FUNCTION(CVPixelBufferGetBytesPerRow);
    FUNCTION(CVPixelBufferGetWidth);
    FUNCTION(CVPixelBufferGetHeight);
    const uint8_t *labels = CVPixelBufferGetBaseAddress_(map);
    size_t row = CVPixelBufferGetBytesPerRow_(map), w = CVPixelBufferGetWidth_(map), h = CVPixelBufferGetHeight_(map);
    NSMutableArray<NSString *> *said = [NSMutableArray array];
    [all enumerateIndexesUsingBlock:^(NSUInteger subject, __unused BOOL *stop) {
        size_t left = w, top = h, right = 0, bottom = 0;
        for (size_t y = 0; y < h; y++) for (size_t x = 0; x < w; x++) {
            if (labels[y * row + x] != subject) continue;
            left = MIN(left, x);
            right = MAX(right, x + 1);
            top = MIN(top, y);
            bottom = MAX(bottom, y + 1);
        }
        if (right > left) [said addObject:[NSString stringWithFormat:@"%.2f,%.2f,%.2f,%.2f", (double)left / w, (double)top / h,
            (double)(right - left) / w, (double)(bottom - top) / h]];
    }];
    return [said componentsJoinedByString:@" and "];
}

// Multiplies the alpha of the pixels by the mask of the subjects, and returns the smallest part that holds what is left.
static Part keep(Pixels pixels, CVPixelBufferRef mask) {
    FUNCTION(CVPixelBufferGetBaseAddress);
    FUNCTION(CVPixelBufferGetBytesPerRow);
    const uint8_t *rows = CVPixelBufferGetBaseAddress_(mask);
    size_t row = CVPixelBufferGetBytesPerRow_(mask);
    size_t left = pixels.w, top = pixels.h, right = 0, bottom = 0;
    for (size_t y = 0; y < pixels.h; y++) {
        const float *parts = (const float *)(rows + y * row);
        for (size_t x = 0; x < pixels.w; x++) {
            uint8_t *p = pixels.px + (y * pixels.w + x) * 4;
            float part = parts[x] > 0 ? MIN(parts[x], 1) : 0;
            p[3] = (uint8_t)lrintf(p[3] * part);
            if (p[3] == 0) {
                // A colour that nobody can see would only make the file larger.
                p[0] = p[1] = p[2] = 0;
                continue;
            }
            left = MIN(left, x);
            right = MAX(right, x + 1);
            top = MIN(top, y);
            bottom = y + 1;
        }
    }
    return right > left ? (Part){left, top, right - left, bottom - top} : (Part){0, 0, 0, 0};
}

// Writes the file and waits until it is on the disk, so that the server only has to give it its name.
static bool stored(NSData *file, const char *path) {
    int out = open(path, O_WRONLY | O_CREAT | O_TRUNC | O_NOFOLLOW, 0600);
    if (out < 0) return false;
    const uint8_t *bytes = file.bytes;
    size_t left = file.length;
    while (left > 0) {
        ssize_t sent = write(out, bytes, left);
        if (sent <= 0) break;
        bytes += sent;
        left -= (size_t)sent;
    }
    bool good = left == 0 && fsync(out) == 0;
    return close(out) == 0 && good;
}

static int cut_out(const char *in, const char *out, const char *at) {
    NSString *unread = @"The picture could not be read. Its file may be damaged.";
    NSData *file = [NSData dataWithContentsOfFile:@(in)];
    if (!file) return say(NOTHING, unread);
    Part full = {0, 0, 0, 0};
    CGImageRef source = opened(file, &full);
    if (!source) return say(NOTHING, unread);
    FUNCTION(CGImageGetWidth);
    FUNCTION(CGImageGetHeight);
    FUNCTION(CGImageRelease);
    size_t w = CGImageGetWidth_(source), h = CGImageGetHeight_(source);

    // Vision sees nothing of transparency, so it gets the picture on grey, on which dark and light subjects both show.
    Pixels seen = drawn(source, w, h, true);
    Pixels pixels = drawn(source, w, h, false);
    CGImageRelease_(source);
    CGImageRef shown = seen.px && pixels.px ? picture(seen, (Part){0, 0, w, h}, kCGImageAlphaNoneSkipLast) : NULL;
    if (!shown) return say(FAILED, @"There is not enough memory for this picture.");

    NSError *wrong = nil;
    VNImageRequestHandler *handler = [[NSClassFromString(@"VNImageRequestHandler") alloc] initWithCGImage:shown options:@{}];
    VNGenerateForegroundInstanceMaskRequest *request = [NSClassFromString(@"VNGenerateForegroundInstanceMaskRequest") new];
    if (!handler || !request) return say(FAILED, @"Taking out a background needs macOS 14 or later.");
    if (![handler performRequests:@[request] error:&wrong])
        return say(FAILED, [NSString stringWithFormat:@"macOS could not look for a subject: %@", wrong.localizedDescription]);
    VNInstanceMaskObservation *found = request.results.firstObject;
    NSIndexSet *all = found.allInstances;
    if (all.count == 0) return say(NOTHING, @"No subject stands out from the background of this picture.");

    FUNCTION(CVPixelBufferLockBaseAddress);
    NSIndexSet *kept = all;
    double across = 0, down = 0;
    if (at[0] && sscanf(at, "%lf,%lf", &across, &down) == 2) {
        FUNCTION(CVPixelBufferGetBaseAddress);
        FUNCTION(CVPixelBufferGetBytesPerRow);
        FUNCTION(CVPixelBufferGetWidth);
        FUNCTION(CVPixelBufferGetHeight);
        CVPixelBufferRef map = found.instanceMask;
        CVPixelBufferLockBaseAddress_(map, kCVPixelBufferLock_ReadOnly);
        size_t x = (size_t)(across * (CVPixelBufferGetWidth_(map) - 1) + 0.5), y = (size_t)(down * (CVPixelBufferGetHeight_(map) - 1) + 0.5);
        uint8_t subject = ((const uint8_t *)CVPixelBufferGetBaseAddress_(map))[y * CVPixelBufferGetBytesPerRow_(map) + x];
        if (subject == 0) return say(NOTHING, [NSString stringWithFormat:@"The point %s is on the background. %@ at %@ (x,y,w,h, each from 0 to 1).", at,
            all.count == 1 ? @"The one subject is" : [NSString stringWithFormat:@"The %lu subjects are", (unsigned long)all.count], places(map, all)]);
        kept = [NSIndexSet indexSetWithIndex:subject];
    }

    CVPixelBufferRef mask = [found generateScaledMaskForImageForInstances:kept fromRequestHandler:handler error:&wrong];
    if (!mask) return say(FAILED, [NSString stringWithFormat:@"macOS could not draw the outline of the subject: %@", wrong.localizedDescription]);
    FUNCTION(CVPixelBufferGetWidth);
    FUNCTION(CVPixelBufferGetHeight);
    FUNCTION(CVPixelBufferGetPixelFormatType);
    if (CVPixelBufferGetWidth_(mask) != w || CVPixelBufferGetHeight_(mask) != h || CVPixelBufferGetPixelFormatType_(mask) != kCVPixelFormatType_OneComponent32Float)
        return say(FAILED, @"macOS gave the outline of the subject in a form that desma does not know.");
    CVPixelBufferLockBaseAddress_(mask, kCVPixelBufferLock_ReadOnly);
    Part part = keep(pixels, mask);
    if (part.w == 0) return say(NOTHING, @"No subject stands out from the background of this picture.");
    CGImageRelease_(shown);
    free(seen.px);

    // A file that is larger than the server takes is made again with fewer pixels.
    Part size = part;
    double scale = 1;
    NSData *made = nil;
    for (int tries = 0; tries < 4; tries++) {
        made = encoded(pixels, part, scale, &size);
        if (made.length <= MOST_BYTES) break;
        scale *= sqrt((double)MOST_BYTES / made.length) * 0.95;
        made = nil;
    }
    if (!made) return say(FAILED, @"The cut-out could not be written as PNG.");
    if (!stored(made, out)) return say(FAILED, @"The cut-out could not be written. Check that the disk has room.");

    unsigned char digest[CC_SHA256_DIGEST_LENGTH];
    CC_SHA256(made.bytes, (CC_LONG)made.length, digest);
    // The crop is told in pixels of the source, which can be larger than what was cut. It is rounded outwards.
    size_t left = part.x * full.w / w, top = part.y * full.h / h;
    size_t right = MIN(full.w, ((part.x + part.w) * full.w + w - 1) / w), bottom = MIN(full.h, ((part.y + part.h) * full.h + h - 1) / h);
    printf("%zu,%zu,%zu,%zu\nfrom %zu,%zu\nsize %zu,%zu\nsubjects %lu\nsha256 ", left, top, right - left, bottom - top, full.w, full.h,
        size.w, size.h, (unsigned long)all.count);
    for (int i = 0; i < CC_SHA256_DIGEST_LENGTH; i++) printf("%02x", digest[i]);
    printf("\n");
    return DONE;
}

// Cuts out what `at` names, or every subject when it is empty, and returns the exit code of the process.
int32_t desma_cut(const char *in, const char *out, const char *at) {
    int watched = desma_watch_parent();
    if (watched <= 0) return watched < 0;
    // Off the main thread, because Vision may be busy on it when the time is up.
    dispatch_after(dispatch_time(DISPATCH_TIME_NOW, SECONDS * NSEC_PER_SEC), dispatch_get_global_queue(QOS_CLASS_USER_INITIATED, 0), ^{
        say(FAILED, @"The picture took longer than a minute. Try it again.");
        _exit(FAILED);
    });
    @autoreleasepool {
        if (!dlopen("/System/Library/Frameworks/ImageIO.framework/ImageIO", RTLD_NOW) || !dlopen("/System/Library/Frameworks/Vision.framework/Vision", RTLD_NOW))
            return say(FAILED, @"desma could not load Vision, the part of macOS that finds the subject.");
        return cut_out(in, out, at);
    }
}
