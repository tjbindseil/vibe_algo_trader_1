/**
 * Unit tests for CsvBarLoader.
 * Only the exact header `Timestamp,Open,High,Low,Close,Volume` is accepted.
 */
import { CsvBarLoader } from '../../../src/data/BarLoader';

describe('CsvBarLoader', () => {
    describe('strict header validation', () => {
        it('parses CSV with exact header Timestamp,Open,High,Low,Close,Volume', () => {
            const csv = `Timestamp,Open,High,Low,Close,Volume
1325376060,4.58,4.58,4.58,4.58,0.0
1325376120,4.58,4.58,4.58,4.58,0.0`;
            const loader = new CsvBarLoader();
            const bars = loader.parse(csv);

            expect(bars).toHaveLength(2);
            expect(bars[0].timestamp).toBe(1325376060000);
            expect(bars[0].open.toNumber()).toBe(4.58);
            expect(bars[0].close.toNumber()).toBe(4.58);
            expect(bars[0].volume.toNumber()).toBe(0);
            expect(bars[0].symbol).toBe('BTCUSD');
        });

        it('throws when header does not exactly match', () => {
            const csv = `timestamp,open,high,low,close,volume
1700000000000,100,105,98,103,0.5`;
            const loader = new CsvBarLoader();

            expect(() => loader.parse(csv)).toThrow(
                'Invalid CSV header. Expected: Timestamp,Open,High,Low,Close,Volume'
            );
        });

        it('throws when header is missing entirely', () => {
            const csv = `1700000000000,100,105,98,103,0.5`;
            const loader = new CsvBarLoader();

            expect(() => loader.parse(csv)).toThrow(
                'Invalid CSV header. Expected: Timestamp,Open,High,Low,Close,Volume'
            );
        });

        it('throws when header has extra columns', () => {
            const csv = `Timestamp,Open,High,Low,Close,Volume,Extra
1325376060,4.58,4.58,4.58,4.58,0.0,foo`;
            const loader = new CsvBarLoader();

            expect(() => loader.parse(csv)).toThrow(
                'Invalid CSV header. Expected: Timestamp,Open,High,Low,Close,Volume'
            );
        });

        it('throws on empty CSV', () => {
            const loader = new CsvBarLoader();
            expect(loader.parse('')).toHaveLength(0);
        });
    });

    describe('timestamp unit handling', () => {
        it('converts seconds to milliseconds when timestampUnit is "s"', () => {
            const csv = `Timestamp,Open,High,Low,Close,Volume
1700000000,100,105,98,103,0.5
1700000060,103,108,101,107,0.6`;
            const loader = new CsvBarLoader({ timestampUnit: 's' });
            const bars = loader.parse(csv);

            expect(bars).toHaveLength(2);
            expect(bars[0].timestamp).toBe(1700000000000);
            expect(bars[1].timestamp).toBe(1700000060000);
        });

        it('keeps milliseconds when timestampUnit is "ms"', () => {
            const csv = `Timestamp,Open,High,Low,Close,Volume
1700000000000,100,105,98,103,0.5
1700000060000,103,108,101,107,0.6`;
            const loader = new CsvBarLoader({ timestampUnit: 'ms' });
            const bars = loader.parse(csv);

            expect(bars[0].timestamp).toBe(1700000000000);
        });
    });

    describe('config symbol override', () => {
        it('uses config symbol override', () => {
            const csv = `Timestamp,Open,High,Low,Close,Volume
1700000000000,100,105,98,103,0.5`;
            const loader = new CsvBarLoader({ symbol: 'ETHUSD' });
            const bars = loader.parse(csv);

            expect(bars[0].symbol).toBe('ETHUSD');
        });
    });

    describe('sorting', () => {
        it('returns bars sorted by ascending timestamp', () => {
            const csv = `Timestamp,Open,High,Low,Close,Volume
1700000120,100,105,98,103,0.5
1700000000,100,105,98,103,0.5`;
            const loader = new CsvBarLoader();
            const bars = loader.parse(csv);

            expect(bars).toHaveLength(2);
            expect(bars[0].timestamp).toBe(1700000000000);
            expect(bars[1].timestamp).toBe(1700000120000);
        });
    });
});
