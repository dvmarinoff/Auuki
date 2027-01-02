/**
 * @jest-environment jsdom
 */

jest.mock('../../src/ant/ant.js', () => ({
    createAnt: function () {
        throw new Error('tests pass their own session');
    },
}));

import { xf } from '../../src/functions.js';
import { startAnt } from '../../src/ant/reactive-connectable.js';

function fakeAnt() {
    const calls = [];
    let open = false;
    let trainer = false;
    return {
        calls,
        isOpen() { return open; },
        open() { open = true; calls.push('open'); },
        close() { open = false; calls.push('close'); },
        isConnected(role) { return role === 'trainer' && trainer; },
        search(role) { calls.push('search:' + role); },
        disconnect(role) { calls.push('disconnect:' + role); },
        pair(role, channelId, quiet) {
            const mark = quiet ? ':quiet' : '';
            calls.push('pair:' + role + ':' + channelId.deviceType + mark);
        },
        cancel() { calls.push('cancel'); },
        setTarget(role, target) { calls.push(JSON.stringify(target)); },
        stop() {},
        connectTrainer() { trainer = true; },
    };
}

function useSources(sources) {
    xf.dispatch('db:sources', { sources: sources });
}

function heard(type) {
    const values = [];
    const handler = xf.sub(type, function (value) { values.push(value); });
    return {
        values,
        stop() { xf.unsub(type, handler); },
    };
}

test('the ANT adapter follows the selected source', () => {
    const ant = fakeAnt();
    const session = startAnt({ createAnt: function () { return ant; } });
    const power = heard('power');
    const speed = heard('speed');
    const heart = heard('heartRate');

    try {
        xf.dispatch('ui:ant:driver:switch');
        xf.dispatch('ui:ant:driver:switch');
        expect(ant.calls).toEqual(['open', 'close']);

        xf.dispatch('ui:ant:controllable:switch');
        expect(ant.calls).toContain('search:trainer');

        useSources({
            power: 'ant:controllable',
            cadence: 'ant:controllable',
            speed: 'ant:controllable',
            control: 'ant:controllable',
            heartRate: 'ant:hrm',
        });
        ant.connectTrainer();

        xf.dispatch('db:powerTarget', { powerTarget: 180 });
        expect(ant.calls).toContain(JSON.stringify({ mode: 'erg', power: 180 }));

        xf.dispatch('db:slopeTarget', { slopeTarget: 2.5 });
        expect(ant.calls).not.toContain(JSON.stringify({ mode: 'sim', grade: 2.5 }));

        xf.dispatch('db:mode', { mode: 'sim' });
        xf.dispatch('db:slopeTarget', { slopeTarget: 2.5 });
        expect(ant.calls).toContain(JSON.stringify({ mode: 'sim', grade: 2.5 }));

        session.onMeasurement('trainer', { power: 200, speed: 10, heartRate: 140 });
        session.onMeasurement('heartRate', { heartRate: 72 });
        expect(power.values).toEqual([200]);
        expect(speed.values).toEqual([10]);
        expect(heart.values).toEqual([72]);

        session.onDevice('trainer', 'disconnected');
        expect(power.values).toEqual([200, 0]);
        expect(speed.values).toEqual([10, 0]);
        expect(heart.values).toEqual([72]);

        xf.dispatch('ant:search:pair', {
            deviceNumber: 7,
            deviceType: 17,
            transmissionType: 1,
        });
        expect(ant.calls).toContain('pair:trainer:17');
        expect(ant.calls).toContain('pair:heartRate:17');

        xf.dispatch('ant:search:cancel');
        expect(ant.calls).toContain('cancel');
    } finally {
        power.stop();
        speed.stop();
        heart.stop();
        session.stop();
    }
});

test('ANT+ shows the unsupported screen when the browser cannot open a stick', () => {
    document.body.innerHTML = [
        '<div id="ant-unsupported" hidden></div>',
        '<div id="ant-discover"></div>',
        '<div id="ant-search" hidden></div>',
    ].join('');
    const ant = fakeAnt();
    ant.isAvailable = function () { return false; };
    ant.openKnown = function () { ant.calls.push('openKnown'); };
    const session = startAnt({ createAnt: function () { return ant; } });

    try {
        expect(document.querySelector('#ant-unsupported').hidden).toBe(false);
        expect(document.querySelector('#ant-discover').hidden).toBe(true);
        expect(document.querySelector('#ant-search').hidden).toBe(true);
        expect(ant.calls).not.toContain('openKnown');
    } finally {
        session.stop();
        document.body.innerHTML = '';
    }
});

test('a browser that can open a stick starts on Discover and tries a remembered dongle', () => {
    document.body.innerHTML = [
        '<div id="ant-unsupported" hidden></div>',
        '<div id="ant-discover"></div>',
        '<div id="ant-search" hidden></div>',
    ].join('');
    const ant = fakeAnt();
    ant.isAvailable = function () { return true; };
    ant.openKnown = function () { ant.calls.push('openKnown'); };
    const session = startAnt({ createAnt: function () { return ant; } });

    try {
        expect(document.querySelector('#ant-unsupported').hidden).toBe(true);
        expect(document.querySelector('#ant-discover').hidden).toBe(false);
        expect(ant.calls).toContain('openKnown');
    } finally {
        session.stop();
        document.body.innerHTML = '';
    }
});

test('a quiet pair is forwarded to that role only', () => {
    const ant = fakeAnt();
    const session = startAnt({ createAnt: function () { return ant; } });

    try {
        xf.dispatch('ui:ant:device:pair', {
            role: 'trainer',
            channelId: { deviceNumber: 46731, deviceType: 17, transmissionType: 1 },
            quiet: true,
        });
        expect(ant.calls).toContain('pair:trainer:17:quiet');
        expect(ant.calls).not.toContain('pair:heartRate:17:quiet');
    } finally {
        session.stop();
    }
});

test('a device card pairs only its own role', () => {
    const ant = fakeAnt();
    const session = startAnt({ createAnt: function () { return ant; } });

    try {
        xf.dispatch('ui:ant:device:pair', {
            role: 'heartRate',
            channelId: { deviceNumber: 50, deviceType: 120, transmissionType: 1 },
        });
        expect(ant.calls).toContain('pair:heartRate:120');
        expect(ant.calls).not.toContain('pair:trainer:120');

        xf.dispatch('ui:ant:search');
        const searches = ant.calls.filter(function (call) {
            return call.indexOf('search:') === 0;
        });
        expect(searches).toEqual(['search:scan']);

        ant.forget = function () { ant.calls.push('forget'); };
        xf.dispatch('ui:ant:forget');
        expect(ant.calls).toContain('forget');

        const beforeClose = ant.calls.length;
        xf.dispatch('ui:ant:dongle:disconnect');
        expect(ant.calls.slice(beforeClose)).toEqual(['close']);
    } finally {
        session.stop();
    }
});

test('a lost device clears its own ride numbers', () => {
    const ant = fakeAnt();
    const session = startAnt({ createAnt: function () { return ant; } });
    const power = heard('power');
    const speed = heard('speed');
    const heart = heard('heartRate');
    const name = heard('ant:controllable:name');

    try {
        useSources({
            power: 'ble:controllable',
            speed: 'ble:controllable',
            heartRate: 'ant:hrm',
        });
        session.onMeasurement('heartRate', { heartRate: 72 });
        session.onMeasurement('trainer', { power: 50, speed: 3 });
        session.onDevice('heartRate', 'lost');
        expect(heart.values).toEqual([72, 0]);
        expect(power.values).toEqual([]);
        expect(speed.values).toEqual([]);

        useSources({
            power: 'ble:controllable',
            speed: 'ble:controllable',
            heartRate: 'ble:heartRateMonitor',
        });
        session.onDevice('heartRate', 'lost');
        expect(heart.values).toEqual([72, 0]);

        useSources({
            power: 'ant:controllable',
            speed: 'ant:controllable',
            heartRate: 'ant:hrm',
        });
        xf.dispatch('ant:search:pair', {
            deviceNumber: 46731,
            deviceType: 17,
            transmissionType: 1,
        });
        session.onDevice('trainer', 'connected');
        session.onMeasurement('trainer', { power: 200, speed: 10 });
        session.onMeasurement('heartRate', { heartRate: 80 });
        session.onDevice('trainer', 'lost');
        expect(power.values).toEqual([200, 0]);
        expect(speed.values).toEqual([10, 0]);
        expect(heart.values).toEqual([72, 0, 80]);
        expect(name.values).toEqual(['46731']);
    } finally {
        power.stop();
        speed.stop();
        heart.stop();
        name.stop();
        session.stop();
    }
});

test('the trainer name starts as the radio id and then adds the manufacturer', () => {
    const ant = fakeAnt();
    const session = startAnt({ createAnt: function () { return ant; } });
    const name = heard('ant:controllable:name');

    try {
        xf.dispatch('ant:search:pair', {
            deviceNumber: 46731,
            deviceType: 17,
            transmissionType: 1,
        });
        session.onDevice('trainer', 'connected');
        expect(name.values).toEqual(['46731']);

        session.onMeasurement('trainer', {
            manufacturerId: 89,
            modelNumber: 2800,
            hardwareRevision: 3,
        });
        expect(name.values).toEqual(['46731', 'Tacx 46731']);

        session.onMeasurement('trainer', { manufacturerId: 0, power: 100 });
        expect(name.values).toEqual(['46731', 'Tacx 46731']);

        session.onDevice('trainer', 'disconnected');
        expect(name.values).toEqual(['46731', 'Tacx 46731', '--']);

        session.onMeasurement('trainer', { manufacturerId: 89 });
        expect(name.values).toEqual(['46731', 'Tacx 46731', '--']);
    } finally {
        name.stop();
        session.stop();
    }
});

test('a power meter publishes watts when it is the selected source', () => {
    const ant = fakeAnt();
    const session = startAnt({ createAnt: function () { return ant; } });
    const power = heard('power');
    const cadence = heard('cadence');
    const name = heard('ant:powerMeter:name');

    try {
        useSources({
            power: 'ant:powerMeter',
            cadence: 'ant:powerMeter',
        });
        xf.dispatch('ant:search:pair', {
            deviceNumber: 80,
            deviceType: 11,
            transmissionType: 5,
        });
        expect(ant.calls).toContain('pair:powerMeter:11');

        session.onDevice('powerMeter', 'connected');
        expect(name.values).toEqual(['80']);

        session.onMeasurement('powerMeter', { power: 250, cadence: 90 });
        session.onMeasurement('powerMeter', {
            manufacturerId: 263,
            modelNumber: 1,
            hardwareRevision: 1,
        });
        expect(power.values).toEqual([250]);
        expect(cadence.values).toEqual([90]);
        expect(name.values).toEqual(['80', 'Favero 80']);

        session.onDevice('powerMeter', 'disconnected');
        expect(power.values).toEqual([250, 0]);
        expect(cadence.values).toEqual([90, 0]);
        expect(name.values).toEqual(['80', 'Favero 80', '--']);
    } finally {
        power.stop();
        cadence.stop();
        name.stop();
        session.stop();
    }
});

test('a connected trainer receives a target even when the saved control name is Bluetooth', () => {
    const ant = fakeAnt();
    const session = startAnt({ createAnt: function () { return ant; } });
    const heart = heard('heartRate');

    try {
        useSources({
            power: 'ble:controllable',
            control: 'ble:controllable',
            heartRate: 'ble:heartRateMonitor',
        });
        ant.connectTrainer();
        xf.dispatch('db:powerTarget', { powerTarget: 150 });
        session.onMeasurement('trainer', { power: 150, heartRate: 99 });
        expect(ant.calls).toContain(JSON.stringify({ mode: 'erg', power: 150 }));
        expect(heart.values).toEqual([]);
    } finally {
        heart.stop();
        session.stop();
    }
});
