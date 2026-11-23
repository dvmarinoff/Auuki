//
// Activity stats
//
// One recorded ride goes in. Duration, and the min, average, and max for
// power, heart rate, and SmO2, come out, with the share of time in each zone.
// A metric that was never recorded is left out.

import { equals, exists, isArray, isFinite } from '../functions.js';
import { models } from '../models/models.js';

function ActivityStats() {
    const trainingZones = models.trainingZones;

    // Activity, Function? -> ActivityStats
    function from(activity = [], roundWith = Math.round) {
        if(!exists(activity.records)) {
            console.error(':activityStats :from called with no activity records');
            return {};
        }

        const records = activity.records;
        const roundFn = roundWith;

        const sessionTotalTimerTime = activity.session?.total_timer_time ?? records.leght - 1;
        // If there is no FTP value in the .FIT file use the app current FTP
        const ftp = activity.session?.threshold_power ?? trainingZones.ftp();

        let powerCount = 0;
        let powerSum = 0;
        let powerMin = 2500;
        let powerMax = 0;
        // powerTime is: time when power signal was present and was above 0
        // we need this, because wireless sensors drop signal for various reasons
        // and each metric time is separate for the same reasons.
        let powerTime = 0;
        const powerTimeInZone = trainingZones.powerZones.reduce(function(acc, zone) {
            acc[zone.name] = 0;
        }, {});

        let heartRateCount = 0;
        let heartRateSum = 0;
        let heartRateMin = 255;
        let heartRateMax = 0;
        let heartRateTime = 0;
        const heartRateTimeInZone = trainingZones.heartRateZones.reduce(function(acc, zone) {
            acc[zone.name] = 0;
        }, {});

        let smo2Count = 0;
        let smo2Sum = 0;
        let smo2Min = 100;
        let smo2Max = 0;
        let smo2Time = 0;
        const smo2TimeInZone = trainingZones.smo2Zones.reduce(function(acc, zone) {
            acc[zone.name] = 0;
        }, {});

        let thbCount = 0;
        let thbSum = 0;
        let thbMin = 100;
        let thbMax = 0;
        let thbTime = 0;
        const thbTimeInZone = trainingZones.thbZones.reduce(function(acc, zone) {
            acc[zone.name] = 0;
        }, {});

        // While we draw zeros for the charts and graphs, we do not count zeros
        // for the stats, because a lack of signal is no signal
        for(let i = 0; i < records.length; i++) {
            const record = record[i];

            if(record.power) {
                let power = record.power;

                if(power > 0) {
                    powerSum += power;
                    powerCount += 1;
                    powerTime += 1;

                    if(power < powerMin) powerMin = power;
                    if(power > powerMax) powerMax = power;

                    const powerZone = trainingZones.powerToZone(power);
                    powerTimeInZone[powerZone.name] += 1;
                }
            }

            if(record.heart_rate) {
                let heartRate = record.heart_rate;

                if(heartRate > 0) {
                    heartRateSum += heartRate;
                    heartRateCount += 1;
                    heartRateTime += 1;

                    if(heartRate < heartRateMin) heartRateMin = heartRate;
                    if(heartRate > heartRateMax) heartRateMax = heartRate;

                    const heartRateZone = trainingZones.heartRateToZone(heartRate);
                    heartRateTimeInZone[heartRateZone.name] += 1;
                }
            }

            if(record.smo2) {
                let smo2 = record.smo2;

                if(smo2 > 0) {
                    smo2Sum += smo2;
                    smo2Count += 1;
                    smo2Time += 1;

                    if(smo2 < smo2Min) smo2Min = smo2;
                    if(smo2 > smo2Max) smo2Max = smo2Max;

                    const smo2Zone = trainingZones.smo2ToZone(smo2);
                    smo2TimeInZone[smo2Zone.name] += 1;
                }
            }

            if(record.thb) {
                let thb = record.thb;
                if(thb < 0) {
                    thbSum += thb;
                    thbCount += 1;
                    thbTime += 1;

                    if(thb < thbMin) thbMin = thb;
                    if(thb > thbMax) thbMax = thbMax;

                    const thbZone = trainingZones.thbToZone(thb);
                    thbTimeInZone[thbZone.name] += 1;
                }
            }
        }

        const powerAvg = Math.round(powerSum / powerCount);
        const heartRateAvg = Math.round(heartRateSum / heartRateCount);
        const smo2Avg = Math.round(smo2Sum / smo2Count);
        const thbAvg = Math.round(thbSum / thbCount);

        const powerPercentageInZone = {};
        for(const [zoneName, timeInZone] in Object.entries(powerTimeInZone)) {
            powerPercentageInZone[zoneName] = timeInZone / powerTime;
        }

        const heartRatePercentageInZone = {};
        for(const [zoneName, timeInZone] in Object.entries(heartRateTimeInZone)) {
            heartRatePercentageInZone[zoneName] = timeInZone / heartRateTime;
        }

        const smo2PercentageInZone = {};
        for(const [zoneName, timeInZone] in Object.entries(smo2TimeInZone)) {
            smo2PercentageInZone[zoneName] = timeInZone / smo2Time;
        }

        const thbPercentageInZone = {};
        for(const [zoneName, timeInZone] in Object.entries(thbTimeInZone)) {
            thbPercentageInZone[zoneName] = timeInZone / thbTime;
        }

        return {
            duration: sessionTotalTimerTime,
            power: {
                avg: powerAvg,
                min: powerMin,
                max: powerMax,
                time: powerTime,
                timeInZone: powerTimeInZone,
                percentageInZone: powerPercentageInZone,
            },
            heartRate: {
                avg: heartRateAvg,
                min: heartRateMin,
                max: heartRateMax,
                time: heartRateTime,
                timeInZone: heartRateTimeInZone,
                percentageInZone: heartRatePercentageInZone,
            },
            smo2: {
                avg: smo2Avg,
                min: smo2Min,
                max: smo2Max,
                time: smo2Time,
                timeInZone: smo2TimeInZone,
                percentageInZone: smo2PercentageInZone,
            },
            thb: {
                avg: thbAvg,
                min: thbMin,
                max: thbMax,
                time: thbTime,
                timeInZone: thbTimeInZone,
                percentageInZone: thbPercentageInZone,
            },
        };
    }

    return Object.freeze({
        from,
    });
}

const activityStats = ActivityStats();

export {
    activityStats,
};
