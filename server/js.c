/* Adapts JavaScriptCore to server/bridge.blood. The reactor owns this context on one thread. */
#include <JavaScriptCore/JavaScript.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

static JSGlobalContextRef context;
static char *answer;
static size_t answer_length;

// Blood passes length-delimited UTF-8. JavaScriptCore's constructor takes a C string.
static JSStringRef string(const uint8_t *bytes, size_t length) {
    if (length && memchr(bytes, 0, length)) return NULL;
    char *text = malloc(length + 1);
    if (!text) return NULL;
    if (length) memcpy(text, bytes, length);
    text[length] = 0;
    JSStringRef result = JSStringCreateWithUTF8CString(text);
    free(text);
    return result;
}

// Copy either the string returned by a host function or the JavaScript exception and line.
static int64_t finish(JSValueRef value, JSValueRef error) {
    free(answer);
    answer = NULL;
    answer_length = 0;
    JSStringRef text = JSValueToStringCopy(context, error ? error : value, NULL);
    if (!text) return -1;
    size_t capacity = JSStringGetMaximumUTF8CStringSize(text) + 64;
    answer = malloc(capacity);
    if (answer) {
        size_t length = JSStringGetUTF8CString(text, answer, capacity);
        if (length) answer_length = length - 1;
        if (error && JSValueIsObject(context, error)) {
            JSStringRef key = JSStringCreateWithUTF8CString("line");
            JSValueRef line = JSObjectGetProperty(context, (JSObjectRef)error, key, NULL);
            JSStringRelease(key);
            double number = line ? JSValueToNumber(context, line, NULL) : 0;
            if (number > 0 && number < 10000000) {
                answer_length += (size_t)snprintf(answer + answer_length, 64, " (line %d)", (int)number);
            }
        }
    }
    JSStringRelease(text);
    return error ? -1 : (int64_t)answer_length;
}

// Load once per process. Tests close the context before loading another fixture.
int32_t desma_js_open(const uint8_t *source, size_t length) {
    if (context) return -1;
    context = JSGlobalContextCreate(NULL);
    JSStringRef script = string(source, length);
    if (!script) return -1;
    JSStringRef name = JSStringCreateWithUTF8CString("host.js");
    JSValueRef error = NULL;
    JSValueRef result = JSEvaluateScript(context, script, NULL, name, 1, &error);
    JSStringRelease(name);
    JSStringRelease(script);
    if (!error && result) return 0;
    if (error) finish(result, error);
    return -1;
}

// Call only named methods selected by Blood. Every argument and successful return is a string.
int64_t desma_js_call(const uint8_t *method, size_t method_length, uint64_t argc,
                    const uint8_t *first, size_t first_length,
                    const uint8_t *second, size_t second_length,
                    const uint8_t *third, size_t third_length) {
    if (!context || argc > 3) return -1;
    const uint8_t *bytes[] = {first, second, third};
    const size_t sizes[] = {first_length, second_length, third_length};
    JSValueRef args[3];
    for (size_t i = 0; i < argc; ++i) {
        JSStringRef text = string(bytes[i], sizes[i]);
        if (!text) return -1;
        args[i] = JSValueMakeString(context, text);
        JSStringRelease(text);
    }
    JSValueRef error = NULL;
    JSStringRef root = JSStringCreateWithUTF8CString("host");
    JSValueRef host = JSObjectGetProperty(context, JSContextGetGlobalObject(context), root, &error);
    JSStringRelease(root);
    if (error) return finish(NULL, error);
    if (!host || !JSValueIsObject(context, host)) return -1;
    JSStringRef key = string(method, method_length);
    if (!key) return -1;
    JSValueRef fun = JSObjectGetProperty(context, (JSObjectRef)host, key, &error);
    JSStringRelease(key);
    if (error) return finish(NULL, error);
    if (!fun || !JSValueIsObject(context, fun) || !JSObjectIsFunction(context, (JSObjectRef)fun)) return -1;
    JSValueRef result = JSObjectCallAsFunction(context, (JSObjectRef)fun, (JSObjectRef)host, argc, args, &error);
    return finish(result, error);
}

// Each result lives until the next call. Taking it releases the adapter's copy.
uint64_t desma_js_size(void) { return answer_length; }
void desma_js_take(uint8_t *out, size_t size) {
    if (size && size == answer_length) memcpy(out, answer, size);
    free(answer);
    answer = NULL;
    answer_length = 0;
}

void desma_js_close(void) {
    if (context) JSGlobalContextRelease(context);
    context = NULL;
    desma_js_take(NULL, 0);
}
