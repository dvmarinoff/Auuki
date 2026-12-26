import { equals, exists, existance } from '../functions.js';
import { ids, events } from './constants.js';

//                             id  ch to  res
// channel response   [164, 3, 64, 0, 81, 0, 182]
//                             id  ch    res
// channel event      [164, 3, 64, 0, 1, 0, x]
//                             id  ch res
// requested response [164, 3, 82, 0, 2, 246]

// Case 1: write Config msg, and wait for channel response
//         send:     [164, 5, 81, 0, 0, 0, 0, 0, 240]
//         response: [164, 3, 64, 0, 81, 0, 182]
//
// Case 2: write Acknowledged Data with control data page, wait for channel event
//         TRANSFER_TX_COMPLETED, success
//         TX_TRANSFER_FAILED, fail and retry until success
//
//         send:       [164, 9, 79, 0,  49, 255,255,255,255,255, 75,0,  103]
//         response 1: [164, 3, 64, 0, 1, 5, x] 'event_transfer_tx_completed'
//         response 2: [164, 3, 64, 0, 1, 6, x] 'event_transfer_tx_failed'
//
// channel response decoded { id, channelNumber, initMsgId, responseCode, valid, }
// channel event decoded    { id, channelNumber, eventCode, valid, }

function Q(args = {}) {
    // A configuration reply is a few milliseconds. An acknowledged page can
    // take a few channel periods before the transfer event arrives.
    const timeout = existance(args.timeout, 2000);
    const waiters = new Map();
    const idle = new Map();

    function slot(address, id) {
        return `${address}:${id}`;
    }

    function push(dataview) {
        const id = dataview.getUint8(2, true);
        const address = dataview.getUint8(3, true);
        const key = slot(address, id);

        return new Promise(function (resolve, reject) {
            const waiter = { resolve, reject };
            const list = waiters.get(key) || [];
            list.push(waiter);
            waiters.set(key, list);
            waiter.timer = setTimeout(function () {
                fail(key, waiter, new Error('ANT reply timed out'));
            }, timeout);
        });
    }

    function take(key, waiter) {
        const list = waiters.get(key);
        if(!exists(list)) return false;

        const index = list.indexOf(waiter);
        if(index < 0) return false;

        list.splice(index, 1);
        if(equals(list.length, 0)) {
            waiters.delete(key);
            // Close retries once the acknowledged page that blocked it
            // has succeeded, failed, or timed out.
            const watchers = idle.get(key);
            if(watchers) {
                idle.delete(key);
                for(let i = 0; i < watchers.length; i++) watchers[i]();
            }
        }
        clearTimeout(waiter.timer);
        return true;
    }

    function succeed(key, waiter, value) {
        if(!take(key, waiter)) return;
        waiter.resolve(value);
    }

    function fail(key, waiter, error) {
        if(!take(key, waiter)) return;
        waiter.reject(error);
    }

    function settleOldest(key, settle) {
        const list = waiters.get(key);
        if(!exists(list) || equals(list.length, 0)) return;
        settle(key, list[0]);
    }

    function pull(decoded) {
        if(equals(decoded.initMsgId, ids.acknowledgedData)) {
            if(!equals(decoded.responseCode, events.response_no_error)) {
                settleOldest(slot(decoded.channelNumber, ids.acknowledgedData), function (key, waiter) {
                    fail(key, waiter, decoded);
                });
            }
            return;
        }

        // Code 0 means the stick accepted the close. The channel stays open
        // until the channel-closed event.
        // Transfer-in-progress means the close did not happen and no
        // channel-closed event is coming. Any other code means the channel
        // is not open, so the wait ends here.
        if(equals(decoded.initMsgId, ids.closeChannel)) {
            if(equals(decoded.responseCode, events.response_no_error)) return;
            settleOldest(slot(decoded.channelNumber, ids.closeChannel), function (key, waiter) {
                if(equals(decoded.responseCode, events.transfer_in_progress)) {
                    fail(key, waiter, decoded);
                } else {
                    succeed(key, waiter, decoded);
                }
            });
            return;
        }

        // Code 0 is the only response that means the command worked.
        // A refusal used to resolve the waiter, so setup continued and the
        // chip could turn green on a channel the stick had rejected.
        settleOldest(slot(decoded.channelNumber, decoded.initMsgId), function (key, waiter) {
            if(equals(decoded.responseCode, events.response_no_error)) {
                succeed(key, waiter, decoded);
            } else {
                fail(key, waiter, decoded);
            }
        });
    }

    function whenSettled(address, id) {
        const key = slot(address, id);
        const list = waiters.get(key);
        if(!exists(list) || equals(list.length, 0)) return Promise.resolve();
        return new Promise(function(resolve) {
            const watchers = idle.get(key) || [];
            watchers.push(resolve);
            idle.set(key, watchers);
        });
    }

    function pullEvent(decoded) {
        if(equals(decoded.eventCode, events.event_channel_closed)) {
            settleOldest(slot(decoded.channelNumber, ids.closeChannel), function (key, waiter) {
                succeed(key, waiter, decoded);
            });
            return;
        }

        const completed = equals(decoded.eventCode, events.event_transfer_tx_completed);
        const failed = equals(decoded.eventCode, events.event_transfer_tx_failed);
        if(!completed && !failed) return;

        settleOldest(slot(decoded.channelNumber, ids.acknowledgedData), function (key, waiter) {
            if(completed) succeed(key, waiter, decoded);
            else fail(key, waiter, decoded);
        });
    }

    return Object.freeze({
        push,
        pull,
        pullEvent,
        whenSettled,
    });
}

export { Q };

