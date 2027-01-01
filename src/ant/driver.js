import { xf, equals, existance, isDataView, isArray, dataviewToArray, delay, isFunction } from '../functions.js';
import { SerialDriver, SerialPolyfillDriver } from './web-serial.js';
import { ids } from './constants.js';
import { message } from './message.js';

function Driver(args = {}) {
    const startupTimeout = 2000;
    const startupSettle = 500;
    // A busy stick often drops the first reset. Each try waits out its own
    // silence before another reset is sent, so a late reply is not paired
    // with a second reboot that is already on the wire.
    const startupTries = 3;

    let _driver;
    let startupWaiter = null;
    let startupAttempt = 0;
    let startupCount = 0;
    let onTxListener;
    // Set while the browser picker is open. isOpen() is still false then,
    // so a second click would start another picker on the same driver.
    let opening = null;
    let closing = null;

    function getOS() {
        if(!equals(navigator.appVersion.indexOf('Win'), -1)) return 'windows';
        if(!equals(navigator.appVersion.indexOf('Mac'), -1)) return 'macos';
        if(!equals(navigator.appVersion.indexOf('Android'), -1)) return 'android';
        if(!equals(navigator.appVersion.indexOf('Linux'), -1)) return 'linux';
        return 'unknown';
    }

    function init() {
        if(isFunction(args.createTransport)) {
            _driver = args.createTransport(onRx);
        } else {
            const os = getOS();
            console.log(os);

            const transportArgs = {onData: onRx, onClosed: onPortLost};
            if(equals(os, 'windows')) {
                // not supported
                _driver = SerialPolyfillDriver(transportArgs);
            }
            if(equals(os, 'macos')) {
                _driver = SerialPolyfillDriver(transportArgs);
            }
            if(equals(os, 'linux')) {
                _driver = SerialDriver(transportArgs);
            }
            if(equals(os, 'android')) {
                _driver = SerialPolyfillDriver(transportArgs);
            }
        }

        start();
    }

    function start() {
        onTxListener = xf.sub('ant:driver:tx', onTx);
    }

    function stop() {
        if(onTxListener) {
            xf.unsub('ant:driver:tx', onTxListener);
            onTxListener = undefined;
        }
    }

    function clearStartupWaiter() {
        if(!startupWaiter) return;
        clearTimeout(startupWaiter.timer);
        const waiter = startupWaiter;
        startupWaiter = null;
        return waiter;
    }

    function armStartup() {
        const previous = clearStartupWaiter();
        if(previous) previous.reject(new Error('ANT startup superseded'));

        return new Promise(function (resolve, reject) {
            const waiter = { resolve, reject };
            startupWaiter = waiter;
            waiter.timer = setTimeout(function () {
                if(startupWaiter !== waiter) return;
                startupWaiter = null;
                reject(new Error('ANT startup timed out'));
            }, startupTimeout);
        });
    }

    function onPortLost() {
        // The read loop closed the port by itself. The stick was unplugged,
        // or the stream ended. The switch still shows on until this runs.
        xf.dispatch('ant:driver:error');
        close();
    }

    async function open() {
        // The browser picker is still up, and isOpen() is still false.
        // A second click shares this attempt. Once the port is open, a
        // later open() is a new startup and must replace the one waiting.
        // Share the attempt that already swallows a dismissed picker.
        // The transport promise rejects; handing that out leaves the
        // second click with an error nobody is waiting on.
        if(opening && !_driver.isOpen()) return opening;
        return beginOpen(function () { return _driver.open(onOpen); });
    }

    // Opens a stick the browser already permitted. No chooser.
    async function openKnown() {
        if(opening || isOpen()) return;
        if(!_driver || !isFunction(_driver.granted) || !isFunction(_driver.openGranted)) return;
        let known = [];
        try {
            known = await _driver.granted();
        } catch(error) {
            console.error(error);
            xf.dispatch('ant:driver:error');
            return;
        }
        if(!known.length || opening || isOpen()) return;
        return beginOpen(function () { return _driver.openGranted(onOpen); });
    }

    async function beginOpen(start) {
        const pending = runOpen(start);
        opening = pending;
        try {
            await pending;
        } finally {
            if(opening === pending) opening = null;
        }
    }

    async function runOpen(start) {
        xf.dispatch(`ant:driver:connecting`);
        try {
            await start();
        } catch(error) {
            await failOpen(error);
        }
    }

    // Chrome names a closed USB chooser NotFoundError. That is not a broken stick.
    function isUserCancel(error) {
        const name = error && error.name;
        return equals(name, 'NotFoundError') || equals(name, 'AbortError');
    }

    async function failOpen(error) {
        console.error(error);
        if(isUserCancel(error)) {
            xf.dispatch('ant:driver:cancelled');
            return;
        }
        xf.dispatch('ant:driver:error');
        if(_driver.isOpen()) {
            await close();
        } else {
            xf.dispatch('ant:driver:disconnected');
        }
    }

    function cancelStartup() {
        // onOpen keeps going through the 500ms settle unless this attempt
        // number changes. Without that, turning the stick off in that
        // window still announces ready and the switch turns itself back on.
        startupAttempt += 1;
        const waiter = clearStartupWaiter();
        if(waiter) waiter.reject(new Error('ANT startup cancelled'));
    }

    async function close() {
        if(closing) return closing;
        cancelStartup();
        closing = finishClose();
        try {
            await closing;
        } finally {
            closing = null;
        }
    }

    async function finishClose() {
        try {
            await _driver.close();
        } finally {
            // The ANT+ switch listens for `disconnected`, same as the device chips.
            // Announce it even when the port throws, so the switch can leave `on`.
            xf.dispatch('ant:driver:disconnected');
        }
    }

    function isStartupTimeout(error) {
        return equals(error && error.message, 'ANT startup timed out');
    }

    async function waitQuiet(mine) {
        // Another startup here means the stick rebooted again. The quiet
        // time starts over, and ready waits until one full settle is silent.
        for(let extra = 0; extra < startupTries; extra++) {
            const mark = startupCount;
            await delay(startupSettle);
            if(!equals(mine, startupAttempt)) return false;
            if(equals(mark, startupCount)) return true;
        }
        return false;
    }

    async function onOpen() {
        const mine = ++startupAttempt;

        try {
            let heard = false;
            for(let attempt = 0; attempt < startupTries; attempt++) {
                if(!equals(mine, startupAttempt)) return;
                await _driver.write(message.resetSystem.encode());
                if(!equals(mine, startupAttempt)) return;
                try {
                    await armStartup();
                    heard = true;
                    break;
                } catch(error) {
                    if(!equals(mine, startupAttempt)) return;
                    if(!isStartupTimeout(error) || equals(attempt, startupTries - 1)) throw error;
                    console.log(`:ant :startup :retry ${attempt + 2}`);
                }
            }
            if(!heard) throw new Error('ANT startup timed out');
            // The stick is not ready for another command until 500ms after startup.
            const quiet = await waitQuiet(mine);
            if(!equals(mine, startupAttempt)) return;
            if(!quiet) throw new Error('ANT startup timed out');
            xf.dispatch('ant:driver:ready');
            xf.dispatch(`ant:driver:connected`);
        } catch(error) {
            if(!equals(mine, startupAttempt)) return;
            console.error(error);
            xf.dispatch('ant:driver:error');
            await close();
        }
    }

    async function forget() {
        const target = _driver && isFunction(_driver.currentPort) ? _driver.currentPort() : undefined;
        await close();
        if(target && isFunction(target.forget)) {
            try {
                await target.forget();
            } catch(error) {
                console.error(error);
            }
        }
    }

    function onRx(data) {
        if(equals(data[2], ids.startUp)) {
            startupCount += 1;
            if(startupWaiter) {
                const waiter = startupWaiter;
                clearTimeout(waiter.timer);
                startupWaiter = null;
                waiter.resolve(data);
            }
        }
        channelDispatch(getChannel(data), data);
    }
    // Byte 3 of these replies is a network number or a filler, not a channel.
    const globalCommands = [
        ids.setNetworkKey,
        ids.enableExtRx,
        ids.libConfig,
        ids.openRxScanMode,
        ids.sleepMessage,
    ];

    function isGlobal(data) {
        if(!equals(getId(data), ids.channelResponse)) return false;
        const initMsgId = data[4];
        for(let i = 0; i < globalCommands.length; i++) {
            if(equals(initMsgId, globalCommands[i])) return true;
        }
        return false;
    }
    function getId(data) { return data[2]; }
    function getChannel(data) { return data[3]; }
    function dispatchTo(channel, data) {
        xf.dispatch(`ant:driver:${channel}:rx`,
                    new DataView(new Uint8Array(data).buffer));
    }
    function channelDispatch(channel, data) {
        console.log(`ant: rx: ${data}`);
        if(isGlobal(data)) {
            for(let n = 0; n < 8; n++) {
                dispatchTo(n, data);
            }
            return;
        }
        dispatchTo(channel, data);
    }

    function onTx(dataview) {
        _driver.write(dataview);
    }

    function isOpen() {
        if(!_driver || !isFunction(_driver.isOpen)) return false;
        return _driver.isOpen();
    }

    return Object.freeze({
        init,
        open,
        openKnown,
        forget,
        close,
        stop,
        isOpen,
    });
}

const driver = Driver();

export { driver, Driver };

