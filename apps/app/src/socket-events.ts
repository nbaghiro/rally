import "partysocket/event-target-polyfill";

/**
 * React Native has `EventTarget` and `Event` but no `MessageEvent`, which partysocket creates
 * for each message it passes on. This defines the part of it partysocket uses, before partysocket
 * loads. Browsers keep their own.
 */
if (typeof globalThis.MessageEvent === "undefined") {
    class MessageEventShim<T = unknown> extends Event {
        readonly data: T;
        constructor(type: string, init: { data?: T } = {}) {
            super(type);
            this.data = init.data as T;
        }
    }
    Object.defineProperty(globalThis, "MessageEvent", {
        value: MessageEventShim,
        configurable: true,
        writable: true,
    });
}
