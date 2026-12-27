/*
 * App navigation, address and Finder containment policies. host.m calls these after parsing
 * an AppKit URL or reading a page message, and Blood calls them in main_tests.blood.
 */
#include "policy.h"

#include <limits.h>
#include <stdlib.h>
#include <string.h>
#include <strings.h>
#include <sys/stat.h>

bool desma_same_origin(int32_t server_port, const char *scheme, const char *host, int32_t port) {
    // A web origin is the scheme, host and effective port. This app uses only IPv4 loopback.
    return server_port > 0 && scheme && host && !strcasecmp(scheme, "http")
        && !strcmp(host, "127.0.0.1") && port == server_port;
}

int32_t desma_navigation(int32_t server_port, const char *scheme, size_t scheme_length,
                      const char *host, size_t host_length, int32_t port) {
    // Compare the supplied slices without allowing credentials or paths to stand in for a host.
    bool http = scheme_length == 4 && !strncasecmp(scheme, "http", scheme_length);
    bool https = scheme_length == 5 && !strncasecmp(scheme, "https", scheme_length);
    bool loopback = host_length == 9 && !memcmp(host, "127.0.0.1", host_length);
    if (http && loopback && desma_same_origin(server_port, "http", "127.0.0.1", port)) return DesmaLoad;
    if (https && host_length > 0) return DesmaExternal;
    // "Open Claude" starts a chat in the Claude app. No other app's address passes.
    bool claude = scheme_length == 6 && !strncasecmp(scheme, "claude", scheme_length);
    if (claude && host_length == 9 && !strncasecmp(host, "claude.ai", host_length)) return DesmaExternal;
    return DesmaBlock;
}

size_t desma_page(const char *address, size_t length, char *page, size_t capacity) {
    // Any program on this Mac can send an address, so only the two pages with a well-formed ID pass. The IDs are those of
    // valid_id in server/files.blood.
    static const char scheme[] = "desma://";
    static const char *const pages[] = {"edit?design=", "brand?id="};
    size_t skip = sizeof(scheme) - 1;
    if (!address || length <= skip || strncasecmp(address, scheme, skip)) return 0;
    const char *rest = address + skip;
    size_t left = length - skip;
    for (int i = 0; i < 2; i++) {
        size_t start = strlen(pages[i]);
        if (left <= start || memcmp(rest, pages[i], start)) continue;
        size_t count = left - start;
        if (count > 80 || left + 2 > capacity) return 0;
        for (size_t k = 0; k < count; k++) {
            char c = rest[start + k];
            if (!((c >= 'a' && c <= 'z') || (c >= '0' && c <= '9') || c == '-')) return 0;
        }
        page[0] = '/';
        memcpy(page + 1, rest, left);
        page[left + 1] = 0;
        return left + 1;
    }
    return 0;
}

static bool resolve_directory(const char *root, const char *path, char *resolved) {
    char base[PATH_MAX], directory[PATH_MAX];
    struct stat entry;
    // Resolve both paths on disk before comparing a whole directory component.
    if (!root || !path || path[0] != '/' || !realpath(root, base) || !realpath(path, directory)) return false;
    size_t base_length = strlen(base);
    if (strncmp(base, directory, base_length) || directory[base_length] != '/') return false;
    if (stat(directory, &entry) || !S_ISDIR(entry.st_mode)) return false;
    if (resolved) strcpy(resolved, directory);
    return true;
}

bool desma_reveal_directory(const char *root, size_t root_length, const char *path, size_t path_length,
                         char *resolved) {
    // Blood strings supply a length. POSIX paths require a terminating NUL and no embedded NULs.
    if (!root || !path || root_length >= PATH_MAX || path_length >= PATH_MAX
        || memchr(root, 0, root_length) || memchr(path, 0, path_length)) return false;
    char base[PATH_MAX], candidate[PATH_MAX];
    memcpy(base, root, root_length);
    memcpy(candidate, path, path_length);
    base[root_length] = 0;
    candidate[path_length] = 0;
    return resolve_directory(base, candidate, resolved);
}

// The headless test asks for the same decision without collecting the Finder URL.
bool desma_may_reveal(const char *root, size_t root_length, const char *path, size_t path_length) {
    return desma_reveal_directory(root, root_length, path, path_length, NULL);
}
