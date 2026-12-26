import { exists, xor } from '../functions.js';
import { values } from './constants.js';

// ANT serial frame: [sync, length, id, content..., checksum].
// `length` counts the bytes after itself and does not include the checksum,
// so a complete frame is `length + 4` bytes.
const frameOverhead = 4;

function Framer() {
    const sync = values.sync;
    let pending = [];

    function push(chunk) {
        append(chunk);
        return take();
    }

    function append(chunk) {
        if(!exists(chunk)) return;

        for(let i = 0; i < chunk.length; i++) {
            pending.push(chunk[i]);
        }
    }

    function take() {
        const messages = [];

        while(pending.length > 0) {
            const syncAt = pending.indexOf(sync);

            if(syncAt < 0) {
                pending = [];
                break;
            }
            if(syncAt > 0) {
                pending = pending.slice(syncAt);
            }
            if(pending.length < 2) break;

            const total = pending[1] + frameOverhead;
            if(pending.length < total) break;

            const frame = pending.slice(0, total);
            if(checksumMatches(frame)) {
                messages.push(Uint8Array.from(frame));
                pending = pending.slice(total);
            } else {
                pending = pending.slice(1);
            }
        }

        return messages;
    }

    function checksumMatches(frame) {
        const bytes = Uint8Array.from(frame);
        const view = new DataView(bytes.buffer);
        return xor(view, 0, -1) === bytes[bytes.length - 1];
    }

    return Object.freeze({
        push,
    });
}

export { Framer };
