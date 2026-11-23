//
// Activity stats
//
// One recorded ride goes in. Duration, and the min, average, and max for
// power, heart rate, and SmO2, come out, with the share of time in each zone.
// A metric that was never recorded is left out.

import { equals, isArray, isNumber, isFinite } from '../functions.js';
import { models } from '../models/models.js';

function ActivityStats() {

    // Chart scale
    function powerSample(value) {
        return isFinite(value) && value > 0 && value < 3000;
    }
    function heartSample(value) {
        return isFinite(value) && value >= 30 && value <= 220;
    }
    function smo2Sample(value) {
        return isFinite(value) && value > 0 && value <= 100;
    }

    function collect(records, read, accept) {
        let sum = 0;
        let count = 0;
        let min = Infinity;
        let max = -Infinity;
        const samples = [];

        for(let i = 0; i < records.length; i++) {
            const value = read(records[i]);
            if(!accept(value)) continue;
            samples.push(value);
            sum += value;
            count += 1;
            if(value < min) min = value;
            if(value > max) max = value;
        }

        if(equals(count, 0)) return null;
        return { samples, min, max, avg: sum / count, count };
    }

    function share(samples, zoneIndex, specs) {
        const counts = [];
        for(let i = 0; i < specs.length; i++) counts.push(0);
        for(let i = 0; i < samples.length; i++) {
            counts[zoneIndex(samples[i])] += 1;
        }
        const zones = [];
        for(let i = 0; i < specs.length; i++) {
            zones.push({
                name: specs[i].name,
                color: specs[i].color,
                percent: (counts[i] / samples.length) * 100,
            });
        }
        return zones;
    }

    // Moving time. FIT already stored it as total_timer_time.
    // The watch's summary.duration is the same kind of clock (it pauses).
    // The gap from the first timestamp to the last includes pauses, so it is not used.
    function timerTime(activity) {
        const sessionTime = activity.session?.total_timer_time;
        if(isFinite(sessionTime) && sessionTime >= 0) return sessionTime;
        const summaryTime = activity.summary?.duration;
        if(isFinite(summaryTime) && summaryTime >= 0) return summaryTime;
        return 0;
    }

    function heartRateMaxOf(activity, values) {
        if(isFinite(activity.heartRateMax) && activity.heartRateMax > 0) {
            return activity.heartRateMax;
        }
        return values.max;
    }

    function ftpOf(activity) {
        const ftp = activity.session?.threshold_power;
        if(isFinite(ftp) && ftp > 0) return ftp;
        return null;
    }

    function metric(label, values, zones) {
        if(!values) return null;
        return {
            label,
            min: values.min,
            avg: values.avg,
            max: values.max,
            zones,
        };
    }

    // activity: { records, session, summary, heartRateMax? }
    // records are the FIT record fields, one per second.
    function read(activity = {}) {
        const records = isArray(activity.records) ? activity.records : [];
        const power = collect(records, (record) => record?.power, powerSample);
        const heart = collect(records, (record) => record?.heart_rate, heartSample);
        const smo2 = collect(records, (record) => record?.saturated_hemoglobin_percent, smo2Sample);
        const ftp = ftpOf(activity);

        return {
            duration: timerTime(activity),
            power: metric(
                'power',
                power,
                power && ftp ?
                    share(power.samples, (value) => models.trainingZones.powerToZoneIndex(value, ftp), models.trainingZones.power) :
                    null),
            heartRate: metric('heart rate', heart, heart
                              ? share(heart.samples, (value) => models.trainingZones.heartZoneIndex(value, heartRateMaxOf(activity, heart)), models.trainingZones.heartRate)
                : null),
            smo2: metric('smo2', smo2, smo2
                         ? share(smo2.samples, models.trainingZones.smo2ToZoneIndex, models.trainingZones.smo2)
                : null),
        };
    }

    return Object.freeze({
        read,
    });
}

const activityStats = ActivityStats();

export {
    activityStats,
};
