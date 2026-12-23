/**
 * @jest-environment jsdom
 */

import indexedDB from 'fake-indexeddb';
import { xf } from '../../src/functions.js';
import { idb } from '../../src/storage/idb.js';
import { models } from '../../src/models/models.js';

window.indexedDB = indexedDB;

global.console = {
    log: jest.fn(),
    error: console.error,
    warn: console.warn,
};

function sampleDb(overrides = {}) {
    const now = Date.now();
    return Object.assign({
        workout: {meta: {name: 'The Boar 60'}},
        elapsed: 60,
        ftp: 190,
        records: [
            {timestamp: now - 1000, power: 120, cadence: 85, speed: 8, heart_rate: 130, distance: 50},
            {timestamp: now,        power: 120, cadence: 85, speed: 8, heart_rate: 130, distance: 100},
        ],
        laps: [{timestamp: now, start_time: now - 1000, totalElapsedTime: 1, avgPower: 120}],
        events: [],
        activity: [],
        autoUpload: false,
        services: {strava: false, intervals: false, trainingPeaks: false},
    }, overrides);
}

function fakeApi(options = {}) {
    const calls = [];
    const statusCalls = [];
    const results = Object.assign({
        strava: ':success',
        intervals: ':success',
        trainingPeaks: ':success',
    }, options.results);
    const authStatus = options.authStatus ?? {
        strava: false,
        intervals: false,
        trainingPeaks: false,
    };

    function serviceFor(name) {
        return {
            uploadWorkout(record) {
                calls.push({service: name, record});
                if(options.handler && options.handler[name]) {
                    return options.handler[name](record);
                }
                return Promise.resolve(results[name]);
            },
        };
    }

    return {
        calls,
        statusCalls,
        api: {
            auth: {
                status() {
                    statusCalls.push(true);
                    return Promise.resolve(authStatus);
                },
            },
            strava: serviceFor('strava'),
            intervals: serviceFor('intervals'),
            trainingPeaks: serviceFor('trainingPeaks'),
        },
    };
}

let storeReady = false;
async function resetStore() {
    if(!storeReady) {
        await idb.start('store', 3, ['session', 'workouts', 'activity']);
        storeReady = true;
    }
    await idb.clear('activity');
}

describe('autoUpload', () => {
    test('defaults to false', () => {
        window.localStorage.clear();
        expect(models.autoUpload.default).toBe(false);
    });

    test('saves and restores from local storage', () => {
        window.localStorage.clear();
        expect(models.autoUpload.restore()).toBe(false);

        models.autoUpload.backup(true);
        expect(models.autoUpload.restore()).toBe(true);

        models.autoUpload.backup(false);
        expect(models.autoUpload.restore()).toBe(false);
    });

    test('falls back to false on invalid values', () => {
        const prevError = console.error;
        console.error = jest.fn();
        expect(models.autoUpload.set('yes')).toBe(false);
        expect(models.autoUpload.set(true)).toBe(true);
        console.error = prevError;
    });

    test('does not upload when autoUpload is false', async () => {
        await resetStore();
        const fake = fakeApi();
        models.activity.api = fake.api;

        const db = sampleDb({
            autoUpload: false,
            services: {strava: true, intervals: true, trainingPeaks: false},
        });

        await models.activity.createFromCurrent(db);

        expect(fake.calls).toEqual([]);

        const stored = await idb.get('activity', db.activity[0].id);
        expect(stored.summary.status).toEqual({
            strava: 'none',
            intervals: 'none',
            trainingPeaks: 'none',
        });
    });

    test('uploads to each connected service in order and updates status', async () => {
        await resetStore();
        const fake = fakeApi();
        models.activity.api = fake.api;

        const actions = [];
        const db = sampleDb({
            autoUpload: true,
            services: {strava: true, intervals: true, trainingPeaks: false},
        });

        xf.sub('activity:add', (s) => {
            xf.sub(`action:activity:${s.id}`, (a) => actions.push(a));
        }, {once: true});

        await models.activity.createFromCurrent(db);

        const summary = db.activity[0];
        expect(fake.calls.map((c) => c.service)).toEqual(['strava', 'intervals']);
        expect(fake.calls[0].record.summary.name).toBe('The Boar 60');
        expect(fake.calls[0].record.blob).toBeInstanceOf(Blob);

        const stored = await idb.get('activity', summary.id);
        expect(stored.summary.status).toEqual({
            strava: 'success',
            intervals: 'success',
            trainingPeaks: 'none',
        });
        expect(summary.status).toEqual({
            strava: 'success',
            intervals: 'success',
            trainingPeaks: 'none',
        });
        expect(actions).toEqual([
            ':strava:upload:loading',
            ':strava:upload:success',
            ':intervals:upload:loading',
            ':intervals:upload:success',
        ]);
    });

    test('a failed upload does not stop the next service', async () => {
        await resetStore();
        const fake = fakeApi({results: {strava: ':fail', intervals: ':success'}});
        models.activity.api = fake.api;

        const db = sampleDb({
            autoUpload: true,
            services: {strava: true, intervals: true, trainingPeaks: false},
        });

        await models.activity.createFromCurrent(db);

        const stored = await idb.get('activity', db.activity[0].id);
        expect(stored.summary.status).toEqual({
            strava: 'fail',
            intervals: 'success',
            trainingPeaks: 'none',
        });
        expect(fake.calls.map((c) => c.service)).toEqual(['strava', 'intervals']);
    });

    test('a second tap during an upload is ignored', async () => {
        await resetStore();
        let markStarted;
        let finishIntervals;
        const started = new Promise((r) => { markStarted = r; });
        const fake = fakeApi({
            handler: {
                intervals: () => {
                    markStarted();
                    return new Promise((r) => { finishIntervals = r; });
                },
            },
        });
        models.activity.api = fake.api;

        const db = sampleDb({
            autoUpload: true,
            services: {strava: false, intervals: true, trainingPeaks: false},
        });

        const pending = models.activity.createFromCurrent(db);
        await started;

        await models.activity.upload('intervals', db.activity[0].id);
        finishIntervals(':success');
        await pending;

        expect(fake.calls.map((c) => c.service)).toEqual(['intervals']);
    });

    test('manual upload of intervals while strava is running does not send intervals twice', async () => {
        await resetStore();
        let markStarted;
        let finishStrava;
        const started = new Promise((r) => { markStarted = r; });
        const fake = fakeApi({
            handler: {
                strava: () => {
                    markStarted();
                    return new Promise((r) => { finishStrava = r; });
                },
            },
        });
        models.activity.api = fake.api;

        const db = sampleDb({
            autoUpload: true,
            services: {strava: true, intervals: true, trainingPeaks: false},
        });

        const pending = models.activity.createFromCurrent(db);
        await started;

        await models.activity.upload('intervals', db.activity[0].id);
        finishStrava(':success');
        await pending;

        expect(fake.calls.map((c) => c.service)).toEqual(['strava', 'intervals']);
        const stored = await idb.get('activity', db.activity[0].id);
        expect(stored.summary.status).toEqual({
            strava: 'success',
            intervals: 'success',
            trainingPeaks: 'none',
        });
    });

    test('checks auth status when no service is connected', async () => {
        await resetStore();
        const fake = fakeApi({
            authStatus: {strava: false, intervals: true, trainingPeaks: false},
        });
        models.activity.api = fake.api;

        const db = sampleDb({
            autoUpload: true,
            services: {strava: false, intervals: false, trainingPeaks: false},
        });

        await models.activity.createFromCurrent(db);

        expect(fake.statusCalls.length).toBe(1);
        expect(fake.calls.map((c) => c.service)).toEqual(['intervals']);
    });
});
