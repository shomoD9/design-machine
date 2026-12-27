/*
 * C policy interface. host.m uses it for navigation and Finder; main_tests.blood
 * calls its C ABI without creating a window.
 */
#ifndef DESMA_POLICY_H
#define DESMA_POLICY_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

enum DesmaNavigation { DesmaBlock, DesmaLoad, DesmaExternal };

// The URL parser supplies the normalized components and a default port for HTTP.
bool desma_same_origin(int32_t server_port, const char *scheme, const char *host, int32_t port);
int32_t desma_navigation(int32_t server_port, const char *scheme, size_t scheme_length,
                      const char *host, size_t host_length, int32_t port);

// The page for an address such as desma://edit?design=ID, which "desma open" sends. Writes "/edit?design=ID" or
// "/brand?id=ID" and returns its length, or 0 when the address is anything else.
size_t desma_page(const char *address, size_t length, char *page, size_t capacity);

// Finder receives the exact canonical directory checked here when resolved is non-null.
bool desma_reveal_directory(const char *root, size_t root_length, const char *path, size_t path_length,
                         char *resolved);
bool desma_may_reveal(const char *root, size_t root_length, const char *path, size_t path_length);

#endif
