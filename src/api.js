// Bridge exposed by electron/preload.cjs. Every call site uses optional chaining
// so a missing function degrades gracefully.
export const api = window.clipdock;
