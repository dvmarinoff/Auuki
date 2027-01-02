import { equals, existance, exists, clamp, nthBitToBool, toNumber } from '../functions.js';
import { DataPage, common } from './common.js';

function PedalPower() {
    // Byte 2 of the Standard Power-Only page.
    // Bit 7 set: bits 0-6 are the right pedal's share of total power.
    // Bit 7 clear: the percent is known, but not which pedal it belongs to.
    // 0xFF: the meter does not report balance. A one-sided meter sends this.

    const definitions = {
        percent: {
            resolution: 1, unit: '%', min: 0, max: 100, invalid: 0x7F, default: 0x7F,
        },
    };

    const data = DataPage({definitions});

    function encode(args = {}) {
        const right   = existance(args.right, false);
        const percent = data.encodeField('percent', args.percent);

        if(equals(percent, definitions.percent.invalid)) return 0xFF;

        return (toNumber(right) << 7) + percent;
    }

    function decode(byte) {
        if(equals(byte, 0xFF)) {
            return {
                right: false,
                percent: undefined,
            };
        }

        const right   = nthBitToBool(byte, 7);
        const percent = data.decodeField('percent', byte & 0x7F);

        return { right, percent };
    }

    return Object.freeze({
        encode,
        decode,
    });
}

function DataPage16() {
    // Data Page 16 (0x10) – Standard Power-Only
    const number = 16;

    const definitions = {
        eventCount: {
            resolution: 1, unit: '', min: 0, max: 255, default: 0,
        },
        cadence: {
            resolution: 1, unit: 'rpm', min: 0, max: 254, invalid: 0xFF, default: 0xFF,
        },
        accumulatedPower: {
            resolution: 1, unit: 'W', min: 0, max: 65535, default: 0,
        },
        power: {
            resolution: 1, unit: 'W', min: 0, max: 65535, default: 0,
        },
    };

    const data   = DataPage({definitions});
    const length = data.length;

    const pedalPowerField = PedalPower();

    function encode(args = {}) {
        const eventCount       = data.encodeField('eventCount', args.eventCount);
        const pedalPower       = pedalPowerField.encode(args.pedalPower);
        const cadence          = data.encodeField('cadence', args.cadence);
        const accumulatedPower = data.encodeField('accumulatedPower', args.accumulatedPower);
        const power            = data.encodeField('power', args.power);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, number,           true);
        view.setUint8( 1, eventCount,       true);
        view.setUint8( 2, pedalPower,       true);
        view.setUint8( 3, cadence,          true);
        view.setUint16(4, accumulatedPower, true);
        view.setUint16(6, power,            true);

        return view;
    }

    function decode(dataview) {
        const dataPage         = dataview.getUint8(0, true);
        const eventCount       = data.decodeField('eventCount', dataview.getUint8(1, true));
        const pedalPower       = pedalPowerField.decode(dataview.getUint8(2, true));
        const cadence          = data.decodeField('cadence', dataview.getUint8(3, true));
        const accumulatedPower = data.decodeField('accumulatedPower', dataview.getUint16(4, true));
        const power            = data.decodeField('power', dataview.getUint16(6, true));

        return {
            dataPage,
            eventCount,
            pedalPower,
            cadence,
            accumulatedPower,
            power,
        };
    }

    return Object.freeze({
        number,
        length,
        definitions,
        encode,
        decode,
    });
}

function AutoZeroStatus() {
    // 0xFF means the meter has no auto zero. It is a status, not a missing value.

    function encode(status) {
        const value = existance(status, 'unsupported');
        if(equals(value, 'off')) return 0x00;
        if(equals(value, 'on'))  return 0x01;
        return 0xFF;
    }

    function decode(byte) {
        if(equals(byte, 0x00)) return 'off';
        if(equals(byte, 0x01)) return 'on';
        return 'unsupported';
    }

    return Object.freeze({
        encode,
        decode,
    });
}

function AutoZeroSupport() {
    // Byte 2 of calibration ID 0x12. Bits 2-7 are reserved and stay 0.

    function encode(args = {}) {
        const supported = existance(args.autoZeroSupported, false);
        const on        = existance(args.autoZeroOn, false);
        return (toNumber(on) << 1) + toNumber(supported);
    }

    function decode(byte) {
        return {
            autoZeroSupported: nthBitToBool(byte, 0),
            autoZeroOn:        nthBitToBool(byte, 1),
        };
    }

    return Object.freeze({
        encode,
        decode,
    });
}

function DataPage1() {
    // Data Page 1 (0x01) – Calibration
    // Calibration ID 0x10 (crank torque frequency) is big-endian.
    const number = 1;

    const manualZeroRequest     = 0xAA;
    const autoZeroConfiguration = 0xAB;
    const manualZeroSuccess     = 0xAC;
    const calibrationFailed     = 0xAF;
    const crankTorqueFrequency  = 0x10;
    const autoZeroSupportId     = 0x12;

    const ctfOffset           = 0x01;
    const ctfSlope            = 0x02;
    const ctfSerialNumber     = 0x03;
    const ctfAcknowledgement  = 0xAC;

    const length = 8;

    const autoZeroStatusField  = AutoZeroStatus();
    const autoZeroSupportField = AutoZeroSupport();

    function setReserved(view, start, end) {
        for(let index = start; index < end; index++) {
            view.setUint8(index, 0xFF, true);
        }
    }

    function setManufacturerData(view, bytes) {
        for(let index = 0; index < 6; index++) {
            const present = exists(bytes) && exists(bytes[index]);
            const value   = present ? bytes[index] : 0xFF;
            view.setUint8(2 + index, Math.floor(clamp(0, 255, value)), true);
        }
    }

    function readBytes(dataview, start, end) {
        const bytes = [];
        for(let index = start; index < end; index++) {
            bytes.push(dataview.getUint8(index, true));
        }
        return bytes;
    }

    // Signed manufacturer value. Displays show it; they do not use it to correct power.
    function encodeCalibrationData(value) {
        return Math.round(clamp(-32768, 32767, existance(value, 0)));
    }

    function encodeUint16(value) {
        return Math.floor(clamp(0, 65535, existance(value, 0)));
    }

    function encodeSlope(slope) {
        const tenths = Math.round(existance(slope, 10) * 10);
        return Math.floor(clamp(100, 500, tenths));
    }

    function encodeGeneralResponse(view, args) {
        view.setUint8(2, autoZeroStatusField.encode(args.autoZeroStatus), true);
        setReserved(view, 3, 6);
        view.setInt16(6, encodeCalibrationData(args.calibrationData), true);
        return view;
    }

    function encodeCtf(view, args) {
        const ctfDefinedId = Math.floor(clamp(0, 255, existance(args.ctfDefinedId, ctfOffset)));
        view.setUint8(2, ctfDefinedId, true);

        if(equals(ctfDefinedId, ctfOffset)) {
            setReserved(view, 3, 6);
            view.setUint16(6, encodeUint16(args.offset), false);
            return view;
        }
        if(equals(ctfDefinedId, ctfSlope)) {
            setReserved(view, 3, 6);
            view.setUint16(6, encodeSlope(args.slope), false);
            return view;
        }
        if(equals(ctfDefinedId, ctfSerialNumber)) {
            setReserved(view, 3, 6);
            view.setUint16(6, encodeUint16(args.serialNumber), false);
            return view;
        }
        if(equals(ctfDefinedId, ctfAcknowledgement)) {
            const acknowledgedId = existance(args.acknowledgedId, 0xFF);
            view.setUint8(3, Math.floor(clamp(0, 255, acknowledgedId)), true);
            setReserved(view, 4, 8);
            return view;
        }

        setReserved(view, 3, 8);
        return view;
    }

    function decodeCtf(dataview) {
        const ctfDefinedId = dataview.getUint8(2, true);

        if(equals(ctfDefinedId, ctfOffset)) {
            return {
                ctfDefinedId,
                offset: dataview.getUint16(6, false),
            };
        }
        if(equals(ctfDefinedId, ctfSlope)) {
            return {
                ctfDefinedId,
                slope: dataview.getUint16(6, false) / 10,
            };
        }
        if(equals(ctfDefinedId, ctfSerialNumber)) {
            return {
                ctfDefinedId,
                serialNumber: dataview.getUint16(6, false),
            };
        }
        if(equals(ctfDefinedId, ctfAcknowledgement)) {
            return {
                ctfDefinedId,
                acknowledgedId: dataview.getUint8(3, true),
            };
        }

        return {
            ctfDefinedId,
            manufacturerData: readBytes(dataview, 3, 8),
        };
    }

    function encode(args = {}) {
        const calibrationId = Math.floor(
            clamp(0, 255, existance(args.calibrationId, manualZeroRequest))
        );

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);
        view.setUint8(0, number, true);
        view.setUint8(1, calibrationId, true);

        if(equals(calibrationId, manualZeroRequest)) {
            setReserved(view, 2, 8);
            return view;
        }
        if(equals(calibrationId, autoZeroConfiguration)) {
            view.setUint8(2, autoZeroStatusField.encode(args.autoZeroStatus), true);
            setReserved(view, 3, 8);
            return view;
        }
        if(equals(calibrationId, manualZeroSuccess)) return encodeGeneralResponse(view, args);
        if(equals(calibrationId, calibrationFailed))  return encodeGeneralResponse(view, args);
        if(equals(calibrationId, autoZeroSupportId)) {
            view.setUint8(2, autoZeroSupportField.encode(args), true);
            setReserved(view, 3, 8);
            return view;
        }
        if(equals(calibrationId, crankTorqueFrequency)) return encodeCtf(view, args);

        setManufacturerData(view, args.manufacturerData);
        return view;
    }

    function decode(dataview) {
        const dataPage      = dataview.getUint8(0, true);
        const calibrationId = dataview.getUint8(1, true);
        const message       = { dataPage, calibrationId };

        if(equals(calibrationId, manualZeroRequest)) return message;

        if(equals(calibrationId, autoZeroConfiguration)) {
            return {
                ...message,
                autoZeroStatus: autoZeroStatusField.decode(dataview.getUint8(2, true)),
            };
        }
        if(equals(calibrationId, manualZeroSuccess) || equals(calibrationId, calibrationFailed)) {
            return {
                ...message,
                autoZeroStatus: autoZeroStatusField.decode(dataview.getUint8(2, true)),
                calibrationData: dataview.getInt16(6, true),
            };
        }
        if(equals(calibrationId, autoZeroSupportId)) {
            return {
                ...message,
                ...autoZeroSupportField.decode(dataview.getUint8(2, true)),
            };
        }
        if(equals(calibrationId, crankTorqueFrequency)) {
            return {
                ...message,
                ...decodeCtf(dataview),
            };
        }

        return {
            ...message,
            manufacturerData: readBytes(dataview, 2, 8),
        };
    }

    return Object.freeze({
        number,
        length,
        encode,
        decode,
    });
}

function TorquePage(spec) {
    // Wheel torque and crank torque share one layout.
    // The tick count and the period are the fields whose names change.
    const number    = spec.number;
    const ticksKey  = spec.ticks;
    const periodKey = spec.period;

    const definitions = {
        eventCount: {
            resolution: 1, unit: '', min: 0, max: 255, default: 0,
        },
        [ticksKey]: {
            resolution: 1, unit: '', min: 0, max: 255, default: 0,
        },
        cadence: {
            resolution: 1, unit: 'rpm', min: 0, max: 254, invalid: 0xFF, default: 0xFF,
        },
        [periodKey]: {
            resolution: 1/2048, unit: 's', min: 0, max: 65535/2048, default: 0,
        },
        accumulatedTorque: {
            resolution: 1/32, unit: 'Nm', min: 0, max: 65535/32, default: 0,
        },
    };

    const data   = DataPage({definitions});
    const length = data.length;

    function encode(args = {}) {
        const eventCount        = data.encodeField('eventCount', args.eventCount);
        const ticks             = data.encodeField(ticksKey, args[ticksKey]);
        const cadence           = data.encodeField('cadence', args.cadence);
        const period            = data.encodeField(periodKey, args[periodKey]);
        const accumulatedTorque = data.encodeField('accumulatedTorque', args.accumulatedTorque);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, number, true);
        view.setUint8( 1, eventCount, true);
        view.setUint8( 2, ticks, true);
        view.setUint8( 3, cadence, true);
        view.setUint16(4, period, true);
        view.setUint16(6, accumulatedTorque, true);

        return view;
    }

    function decode(dataview) {
        const dataPage          = dataview.getUint8(0, true);
        const eventCount        = data.decodeField('eventCount', dataview.getUint8(1, true));
        const ticks             = data.decodeField(ticksKey, dataview.getUint8(2, true));
        const cadence           = data.decodeField('cadence', dataview.getUint8(3, true));
        const period            = data.decodeField(periodKey, dataview.getUint16(4, true));
        const accumulatedTorque = data.decodeField(
            'accumulatedTorque', dataview.getUint16(6, true)
        );

        return {
            dataPage,
            eventCount,
            [ticksKey]: ticks,
            cadence,
            [periodKey]: period,
            accumulatedTorque,
        };
    }

    return Object.freeze({
        number,
        length,
        definitions,
        encode,
        decode,
    });
}

function DataPage17() {
    // Data Page 17 (0x11) – Standard Wheel Torque
    return TorquePage({
        number: 17,
        ticks: 'wheelTicks',
        period: 'wheelPeriod',
    });
}

function DataPage18() {
    // Data Page 18 (0x12) – Standard Crank Torque
    // Cadence uses the same 0xFF sentinel as the power-only page, so 254 rpm is the top valid value.
    return TorquePage({
        number: 18,
        ticks: 'crankTicks',
        period: 'crankPeriod',
    });
}

function PM() {
    // Bicycle Power Profile
    const pages = {
        dataPage1:  DataPage1(),
        dataPage16: DataPage16(),
        dataPage17: DataPage17(),
        dataPage18: DataPage18(),
    };

    function decode(dataview) {
        const dataPage = dataview.getUint8(0, true);
        const page     = dataPage & 0x7F;
        if(equals(dataPage, 1))  return pages.dataPage1.decode(dataview);
        if(equals(dataPage, 16)) return pages.dataPage16.decode(dataview);
        if(equals(dataPage, 17)) return pages.dataPage17.decode(dataview);
        if(equals(dataPage, 18)) return pages.dataPage18.decode(dataview);
        if(equals(page, 80)) return common.commonPage80.decode(dataview);
        if(equals(page, 81)) return common.commonPage81.decode(dataview);
        if(equals(page, 82)) return common.commonPage82.decode(dataview);
        return dataview;
    }

    return {
        ...pages,
        decode,
    };
}

const pm = PM();

export { pm };
