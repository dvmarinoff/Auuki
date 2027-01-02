import { equals, dataviewToArray, nthBitToBool, xor } from '../../src/functions.js';
import { ids, events, channelTypes, values, keys } from '../../src/ant/constants.js';
import { DataPage, common } from '../../src/ant/common.js';
import { fec } from '../../src/ant/fec.js';
import { hr } from '../../src/ant/hr.js';
import { pm } from '../../src/ant/pm.js';

global.console = {
    log: jest.fn(),
    error: console.error,
    warn: console.warn,
};

describe('DataPage', () => {
    const definitions = {
        value1: {
            resolution: 1, offset: 0, unit: '', min: 0, max: 10, invalid: 255, default: 0
        },
        value2: {
            resolution: 0.1, offset: 0, unit: '', min: 0, max: 10, invalid: 255, default: 1
        },
        // input value is between 1 and 20
        // ouput value is between 100 and 200
        value3: {
            resolution: 0.1, offset: 10, unit: '', min: 0, max: 20, invalid: 255, default: 1
        },
    };

    const dataPage = DataPage({definitions});

    describe('length', () => {
        test('length', () => {
            expect(dataPage.length).toEqual(8);
        });
    });

    describe('applyResolution', () => {
        test('basic', () => {
            expect(dataPage.applyResolution('value1', 1)).toEqual(1);
        });

        test('with resolution', () => {
            expect(dataPage.applyResolution('value2', 1)).toEqual(10);
        });
    });

    describe('removeResolution', () => {
        test('basic', () => {
            expect(dataPage.removeResolution('value1', 1)).toEqual(1);
        });

        test('with resolution', () => {
            expect(dataPage.removeResolution('value2', 100)).toEqual(10);
        });
    });

    describe('applyOffset', () => {
        test('with offset', () => {
            expect(dataPage.applyOffset('value3', 1)).toEqual(110);
        });
    });

    describe('removeOffset', () => {
        test('with offset', () => {
            expect(dataPage.removeOffset('value3', 110)).toEqual(1);
        });
    });

    describe('encodeField', () => {
        test('basic', () => {
            expect(dataPage.encodeField('value1', 1)).toEqual(1);
        });

        test('input under min', () => {
            expect(dataPage.encodeField('value1', -1)).toEqual(0);
        });

        test('input over max', () => {
            expect(dataPage.encodeField('value1', 11)).toEqual(10);
        });

        test('with offset', () => {
            expect(dataPage.encodeField('value3', 1, dataPage.applyOffset)).toEqual(110);
        });
    });

    describe('decodeField', () => {
        test('basic', () => {
            expect(dataPage.decodeField('value1', 1)).toEqual(1);
        });

        test('with offset', () => {
            expect(dataPage.decodeField('value3', 110, dataPage.removeOffset)).toEqual(1);
        });
    });

});

describe('Data Page 70 - Request Data Page', () => {

    describe('encode', () => {
        test('default', () => {
            const msg = common.commonPage70.encode();
            expect(dataviewToArray(msg)).toEqual([70, 255,0, 255,255, 1, 71, 1]);
        });

    });

    describe('decode', () => {
        test('default', () => {
            const view = common.commonPage70.encode();
            const res = common.commonPage70.decode(view);
            expect(res).toEqual({
                dataPage: 70,
                slaveSerialNumber: 0xFF,
                descriptor: 0xFFFF,
                requestedTransmission: 1,
                requestedPageNumber: 71,
                commandType: 1,
            });
        });
    });
});

describe('Data Page 71 - Command Status', () => {

    describe('encode', () => {
        test('default', () => {
            const msg = common.commonPage71.encode({lastCommandId: 49});
            expect(dataviewToArray(msg)).toEqual([71, 49, 0, 255, 0,0,0,0]);
        });

    });

    describe('decode', () => {
        test('default', () => {
            const view = common.commonPage71.encode({lastCommandId: 49});
            const res = common.commonPage71.decode(view);
            expect(res).toEqual({
                dataPage: 71,
                lastCommandId: 49,
                sequenceNumber: 0,
                status: 255,
                data: 0
                // data0: 0,
                // data1: 0,
                // data2: 0,
                // data3: 0,
            });
        });
    });
});

describe('Data Page 80 - Manufacturer\'s Identification', () => {
    const tacx = {
        hardwareRevision: 3,
        manufacturerId: 89,
        modelNumber: 2800,
    };

    function viewFrom(bytes) {
        return new DataView(new Uint8Array(bytes).buffer);
    }

    describe('encode', () => {
        test('default', () => {
            const msg = common.commonPage80.encode();
            expect(dataviewToArray(msg)).toEqual([80, 255, 255, 0, 0, 0, 0, 0]);
        });

        test('manufacturer and model', () => {
            const msg = common.commonPage80.encode(tacx);
            expect(dataviewToArray(msg)).toEqual([80, 255, 255, 3, 89, 0, 240, 10]);
        });
    });

    describe('decode', () => {
        test('round trip', () => {
            const view = common.commonPage80.encode(tacx);
            expect(common.commonPage80.decode(view)).toEqual({
                dataPage: 80,
                hardwareRevision: 3,
                manufacturerId: 89,
                modelNumber: 2800,
            });
        });

        test('the page-change toggle does not hide the page', () => {
            const view = viewFrom([80 | 0x80, 255, 255, 3, 89, 0, 240, 10]);
            const expected = {
                dataPage: 80,
                hardwareRevision: 3,
                manufacturerId: 89,
                modelNumber: 2800,
            };
            expect(common.commonPage80.decode(view)).toEqual(expected);
            expect(fec.decode(view)).toEqual(expected);
            expect(hr.decode(view)).toEqual(expected);
            expect(pm.decode(view)).toEqual(expected);
        });
    });
});

describe('Data Page 81 - Product Information', () => {
    const product = {
        softwareRevisionSupplemental: 45,
        softwareRevision: 23,
        serialNumber: 123456789,
    };

    function viewFrom(bytes) {
        return new DataView(new Uint8Array(bytes).buffer);
    }

    describe('encode', () => {
        test('default', () => {
            const msg = common.commonPage81.encode();
            expect(dataviewToArray(msg)).toEqual([81, 255, 255, 0, 255, 255, 255, 255]);
        });

        test('revision and serial number', () => {
            const msg = common.commonPage81.encode(product);
            expect(dataviewToArray(msg)).toEqual([81, 255, 45, 23, 21, 205, 91, 7]);
        });
    });

    describe('decode', () => {
        test('round trip', () => {
            const view = common.commonPage81.encode(product);
            expect(common.commonPage81.decode(view)).toEqual({
                dataPage: 81,
                softwareRevisionSupplemental: 45,
                softwareRevision: 23,
                serialNumber: 123456789,
            });
        });

        test('an unused supplemental byte stays unused', () => {
            const view = common.commonPage81.encode({
                softwareRevision: 23,
                serialNumber: 123456789,
            });
            expect(common.commonPage81.decode(view)).toEqual({
                dataPage: 81,
                softwareRevisionSupplemental: undefined,
                softwareRevision: 23,
                serialNumber: 123456789,
            });
        });

        test('the page-change toggle does not hide the page', () => {
            const view = viewFrom([81 | 0x80, 255, 45, 23, 21, 205, 91, 7]);
            const expected = {
                dataPage: 81,
                softwareRevisionSupplemental: 45,
                softwareRevision: 23,
                serialNumber: 123456789,
            };
            expect(common.commonPage81.decode(view)).toEqual(expected);
            expect(fec.decode(view)).toEqual(expected);
            expect(hr.decode(view)).toEqual(expected);
            expect(pm.decode(view)).toEqual(expected);
        });
    });
});

describe('Data Page 82 - Battery Status', () => {
    function viewFrom(bytes) {
        return new DataView(new Uint8Array(bytes).buffer);
    }

    describe('encode', () => {
        test('default', () => {
            const msg = common.commonPage82.encode();
            expect(dataviewToArray(msg)).toEqual([82, 255, 255, 255, 255, 255, 255, 127]);
        });

        test('voltage, status, and 16 second operating time', () => {
            const msg = common.commonPage82.encode({
                operatingTime: 18874352,
                operatingTimeResolution: 16,
                voltage: 3.984375,
                status: 'ok',
            });
            expect(dataviewToArray(msg)).toEqual([82, 255, 255, 255, 255, 17, 252, 51]);
        });

        test('a zero identifier is the right pedal, not an unused byte', () => {
            const msg = common.commonPage82.encode({
                identifier: 0,
                batteryCount: 2,
                operatingTime: 0,
                operatingTimeResolution: 2,
                voltage: 2.5,
                status: 'low',
            });
            expect(dataviewToArray(msg)).toEqual([82, 255, 2, 0, 0, 0, 128, 194]);
        });
    });

    describe('decode', () => {
        test('the worked example', () => {
            const view = viewFrom([82, 255, 255, 255, 255, 17, 252, 51]);
            expect(common.commonPage82.decode(view)).toEqual({
                dataPage: 82,
                identifier: undefined,
                batteryCount: undefined,
                operatingTime: 18874352,
                operatingTimeResolution: 16,
                voltage: 3.984375,
                status: 'ok',
            });
        });

        test('round trip keeps a new battery and a 2 second step', () => {
            const battery = {
                identifier: 1,
                batteryCount: 2,
                operatingTime: 32,
                operatingTimeResolution: 2,
                voltage: 3,
                status: 'new',
            };
            const view = common.commonPage82.encode(battery);
            expect(common.commonPage82.decode(view)).toEqual({
                dataPage: 82,
                ...battery,
            });
        });

        test('the page-change toggle does not hide the page', () => {
            const view = viewFrom([82 | 0x80, 255, 255, 255, 255, 17, 252, 51]);
            const expected = common.commonPage82.decode(viewFrom([82, 255, 255, 255, 255, 17, 252, 51]));
            expect(common.commonPage82.decode(view)).toEqual(expected);
            expect(fec.decode(view)).toEqual(expected);
            expect(hr.decode(view)).toEqual(expected);
            expect(pm.decode(view)).toEqual(expected);
        });
    });
});
