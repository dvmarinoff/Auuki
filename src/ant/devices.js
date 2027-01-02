import { xf, equals, exists, existance, dataviewToArray } from '../functions.js';
import { ids, events, keys } from './constants.js';
import { message } from './message.js';
import { fec } from './fec.js';
import { hr } from './hr.js';
import { pm } from './pm.js';
import { Q } from './q.js';

function profileToDeviceType(profile) {
    if(equals(profile, 'hrm')) return 120;
    if(equals(profile, 'fec')) return 17;
    if(equals(profile, 'pm')) return 11;
    return undefined;
}

// These commands are answered once for the whole stick. The address byte in
// the reply is a network number or a filler, not the channel that sent it.
// The driver copies that one reply onto every channel. One shared queue,
// read only from channel 0, lets the reply finish the oldest command.
// A queue on each device would let the trainer's answer also finish the
// heart-rate search.
const stickWide = [
    ids.setNetworkKey,
    ids.enableExtRx,
    ids.libConfig,
    ids.openRxScanMode,
    ids.sleepMessage,
];
const globalQ = Q();

function isStickWide(id) {
    for(let i = 0; i < stickWide.length; i++) {
        if(equals(id, stickWide[i])) return true;
    }
    return false;
}

xf.sub('ant:driver:0:rx', function (dataview) {
    if(!message.isResponse(dataview)) return;
    const decoded = message.channelResponse.decode(dataview);
    if(!isStickWide(decoded.initMsgId)) return;
    globalQ.pull(decoded);
});

function Device(args = {}) {
    const defaults = {
        profile: 'generic',
        name:    'ant:device',
        onData:  ((x) => x),
    };

    const name          = existance(args.name, defaults.name);

    const onData        = existance(args.onData, defaults.onData);
    const profile       = existance(args.profile, defaults.profile);
    const channelNumber = existance(args.channelNumber, defaults.channelNumber);
    const channelStatus = existance(args.status, 'searching');
    const q             = Q();
    const deviceType    = profileToDeviceType(profile);
    let channelPeriod   = args.channelPeriod;

    let deviceNumber     = 0;
    let transmissionType = 0;
    let _connected   = false;
    // Counts connect() and track() while they are still talking to the stick.
    // A pair reply can arrive before connect() resumes, so this is a count.
    // Cancel also holds it across the close that stops an open search.
    let _setup       = 0;
    // One popup cancels every device. Only a wildcard search may react.
    // A device is searching from search() until track() starts or cancel finishes.
    let _searching   = false;
    // Set when cancel arrives while a setup command is already on the wire.
    // The command list checks it after that command returns.
    let _cancel      = false;
    // stop() drops this object. An in-flight search must not send another
    // command, and must not announce connected after the stick has reopened.
    let _stopped     = false;
    // Chip-off is in the middle of Close Channel. A second click must not
    // open a search, and must not send a second close.
    let _closing     = false;
    // Close Channel's success reply is not the end. The stick sends
    // channel-closed while write() is still waiting. This count is how
    // that event is told apart from the stick closing the channel itself.
    let _awaitingClose = 0;
    let listeners    = [];

    function start() {
        listeners = [
            listen(`ant:driver:${channelNumber}:rx`, onRx),
        ];
    }

    function listen(event, handler) {
        return [event, xf.sub(event, handler)];
    }

    function stop() {
        const wasSearching = _searching;
        _stopped = true;
        _searching = false;
        _cancel = false;
        _connected = false;
        for(let i = 0; i < listeners.length; i++) {
            xf.unsub(listeners[i][0], listeners[i][1]);
        }
        listeners = [];
        if(wasSearching) xf.dispatch('ant:search:stopped');
        // The stick can drop this object while the chip is still on.
        xf.dispatch(`${name}:disconnected`);
    }

    function deviceTypeId(value) {
        // Same 7-bit type as the extended broadcast. A row can still
        // arrive with the pairing flag set if it skipped the decoder.
        if(!exists(value)) return undefined;
        return value & 0x7F;
    }

    function onPair(channelId, quiet) {
        if(!exists(channelId)) return;
        // Connect stays available after the search ends and after disconnect.
        // An idle channel is closed, and tracking opens it for this device.
        // Refuse while close is still on the wire, or after stop() dropped
        // this object: tracking would reopen a channel that is going away.
        if(_closing || _stopped) return;
        const type = deviceTypeId(channelId.deviceType);
        if(equals(type, deviceType)) {
            pair({
                deviceNumber: channelId.deviceNumber,
                deviceType: type,
                transmissionType: channelId.transmissionType,
            }, quiet);
        }
    }

    function onSearchCancel() {
        if(!_searching) return;
        if(_setup > 0) {
            _cancel = true;
            return;
        }
        stopSearch();
    }

    function pair(channelId, quiet) {
        deviceNumber     = channelId.deviceNumber;
        transmissionType = channelId.transmissionType;
        track(quiet);
    }

    function configFor(status) {
        return channelConfig.get({
            profile,
            channelNumber,
            deviceNumber,
            transmissionType,
            status,
            channelPeriod,
        });
    }

    function setChannelPeriod(value) {
        channelPeriod = value;
    }

    async function search() {
        const config = configFor(channelStatus);

        _searching = true;
        xf.dispatch('ant:search:start');
        xf.dispatch(`${name}:connecting`);
        console.log(`:channel :${channelNumber} :search `, config);

        // Unassign is legal only after the channel is closed. After a reset
        // it is already unassigned, and a refused close can leave it open.
        // Either way the next search has to be able to start.
        await ensureUnassigned(config);

        const steps = [
            message.setNetworkKey,              // 70
            message.assignChannel,              // 66
            message.setChannelId,               // 81
            message.enableExtRxMessages,        // 102
            message.lowPrioritySearchTimeout,   // 99
            message.searchTimeout,              // 68
            message.setChannelFrequency,        // 69
            message.setChannelPeriod,           // 67
            message.openChannel,                // 75
        ];

        for(let i = 0; i < steps.length; i++) {
            if(_cancel || _stopped) return;
            await write(steps[i].encode(config));
        }
    }

    // Close the search channel. When connect() is still inside its own
    // _setup count, leave that count alone. Otherwise hold one so a chip
    // click cannot open a new search until this close finishes.
    async function stopSearch() {
        const holding = _setup > 0;
        _searching = false;
        _cancel = false;
        _connected = false;
        if(!holding) _setup += 1;
        try {
            await close();
        } catch(error) {
            console.error(error);
        } finally {
            if(!holding) _setup -= 1;
        }
    }

    async function track(quiet) {
        // Pairing ends the wildcard search before the first await, so a
        // cancel that arrives while track() runs does not close the device.
        // The shared list stays open while another device is still searching.
        const wasSearching = _searching;
        _searching = false;
        _cancel = false;
        if(wasSearching) xf.dispatch('ant:search:stopped');

        const config = configFor(quiet ? 'listening' : 'tracking');

        console.log(`:channel :${channelNumber} :track `, config);

        _setup += 1;
        _connected = false;

        try {
            await write(message.enableExtRxMessages.encode(config)); // 102
            await writeClose(); // 76
            await ensureUnassigned(config); // 65
            await write(message.setNetworkKey.encode(config)); // 70
            await write(message.assignChannel.encode(config)); // 66
            await write(message.setChannelId.encode(config)); //81
            // Unassign clears the search timers, so the open has to send them again.
            await write(message.lowPrioritySearchTimeout.encode(config)); // 99
            await write(message.searchTimeout.encode(config)); // 68
            await write(message.setChannelFrequency.encode(config)); // 69
            await write(message.setChannelPeriod.encode(config)); // 67
            await write(message.openChannel.encode(config)); //75
            if(_stopped) return;
            _connected = true;
            xf.dispatch(`${name}:connected`);
        } catch(error) {
            _connected = false;
            if(_stopped) return;
            console.error(error);
            try {
                await writeClose();
            } catch(closeError) {
                console.error(closeError);
            }
            if(!_stopped) xf.dispatch(`${name}:disconnected`);
        } finally {
            _setup -= 1;
        }
    }

    function isCode(error, code) {
        return exists(error) && equals(error.responseCode, code);
    }

    // Unassign is refused both when the channel is already unassigned and
    // when it is still open. Close, then unassign again. A close the stick
    // refuses as the wrong state means there was nothing open.
    async function ensureUnassigned(config) {
        const view = message.unassignChannel.encode(config);
        try {
            await write(view);
            return;
        } catch(error) {
            if(!isCode(error, events.channel_in_wrong_state)) throw error;
        }
        try {
            await writeClose();
        } catch(error) {
            if(!isCode(error, events.channel_in_wrong_state)) throw error;
        }
        try {
            await write(view);
        } catch(error) {
            if(!isCode(error, events.channel_in_wrong_state)) throw error;
        }
    }

    async function writeClose() {
        const view = message.closeChannel.encode({channelNumber});
        const attempts = 3;
        _awaitingClose += 1;
        try {
            for(let i = 0; i < attempts; i++) {
                try {
                    await write(view);
                    return;
                } catch(error) {
                    // The stick refuses close while an acknowledged page is
                    // still going out, and it does not follow that refusal
                    // with the channel-closed event.
                    const retry = isCode(error, events.transfer_in_progress)
                        && i < attempts - 1
                        && !_stopped;
                    if(!retry) throw error;
                    await q.whenSettled(channelNumber, ids.acknowledgedData);
                }
            }
        } finally {
            _awaitingClose -= 1;
        }
    }

    async function close() {
        await writeClose();
        // stop() may have replaced this device while Close Channel was out.
        // The new trainer listens on the same name, so this object must not
        // announce disconnected after it has been dropped.
        if(_stopped) return;
        xf.dispatch(`${name}:disconnected`);
    }

    function isConnected() {
        return _connected;
    }

    async function connect() {
        if(_connected || _setup > 0) return;

        _cancel = false;
        _setup += 1;
        try {
            await search();
            // No await between this check and the flag write. A cancel during
            // the last command is already in _cancel. A later click waits
            // until _setup drops to 0.
            if(!_stopped && !_cancel && equals(_setup, 1)) _connected = true;
        } catch(error) {
            _connected = false;
            const wasSearching = _searching;
            _searching = false;
            // search() already opened the list. A failure used to mark the
            // chip disconnected and leave that list up.
            if(wasSearching && !_stopped) xf.dispatch('ant:search:stopped');
            if(!_stopped) {
                console.error(error);
                // The channel may already be open. Leaving it that way makes
                // the next search's unassign fail, and the search stops there.
                try {
                    await writeClose();
                } catch(closeError) {
                    console.error(closeError);
                }
                if(!_stopped) xf.dispatch(`${name}:disconnected`);
            }
        }
        if(!_stopped && _cancel) await stopSearch();
        _setup -= 1;
    }

    async function disconnect() {
        if(_closing || _stopped) return;
        _closing = true;
        const wasSearching = _searching;
        _searching = false;
        _cancel = false;
        // Commands stop now. The chip stays on until close() finishes,
        // because that is what announces disconnected.
        _connected = false;
        // The shared list closes only when this search says it stopped.
        // Cancel does that from the popup. Chip-off has to say it here,
        // or a pair click starts tracking on the channel being closed.
        if(wasSearching) xf.dispatch('ant:search:stopped');
        _setup += 1;
        try {
            await close();
        } catch(error) {
            if(!_stopped) {
                console.error(error);
                xf.dispatch(`${name}:disconnected`);
            }
        } finally {
            _closing = false;
            _setup -= 1;
        }
    }

    function onRx(dataview) {
        let decoded;

        if(message.isResponse(dataview)) {
            decoded = message.channelResponse.decode(dataview);
            onResponse(decoded);
        }
        if(message.isEvent(dataview)) {
            decoded = message.channelEvent.decode(dataview);
            onEvent(decoded);
        }
        if(message.isBroadcast(dataview)) {
            decoded = message.broadcastData.decode(dataview);

            if(exists(decoded.channelId)) {
                xf.dispatch('ant:search:found', decoded.channelId);
            }
            // Setup and a closed channel still report the device number.
            // The profile runs only while this channel is open or searching.
            // A broadcast after the link drops would put the old number back.
            if((_connected || _searching) && !_closing) {
                onData(decoded.payload);
            }
        }
    }
    function onResponse(decoded) {
        q.pull(decoded);
    }
    function closeWasRequested() {
        return _awaitingClose > 0 || _closing || _stopped;
    }
    function onEvent(decoded) {
        q.pullEvent(decoded);
        if(!decoded.valid) return;

        // event_rx_fail is one missed packet. Go-to-search means this
        // device is gone and the same channel is looking for it again.
        if(equals(decoded.eventCode, events.event_rx_fail_go_to_search)) {
            if(!_connected || closeWasRequested()) return;
            xf.dispatch(`${name}:lost`);
            return;
        }

        if(!equals(decoded.eventCode, events.event_channel_closed)) return;
        // track() closes the channel before it is open. That event, and a
        // close this object just sent, must not end a link that is coming up.
        if(closeWasRequested() || !_connected) return;
        _connected = false;
        _searching = false;
        xf.dispatch(`${name}:disconnected`);
    }

    async function write(dataview) {
        if(_stopped) throw new Error('ANT device stopped');
        console.log(`:ant :tx ${dataviewToArray(dataview)}`);
        const queue = isStickWide(dataview.getUint8(2, true)) ? globalQ : q;
        const pending = queue.push(dataview);
        xf.dispatch('ant:driver:tx', dataview);
        await pending;
    }

    return {
        q,
        start,
        stop,
        search,
        isConnected,
        connect,
        disconnect,
        pair: onPair,
        cancel: onSearchCancel,
        setChannelPeriod,
        write,
    };
}

function ChannelConfig() {
    const profiles = {
        hrm: {
            deviceType:    120,
            channelPeriod: 8070,
            rfFrequency:   57,
            networkKey:    keys.antPlus,
        },
        fec: {
            deviceType:    17,
            channelPeriod: 8192,
            rfFrequency:   57,
            networkKey:    keys.antPlus,
        },
        // 8182 is the profile's 4 Hz rate. A meter may speak at 4091 instead.
        pm: {
            deviceType:    11,
            channelPeriod: 8182,
            rfFrequency:   57,
            networkKey:    keys.antPlus,
        },
        // Device type 0 is the wildcard. One scan then hears trainers and straps.
        scan: {
            deviceType:    0,
            channelPeriod: 8070,
            rfFrequency:   57,
            networkKey:    keys.antPlus,
        },
    };

    const states = {
        searching: {
            enable:           1,
            // A normal slave with device number 0 locks onto the first match.
            // Discovery uses the scanning state on its own channel.
            extended:         undefined,
            searchTimeout:    0,
            lowSearchTimeout: 255,
        },
        scanning: {
            enable:           1,
            // Bit 0 stops the stick from locking onto the first device.
            // A stick allows one background scan. High-priority search stays
            // off so a connected trainer keeps its airtime.
            extended:         message.assignChannel.extendedAssignment.backgroundScanningEnable,
            searchTimeout:    0,
            lowSearchTimeout: 255,
        },
        tracking: {
            // Enable Extended Rx is one switch for the whole stick.
            // Turning it off while pairing would stop the other search
            // from learning device numbers.
            enable:           1,
            extended:         undefined,
            searchTimeout:    30,
            lowSearchTimeout: 2,
        },
        // A remembered device may be absent. High-priority search stays off
        // so it does not take airtime from the scan, and 255 holds the
        // channel until the device appears or the stick closes.
        listening: {
            enable:           1,
            extended:         undefined,
            searchTimeout:    0,
            lowSearchTimeout: 255,
        },
    };

    function getProfile(value) {
        return profiles[value];
    }

    function getStatus(value) {
        return states[value];
    }

    function get(args = {}) {
        const status  = getStatus(args.status);
        const profile = getProfile(args.profile);
        const config = {
            channelNumber:    args.channelNumber,
            deviceNumber:     args.deviceNumber,
            channelType:      args.channelType || 0,
            transmissionType: args.transmissionType || 0,
            ...profile,
            ...status,
        };
        if(exists(args.channelPeriod)) config.channelPeriod = args.channelPeriod;
        return config;
    }

    return Object.freeze({
        get,
    });
}

const channelConfig = ChannelConfig();

function Controllable(args = {}) {
    const name          = 'ant:controllable';
    const channelNumber = 1;
    const device        = Device({name, channelNumber, onData, profile: 'fec',});
    const onControl     = args.onControl || function () {};
    const onMeasurement = args.onMeasurement || function () {};

    // The stick carries one acknowledged page at a time. A second page
    // sent while the first is still out is refused, and that waiter sits
    // until it times out. Clicks during the wait keep only the latest page.
    // A page that fails is not sent again. The ride hears that and decides.
    let sending = false;
    let nextPage;

    function start() {
        device.start();
        console.log('ant:controllable :start');
    }

    function stop() {
        device.stop();
    }

    function control(dataPage, target) {
        nextPage = {
            view: message.acknowledgedData.encode({channelNumber, payload: dataPage}),
            target: target,
        };
        sendNext();
    }

    function sendNext() {
        if(sending) return;
        sending = true;
        sendQueued();
    }

    async function sendQueued() {
        try {
            while(nextPage) {
                // The click was accepted while the trainer was on.
                // If it is off before this page starts, the click is stale.
                if(!device.isConnected()) {
                    nextPage = undefined;
                    break;
                }
                const page = nextPage;
                nextPage = undefined;
                try {
                    await device.write(page.view);
                } catch(error) {
                    onControl(refusal(page.target));
                }
            }
        } finally {
            sending = false;
            if(nextPage && device.isConnected()) sendNext();
        }
    }

    function pageFor(target) {
        if(equals(target.mode, 'erg')) {
            return fec.dataPage49.encode({power: target.power});
        }
        if(equals(target.mode, 'sim')) {
            // Grade is a percent, the same number a simulation target uses.
            return fec.dataPage51.encode({grade: target.grade});
        }
        if(equals(target.mode, 'resistance')) {
            return fec.dataPage48.encode({resistance: target.resistance});
        }
    }

    function refusal(target) {
        const result = { ok: false, mode: target.mode };
        if(equals(target.mode, 'erg')) result.power = target.power;
        if(equals(target.mode, 'sim')) result.grade = target.grade;
        if(equals(target.mode, 'resistance')) result.resistance = target.resistance;
        return result;
    }

    function setTarget(target) {
        if(!target) return;
        const page = pageFor(target);
        if(!page) return;
        return control(page, target);
    }

    function onData(payload) {
        const data = existance(fec.decode(payload), {});
        const measurement = {};

        if(exists(data.power)) measurement.power = data.power;
        if(exists(data.cadence)) measurement.cadence = data.cadence;
        // The page still decodes speed as km/h. A ride stores meters per second.
        if(exists(data.speed)) measurement.speed = data.speed / 3.6;
        if(exists(data.heartRate)) measurement.heartRate = data.heartRate;
        // Page 80 names the maker and carries no ride numbers, so it still goes out.
        if(exists(data.manufacturerId)) measurement.manufacturerId = data.manufacturerId;
        if(exists(data.modelNumber)) measurement.modelNumber = data.modelNumber;
        if(exists(data.hardwareRevision)) measurement.hardwareRevision = data.hardwareRevision;

        if(exists(measurement.power) || exists(measurement.cadence) ||
           exists(measurement.speed) || exists(measurement.heartRate) ||
           exists(measurement.manufacturerId)) {
            onMeasurement(measurement);
        }
    }

    return Object.freeze({
        isConnected: device.isConnected,
        connect:     device.connect,
        disconnect:  device.disconnect,
        pair:        device.pair,
        cancel:      device.cancel,
        start,
        stop,
        setTarget,
        onData,
    });
}

function HRM(args = {}) {
    // {deviceNumber: 49647, deviceType: 120, transmissionType: 161}

    const name          = 'ant:hrm';
    const channelNumber = 2;
    const device        = Device({name, channelNumber, onData, profile: 'hrm',});
    const onMeasurement = args.onMeasurement || function () {};

    function start() { device.start(); }
    function stop() { device.stop(); }

    function onData(payload) {
        const data = existance(hr.decode(payload), {});

        if(exists(data.heartRate)) {
            onMeasurement({ heartRate: data.heartRate });
        };
    }

    return Object.freeze({
        isConnected: device.isConnected,
        connect:     device.connect,
        disconnect:  device.disconnect,
        pair:        device.pair,
        cancel:      device.cancel,
        start,
        stop,
        onData,
    });
}

// Channel 0 is the scan. A trainer tracks on 1, a strap on 2, a meter on 3.
// This channel only listens. Connect opens the role channel on its own.
function BackgroundScan() {
    const device = Device({
        name: 'ant:scan',
        channelNumber: 0,
        profile: 'scan',
        status: 'scanning',
        onData: function () {},
    });

    return {
        start: device.start,
        stop: device.stop,
        connect: device.connect,
        cancel: device.cancel,
        isConnected: device.isConnected,
    };
}

function PowerMeter(args = {}) {
    // 8182 is 4 messages a second. 4091 is the other rate in the profile.
    // A matching meter sends several times a second, so silence means the other rate.
    const name = 'ant:powerMeter';
    const periods = [8182, 4091];
    const silenceMs = 3000;
    const onMeasurement = args.onMeasurement || function () {};
    let periodIndex = 0;
    let heard = false;
    let timer;
    let followed;

    const device = Device({
        name,
        channelNumber: 3,
        onData,
        profile: 'pm',
        channelPeriod: periods[0],
    });

    const onConnected = xf.sub(`${name}:connected`, function () {
        if(!equals(periodIndex, 0)) return;
        clearTimer();
        heard = false;
        timer = setTimeout(tryFastPeriod, silenceMs);
    });
    const onDisconnected = xf.sub(`${name}:disconnected`, clearTimer);

    function clearTimer() {
        if(!timer) return;
        clearTimeout(timer);
        timer = undefined;
    }

    function tryFastPeriod() {
        timer = undefined;
        if(heard || !followed || !device.isConnected()) return;
        if(!equals(periodIndex, 0)) return;
        periodIndex = 1;
        device.setChannelPeriod(periods[1]);
        device.pair(followed.channelId, followed.quiet);
    }

    function pair(channelId, quiet) {
        followed = { channelId: channelId, quiet: quiet };
        periodIndex = 0;
        heard = false;
        clearTimer();
        device.setChannelPeriod(periods[0]);
        device.pair(channelId, quiet);
    }

    function stop() {
        clearTimer();
        xf.unsub(`${name}:connected`, onConnected);
        xf.unsub(`${name}:disconnected`, onDisconnected);
        device.stop();
    }

    function onData(payload) {
        heard = true;
        clearTimer();
        const data = existance(pm.decode(payload), {});
        const measurement = {};

        if(exists(data.power)) measurement.power = data.power;
        if(exists(data.cadence)) measurement.cadence = data.cadence;
        if(exists(data.manufacturerId)) measurement.manufacturerId = data.manufacturerId;
        if(exists(data.modelNumber)) measurement.modelNumber = data.modelNumber;
        if(exists(data.hardwareRevision)) measurement.hardwareRevision = data.hardwareRevision;

        if(exists(measurement.power) || exists(measurement.cadence) ||
           exists(measurement.manufacturerId)) {
            onMeasurement(measurement);
        }
    }

    return Object.freeze({
        isConnected: device.isConnected,
        connect:     device.connect,
        disconnect:  device.disconnect,
        pair,
        cancel:      device.cancel,
        start:       device.start,
        stop,
        onData,
    });
}

function Devices(args = {}) {
    let scan;
    let hrm;
    let controllable;
    let powerMeter;
    const onControl = args.onControl || function () {};
    const onMeasurement = args.onMeasurement || function () {};

    function clear() {
        if(scan) scan.stop();
        if(hrm) hrm.stop();
        if(controllable) controllable.stop();
        if(powerMeter) powerMeter.stop();
        scan = undefined;
        hrm = undefined;
        controllable = undefined;
        powerMeter = undefined;
    }

    function open() {
        // The stick resets on every open. The previous pair is still
        // listening, and a second ready would run two trainers on channel 1.
        clear();
        scan = BackgroundScan();
        hrm = HRM({
            onMeasurement: function (data) { onMeasurement('heartRate', data); },
        });
        controllable = Controllable({
            onControl: onControl,
            onMeasurement: function (data) { onMeasurement('trainer', data); },
        });
        powerMeter = PowerMeter({
            onMeasurement: function (data) { onMeasurement('powerMeter', data); },
        });
        scan.start();
        hrm.start();
        controllable.start();
        powerMeter.start();
    }

    const readyListener = xf.sub('ant:driver:ready', open);
    // Unplug and a cancelled open both announce this. The pair from the
    // previous open would keep sending into a port that is already gone.
    const closedListener = xf.sub('ant:driver:disconnected', clear);

    function stop() {
        xf.unsub('ant:driver:ready', readyListener);
        xf.unsub('ant:driver:disconnected', closedListener);
        clear();
    }

    // The session calls a role after the stick is ready. Before that
    // these are empty, and a search has nothing to talk to.
    stop.scan = function () { return scan; };
    stop.trainer = function () { return controllable; };
    stop.heartRate = function () { return hrm; };
    stop.powerMeter = function () { return powerMeter; };
    return stop;
}

export { Device, Controllable, PowerMeter, Devices, };

