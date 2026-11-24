/**
 * Simple Moving Average Crossover Strategy (SMA).
 *
 * Two SMAs are computed over the close price:
 *   fastSMA = SMA(close, windowFast)
 *   slowSMA = SMA(close, windowSlow)
 *
 * Signals (only when both SMAs are populated):
 *   BUY  when fastSMA crosses from <= slowSMA to > slowSMA
 *   SELL when fastSMA crosses from >= slowSMA to < slowSMA
 *
 * BUY signal quantity is calculated as 2% of current USD balance / current price.
 * SELL signal quantity uses the current BTC position size.
 *
 * No lookahead: only bars up to and including the current bar are used.
 */

import Decimal from 'decimal.js';
import { Bar } from '../domain/models/Bar';
import { Price, Timestamp, Volume } from '../domain/types';
import { Signal, IStrategy } from '../domain/interfaces/IStrategy';
import { BaseStrategy } from './BaseStrategy';
import { SimulatedBroker } from '../execution/SimulatedBroker';

function simpleMovingAverage(prices: number[], window: number): Decimal {
    if (window <= 0 || prices.length < window) {
        return new Decimal(0);
    }
    const windowSlice = prices.slice(prices.length - window);
    const sum = windowSlice.reduce((acc, p) => acc.add(p), new Decimal(0));
    return sum.div(window);
}

export class MovingAverageCrossover extends BaseStrategy {
    private readonly fastWindow: number;
    private readonly slowWindow: number;
    private readonly prices: number[] = [];
    private prevFast: Decimal | null = null;
    private prevSlow: Decimal | null = null;

    constructor(fastWindow: number = 10, slowWindow: number = 30) {
        super('SMA Crossover');
        this.fastWindow = fastWindow;
        this.slowWindow = slowWindow;
    }

    init(): void {
        this.prices.length = 0;
        this.prevFast = null;
        this.prevSlow = null;
    }

    onBar(bar: Bar, broker: SimulatedBroker): Signal[] {
        // Maintain sliding window of only the last slowWindow prices
        this.prices.push(Number(bar.close));
        if (this.prices.length > this.slowWindow) {
            this.prices.shift();
        }

        // Not enough data for both SMAs yet.
        if (this.prices.length < this.slowWindow) {
            return [];
        }

        const fast = simpleMovingAverage(this.prices, this.fastWindow);
        const slow = simpleMovingAverage(this.prices, this.slowWindow);

        let signals: Signal[] = [];

        if (this.prevFast && this.prevSlow) {
            const crossedUp = this.prevFast.lte(this.prevSlow) && fast.gt(slow);
            const crossedDown =
                this.prevFast.gte(this.prevSlow) && fast.lt(slow);

            if (crossedUp) {
                // BUY: 2% of current USD balance
                const availableUsd = broker.balances.usd.toNumber();
                const price = bar.close.toNumber();
                const qty = (availableUsd * 0.02) / price;
                signals.push({
                    symbol: bar.symbol,
                    side: 'BUY',
                    type: 'MARKET',
                    quantity: qty,
                    timestamp: bar.timestamp,
                    reason: `SMA ${this.fastWindow} crossed above SMA ${this.slowWindow} (${fast.toString()} > ${slow.toString()})`,
                });
            } else if (crossedDown) {
                // SELL: use current BTC position
                const position = broker.positions.get(bar.symbol);
                if (position) {
                    const qty = position.btcAmount.toNumber();
                    if (qty > 0) {
                        signals.push({
                            symbol: bar.symbol,
                            side: 'SELL',
                            type: 'MARKET',
                            quantity: qty,
                            timestamp: bar.timestamp,
                            reason: `SMA ${this.fastWindow} crossed below SMA ${this.slowWindow} (${fast.toString()} < ${slow.toString()})`,
                        });
                    }
                }
            }
        }

        this.prevFast = fast;
        this.prevSlow = slow;

        return signals;
    }

    onFinish(): void {
        // Nothing to flush; last state is already processed.
    }
}
