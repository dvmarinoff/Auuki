// Jest's pretend browser window does not include Node's text encoder.
// The jsdom package asks for it the moment a test imports it.
const { TextDecoder, TextEncoder } = require('node:util');

if (typeof globalThis.TextEncoder === 'undefined') {
    globalThis.TextEncoder = TextEncoder;
}

if (typeof globalThis.TextDecoder === 'undefined') {
    globalThis.TextDecoder = TextDecoder;
}

// Jest's pretend browser window also leaves out structuredClone.
// fake-indexeddb asks for it when a test reads or writes a record.
function cloneValue(value) {
    if (Array.isArray(value)) return value.map(cloneValue);
    if (value && typeof value === 'object' && value.constructor === Object) {
        const copy = {};
        for (const key of Object.keys(value)) {
            copy[key] = cloneValue(value[key]);
        }
        return copy;
    }
    return value;
}

if (typeof globalThis.structuredClone === 'undefined') {
    globalThis.structuredClone = cloneValue;
}
