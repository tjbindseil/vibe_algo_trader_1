# TODO

- ok, now we've got some issues here with the StreamingReplayFeed, it reads rows till it hits the start date, therefore does not help speed things up
- create args parser to test that part of the `runBacktest.ts` file
- issue with 28 points of precision, sometimes cents need to be 2 decimal points
- issue with number | string for OHLCV values in `BarJson`, should be string to avoid loss
    - simmilarly could apply to the `price` field in `OrderJson`
    - this is probably a good rule
    - @@ Could this be a good application of a rule?
- formatting and linting
    - specifically, some unused symbols
    - BacktestResult is literally duplicate definition
- what about something like `firstBarClose`? is there a cleaner way to code that? should i even look or care?

# features

- lets extend the CLI to take in a:

```
start_config {
    usd: string,
    btc: string,
    start_date: string,
    end_date?: string
}
```

- starting equity is not listed
- also, this code is doing things in dollar terms. I want to denominate in both dollars and btc
