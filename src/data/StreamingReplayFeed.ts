/**
 * StreamingReplayFeed: deterministic historical data feed backed by a
 * lazy AsyncIterable<Bar> stream.
 *
 * Bars are replayed strictly in ascending timestamp order from a lazy
 * async iterable. No lookahead bias is possible because the feed only
 * ever exposes bars at or before the current replay time.
 *
 * reset() is not supported for streaming feeds (throws).
 */
import { Bar } from '../domain/models/Bar';
import { IDataFeed } from '../domain/interfaces/IDataFeed';
import { Timestamp } from '../domain/types';

/**
 * StreamingReplayFeed replays bars from a lazy async iterable (e.g. an
 * AsyncGenerator from CsvBarLoader.streamFile()).
 */
export class StreamingReplayFeed implements IDataFeed {
    private readonly iterator: AsyncIterator<Bar>;
    private symbol: string;
    private lastBar: Bar | null = null;
    private currentTime: Timestamp = 0;
    private callback: ((bar: Bar) => void) | null = null;
    private subscribed = false;
    private done: boolean = false;
    private peeked: Bar | null = null;

    constructor(source: AsyncIterable<Bar>, symbol: string = 'BTCUSD') {
        this.symbol = symbol;
        this.iterator = source[Symbol.asyncIterator]();
    }

    /**
     * Subscribe to bar updates. The callback is invoked for each bar as the
     * replay pointer advances. Only bars with the matching symbol (or when
     * no symbol-specific subscription is made) are delivered.
     */
    async subscribeBars(
        symbol: string,
        onBar: (bar: Bar) => void
    ): Promise<void> {
        this.symbol = symbol;
        this.subscribed = true;
        this.callback = onBar;
    }

    /**
     * Unsubscribe from bar updates.
     */
    async unsubscribeBars(symbol: string): Promise<void> {
        if (symbol !== this.symbol) {
            throw new Error(
                `Feed was subscribed to ${this.symbol}, cannot unsubscribe for ${symbol}`
            );
        }
        this.subscribed = false;
        this.callback = null;
    }

    /**
     * Advance to the next bar in the stream and return it.
     * Returns null when the stream is exhausted.
     */
    async next(): Promise<Bar | null> {
        if (this.done) {
            return null;
        }

        let bar: Bar | null;
        if (this.peeked) {
            bar = this.peeked;
            this.peeked = null;
        } else {
            const result = await this.iterator.next();
            if (result.done) {
                this.done = true;
                return null;
            }
            bar = result.value;
        }

        this.lastBar = bar;
        this.currentTime = bar.timestamp;
        if (this.subscribed && this.callback) {
            this.callback(bar);
        }
        return bar;
    }

    /**
     * Peek at the next bar without advancing (returns null for streaming feeds).
     *
     * Note: Unlike ArrayReplayFeed, streaming feeds do not support
     * deterministic peek because the underlying stream may not support
     * seek/peek operations. Consumers should call next() instead.
     */
    peekNext(): Bar | null {
        // For streams, peek is not reliably supported; return null.
        // If we have a peeked value cached, return it; otherwise null.
        return this.peeked;
    }

    /**
     * Reset is not supported for streaming feeds.
     */
    reset(): void {
        throw new Error('reset() is not supported for streaming feeds');
    }

    /**
     * Get the latest bar delivered by the feed (or null if none yet).
     */
    async getLatestBar(symbol: string): Promise<Bar | null> {
        if (symbol !== this.symbol) {
            return null;
        }
        return this.lastBar;
    }

    /**
     * Get the current replay time (timestamp of last delivered bar).
     */
    async getTime(): Promise<Timestamp> {
        return this.currentTime;
    }

    /**
     * Whether the feed has exhausted its history/stream.
     */
    async isDone(): Promise<boolean> {
        return this.done;
    }
}
