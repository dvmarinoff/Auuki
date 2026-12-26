import { xf, equals, exists } from '../functions.js';
import { models } from '../models/models.js';
import { ControlMode } from '../ble/enums.js';
import { utils } from './message.js';
import { createAnt } from './ant.js';

const trainerId = 'ant:controllable';
const heartId = 'ant:hrm';

function roleId(role) {
    if(equals(role, 'trainer')) return trainerId;
    if(equals(role, 'heartRate')) return heartId;
}

function deviceTypeOf(channelId) {
    if(!channelId || !exists(channelId.deviceType)) return;
    return channelId.deviceType & 0x7F;
}

function startAnt(args = {}) {
    const factory = args.createAnt || createAnt;
    let bridge;

    const ant = factory({
        onDevice(role, status) { bridge.onDevice(role, status); },
        onMeasurement(role, data) { bridge.onMeasurement(role, data); },
        onControl(role, result) { bridge.onControl(role, result); },
    });
    hideUnsupported(ant);
    bridge = attach(ant);

    return {
        stop() {
            bridge.stop();
            if(ant.stop) ant.stop();
        },
        onDevice: bridge.onDevice,
        onMeasurement: bridge.onMeasurement,
    };
}

function hideUnsupported(ant) {
    if(!ant.isAvailable || ant.isAvailable()) return;
    const selectors = ['#switch-ant-driver', '#ant-trainer-settings', '#ant-hrm-settings'];
    for(let i = 0; i < selectors.length; i++) {
        const node = document.querySelector(selectors[i]);
        if(!node) continue;
        node.classList.add('ant-not-supported');
    }
    const stick = document.querySelector('#switch-ant-driver');
    const row = stick && stick.closest('.protocol-settings');
    if(row) row.classList.add('ant-not-supported');
}

function attach(ant) {
    let mode = ControlMode.erg;
    let paired = null;
    let trainerNumber;
    const listeners = [];

    function listen(type, handler) {
        listeners.push([type, xf.sub(type, handler)]);
    }

    function publish(metric, id, value) {
        if(!models.sources.isSource(metric, id)) return;
        xf.dispatch(metric, value);
    }

    function zero(id) {
        publish('power', id, 0);
        publish('cadence', id, 0);
        publish('speed', id, 0);
        publish('heartRate', id, 0);
    }

    function trainerControls() {
        return ant.isConnected('trainer')
            && models.sources.isSource('control', trainerId);
    }

    function onDevice(role, status) {
        const id = roleId(role);
        if(!id) return;

        if(equals(status, 'connected') && paired) {
            const type = deviceTypeOf(paired);
            const trainer = equals(role, 'trainer') && equals(type, 17);
            const strap = equals(role, 'heartRate') && equals(type, 120);
            if(trainer) {
                trainerNumber = paired.deviceNumber;
                xf.dispatch(`${id}:name`, utils.deviceName(trainerNumber));
            }
            if(strap) {
                xf.dispatch(`${id}:name`, String(paired.deviceNumber));
            }
        }

        if(equals(status, 'disconnected')) {
            if(equals(role, 'trainer')) trainerNumber = undefined;
            xf.dispatch(`${id}:name`, '--');
            zero(id);
        }
    }

    function onMeasurement(role, data) {
        const id = roleId(role);
        if(!id || !data) return;

        if(exists(data.power)) publish('power', id, data.power);
        if(exists(data.cadence)) publish('cadence', id, data.cadence);
        // Already meters per second. The Bluetooth path converts km/h itself.
        if(exists(data.speed)) publish('speed', id, data.speed);
        if(exists(data.heartRate)) publish('heartRate', id, data.heartRate);
        // An unknown manufacturer id must not wipe a name that is already shown.
        if(equals(role, 'trainer') && utils.manufacturerName(data.manufacturerId) && exists(trainerNumber)) {
            xf.dispatch(`${id}:name`, utils.deviceName(trainerNumber, data.manufacturerId));
        }
    }

    function onControl(role, result) {
        if(result && equals(result.ok, false)) {
            console.error(role, result);
        }
    }

    function onPair(channelId) {
        paired = channelId;
        ant.pair('trainer', channelId);
        ant.pair('heartRate', channelId);
    }

    function onPowerTarget(power) {
        if(!trainerControls() || !equals(mode, ControlMode.erg)) return;
        ant.setTarget('trainer', { mode: 'erg', power: power });
    }

    function onResistanceTarget(resistance) {
        if(!trainerControls() || !equals(mode, ControlMode.resistance)) return;
        ant.setTarget('trainer', { mode: 'resistance', resistance: resistance });
    }

    function onSlopeTarget(grade) {
        if(!trainerControls() || !equals(mode, ControlMode.sim)) return;
        ant.setTarget('trainer', { mode: 'sim', grade: grade });
    }

    listen('ui:ant:driver:switch', function () {
        if(ant.isOpen()) ant.close();
        else ant.open();
    });
    listen('ui:ant:controllable:switch', function () {
        if(ant.isConnected('trainer')) ant.disconnect('trainer');
        else ant.search('trainer');
    });
    listen('ui:ant:hrm:switch', function () {
        if(ant.isConnected('heartRate')) ant.disconnect('heartRate');
        else ant.search('heartRate');
    });
    listen('ant:search:pair', onPair);
    listen('ant:search:cancel', function () { ant.cancel(); });
    listen('db:mode', function (value) { mode = value; });
    listen('db:powerTarget', onPowerTarget);
    listen('db:resistanceTarget', onResistanceTarget);
    listen('db:slopeTarget', onSlopeTarget);

    return {
        onDevice: onDevice,
        onMeasurement: onMeasurement,
        onControl: onControl,
        stop() {
            for(let i = 0; i < listeners.length; i++) {
                xf.unsub(listeners[i][0], listeners[i][1]);
            }
        },
    };
}

export { startAnt };
