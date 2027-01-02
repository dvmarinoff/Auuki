import { equals, isString } from '../functions.js';
import { uuid } from '../storage/uuid.js';

function AppColors() {
    const map = new Map([
        ['zone-red', '#FE340B'],
        ['zone-orange', '#FF663A'],
        ['zone-yellow', '#F8C73A'],
        ['zone-green', '#57C057'],
        ['zone-teal', '#44A5AB'],
        ['zone-blue', '#328AFF'],
        ['zone-gray', '#636468'],
        ['divider', 'rgba(255, 255, 255, 0.35)'],
        ['white', '#FFFFFF'],
        ['white-opacity-01', 'rgba(255, 255, 255, 0.1)'],
    ]);

    function get(name) {
        return map.get(name);
    }

    return {
        map,
        get,
    };
}

const appColors = AppColors();

const DialogMsg = {
    noAuth: ':no-auth',
};

const OAuthService = {
    strava: 'strava',
    intervals: 'intervals',
    trainingPeaks: 'trainingPeaks',
};

function StateParam() {
    const storageKey = 'oauth-state';

    function encode(name) {
        const param = name+'_'+uuid();
        return param;
    }
    function decode(param) {
        if(!isString(param)) {
            return { service: '', id: '' };
        }
        const parts = param.split('_');

        return {
            service: parts[0] ?? '',
            id: parts[1] ?? '',
        };
    }

    function store(state) {
        if(!isString(state)) {
            return;
        }
        sessionStorage.setItem(storageKey, state);
    }

    function restore() {
        const saved = sessionStorage.getItem(storageKey);
        return isString(saved) ? saved : '';
    }

    function consume(state) {
        const saved = restore();
        const matches = !equals(saved, '') && equals(saved, state);
        if(matches) {
            sessionStorage.removeItem(storageKey);
        }
        return matches;
    }

    return Object.freeze({
        encode,
        decode,
        store,
        restore,
        consume,
    });
}

const stateParam = StateParam();

export {
    appColors,

    OAuthService,
    DialogMsg,
    StateParam,
    stateParam,
}

