import { xf, exists, equals } from './functions.js';
import { models } from './models/models.js';
import intervals from './models/intervals.js';
import strava from './models/strava.js';
import { Sound } from './sound.js';
import { idb } from './storage/idb.js';
import { ControlMode, } from './ble/enums.js';
import { TimerStatus, } from './activity/enums.js';

// import { trainerMock } from './simulation-scripts.js';

let db = {
    // Data Screen
    power: models.power.default,
    heartRate: models.heartRate.default,
    rrInterval: [],
    cadence: models.cadence.default,
    speed: models.speed.default,
    sources: models.sources.default,
    smo2: models.smo2.default,
    thb: models.thb.default,
    coreBodyTemperature: 0,
    skinTemperature: 0,
    position_lat: 0,
    position_long: 0,

    speedVirtual: models.virtualState.speed,
    altitude: models.virtualState.altitude,
    distance: models.virtualState.distance,
    ascent: models.virtualState.ascent,

    power1s: models.power1s.default,
    power3s: models.power3s.default,
    powerInZone: models.powerInZone.default,

    powerLap: models.powerLap.default,
    heartRateLap: models.heartRateLap.default,
    cadenceLap: models.cadenceLap.default,
    kcal: models.kcal.default,
    powerAvg: models.powerAvg.default,
    virtualGear: models.virtualGear.default,
    cadenceAvg: models.cadenceAvg.default,
    heartRateAvg: models.heartRateAvg.default,

    powerLapCount: models.powerLap.count,
    heartRateLapCount: models.heartRateLap.count,
    cadenceLapCount: models.cadenceLap.count,
    powerAvgCount: models.powerAvg.count,
    cadenceAvgCount: models.cadenceAvg.count,
    heartRateAvgCount: models.heartRateAvg.count,

    // Targets
    powerTarget: models.powerTarget.default,
    resistanceTarget: models.resistanceTarget.default,
    slopeTarget: models.slopeTarget.default,
    cadenceTarget: models.cadenceTarget.default,

    mode: models.mode.default,
    page: models.page.default,
    lock: false,

    // Profile
    ftp: models.ftp.default,
    heartRateMax: models.heartRateMax.default,
    heartRateThreshold: models.heartRateThreshold.default,
    heartRateResting: models.heartRateResting.default,
    weight: models.weight.default,

    autoStart: models.autoStart.default,
    autoPause: models.autoPause.default,
    theme: models.theme.default,
    dockMode: models.dockMode.default,
    measurement: models.measurement.default,
    volume: models.volume.default,

    // UI options
    powerSmoothing: 0,
    dataTileSwitch: models.dataTileSwitch.default,
    auth: ':login',

    // Workouts
    workouts: [],
    workout: models.workout.default,
    workoutTextEvent: "",

    // Activities
    activity: models.activity.default,

    // Recording
    records: [],
    lap: [],
    laps: [],
    events: [],
    lapStartTime: false,

    // Watch
    elapsed: 0,
    lapTime: 0,
    stepTime: 0,
    intervalIndex: 0,
    stepIndex: 0,
    intervalDuration: 0,
    stepDuration: 0,
    watchStatus: TimerStatus.stopped,
    workoutStatus: TimerStatus.stopped,

    // Course
    courseIndex: 0,

    // Request ANT+ Device
    antSearchList: [],
    antDeviceId: {},

    // Connections
    connections: {
        intervals: false,
        strava: false,
        trainingPeaks: false
    },
    intervalsAutoActivityWrite: false,
    intervalsAutoCalendarRead: false,
    intervalsAutoSettingsRead: false,
    stravaAutoActivityWrite: false,
    trainingPeaksAutoActivityWrite: false,
    trainingPeaksAutoCalenderRead: false,

    account: {identifier: ''},
};

xf.create(db);

// Data Screen
xf.reg(models.heartRate.prop, (heartRate, db) => {
    db.heartRate = heartRate;
    db.heartRateLap = models.heartRateLap.setState(heartRate);
    db.heartRateAvg = models.heartRateAvg.setState(heartRate);
    db.heartRateLapCount = models.heartRateLap.count;
    db.heartRateAvgCount = models.heartRateAvg.count;

    if(heartRate > db.heartRateMax) {
        db.heartRateMax = heartRate;
    }
});

xf.reg('rrInterval', (rrInterval, db) => {
    db.rrInterval = rrInterval;
});

xf.reg(models.power.prop, (power, db) => {
    db.power = power;
});

xf.reg(models.cadence.prop, (cadence, db) => {
    db.cadence = cadence;
    db.cadenceLap = models.cadenceLap.setState(cadence);
    db.cadenceAvg = models.cadenceAvg.setState(cadence);
    db.cadenceLapCount = models.cadenceLap.count;
    db.cadenceAvgCount = models.cadenceAvg.count;
});

xf.reg(models.speed.prop, (speed, db) => {
    db.speed = speed;
});

xf.reg(models.smo2.prop, (smo2, db) => {
    db.smo2 = smo2;
});

xf.reg(models.thb.prop, (thb, db) => {
    db.thb = thb;
});

xf.reg(`coreBodyTemperature`, (coreBodyTemperature, db) => {
    db.coreBodyTemperature = coreBodyTemperature;
});

xf.reg(`skinTemperature`, (skinTemperature, db) => {
    db.skinTemperature = skinTemperature;
});

xf.reg('ble:openBikeControl:buttonState', (messages, db) => {
    db.virtualGear = models.virtualGear.apply(db.virtualGear, messages);
});

xf.reg(models.sources.prop, (sources, db) => {
    db.sources = models.sources.set(db.sources, sources);
    models.sources.backup(db.sources);
    console.log(db.sources);
});

xf.reg('power1s', (power, db) => {
    db.power1s = power;

    db.powerLap = models.powerLap.setState(power);
    db.powerAvg = models.powerAvg.setState(power);
    db.kcal = models.kcal.setState(power);

    db.powerLapCount = models.powerLap.count;
    db.powerAvgCount = models.powerAvg.count;
});

xf.reg('power3s', (power, db) => {
    db.power3s = power;
});

xf.reg('powerInZone', (powerInZone, db) => {
    db.powerInZone = powerInZone;
});

xf.reg('speedVirtual', (speedVirtual, db) => {
    db.speedVirtual = speedVirtual;
});

xf.reg('altitude', (altitude, db) => {
    db.altitude = altitude;
});

xf.reg('ascent', (ascent, db) => {
    db.ascent = ascent;
});

xf.reg('distance', (distance, db) => {
    if(equals(db.watchStatus, 'started')) {
        db.distance = distance;
    };
});

// Pages
xf.reg('ui:page-set', (page, db) => {
    db.page = models.page.set(page);
});

// Modes
xf.reg('ui:mode-set', (mode, db) => {
    if(db.lock) return;

    db.mode = models.mode.set(mode);

    if(equals(mode, ControlMode.erg)) {
        xf.dispatch(`ui:power-target-set`, db.powerTarget);
    }
    if(equals(mode, ControlMode.resistance)) {
        xf.dispatch(`ui:resistance-target-set`, db.resistanceTarget);
    }
    if(equals(mode, ControlMode.sim)) {
        xf.dispatch(`ui:slope-target-set`, db.slopeTarget);
    }
});

xf.reg('ui:lock-set', (_, db) => {
    db.lock = !db.lock;
});

xf.reg('ui:lock-toggle', (_, db) => {
    db.lock = !db.lock;
});


// UI options
xf.reg('ui:data-tile-switch-set', (index, db) => {
    db.dataTileSwitch = index;
    models.dataTileSwitch.backup(db.dataTileSwitch);
});

// Targets
xf.reg('ui:power-target-set', (powerTarget, db) => {
    db.powerTarget = models.powerTarget.set(powerTarget);
});
xf.reg('ui:power-target-inc', (_, db) => {
    db.powerTarget = models.powerTarget.inc(db.powerTarget);
});
xf.reg(`ui:power-target-dec`, (_, db) => {
    db.powerTarget = models.powerTarget.dec(db.powerTarget);
});
xf.reg('ui:cadence-target-set', (cadenceTarget, db) => {
    db.cadenceTarget = models.cadenceTarget.set(cadenceTarget);
});

xf.reg('ui:resistance-target-set', (resistanceTarget, db) => {
    db.resistanceTarget = models.resistanceTarget.set(resistanceTarget);
});
xf.reg('ui:resistance-target-inc', (_, db) => {
    db.resistanceTarget = models.resistanceTarget.inc(db.resistanceTarget);
});
xf.reg(`ui:resistance-target-dec`, (_, db) => {
    db.resistanceTarget = models.resistanceTarget.dec(db.resistanceTarget);
});

xf.reg('ui:slope-target-set', (value, db) => {
    db.slopeTarget = models.slopeTarget.set(value);
});
xf.reg('ui:slope-target-inc', (_, db) => {
    db.slopeTarget = models.slopeTarget.inc(db.slopeTarget);
});
xf.reg(`ui:slope-target-dec`, (_, db) => {
    db.slopeTarget = models.slopeTarget.dec(db.slopeTarget);
});

// Profile
xf.reg('ui:ftp-set', (value, db) => {
    db.ftp = models.ftp.set(value);
    models.ftp.backup(db.ftp);
});
xf.reg('ui:heartRateMax-set', (value, db) => {
    db.heartRateMax = models.heartRateMax.set(value);
    models.heartRateMax.backup(db.heartRateMax);
});
xf.reg('ui:heartRateThreshold-set', (value, db) => {
    db.heartRateThreshold = models.heartRateThreshold.set(value);
    models.heartRateThreshold.backup(db.heartRateThreshold);
});
xf.reg('ui:heartRateResting-set', (value, db) => {
    db.heartRateResting = models.heartRateResting.set(value);
    models.heartRateResting.backup(db.heartRateResting);
});
xf.reg('ui:weight-set', (weight, db) => {
    db.weight = models.weight.set(weight);
    models.weight.backup(db.weight);
});

xf.reg('ui:autoStart-set', (_, db) => {
    db.autoStart = models.autoStart.toggle(db.autoStart);
    models.autoStart.backup(db.autoStart);
});

xf.reg('ui:autoPause-set', (_, db) => {
    db.autoPause = models.autoPause.toggle(db.autoPause);
    models.autoPause.backup(db.autoPause);
});

xf.reg('ui:autoPause-off', (_, db) => {
    db.autoPause = models.autoPause.set(false);
    models.autoPause.backup(db.autoPause);
});

xf.reg('ui:theme-set', (_, db) => {
    db.theme = models.theme.switch(db.theme);
    models.theme.backup(db.theme);
    models.theme.apply(db.theme);
});

xf.reg('ui:measurement-switch', (_, db) => {
    db.measurement = models.measurement.switch(db.measurement);
    models.measurement.backup(db.measurement);
});

xf.reg('ui:dockMode-set', (_, db) => {
    db.dockMode = models.dockMode.switch(db.dockMode);
    models.dockMode.backup(db.dockMode);
});


xf.reg('ui:volume-set', (volume, db) => {
    db.volume = models.volume.set(volume);
    models.volume.backup(db.volume);
});

// Workouts
xf.reg('workout', (workout, db) => {
    db.workout = models.workout.set(workout);
});
xf.reg('ui:workout:select', (id, db) => {
    db.workout = models.workouts.get(db.workouts, id);
});
xf.reg('ui:planned:select', (id, db) => {
    db.workout = models.planned.get(id);
});
xf.reg('ui:workout:remove', (id, db) => {
    db.workouts = models.workouts.remove(db.workouts, id);
});
xf.reg('ui:workout:upload', async function(files, db) {
    for(let file of Object.values(files)) {
        const { result, name } = await models.workout.readFromFile(file);
        const workout = models.workout.parse(result, name);
        models.workouts.add(db.workouts, workout);
        xf.dispatch('db:workouts', db);
    }

});
xf.reg('watch:stopped', async (_, db) => {
    try {
        let id = models.activity.createFromCurrent(db);
        xf.dispatch('activity:save:success');

        if(db.intervalsAutoActivityWrite) {
            models.activity.upload('intervals', id);
        }
        if(db.stravaAutoActivityWrite) {
            models.activity.upload('strava', id);
        }
        if(db.trainingPeaksAutoActivityWrite) {
            models.activity.upload('trainingPeaks', id);
        }

    } catch (err) {
        console.error(`Error on activity save: `, err);
        xf.dispatch('activity:save:fail');
    }

});
xf.reg('activity:save:success', (e, db) => {
    models.session.reset(db);
});
xf.sub('ui:activity:upload:by:id', (id) => {
    models.activity.upload(id);
});
// download the current activity as a .fit file
xf.reg('ui:activity:save', (_, db) => {
    xf.dispatch(`ui:page-set`, 'workouts');
});

xf.reg('course:index', (index, db) => {
    db.courseIndex = index;
});

xf.reg('course:position', (position, db) => {
    db.position_lat = position.position_lat;
    db.position_long = position.position_long;
});

// Wake Lock
xf.reg('lock:beforeunload', (e, db) => {
    // backup session
    models.session.backup(db);
});
xf.reg('lock:release', (e, db) => {
    // backup session
    models.session.backup(db);
});

// Request ANT+ Device
xf.reg('ui:ant:request:selected', (x, db) => {
    db.antDeviceId = db.antSearchList.filter(d => {
        return d.deviceNumber === parseInt(x);
    })[0];
});
function includesDevice(devices, id) {
    return devices.filter(d => d.deviceNumber === id.deviceNumber).length > 0;
}
xf.reg(`ant:search:device-found`, (x, db) => {
    if(includesDevice(db.antSearchList, x)) return;
    db.antSearchList.push(x);
    db.antSearchList = db.antSearchList;
});
xf.reg(`ant:search:stopped`, (x, db) => {
    db.antSearchList = [];
});

xf.reg('auth', (x, db) => {
    // TODO: remove?
});

xf.reg('connections', (x, db) => {
    const connections = {
        intervals: x.intervals.connected,
        strava: x.strava.connected,
        trainingPeaks: x.trainingPeaks.connected,
    };
    db.connections = connections;

    db.intervalsAutoActivityWrite = x.intervals.features?.autoActivityWrite ?? false;
    db.intervalsAutoCalendarRead = x.intervals.features?.autoCalendarRead ?? false;
    db.intervalsAutoSettingsRead = x.intervals.features?.autoSettingsRead ?? false;
    db.stravaAutoActivityWrite = x.strava.features?.autoActivityWrite ?? false;
    models.planned.restore(db);
});

xf.reg('account', (x, db) => {
    db.account = {identifier: x?.identifier ?? ''};
});

xf.reg('intervalsAutoActivityWrite', (x, db) => {
    db.intervalsAutoActivityWrite = x;

    const features = {
        autoActivityWrite: db.intervalsAutoActivityWrite,
        autoCalendarRead: db.intervalsAutoCalendarRead,
        autoSettingsRead: db.intervalsAutoSettingsRead,
    };
    intervals.postFeatures(features);
});

xf.reg('intervalsAutoCalendarRead', (x, db) => {
    db.intervalsAutoCalendarRead = x;

    const features = {
        autoActivityWrite: db.intervalsAutoActivityWrite,
        autoCalendarRead: db.intervalsAutoCalendarRead,
        autoSettingsRead: db.intervalsAutoSettingsRead,
    };
    intervals.postFeatures(features);
});

xf.reg('intervalsAutoSettingsRead', (x, db) => {
    db.intervalsAutoSettingsRead = x;

    const features = {
        autoActivityWrite: db.intervalsAutoActivityWrite,
        autoCalendarRead: db.intervalsAutoCalendarRead,
        autoSettingsRead: db.intervalsAutoSettingsRead,
    };
    intervals.postFeatures(features);
});

xf.reg('stravaAutoActivityWrite', (x, db) => {
    db.stravaAutoActivityWrite = x;

    const features = {
        autoActivityWrite: db.stravaAutoActivityWrite,
    };
    strava.postFeatures(features);
});


//
xf.reg('app:start', async function(_, db) {

    db.dockMode = models.dockMode.set(models.dockMode.restore());
    models.dockMode.apply(db.dockMode);

    db.ftp = models.ftp.set(models.ftp.restore());
    db.heartRateMax = models.heartRateMax.set(models.heartRateMax.restore());
    db.heartRateThreshold = models.heartRateThreshold.set(models.heartRateThreshold.restore());
    db.heartRateResting = models.heartRateResting.set(models.heartRateResting.restore());
    db.weight = models.weight.set(models.weight.restore());
    // Copy a leftover sources flag into its own key before that key is created.
    db.sources = models.sources.set(models.sources.restore());
    db.autoStart = models.autoStart.set(models.autoStart.restore());
    db.autoPause = models.autoPause.set(models.autoPause.restore());
    db.theme = models.theme.set(models.theme.restore());
    models.theme.apply(db.theme);
    db.measurement = models.measurement.set(models.measurement.restore());
    db.volume = models.volume.set(models.volume.restore());
    db.dataTileSwitch = models.dataTileSwitch.set(models.dataTileSwitch.restore());

    // IndexedDB Schema Version 3
    await idb.start('store', 3, ['session', 'workouts', 'activity']);
    db.workouts = await models.workouts.restore();
    db.activity = await models.activity.restore();
    db.workout = models.workout.restore(db);

    await models.session.restore(db);
    xf.dispatch('workout:restore');
    xf.dispatch('activity:restore');

    models.kcal.restore(db);
    models.powerLap.restore(db);
    models.powerAvg.restore(db);
    models.cadenceLap.restore(db);
    models.cadenceAvg.restore(db);
    models.heartRateLap.restore(db);
    models.heartRateAvg.restore(db);

    const sound = Sound({volume: db.volume});
    sound.start();

    models.api.start();
    // TODO: remove
    // xf.dispatch(`ui:page-set`, 'workouts');

    // TRAINER MOCK
    // trainerMock.init();
});

function start () {
    console.log('start db');
    xf.dispatch('db:start');

    // UI test
    // setInterval(function() {
    //     xf.dispatch('watch:elapsed', 1);
    //     xf.dispatch('power', 180);
    //     xf.dispatch('cadence', 80);
    //     xf.dispatch('heartRate', 140 + (Math.random() * 10));
    //     xf.dispatch('smo2', 71.17); // + (Math.random() * 10));
    //     xf.dispatch('thb', 11.14); // + (Math.random() / 2));
    //     xf.dispatch('coreBodyTemperature', 38.12);
    //     xf.dispatch('skinTemperature', 38.47);
    // }, 1000);
    // end UI test
}

start();

export { db };

