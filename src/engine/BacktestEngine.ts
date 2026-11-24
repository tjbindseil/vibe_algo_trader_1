import { IDataFeed } from '../domain/interfaces/IDataFeed';
import { Bar } from '../domain/models/Bar';
import { IStrategy, Signal } from '../domain/interfaces/IStrategy';
import { SimulatedBroker } from '../execution/SimulatedBroker';
import { MetricsCalculator } from './MetricsCalculator';
import { EquitySnapshot, BacktestResult } from './types';
import { Price, Volume } from '../domain/types';
import Decimal from 'decimal.js';

/**
 * BacktestEngine: orchestrates the backtest loop.
 *
 * Flow:
 *   for each bar in ReplayFeed (chronological order):
 *     - strategy.onBar(bar) -> signals
 *     - for each signal: place order + execute through SimulatedBroker
 *     - record equity snapshot after each bar
 *
 * Memory note: only a bounded ring buffer of the most recent equity
 * snapshots is retained, and max drawdown is tracked incrementally, so
 * memory stays constant regardless of the number of bars streamed.
 */
export class BacktestEngine {
    private readonly replayFeed: IDataFeed;
    private readonly broker: SimulatedBroker;
    private readonly strategy: IStrategy;
    private readonly metricsCalculator: MetricsCalculator;
    private readonly equityRing: EquitySnapshot[] = [];
    private readonly equityRingSize: number;
    private totalBarsProcessed: number = 0;
    private initialUsd: Decimal = new Decimal(0);
    private initialBtc: Decimal = new Decimal(0);
    private runningPeak: Decimal = new Decimal(0);
    private maxDrawdown: Decimal = new Decimal(0);

    constructor(
        replayFeed: IDataFeed,
        broker: SimulatedBroker,
        strategy: IStrategy,
        metricsCalculator: MetricsCalculator,
        equityRingSize: number = 5
    ) {
        this.replayFeed = replayFeed;
        this.broker = broker;
        this.strategy = strategy;
        this.metricsCalculator = metricsCalculator;
        this.equityRingSize = Math.max(1, equityRingSize);
    }

    async run(): Promise<BacktestResult> {
        this.strategy.init?.();

        // Capture starting balances before the loop
        const initial = await this.broker.getBalances();
        this.initialUsd = initial.usd as Decimal;
        this.initialBtc = initial.btc as Decimal;
        this.runningPeak = this.initialUsd;
        this.maxDrawdown = new Decimal(0);

        // Initial equity at the very first bar close (we'll set after first bar)
        let firstBarClose: Decimal | null = null;

        while (true) {
            const bar = await this.replayFeed.next();
            if (!bar) break;

            if (firstBarClose === null) {
                firstBarClose = bar.close;
            }

            // print every 45 days
            if (bar.timestamp % (45 * 24 * 60 * 60 * 1000) === 0) {
                console.log(`backtesting @ ${new Date(bar.timestamp)}`);
            }

            this.totalBarsProcessed++;

            const signals: Signal[] = this.strategy.onBar(bar, this.broker);

            for (const signal of signals) {
                await this.executeSignal(signal, bar);
            }

            const balance = await this.broker.getBalances();
            const equity = balance.usd.add(balance.btc.mul(bar.close));

            // Incremental max drawdown tracking
            if (equity.gt(this.runningPeak)) {
                this.runningPeak = equity;
            }
            const drawdown = this.runningPeak.sub(equity);
            if (drawdown.gt(this.maxDrawdown)) {
                this.maxDrawdown = drawdown;
            }

            // Bounded ring buffer of the most recent snapshots
            this.equityRing.push({
                timestamp: bar.timestamp,
                equity,
                btcBalance: balance.btc,
                usdBalance: balance.usd,
                totalFees: new Decimal(0),
            });
            if (this.equityRing.length > this.equityRingSize) {
                this.equityRing.shift();
            }
        }

        this.strategy.onFinish?.();

        const markPrice = firstBarClose ?? new Decimal(0);
        const initialEquity = this.initialUsd.add(
            this.initialBtc.mul(markPrice)
        );

        const finalEquity =
            this.equityRing.length > 0
                ? this.equityRing[this.equityRing.length - 1].equity
                : initialEquity;

        const ledger = await this.broker.getLedger();
        const totalFeesPaid = this.metricsCalculator.computeTotalFees(ledger);
        const fills = await this.broker.listFills();

        const maxDrawdownPct = this.runningPeak.gt(0)
            ? this.maxDrawdown.div(this.runningPeak).mul(100)
            : new Decimal(0);

        return this.metricsCalculator.calculateResults({
            initialUsd: initialEquity,
            finalEquity,
            equityCurve: this.equityRing,
            totalFeesPaid,
            tradeCount: fills.length,
            maxDrawdownPct,
            totalBarsProcessed: this.totalBarsProcessed,
        });
    }

    private async executeSignal(signal: Signal, bar: Bar): Promise<void> {
        const { symbol, side, type, quantity, price, timestamp } = signal;

        // For MARKET orders, use the current bar close as reference price.
        // For LIMIT orders, use the explicit price from the signal.
        const orderPrice =
            type === 'LIMIT' && price !== undefined
                ? new Decimal(price)
                : bar.close;

        const order = {
            id: `order-${Date.now()}-${Math.random()}`,
            symbol,
            side: side as 'BUY' | 'SELL',
            type: type as 'MARKET' | 'LIMIT',
            quantity: new Decimal(quantity) as Volume,
            price: orderPrice,
            status: 'PENDING' as const,
            createdAt: timestamp,
            updatedAt: timestamp,
            filledQuantity: new Decimal(0) as Volume,
            averageFillPrice: undefined,
        };

        const placedOrder = await this.broker.placeOrder(order);
        await this.broker.executeOrder(placedOrder, bar.close, bar.volume);
    }

    getEquityCurve(): EquitySnapshot[] {
        return [...this.equityRing];
    }
}
