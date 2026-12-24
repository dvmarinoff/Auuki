
class Config {
    #defaultStravaClientId = 0;
    #defaultIntervalsClientId = 0;
    #defaultTrainingPeaksClientId = 0;
    #defaultIntervalsUri = "https://intervals.icu"

    constructor() {
        this.env = {
            // dev
            PWA_URI: "https://localhost:1234", // dev
            API_URI: "https://localhost:8080", // dev
            INTERVALS_URI: "http://127.0.0.1:8090", // dev
            TURNSTILE_SITE_KEY: '1x00000000000000000000AA', // dev
            // END dev

            // live
            // PWA_URI: window.location.origin ?? "https://auuki.com", // live
            // API_URI: "https://api.auuki.com", // live
            // INTERVALS_URI: this.#defaultIntervalsUri, // live
            // TURNSTILE_SITE_KEY: '0x4AAAAAAA2IUz1CU0EU3E-O', // live
            // END live

            STRAVA_CLIENT_ID: this.#defaultStravaClientId,
            INTERVALS_CLIENT_ID: this.#defaultIntervalsClientId,
            TRAINING_PEAKS_CLIENT_ID: this.#defaultTrainingPeaksClientId,
        };

        console.log(this.get()); // dev
    }
    setServices(args = {}) {
        this.env.STRAVA_CLIENT_ID = args.strava ?? this.#defaultStravaClientId;
        this.env.INTERVALS_CLIENT_ID = args.intervals ?? this.#defaultIntervalsClientId;
        this.env.TRAINING_PEAKS_CLIENT_ID = args.trainingPeaks ?? this.#defaultTrainingPeaksClientId;
    }
    get() {
        return this.env;
    }
}

const config = new Config();

export default config;
