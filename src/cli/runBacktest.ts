import { StreamingReplayFeed } from '../data/StreamingReplayFeed';
import { CsvBarLoader } from '../data/BarLoader';
import { MovingAverageCrossover } from '../strategy/MovingAverageCrossover';
import { BacktestEngine } from '../engine/BacktestEngine';
import { MetricsCalculator } from '../engine/MetricsCalculator';
import { BrokerConfig, SimulatedBroker } from '../execution/SimulatedBroker';

/**
 * CLI Runner: executes backtest from CSV file and outputs metrics.
 */
export async function main(args: string[]): Promise<void> {
    if (args.length < 1) {
        console.error(
            'Usage: node dist/cli/runBacktest.js <path-to-csv-bars> [initialBTC=1.0] [initialUSD=10000.0] [startDate=ISO_datetime] [endDate=ISO_datetime]'
        );
        process.exit(1);
    }

    const csvPath = args[0];
    let initialBTCStr = args[1];
    let initialUSDStr = args[2];
    let startDateStr = '';
    let endDateStr = '';

    console.log(`args.len is: ${args.length}`);
    console.log('args is: ', args);

    // Optional arguments: initialBTC, initialUSD, startDate, endDate
    if (args.length >= 1) {
        initialBTCStr = args[1];
    }
    if (args.length >= 2) {
        initialUSDStr = args[2];
    }
    if (args.length >= 3) {
        startDateStr = args[3];
    }
    if (args.length >= 4) {
        endDateStr = args[4];
    }

    const initialBTC = initialBTCStr ? parseFloat(initialBTCStr) : 1.0;
    const initialUSD = initialUSDStr ? parseFloat(initialUSDStr) : 10000.0;

    // Validate start/end dates if both provided: end must be strictly after start.
    if (startDateStr && endDateStr) {
        const startMs = new Date(startDateStr).getTime();
        const endMs = new Date(endDateStr).getTime();
        if (!Number.isFinite(startMs) || !Number.isFinite(endMs)) {
            throw new Error(
                'Start and end date must be valid ISO datetime strings.'
            );
        }
        if (endMs <= startMs) {
            throw new Error(
                `End date (${endDateStr}) must be strictly after start date (${startDateStr}).`
            );
        }
    }

    console.log(`startDateStr is: ${startDateStr}`);

    const loader = new CsvBarLoader({
        symbol: 'BTCUSD',
        timestampUnit: 's',
        startDate: startDateStr,
        endDate: endDateStr,
    });

    // Initialize broker with starting balances
    const brokerConfig: BrokerConfig = {
        initialUsd: initialUSD,
        initialBtc: initialBTC,
        symbol: 'BTCUSD',
    };
    const simulatedBroker = new SimulatedBroker(brokerConfig);

    // Initialize SMA crossover strategy (fast=10, slow=30).
    const strategy = new MovingAverageCrossover(10, 30);

    // Initialize metrics calculator
    const metricsCalculator = new MetricsCalculator();

    // Initialize backtest engine
    const backtestEngine = new BacktestEngine(
        new StreamingReplayFeed(loader.streamFile(csvPath), 'BTCUSD'),
        simulatedBroker,
        strategy,
        metricsCalculator
    );

    // Run backtest
    const result = await backtestEngine.run();

    // Output metrics
    const {
        initialEquity: _initialEquity,
        finalEquity,
        totalReturnPct,
        totalFeesPaid,
        maxDrawdownPct,
        trades,
        equityCurve,
        totalTimeBars,
    } = result;

    console.log('BTC/USD Backtest Report');
    console.log('=======================');
    console.log(
        `Initial BTC: ${initialBTC} | Initial USD: $${initialUSD.toFixed(2)}`
    );
    console.log(`Final Equity: $${finalEquity.toFixed(2)}`);
    console.log(`Total Return: ${totalReturnPct.toFixed(2)}%`);
    console.log(`Total Fees Paid: $${totalFeesPaid.toFixed(2)}`);
    console.log(`Max Drawdown: ${maxDrawdownPct.toFixed(2)}%`);
    console.log(`Trades Executed: ${trades}`);
    console.log(`Total Bars Processed: ${totalTimeBars}`);

    const lastSnapshot = equityCurve[equityCurve.length - 1];
    console.log('\\nEnding Equity Breakdown:');
    console.log(`  BTC Balance: ${lastSnapshot.btcBalance.toString()} BTC`);
    console.log(`  USD Balance: $${lastSnapshot.usdBalance.toFixed(2)} USD`);
    console.log(`  Total Equity: $${lastSnapshot.equity.toFixed(2)} USD`);
    console.log('\\nEquity Curve Summary (last 5 bars):');
    for (
        let i = Math.max(0, equityCurve.length - 5);
        i < equityCurve.length;
        i++
    ) {
        const s = equityCurve[i];
        console.log(`  Bar ${i + 1}: $${s.equity.toFixed(2)}`);
    }
}

main(process.argv.slice(2)).catch((err) => {
    console.error('Backtest failed:', err);
    process.exit(1);
});
