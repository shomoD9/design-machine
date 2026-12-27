/* Supplies executable, agent app and bundle lookup, server launch, font cache timestamps and MCP worker pipes to server/bridge.blood. */
#if defined(__linux__)
#define _GNU_SOURCE
#endif
#ifdef __APPLE__
#include <CoreFoundation/CoreFoundation.h>
#include <libproc.h>
#include <mach-o/dyld.h>
#include <sys/sysctl.h>
#endif
#include <errno.h>
#include <fcntl.h>
#include <limits.h>
#include <signal.h>
#include <stdbool.h>
#include <spawn.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/select.h>
#include <sys/stat.h>
#include <sys/wait.h>
#include <unistd.h>

extern char **environ;
// The font cache uses the file's modification time to remember a read without another state file.
void desma_touch_font(const char *path);
void desma_touch_font(const char *path) { utimensat(AT_FDCWD, path, NULL, AT_SYMLINK_NOFOLLOW); }

static pid_t server_children[8];

// Resolve assets and restart desma relative to the binary even when the CLI runs elsewhere.
uint64_t desma_executable(uint8_t *out, size_t size) {
#ifdef __APPLE__
    uint32_t length = (uint32_t)size;
    if (_NSGetExecutablePath((char *)out, &length) != 0) return 0;
    char resolved[PATH_MAX];
    if (!realpath((char *)out, resolved)) return 0;
    size_t used = strlen(resolved);
    if (used > size) return 0;
    memcpy(out, resolved, used);
    return used;
#else
    ssize_t used = readlink("/proc/self/exe", (char *)out, size);
    return used > 0 && (size_t)used < size ? (uint64_t)used : 0;
#endif
}

int32_t desma_pid(void) { return getpid(); }

// Start a separate server with private, redacted logs and no inherited terminal streams.
int32_t desma_spawn_server(const char *exe, const char *log) {
    int fd = open(log, O_WRONLY | O_NOFOLLOW | O_NONBLOCK | O_CREAT | O_APPEND | O_CLOEXEC, 0600);
    if (fd < 0) return -1;
    struct stat info;
    if (fstat(fd, &info) || !S_ISREG(info.st_mode) || info.st_uid != geteuid() || (info.st_mode & 077)) {
        close(fd);
        return -1;
    }
    posix_spawn_file_actions_t actions;
    posix_spawnattr_t attributes;
    if (posix_spawn_file_actions_init(&actions)) { close(fd); return -1; }
    if (posix_spawnattr_init(&attributes)) {
        posix_spawn_file_actions_destroy(&actions);
        close(fd);
        return -1;
    }
    int error = posix_spawnattr_setflags(&attributes, POSIX_SPAWN_SETSID);
    if (!error) error = posix_spawn_file_actions_addopen(&actions, STDIN_FILENO, "/dev/null", O_RDONLY, 0);
    if (!error) error = posix_spawn_file_actions_adddup2(&actions, fd, STDOUT_FILENO);
    if (!error) error = posix_spawn_file_actions_adddup2(&actions, fd, STDERR_FILENO);
    char *args[] = {(char *)exe, "serve", NULL};
    pid_t child;
    if (!error) error = posix_spawn(&child, exe, &actions, &attributes, args, environ);
    posix_spawnattr_destroy(&attributes);
    posix_spawn_file_actions_destroy(&actions);
    close(fd);
    if (error) return -1;
    // Only reap the servers this process started, since MCP also owns tool workers.
    for (size_t i = 0; i < sizeof(server_children) / sizeof(server_children[0]); ++i) {
        if (server_children[i] == 0) { server_children[i] = child; break; }
    }
    return child;
}

// The renderer and finder each have their own process group.
void desma_term(uint32_t pid) { if (pid > 1) kill(-(pid_t)pid, SIGTERM); }

// "desma mcp" lives on after a server it started has quit. Take that server's exit, so that it does not stay in the process list.
void desma_reap(void) {
    for (size_t i = 0; i < sizeof(server_children) / sizeof(server_children[0]); ++i) {
        if (server_children[i] > 0 && waitpid(server_children[i], NULL, WNOHANG) != 0) server_children[i] = 0;
    }
}

#ifdef __APPLE__
// Read the same bundle metadata for the editor check and the client list, including binary plists.
static CFDictionaryRef bundle_info(const char *path) {
    CFURLRef url = CFURLCreateFromFileSystemRepresentation(NULL, (const UInt8 *)path, strlen(path), true);
    if (!url) return NULL;
    CFDictionaryRef info = CFBundleCopyInfoDictionaryInDirectory(url);
    CFRelease(url);
    return info;
}

// Stop at the first bundle component so that an embedded helper points at its enclosing app.
static bool outer_bundle(char *path) {
    if (path[0] != '/') return false;
    for (char *part = path + 1; *part;) {
        char *end = strchr(part, '/');
        if (!end) end = part + strlen(part);
        if (end - part >= 4 && memcmp(end - 4, ".app", 4) == 0) {
            *end = '\0';
            return true;
        }
        if (!*end) break;
        part = end + 1;
    }
    return false;
}
#endif

bool desma_is_editor(const char *path) {
#ifdef __APPLE__
    CFDictionaryRef info = bundle_info(path);
    if (!info) return false;
    CFTypeRef identifier = CFDictionaryGetValue(info, kCFBundleIdentifierKey);
    bool matches = identifier && CFEqual(identifier, CFSTR("dev.shomo.desma"));
    CFRelease(info);
    return matches;
#else
    (void)path;
    return false;
#endif
}

// Use the UTF-8 byte count so the bridge can copy identifiers without handing CF objects to Blood.
uint64_t desma_bundle_id(const char *path, uint8_t *out, size_t size) {
#ifdef __APPLE__
    CFDictionaryRef info = bundle_info(path);
    if (!info) return 0;
    CFTypeRef value = CFDictionaryGetValue(info, kCFBundleIdentifierKey);
    CFIndex used = 0;
    if (value && CFGetTypeID(value) == CFStringGetTypeID()) {
        CFIndex length = CFStringGetLength(value);
        if (CFStringGetBytes(value, CFRangeMake(0, length), kCFStringEncodingUTF8, 0, false,
                             out, (CFIndex)size, &used) != length) used = 0;
    }
    CFRelease(info);
    return (uint64_t)used;
#else
    (void)path;
    (void)out;
    (void)size;
    return 0;
#endif
}

// An explicit empty override also bypasses discovery. This lets a caller say that it has no app.
uint64_t desma_agent_app(uint8_t *out, size_t size) {
    const char *given = getenv("DESMA_AGENT_APP");
    if (given) {
        size_t used = strlen(given);
        if (used > size) return 0;
        memcpy(out, given, used);
        return used;
    }
#ifdef __APPLE__
    char own[PATH_MAX] = "";
    uint64_t own_len = desma_executable((uint8_t *)own, sizeof(own) - 1);
    own[own_len] = '\0';
    if (!outer_bundle(own)) own[0] = '\0';

    pid_t seen[64];
    pid_t pid = getppid();
    size_t used = 0;
    for (size_t i = 0; i < sizeof(seen) / sizeof(seen[0]) && pid > 1; ++i) {
        for (size_t j = 0; j < i; ++j) {
            if (seen[j] == pid) return used;
        }
        seen[i] = pid;
        // KERN_PROC_PID exposes the parent even when proc_pidpath cannot read a root process like login.
        int mib[] = {CTL_KERN, KERN_PROC, KERN_PROC_PID, pid};
        struct kinfo_proc info;
        size_t length = sizeof(info);
        if (sysctl(mib, 4, &info, &length, NULL, 0) != 0 || length != sizeof(info)) break;
        char path[PROC_PIDPATHINFO_MAXSIZE];
        if (proc_pidpath(pid, path, sizeof(path)) > 0 && outer_bundle(path)
            && strcmp(path, own) != 0 && !desma_is_editor(path)) {
            // Replace an inner candidate whenever a parent belongs to an app farther up the chain.
            used = strlen(path);
            if (used <= size) memcpy(out, path, used);
            else used = 0;
        }
        pid = info.kp_eproc.e_ppid;
    }
    return used;
#else
    return 0;
#endif
}

// MCP owns the worker descriptors here so it can block on its input and all running tools in one call.
enum { MCP_WORKERS = 64 };
static struct {
    pid_t pid;
    int input;
    int output;
} mcp_workers[MCP_WORKERS];

static int mcp_pipe(int pair[2], int parent_end) {
    if (pipe(pair) != 0) return -1;
    if (fcntl(pair[0], F_SETFD, FD_CLOEXEC) >= 0 && fcntl(pair[1], F_SETFD, FD_CLOEXEC) >= 0
        && fcntl(pair[parent_end], F_SETFL, O_NONBLOCK) >= 0) return 0;
    close(pair[0]);
    close(pair[1]);
    return -1;
}

int32_t desma_mcp_spawn(const char *exe) {
    int slot = 0;
    while (slot < MCP_WORKERS && mcp_workers[slot].pid) ++slot;
    if (slot == MCP_WORKERS) return -1;
    // A cancelled worker can close its reading end while the parent is still sending arguments.
    signal(SIGPIPE, SIG_IGN);
    int input[2], output[2];
    if (mcp_pipe(input, 1) != 0) return -1;
    if (mcp_pipe(output, 0) != 0) { close(input[0]); close(input[1]); return -1; }

    posix_spawn_file_actions_t actions;
    posix_spawnattr_t attributes;
    int actions_ok = posix_spawn_file_actions_init(&actions) == 0;
    int attributes_ok = posix_spawnattr_init(&attributes) == 0;
    int error = !actions_ok || !attributes_ok;
    if (!error) error = posix_spawn_file_actions_adddup2(&actions, input[0], STDIN_FILENO);
    if (!error) error = posix_spawn_file_actions_adddup2(&actions, output[1], STDOUT_FILENO);
    if (!error) error = posix_spawn_file_actions_addopen(&actions, STDERR_FILENO, "/dev/null", O_WRONLY, 0);
    if (!error) error = posix_spawnattr_setpgroup(&attributes, 0);
    if (!error) error = posix_spawnattr_setflags(&attributes, POSIX_SPAWN_SETPGROUP);
    char *args[] = {(char *)exe, "mcp-call", NULL};
    pid_t child;
    if (!error) error = posix_spawn(&child, exe, &actions, &attributes, args, environ);
    if (actions_ok) posix_spawn_file_actions_destroy(&actions);
    if (attributes_ok) posix_spawnattr_destroy(&attributes);
    close(input[0]);
    close(output[1]);
    if (error) { close(input[1]); close(output[0]); return -1; }

    mcp_workers[slot].pid = child;
    mcp_workers[slot].input = input[1];
    mcp_workers[slot].output = output[0];
    return slot;
}

void desma_mcp_close_input(int32_t slot) {
    if (mcp_workers[slot].input >= 0) close(mcp_workers[slot].input);
    mcp_workers[slot].input = -1;
}

int64_t desma_mcp_write(int32_t slot, const uint8_t *data, size_t size) {
    ssize_t count = write(mcp_workers[slot].input, data, size);
    if (count < 0 && (errno == EAGAIN || errno == EINTR)) return 0;
    return count;
}

int64_t desma_mcp_read(int32_t slot, uint8_t *data, size_t size) {
    return read(mcp_workers[slot].output, data, size);
}

void desma_mcp_end(int32_t slot) {
    pid_t pid = mcp_workers[slot].pid;
    if (!pid) return;
    desma_mcp_close_input(slot);
    close(mcp_workers[slot].output);
    kill(-pid, SIGKILL);
    while (waitpid(pid, NULL, 0) < 0 && errno == EINTR) {}
    mcp_workers[slot].pid = 0;
}

int32_t desma_mcp_poll(bool input_open, int32_t timeout) {
    fd_set readable, writable;
    FD_ZERO(&readable);
    FD_ZERO(&writable);
    // On macOS, poll and kqueue never report the end of a named pipe, and a client may use one for the input. select does.
    // This process holds a few descriptors for each worker, which stays far below the 1024 that select can take.
    int last = -1;
    if (input_open) {
        FD_SET(STDIN_FILENO, &readable);
        last = STDIN_FILENO;
    }
    for (int slot = 0; slot < MCP_WORKERS; ++slot) {
        if (!mcp_workers[slot].pid) continue;
        const int output = mcp_workers[slot].output, input = mcp_workers[slot].input;
        if (output >= 0 && output < FD_SETSIZE) {
            FD_SET(output, &readable);
            if (output > last) last = output;
        }
        if (input >= 0 && input < FD_SETSIZE) {
            FD_SET(input, &writable);
            if (input > last) last = input;
        }
    }
    struct timeval limit = {.tv_sec = timeout / 1000, .tv_usec = (timeout % 1000) * 1000};
    return select(last + 1, &readable, &writable, NULL, timeout < 0 ? NULL : &limit) > 0 && input_open && FD_ISSET(STDIN_FILENO, &readable);
}
