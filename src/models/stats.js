//
// Activity stats
//
// One recorded ride goes in. Duration, and the min, average, and max for
// power, heart rate, and SmO2, come out, with the share of time in each zone.
// A metric that was never recorded is left out.

import { equals, exists, isArray, isFinite, first } from '../functions.js';
import { fit } from '../fit/fit.js';

// {zoneModel: TrainigZones} => ActivityStats
function ActivityStats(args) {
    const trainingZones = args.zoneModel;

    // Activity -> ActivityStats
    // I don't like that we return records in the object as well,
    // but the only client of this code will have to compute the full filter loop
    // on all fit messages another time just to pass them in the next step
    async function from(activity, roundWith = Math.round) {
        const activityBuffer = await activity.blob.arrayBuffer();
        const fitJS = fit.FITjs.decode(new DataView(activityBuffer));
        const records = fit.FITjs.recordsFrom(fitJS);
        const sessions = fit.FITjs.sessionsFrom(fitJS);
        const roundFn = roundWith;

        let sessionTotalTimerTime = activity.summary.duration;
        // If there is no FTP value in the .FIT file use the app current FTP
        let powerBase = trainingZones.ftp;

        // TODO: figure out if the .FIT protocol supports max heart rate as
        // zone base. This is the max heart rate not for the activity/session,
        // but for the Athlete in general.
        // If there is no Heart Rate Max value in the Activity object use
        // the app current Heart Rate Max
        let heartRateBase = activity.heartRateMax ?? trainingZones.heartRateMax;

        let session = first(sessions);
        if(exists(session)) {
            if(exists(session.fields?.total_timer_time)) {
                sessionTotalTimerTime = session.fields.total_timer_time;
            }
            if(exists(session.fields?.threshold_power)) {
                powerBase = session.fields.threshold_power;
            }
        }

        // We will use powerCount for powerTime, which is the time when power signal
        // was present and was above 0. We need this, because wireless sensors
        // drop signal for various reasons and each metric time is separate
        // for the same reasons.
        const powerLowerBound = 0;
        const powerUpperBound = 2500;
        let powerCount = 0;
        let powerSum = 0;
        let powerMin = Infinity;
        let powerMax = 0;
        const powerTimeInZone = trainingZones.powerZones.reduce(function(acc, zone) {
            acc[zone.name] = 0;
            return acc;
        }, {});

        // 0xFF or 255 for heart rate is both the highest value and
        // it means no signal in .FIT file protocol
        const heartRateLowerBound = 0;
        const heartRateUpperBound = 0xFF;
        let heartRateCount = 0;
        let heartRateSum = 0;
        let heartRateMin = 254;
        let heartRateMax = 0;
        const heartRateTimeInZone = trainingZones.heartRateZones.reduce(function(acc, zone) {
            acc[zone.name] = 0;
            return acc;
        }, {});

        const smo2LowerBound = 0;
        const smo2UpperBound = 100;
        let smo2Count = 0;
        let smo2Sum = 0;
        let smo2Min = 100;
        let smo2Max = 0;
        const smo2TimeInZone = trainingZones.smo2Zones.reduce(function(acc, zone) {
            acc[zone.name] = 0;
            return acc;
        }, {});

        let thbCount = 0;
        let thbSum = 0;
        let thbMin = 100;
        let thbMax = 0;

        // While we draw zeros for the charts and graphs, we do not count zeros
        // for the stats, because a lack of signal is no signal
        for(let i = 0; i < records.length; i++) {
            const record = records[i];

            let power = record.fields?.power;
            if(exists(power)) {

                // 2500 is an arbitrary upper bound for power produced by a cyclist
                // over this we assume equipment error and filter out
                if(power > powerLowerBound && power < powerUpperBound) {
                    powerSum += power;
                    powerCount += 1;

                    if(power < powerMin) powerMin = power;
                    if(power > powerMax) powerMax = power;

                    const powerZone = trainingZones.powerToZone(power, powerBase);
                    // .FIT file activites use 1s grid for the records, therefore
                    // we can assume one record is the avg value for the second
                    powerTimeInZone[powerZone.name] += 1;
                }
            }

            let heartRate = record.fields?.heart_rate;
            if(exists(heartRate)) {

                if(heartRate > heartRateLowerBound && heartRate < heartRateUpperBound) {
                    heartRateSum += heartRate;
                    heartRateCount += 1;

                    if(heartRate < heartRateMin) heartRateMin = heartRate;
                    if(heartRate > heartRateMax) heartRateMax = heartRate;

                    const heartRateZone = trainingZones.heartRateToZone(heartRate, heartRateBase);
                    heartRateTimeInZone[heartRateZone.name] += 1;
                }
            }

            let smo2 = record.saturated_hemoglobin_percent;
            if(exists(smo2)) {

                if(smo2 > smo2LowerBound && smo2 <= smo2UpperBound) {
                    smo2Sum += smo2;
                    smo2Count += 1;

                    if(smo2 < smo2Min) smo2Min = smo2;
                    if(smo2 > smo2Max) smo2Max = smo2;

                    const smo2Zone = trainingZones.smo2ToZone(smo2);
                    smo2TimeInZone[smo2Zone.name] += 1;
                }
            }

            let thb = record.total_hemoglobin_conc;
            if(exists(thb)) {

                if(thb > 0) {
                    thbSum += thb;
                    thbCount += 1;

                    if(thb < thbMin) thbMin = thb;
                    if(thb > thbMax) thbMax = thb;
                }
            }
        }

        // Power
        let powerAvg = 0;
        const powerPercentageInZone = {};
        if(powerCount == 0) {
            powerMin = 0;
            powerMax = 0;
        } else {
            powerAvg = roundFn(powerSum / powerCount);

            for(const [zoneName, timeInZone] of Object.entries(powerTimeInZone)) {
                let exact = timeInZone / powerCount * 100;
                let rounded = roundFn(exact);
                powerPercentageInZone[zoneName] = {exact, rounded};
            }
        }

        // Heart Rate
        let heartRateAvg = 0;
        const heartRatePercentageInZone = {};
        if(heartRateCount == 0) {
            heartRateMin = 0;
            heartRateMax = 0;
        } else {
            heartRateAvg = roundFn(heartRateSum / heartRateCount);

            for(const [zoneName, timeInZone] of Object.entries(heartRateTimeInZone)) {
                let exact = timeInZone / heartRateCount * 100;
                let rounded = roundFn(exact);
                heartRatePercentageInZone[zoneName] = {exact, rounded};
            }
        }

        // SmO2
        let smo2Avg = 0;
        const smo2PercentageInZone = {};
        if(smo2Count == 0) {
            smo2Min = 0;
            smo2Max = 0;
        } else {
            smo2Avg = roundFn(smo2Sum / smo2Count);

            for(const [zoneName, timeInZone] of Object.entries(smo2TimeInZone)) {
                let exact = timeInZone / smo2Count * 100;
                let rounded = roundFn(exact);
                smo2PercentageInZone[zoneName] = {exact, rounded};
            }
        }

        // THb
        let thbAvg = 0;
        if(thbCount == 0) {
            thbMin = 0;
            thbMax = 0;
        } else {
            thbAvg = roundFn(thbSum / thbCount);
            // THb has no zones
        }

        return {
            powerBase,
            heartRateBase,
            duration: sessionTotalTimerTime,
            power: {
                avg: powerAvg,
                min: powerMin,
                max: powerMax,
                count: powerCount,
                timeInZone: powerTimeInZone,
                percentageInZone: powerPercentageInZone,
            },
            heartRate: {
                avg: heartRateAvg,
                min: heartRateMin,
                max: heartRateMax,
                count: heartRateCount,
                timeInZone: heartRateTimeInZone,
                percentageInZone: heartRatePercentageInZone,
            },
            smo2: {
                avg: smo2Avg,
                min: smo2Min,
                max: smo2Max,
                count: smo2Count,
                timeInZone: smo2TimeInZone,
                percentageInZone: smo2PercentageInZone,
            },
            thb: {
                avg: thbAvg,
                min: thbMin,
                max: thbMax,
                count: thbCount,
            },
            records,
        };
    }

    return Object.freeze({
        from,
    });
}

function LiveStats() {
    // TODO: move here the calculations for the live stats during a workout recording
}

export {
    ActivityStats,
    LiveStats,
};
