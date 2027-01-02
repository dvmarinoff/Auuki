import { xf, equals, isFunction } from '../functions.js';
import { Driver } from './driver.js';
import { Devices } from './devices.js';

function noop() {}

// One door for a ride. The screen calls these methods and hears the
// results through callbacks. The channel setup stays in this folder.
function createAnt(args = {}) {
    const onStick = args.onStick || noop;
    const onSearch = args.onSearch || noop;
    const onDevice = args.onDevice || noop;
    const onMeasurement = args.onMeasurement || noop;
    const onControl = args.onControl || noop;

    const driver = Driver({ createTransport: args.createTransport });
    const devices = Devices({
        onControl: function (result) { onControl('trainer', result); },
        onMeasurement: onMeasurement,
    });
    const listeners = [];

    function listen(type, handler) {
        listeners.push([type, xf.sub(type, handler)]);
    }

    listen('ant:driver:connecting', function () { onStick('connecting'); });
    listen('ant:driver:ready', function () { onStick('ready'); });
    listen('ant:driver:disconnected', function () { onStick('closed'); });

    listen('ant:search:start', function () { onSearch({ type: 'started' }); });
    listen('ant:search:found', function (channelId) {
        onSearch({ type: 'found', channelId: channelId });
    });
    listen('ant:search:stopped', function () { onSearch({ type: 'stopped' }); });

    listen('ant:controllable:connecting', function () { onDevice('trainer', 'connecting'); });
    listen('ant:controllable:connected', function () { onDevice('trainer', 'connected'); });
    listen('ant:controllable:disconnected', function () { onDevice('trainer', 'disconnected'); });
    listen('ant:controllable:lost', function () { onDevice('trainer', 'lost'); });
    listen('ant:hrm:connecting', function () { onDevice('heartRate', 'connecting'); });
    listen('ant:hrm:connected', function () { onDevice('heartRate', 'connected'); });
    listen('ant:hrm:disconnected', function () { onDevice('heartRate', 'disconnected'); });
    listen('ant:hrm:lost', function () { onDevice('heartRate', 'lost'); });
    listen('ant:powerMeter:connecting', function () { onDevice('powerMeter', 'connecting'); });
    listen('ant:powerMeter:connected', function () { onDevice('powerMeter', 'connected'); });
    listen('ant:powerMeter:disconnected', function () { onDevice('powerMeter', 'disconnected'); });
    listen('ant:powerMeter:lost', function () { onDevice('powerMeter', 'lost'); });

    driver.init();

    function deviceFor(role) {
        if(equals(role, 'scan')) return devices.scan();
        if(equals(role, 'trainer')) return devices.trainer();
        if(equals(role, 'heartRate')) return devices.heartRate();
        if(equals(role, 'powerMeter')) return devices.powerMeter();
    }

    function search(role) {
        const device = deviceFor(role);
        if(!device) return;
        return device.connect();
    }

    function disconnect(role) {
        const device = deviceFor(role);
        if(!device) return;
        return device.disconnect();
    }

    function setTarget(role, target) {
        const device = deviceFor(role);
        if(!device || !isFunction(device.setTarget)) return;
        return device.setTarget(target);
    }

    function stop() {
        for(let i = 0; i < listeners.length; i++) {
            xf.unsub(listeners[i][0], listeners[i][1]);
        }
        devices();
        driver.stop();
    }

    function isAvailable() {
        // Windows can show the picker and still fail until the stick is on WinUSB.
        // That is a driver install. Availability stays true when USB or serial exists.
        return !!(navigator.usb || navigator.serial);
    }

    return {
        isAvailable: isAvailable,
        open: function () { return driver.open(); },
        openKnown: function () { return driver.openKnown(); },
        forget: function () { return driver.forget(); },
        close: function () { return driver.close(); },
        isOpen: function () { return driver.isOpen(); },
        isConnected: function (role) {
            const device = deviceFor(role);
            if(!device) return false;
            return device.isConnected();
        },
        search: search,
        cancel: function () {
            const scan = deviceFor('scan');
            const trainer = deviceFor('trainer');
            const heart = deviceFor('heartRate');
            const meter = deviceFor('powerMeter');
            if(scan) scan.cancel();
            if(trainer) trainer.cancel();
            if(heart) heart.cancel();
            if(meter) meter.cancel();
        },
        pair: function (role, channelId, quiet) {
            const device = deviceFor(role);
            if(!device) return;
            device.pair(channelId, quiet);
        },
        disconnect: disconnect,
        setTarget: setTarget,
        stop: stop,
    };
}

export { createAnt };
