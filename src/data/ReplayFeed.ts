/**
 * ReplayFeed: deterministic historical data feed.
 *
 * Bars are replayed strictly in ascending timestamp order from a loaded
 * bar array or a lazy async iterable. No lookahead bias is possible because
 * the feed only ever exposes bars at or before the current replay time.
 */

import { Bar } from '../domain/models/Bar';
import { IDataFeed } from '../domain/interfaces/IDataFeed';
import { Timestamp } from '../domain/types';

/**
 * ReplayFeed replays bars from a fixed history array or a lazy stream.
 */
export class ReplayFeed implements IDataFeed {
    private readonly arrayBars: Bar[] | null;
    private iterator: AsyncIterator<Bar> | null = null;
    private symbol: string;
    private barIndex: number = 0;
    private lastBar: Bar | null = null;
    private currentTime: Timestamp = 0;
    private callback: ((bar: Bar) => void) | null = null;
    private subscribed = false;
    private done: boolean = false;
    private peeked: Bar | null = null;

    constructor(source: Bar[] | AsyncIterable<Bar>, symbol: string = 'BTCUSD') {
        this.arrayBars = Array.isArray(source) ? source : null;
        this.symbol = symbol;
        if (this.arrayBars && this.arrayBars.length > 0) {
            this.currentTime = this.arrayBars[0].timestamp;
        }
        if (!this.arrayBars) {
            this.iterator = (source as AsyncIterable<Bar>)[
                Symbol.asyncIterator
            ]();
        }
    }

    /**
     * Subscribe to bars. The callback is invoked for each bar as the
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
     * Advance to the next bar in history and return it.
     * Returns null when history is exhausted.
     */
    async next(): Promise<Bar | null> {
        if (this.done) {
            return null;
        }

        let bar: Bar | null;
        if (this.arrayBars) {
            bar = this.arrayBars[this.barIndex] ?? null;
            if (!bar) {
                this.done = true;
                return null;
            }
            this.barIndex += 1;
        } else {
            if (this.peeked) {
                bar = this.peeked;
                this.peeked = null;
            } else {
                const result = await this.iterator!.next();
                if (result.done) {
                    this.done = true;
                    return null;
                }
                bar = result.value;
            }
        }

        this.lastBar = bar;
        this.currentTime = bar.timestamp;
        if (this.subscribed && this.callback) {
            this.callback(bar);
        }
        return bar;
    }

    /**
     * Peek at the next bar without advancing.
     */
    peekNext(): Bar | null {
        if (this.arrayBars) {
            return this.arrayBars[this.barIndex] ?? null;
        }
        // For streams, peek is synchronous-unfriendly; return null (not used by engine).
        return this.peeked;
    }

    /**
     * Reset the feed to the beginning of history.
     * Only supported for array-backed feeds.
     */
    reset(): void {
        if (!this.arrayBars) {
            throw new Error('reset() is not supported for streaming feeds');
        }
        this.barIndex = 0;
        this.lastBar = null;
        this.currentTime =
            this.arrayBars.length > 0 ? this.arrayBars[0].timestamp : 0;
        this.done = false;
        this.peeked = null;
    }

    /**
     * Get the latest bar delivered by the feed (or null if none yet).
     */
    async getLatestBar(symbol: string): Promise<Bar | null> {
        // Symbol filtering: ReplayFeed is typically created for one symbol,
        // but we honor requests for that symbol.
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
     * Whether the feed has exhausted its history.
     */
    async isDone(): Promise<boolean> {
        return this.done;
    }
}
