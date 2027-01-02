import { equals, existance, exists, curry2, clamp,
         nthBitToBool, setUint24LE, getUint24LE } from '../functions.js';

function DataPage(args = {}) {
    const defaults = {
        length: 8,
    };

    const length      = existance(args.length, defaults.length);
    const definitions = existance(args.definitions);

    const applyResolution = curry2((prop, value) => {
        return value / definitions[prop].resolution;
    });

    const removeResolution = curry2((prop, value) => {
        return value * definitions[prop].resolution;
    });

    const applyOffset = curry2((prop, value) => {
        return (applyResolution(prop, definitions[prop].offset)) +
               (applyResolution(prop, value));
    });

    const removeOffset = curry2((prop, value) => {
        return (removeResolution(prop, value)) - (definitions[prop].offset);
    });

    function encodeField(prop, input, transform = applyResolution) {
        const invalid = definitions[prop].invalid;
        const min     = transform(prop, definitions[prop].min);
        const max     = transform(prop, definitions[prop].max);
        const value   = existance(input, definitions[prop].default);

        if(equals(value, invalid)) {
            return value;
        } else {
            return Math.floor(clamp(min, max, transform(prop, value)));
        }
    }

    function decodeField(prop, input, transform = removeResolution) {
        if(equals(input, definitions[prop].invalid)) return undefined;
        return transform(prop, input);
    }

    return {
        length,
        applyResolution,
        removeResolution,
        applyOffset,
        removeOffset,
        encodeField,
        decodeField,
    };
}

function CommonPage70(args = {}) {
    // Common Page 70 (0x46) – Request Data Page
    const number = 70;

    const definitions = {
        // ...
    };

    const data   = DataPage({definitions});
    const length = data.length;

    function encode(args = {}) {

        const slaveSerialNumber = args.slaveSerialNumber ?? 0xFF;
        const descriptor = args.descriptor ?? 0xFFFF;
        const requestedTransmission = args.requestedTransmission ?? 0b00000001;
        const requestedPageNumber = args.requestedPageNumber ?? 0x47;
        const commandType = args.commandType ?? 0x01;

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, number, true);
        view.setUint16(1, slaveSerialNumber, true);
        view.setUint16(3, descriptor, true);
        view.setUint8( 5, requestedTransmission, true);
        view.setUint8( 6, requestedPageNumber, true);
        view.setUint8( 7, commandType, true);

        return view;
    }

    function decode(dataview) {
        const dataPage = dataview.getUint8(0, true);
        const slaveSerialNumber = dataview.getUint16(1, true);
        const descriptor = dataview.getUint16(3, true);
        const requestedTransmission = dataview.getUint8(5, true);
        const requestedPageNumber = dataview.getUint8(6, true);
        const commandType = dataview.getUint8(7, true);

        return {
            dataPage,
            slaveSerialNumber,
            descriptor,
            requestedTransmission,
            requestedPageNumber,
            commandType,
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

function CommonPage71(args = {}) {
    // Common Page 71 (0x47) – Command Status
    const number = 71;

    const definitions = {
        // ...
    };

    const data   = DataPage({definitions});
    const length = data.length;

    function encode(args = {}) {
        const lastCommandId = args.lastCommandId;
        const sequenceNumber = args.sequenceNumber ?? 0;
        const status = args.status ?? 255;
        const data = args.data ?? 0;

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, number, true);
        view.setUint8( 1, lastCommandId, true);
        view.setUint8( 2, sequenceNumber, true);
        view.setUint8( 3, status, true);
        view.setUint32(4, data, true);

        return view;
    }

    function decode(dataview) {
        const dataPage       = dataview.getUint8(0, true);
        const lastCommandId  = dataview.getUint8(1, true);
        const sequenceNumber = dataview.getUint8(2, true);
        const status         = dataview.getUint8(3, true);
        const data           = dataview.getUint32(4, true);

        return {
            dataPage,
            lastCommandId,
            sequenceNumber,
            status,
            data,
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

function CommonPage80(args = {}) {
    // Common Page 80 (0x50) – Manufacturer's Identification
    const number = 80;

    const definitions = {
        hardwareRevision: {
            resolution: 1, unit: '', min: 0, max: 255, default: 0,
        },
        manufacturerId: {
            resolution: 1, unit: '', min: 0, max: 65535, default: 0,
        },
        modelNumber: {
            resolution: 1, unit: '', min: 0, max: 65535, default: 0,
        },
    };

    const data   = DataPage({definitions});
    const length = data.length;

    function encode(args = {}) {
        const hardwareRevision = data.encodeField('hardwareRevision', args.hardwareRevision);
        const manufacturerId   = data.encodeField('manufacturerId', args.manufacturerId);
        const modelNumber      = data.encodeField('modelNumber', args.modelNumber);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, number, true);
        view.setUint8( 1, 0xFF, true);
        view.setUint8( 2, 0xFF, true);
        view.setUint8( 3, hardwareRevision, true);
        view.setUint16(4, manufacturerId, true);
        view.setUint16(6, modelNumber, true);

        return view;
    }

    function decode(dataview) {
        // Bit 7 of the page byte is a change toggle on some profiles.
        const dataPage = dataview.getUint8(0, true) & 0x7F;
        const hardwareRevision = data.decodeField(
            'hardwareRevision', dataview.getUint8(3, true)
        );
        const manufacturerId = data.decodeField(
            'manufacturerId', dataview.getUint16(4, true)
        );
        const modelNumber = data.decodeField(
            'modelNumber', dataview.getUint16(6, true)
        );

        return {
            dataPage,
            hardwareRevision,
            manufacturerId,
            modelNumber,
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

function CommonPage81(args = {}) {
    // Common Page 81 (0x51) – Product Information
    // Supplemental 0xFF means the main byte is the version in tenths:
    // main 23 is version 2.3. A supplemental byte adds thousandths:
    // main 23 and supplemental 45 is version 2.345.
    const number = 81;

    const definitions = {
        softwareRevisionSupplemental: {
            resolution: 1, unit: '', min: 0, max: 254, invalid: 0xFF, default: 0xFF,
        },
        softwareRevision: {
            resolution: 1, unit: '', min: 0, max: 255, default: 0,
        },
        serialNumber: {
            resolution: 1, unit: '', min: 0, max: 0xFFFFFFFE, invalid: 0xFFFFFFFF, default: 0xFFFFFFFF,
        },
    };

    const data   = DataPage({definitions});
    const length = data.length;

    function encode(args = {}) {
        const softwareRevisionSupplemental = data.encodeField(
            'softwareRevisionSupplemental', args.softwareRevisionSupplemental
        );
        const softwareRevision = data.encodeField(
            'softwareRevision', args.softwareRevision
        );
        const serialNumber = data.encodeField('serialNumber', args.serialNumber);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8( 0, number, true);
        view.setUint8( 1, 0xFF, true);
        view.setUint8( 2, softwareRevisionSupplemental, true);
        view.setUint8( 3, softwareRevision, true);
        view.setUint32(4, serialNumber, true);

        return view;
    }

    function decode(dataview) {
        // Bit 7 of the page byte is a change toggle on some profiles.
        const dataPage = dataview.getUint8(0, true) & 0x7F;
        const softwareRevisionSupplemental = data.decodeField(
            'softwareRevisionSupplemental', dataview.getUint8(2, true)
        );
        const softwareRevision = data.decodeField(
            'softwareRevision', dataview.getUint8(3, true)
        );
        const serialNumber = data.decodeField(
            'serialNumber', dataview.getUint32(4, true)
        );

        return {
            dataPage,
            softwareRevisionSupplemental,
            softwareRevision,
            serialNumber,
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

function BatteryStatus() {
    // Bits 4-6 of the battery descriptive byte.
    function encode(status) {
        const value = existance(status, 'invalid');
        if(equals(value, 'new')) return 1;
        if(equals(value, 'good')) return 2;
        if(equals(value, 'ok')) return 3;
        if(equals(value, 'low')) return 4;
        if(equals(value, 'critical')) return 5;
        if(equals(value, 'charging')) return 6;
        if(equals(value, 'invalid')) return 7;
        return 0;
    }

    function decode(number) {
        if(equals(number, 1)) return 'new';
        if(equals(number, 2)) return 'good';
        if(equals(number, 3)) return 'ok';
        if(equals(number, 4)) return 'low';
        if(equals(number, 5)) return 'critical';
        if(equals(number, 6)) return 'charging';
        if(equals(number, 7)) return 'invalid';
        return 'reserved';
    }

    return Object.freeze({
        encode,
        decode,
    });
}

function CommonPage82(args = {}) {
    // Common Page 82 (0x52) – Battery Status
    // Bit 7 of byte 7 picks the operating-time step: 0 is 16 seconds, 1 is 2 seconds.
    // A coarse voltage of 0xF means the voltage is not valid.
    const number = 82;
    const operatingTimeInvalid = 0xFFFFFF;
    const voltageInvalid = 0xF;

    const length = 8;

    const batteryStatusField = BatteryStatus();

    function encodeIdentifier(args) {
        if(!exists(args.identifier) && !exists(args.batteryCount)) return 0xFF;
        const identifier   = Math.floor(clamp(0, 15, existance(args.identifier, 0)));
        const batteryCount = Math.floor(clamp(0, 15, existance(args.batteryCount, 0)));
        return (identifier << 4) + batteryCount;
    }

    function decodeIdentifier(byte) {
        if(equals(byte, 0xFF)) {
            return { identifier: undefined, batteryCount: undefined };
        }
        return {
            identifier: byte >> 4,
            batteryCount: byte & 0x0F,
        };
    }

    function encodeOperatingTime(seconds, resolution) {
        if(!exists(seconds)) return operatingTimeInvalid;
        const step = equals(resolution, 2) ? 2 : 16;
        return Math.floor(clamp(0, operatingTimeInvalid - 1, seconds / step));
    }

    function decodeOperatingTime(raw, resolution) {
        if(equals(raw, operatingTimeInvalid)) return undefined;
        return raw * resolution;
    }

    function encodeVoltage(voltage) {
        if(!exists(voltage)) return { coarse: voltageInvalid, fractional: 0xFF };
        const coarse = Math.floor(clamp(0, voltageInvalid - 1, voltage));
        const fractional = Math.round(clamp(0, 255, (voltage - coarse) * 256));
        return { coarse, fractional };
    }

    function decodeVoltage(coarse, fractional) {
        if(equals(coarse, voltageInvalid)) return undefined;
        return coarse + (fractional / 256);
    }

    function encode(args = {}) {
        const resolution = existance(args.operatingTimeResolution, 16);
        const identifier = encodeIdentifier(args);
        const operatingTime = encodeOperatingTime(args.operatingTime, resolution);
        const voltage = encodeVoltage(args.voltage);
        const status = batteryStatusField.encode(args.status);
        const resolutionBit = equals(resolution, 2) ? 1 : 0;
        const descriptive = voltage.coarse + (status << 4) + (resolutionBit << 7);

        const buffer = new ArrayBuffer(length);
        const view   = new DataView(buffer);

        view.setUint8(0, number, true);
        view.setUint8(1, 0xFF, true);
        view.setUint8(2, identifier, true);
        setUint24LE(view, 3, operatingTime);
        view.setUint8(6, voltage.fractional, true);
        view.setUint8(7, descriptive, true);

        return view;
    }

    function decode(dataview) {
        const dataPage = dataview.getUint8(0, true) & 0x7F;
        const identifier = decodeIdentifier(dataview.getUint8(2, true));
        const descriptive = dataview.getUint8(7, true);
        const operatingTimeResolution = nthBitToBool(descriptive, 7) ? 2 : 16;
        const operatingTime = decodeOperatingTime(
            getUint24LE(dataview, 3), operatingTimeResolution
        );
        const voltage = decodeVoltage(descriptive & 0x0F, dataview.getUint8(6, true));
        const status = batteryStatusField.decode((descriptive >> 4) & 0x07);

        return {
            dataPage,
            identifier: identifier.identifier,
            batteryCount: identifier.batteryCount,
            operatingTime,
            operatingTimeResolution,
            voltage,
            status,
        };
    }

    return Object.freeze({
        number,
        length,
        encode,
        decode,
    });
}

const common = {
    commonPage70: CommonPage70(),
    commonPage71: CommonPage71(),
    commonPage80: CommonPage80(),
    commonPage81: CommonPage81(),
    commonPage82: CommonPage82(),
};

export { DataPage, common };

