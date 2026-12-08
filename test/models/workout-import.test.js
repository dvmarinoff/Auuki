/**
 * @jest-environment jsdom
 */

import { models } from '../../src/models/models.js';

describe.each([
    ['Intervals.icu', 'fromIntervalsResponse', 'intervals_id'],
    ['TrainingPeaks', 'fromTrainingPeaksResponse', 'training_peaks_id'],
])('%s workout import', (_, method, idKey) => {
    test.each([
        ['2x20 Threshold', 'Warmup'],
        ['2×20 Threshold', 'Échauffement'],
    ])('preserves %s', (name, description) => {
        const xml = `<?xml version="1.0" encoding="UTF-8"?>
<workout_file>
    <name>${name}</name>
    <description>${description}</description>
    <sportType>bike</sportType>
    <workout><SteadyState Duration="60" Power="0.75"/></workout>
</workout_file>`;
        const event = {
            id: 42,
            start_date_local: '2025-01-01T10:00:00',
            workout_file_base64: Buffer.from(xml, 'utf8').toString('base64'),
        };

        const [workout] = models.workout[method]([event]);

        expect(workout.meta).toMatchObject({
            name,
            description,
            duration: 60,
            planned: true,
            startDateLocal: event.start_date_local,
        });
        expect(workout.intervals[0].steps[0].power).toBe(0.75);
        expect(workout[idKey]).toBe(event.id);
    });
});
