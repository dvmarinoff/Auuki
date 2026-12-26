/**
 * @jest-environment jsdom
 */

jest.mock('../../../WebANT/src/ant.js', () => ({
    createAnt: function () {
        throw new Error('tests pass their own session');
    },
}));

import { xf } from '../../src/functions.js';
import { startAnt } from '../../src/ble/ant.js';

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
        pair(role, channelId) { calls.push('pair:' + role + ':' + channelId.deviceType); },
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

test('a trainer target is ignored when control belongs to Bluetooth', () => {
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
        expect(ant.calls).not.toContain(JSON.stringify({ mode: 'erg', power: 150 }));
        expect(heart.values).toEqual([]);
    } finally {
        heart.stop();
        session.stop();
    }
});
