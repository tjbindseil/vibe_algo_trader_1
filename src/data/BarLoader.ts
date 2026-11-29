/**
 * BarLoader: loads historical OHLCV bars from CSV or JSON files.
 *
 * CSV format (with header): Timestamp,Open,High,Low,Close,Volume
 *   - timestamp is Unix milliseconds (UTC) or seconds (configurable)
 *   - numbers may be integers or decimals
 *   - columns must appear in exact order: Timestamp,Open,High,Low,Close,Volume
 *   - no header = not supported; CSV must have the exact header row
 *
 * This module is intentionally dependency-free and deterministic so it can
 * be used both locally and inside Docker without native builds.
 */
import { readFileSync, createReadStream } from 'node:fs';
import { createInterface } from 'node:readline';
import Decimal from 'decimal.js';
import { Bar, BarJson } from '../domain/models/Bar';
import { Price, Volume, Timestamp } from '../domain/types';

/**
 * Configuration for loading bars.
 */
export interface BarLoaderConfig {
    /** Symbol to assign to every loaded bar (default "BTCUSD"). */
    symbol?: string;
    /** Timestamp unit: 's' for seconds, 'ms' for milliseconds (default: 's') */
    timestampUnit?: 's' | 'ms';
    /** Optional start date (inclusive) as ISO datetime string. Bars before this are skipped. */
    startDate?: string;
    /** Optional end date (exclusive) as ISO datetime string. Bars at or after this are skipped. */
    endDate?: string;
}

/**
 * Parse an ISO 8601 datetime string into Unix milliseconds.
 * Throws a clear error if the string cannot be parsed.
 */
function parseIsoDate(dateStr: string): number {
    const ms = Date.parse(dateStr);
    if (Number.isNaN(ms)) {
        throw new Error(`Invalid ISO datetime string: ${dateStr}`);
    }
    return ms;
}

/**
 * Split a CSV line into fields, handling optional surrounding quotes.
 */
function splitCsvLine(line: string): string[] {
    return line.split(',').map((field) => {
        let f = field.trim();
        if (f.startsWith('"') && f.endsWith('"')) {
            f = f.slice(1, -1);
        }
        return f;
    });
}

/**
 * Normalize a symbol by stripping slashes (e.g. "BTC/USD" -> "BTCUSD").
 */
function normalizeSymbol(symbol: string): string {
    return symbol.replace(/\//g, '');
}

/**
 * Parse a single CSV row into a Bar.
 */
function parseCsvRow(
    row: Record<string, string>,
    config: BarLoaderConfig
): Bar | undefined {
    const timestampStr = row['timestamp'];
    const timestamp = Number(timestampStr);
    if (!Number.isFinite(timestamp)) {
        throw new Error(`Invalid CSV timestamp value: ${timestampStr}`);
    }

    const timestampMs =
        config.timestampUnit === 's' ? timestamp * 1000 : timestamp;

    // Filter by start/end dates if provided (compare against unix ms timestamp).
    if (config.startDate !== undefined) {
        const startMs = parseIsoDate(config.startDate);
        if (timestampMs < startMs) {
            return undefined;
        }
    }
    if (config.endDate !== undefined) {
        const endMs = parseIsoDate(config.endDate);
        if (timestampMs >= endMs) {
            return undefined;
        }
    }

    const open = new Decimal(row['open']) as Price;
    const high = new Decimal(row['high']) as Price;
    const low = new Decimal(row['low']) as Price;
    const close = new Decimal(row['close']) as Price;
    const volume = new Decimal(row['volume']) as Volume;

    let symbol: string;
    if (config.symbol !== undefined) {
        symbol = normalizeSymbol(config.symbol);
    } else {
        symbol = 'BTCUSD';
    }

    return {
        symbol,
        timestamp: timestampMs as Timestamp,
        open,
        high,
        low,
        close,
        volume,
    };
}

/**
 * CsvBarLoader parses a CSV string or file into an ordered array of bars.
 * Bars are returned sorted by ascending timestamp.
 */
export class CsvBarLoader {
    private readonly config: BarLoaderConfig;

    constructor(config: BarLoaderConfig = {}) {
        this.config = {
            symbol: config.symbol ?? 'BTCUSD',
            timestampUnit: config.timestampUnit ?? 's',
            startDate: config.startDate,
            endDate: config.endDate,
        };
    }

    /**
     * Load bars from a CSV file path.
     */
    loadFile(filePath: string): Bar[] {
        const content = readFileSync(filePath, 'utf-8');
        return this.parse(content);
    }

    /**
     * Parse bars from a raw CSV string.
     */
    parse(content: string): Bar[] {
        const lines = content
            .split(/\r?\n/)
            .map((l) => l.trim())
            .filter((l) => l.length > 0);

        if (lines.length === 0) {
            return [];
        }

        // First line must be exactly: Timestamp,Open,High,Low,Close,Volume
        const headerLine = lines[0];
        if (headerLine !== 'Timestamp,Open,High,Low,Close,Volume') {
            throw new Error(
                `Invalid CSV header. Expected: Timestamp,Open,High,Low,Close,Volume`
            );
        }

        const bars: Bar[] = [];
        for (let i = 1; i < lines.length; i++) {
            const fields = splitCsvLine(lines[i]);

            // Build rowData mapping column name -> value using fixed positions.
            // Columns must be in exact order: Timestamp,Open,High,Low,Close,Volume
            if (fields.length < 6) {
                throw new Error(
                    `Malformed CSV row at line ${i + 1}: expected 6 fields, got ${fields.length}`
                );
            }

            const rowData: Record<string, string> = {
                timestamp: fields[0],
                open: fields[1],
                high: fields[2],
                low: fields[3],
                close: fields[4],
                volume: fields[5],
            };

            const bar = parseCsvRow(rowData, this.config);
            if (bar !== undefined) bars.push(bar);
        }

        // Sort bars by ascending timestamp
        bars.sort((a, b) => a.timestamp - b.timestamp);
        return bars;
    }

    /**
     * Load bars from an array of JSON objects.
     */
    static fromJson(jsonBars: BarJson[], config: BarLoaderConfig = {}): Bar[] {
        const symbol = config.symbol ?? 'BTCUSD';
        const timestampUnit = config.timestampUnit ?? 's';
        const bars = jsonBars.map((b) => {
            const timestamp = Number(b.timestamp);
            const timestampMs =
                timestampUnit === 's' ? timestamp * 1000 : timestamp;
            return {
                symbol: b.symbol ?? symbol,
                timestamp: timestampMs as Timestamp,
                open: new Decimal(b.open) as Price,
                high: new Decimal(b.high) as Price,
                low: new Decimal(b.low) as Price,
                close: new Decimal(b.close) as Price,
                volume: new Decimal(b.volume) as Volume,
            };
        });
        bars.sort((a, b) => a.timestamp - b.timestamp);
        return bars;
    }

    /**
     * Stream bars from a CSV file path (lazy loading).
     *
     * @returns AsyncGenerator yielding Bar objects in chronological order
     */
    async *streamFile(filePath: string): AsyncGenerator<Bar> {
        const lineReader = createInterface({
            input: createReadStream(filePath),
            crlfDelay: Infinity,
        });

        let lineNumber = 0;

        for await (const line of lineReader) {
            lineNumber++;
            const trimmedLine = line.trim();
            if (trimmedLine.length === 0) continue;

            // First line must be exactly: Timestamp,Open,High,Low,Close,Volume
            if (lineNumber === 1) {
                if (trimmedLine !== 'Timestamp,Open,High,Low,Close,Volume') {
                    throw new Error(
                        `Invalid CSV header. Expected: Timestamp,Open,High,Low,Close,Volume`
                    );
                }
                continue;
            }

            const fields = splitCsvLine(trimmedLine);
            if (fields.length < 6) {
                throw new Error(
                    `Malformed CSV row at line ${lineNumber}: expected 6 fields, got ${fields.length}`
                );
            }

            const rowData: Record<string, string> = {
                timestamp: fields[0],
                open: fields[1],
                high: fields[2],
                low: fields[3],
                close: fields[4],
                volume: fields[5],
            };

            const bar = parseCsvRow(rowData, this.config);
            if (bar !== undefined) yield bar;
        }
    }
}
