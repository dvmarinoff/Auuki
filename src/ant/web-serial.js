//
// Web Serial
//
import { equals, existance, isFunction } from '../functions.js';
import { serialPolyfill } from './web-serial-polyfill.js';
import { Framer } from './framer.js';

const values = {
    dynastreamId:       4047, // 0x0FCF
    ANT_USB_2_Stick_Id: 1008,
    ANT_USB_m_Stick_Id: 1009,
    baudRate:           115200,
};

const filters = {
    dynastream: { filters: [{ usbVendorId: values.dynastreamId }] },
};

function USBDriver() {
    throw new Error('not implemented!');
}

function SerialDriver(args = {}) {
    const defaults = {
        filter:   [{ usbVendorId: values.dynastreamId }],
        baudRate: 115200,
        onData:  defaultOnData,
    };

    async function defaultRequest() {
        // get known device or request a new one
        const port = await navigator.serial.requestPort(filters.dynastream);
        return port;
    }

    const onData   = existance(args.onData, defaults.onData);
    const onClosed = existance(args.onClosed, function() {});
    const request  = existance(args.request, defaultRequest);
    const granted  = existance(args.granted, defaultGranted);

    let device;
    let port;
    let reader;
    let writer;
    let _reading = false;
    let _isOpen  = false;
    // Settled by the read loop after port.close() returns. close() waits
    // on it so a new open cannot start while the port is still closing.
    let closed;
    let closing;
    // Set while close() is tearing the read loop down. If the loop ends
    // without this, the stick went away on its own.
    let expectingClose = false;

    function isOpen() { return _isOpen; }
    function setIsOpen(value) { _isOpen = value; return _isOpen; }

    function isReading() { return _reading; }
    function setReading(value) { _reading = value; return _reading; }


    async function open(cb) {
        port = await request();
        await openPort(cb);
    }

    // A stick the browser already allowed. This does not open the chooser.
    async function openGranted(cb) {
        const known = await granted();
        if(!known.length) return false;
        port = known[0];
        await openPort(cb);
        return true;
    }

    async function openPort(cb) {
        await port.open({baudRate: defaults.baudRate});

        setIsOpen(true);
        setReading(true);

        writer = port.writable.getWriter();

        read();
        await cb();
    }

    function currentPort() {
        return port;
    }

    function armClosed() {
        let resolve;
        const promise = new Promise(function(settle) { resolve = settle; });
        closed = { promise, resolve };
    }

    async function close() {
        if(closing) return closing;
        // Never opened, or the previous close already finished.
        if(!port || (!_isOpen && !closed)) return;

        closing = shutdown();
        try {
            await closing;
        } finally {
            closing = undefined;
        }
    }

    async function shutdown() {
        // The switch treats isOpen() as "a click should close". It stays
        // true until the port is closed, so a second click waits here
        // instead of calling open() on a port that is still closing.
        expectingClose = true;
        setReading(false);

        if(reader) {
            try { await reader.cancel(); } catch(error) {}
        }

        if(closed) {
            await closed.promise;
        } else {
            // read() never started, so it will not close the port.
            // reader.cancel() would throw because there is no reader.
            if(writer) {
                try { writer.releaseLock(); } catch(error) {}
                writer = undefined;
            }
            try {
                await port.close();
            } catch(error) {
                console.error(`:serial :close-error`, error);
            }
        }

        setIsOpen(false);
        reader = undefined;
        writer = undefined;
        closed = undefined;
        expectingClose = false;
    }

    async function read() {
        console.log(':serial :reading');
        armClosed();

        try {
            const framer = Framer();

            if(port.readable && isReading()) {
                reader = port.readable.getReader();

                try {
                    while(isReading()) {
                        const { value, done } = await reader.read();
                        if(done) break;

                        const messages = framer.push(value);
                        for(let i = 0; i < messages.length; i++) {
                            onData(messages[i]);
                        }
                    }
                } catch(error) {
                    console.error(`:serial :reader-error`, error);
                } finally {
                    try { reader.releaseLock(); } catch(error) {}
                }
            }

            if(writer) {
                try { writer.releaseLock(); } catch(error) {}
                writer = undefined;
            }

            try {
                await port.close();
                console.log(':serial :closed');
            } catch(error) {
                console.error(`:serial :close-error`, error);
            }
        } finally {
            if(closed) closed.resolve();
            // close() is waiting on `closed` and will announce the shutdown.
            // A loop that ends on its own has nobody waiting.
            if(!expectingClose) {
                setIsOpen(false);
                reader = undefined;
                writer = undefined;
                closed = undefined;
                onClosed();
            }
        }
    }

    function defaultOnData(data) {
        console.log(data);
    }

    async function write(dataview) {
        return await writer.write(dataview.buffer);
    }

    return {
        isOpen,
        isReading,
        request,
        granted,
        open,
        openGranted,
        close,
        read,
        write,
        currentPort,
    };
}

function isStick(candidate) {
    if(!candidate || !isFunction(candidate.getInfo)) return false;
    const info = candidate.getInfo();
    return equals(info && info.usbVendorId, values.dynastreamId);
}

async function defaultGranted() {
    if(typeof navigator === 'undefined') return [];
    if(!navigator.serial || !isFunction(navigator.serial.getPorts)) return [];
    const ports = await navigator.serial.getPorts();
    const sticks = [];
    for(let i = 0; i < ports.length; i++) {
        if(isStick(ports[i])) sticks.push(ports[i]);
    }
    return sticks;
}

function SerialPolyfillDriver(args = {}) {

    async function request() {
        // The picker filter is written with the Web Serial name usbVendorId.
        // WebUSB drops unknown keys, so that object lists every USB device.
        // requestPort renames it to vendorId and keeps class 255, the
        // vendor-class interface on the ANT stick.
        return serialPolyfill.requestPort(filters.dynastream);
    }

    async function granted() {
        if(typeof navigator === 'undefined' || !navigator.usb || !navigator.usb.getDevices) return [];
        const ports = await serialPolyfill.getPorts();
        const sticks = [];
        for(let i = 0; i < ports.length; i++) {
            if(isStick(ports[i])) sticks.push(ports[i]);
        }
        return sticks;
    }

    return SerialDriver(Object.assign(args, {request, granted}));
}





export { SerialDriver, SerialPolyfillDriver };

