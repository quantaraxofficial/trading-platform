# Market data pipelines (Binance, Dukascopy) → ClickHouse

Three jobs that put 1-second market data into ClickHouse, every row marked with its **source** next to the
symbol (`binance` / `dukascopy`), so the same name from two places never mixes. (Gold, tick by tick, comes
from the Vantage MT5 collector, `pipeline/live_collector.py`, into the site's own `ticks` database.)

| Job | What | Data | History |
|---|---|---|---|
| `binance_history` | Binance spot, top 20 USDT pairs | 1-second bars | from 2025-01-01 (Binance's published files) |
| `binance_live` | Binance spot, live | 1-second bars | from when it starts; missed seconds filled from Binance |
| `dukascopy_history` | forex, gold/silver, oil, index CFDs (21) | 1-second bars (from ticks) | from 2025-01-01; `--follow` keeps it current |

Symbol lists and Dukascopy price scales: `symbols.py` (each scale checked against real prices).

## Where it goes

The site's ClickHouse on the data VM (`tradepilot-data`, Google Cloud), database `market`, backed up hourly
to Cloud Storage with the rest (`deploy/data/`). Set where the jobs run (never commit the password):

```
MD_CLICKHOUSE_HOST=10.160.0.3            # the data VM's internal address (or 127.0.0.1 on the VM itself)
MD_CLICKHOUSE_USER=tradepilot
MD_CLICKHOUSE_PASSWORD=<from the data VM's .env>
MD_CLICKHOUSE_DATABASE=market            # optional (default "market")
```

Unset `MD_CLICKHOUSE_*` falls back to the pipeline's `CLICKHOUSE_*`. `MD_CLICKHOUSE_SECURE=1` for HTTPS; a
ClickHouse Cloud host (`*.clickhouse.cloud`) is reached over HTTPS on 8443 by itself. The tables are created
on the first run.

## Tables (database `market`)

| Table | Key | Holds |
|---|---|---|
| `bars_1s` | source, symbol, ts | 1-second bars: open, high, low, close, volume, trades (seconds without trades left out) |
| `ingest_log` | source, dataset, symbol, period | which file / day is already in: reruns skip it |

Dukascopy bars are the **bid** (as TradingView shows these markets); their `volume` is Dukascopy's
liquidity (millions of units), not traded volume, and `trades` is the tick count.

## Running

```
python -m pipeline.marketdata.binance_history --from 2025-01-01
python -m pipeline.marketdata.dukascopy_history --from 2025-01-01          # then --follow to keep up
python -m pipeline.marketdata.binance_live                                  # runs until stopped
```

Every job takes `--symbols A,B,…` and `--dry-run` (no database: samples in `./md_dryrun`). Run them on a
cloud machine, not the 4-core office PC.

**Sizes and times:** Binance 1-second files for the 20 pairs ≈ 560 MB/month zipped (~12.5 GB from Jan 2025);
about 1.2 billion bars. Dukascopy only allows slow downloads (one hourly file every ~1.5 s; going faster
gets "503" for a minute, which the job waits out — it never tries to get round that limit): about 9 days of
downloading for 21 instruments from Jan 2025, after which `--follow` keeps up easily.

## Checks done (dry runs, 22 Nov 2026)

- Dukascopy `--check`: all 21 instruments decode to the right price (gold matched our own Vantage gold to
  within a dollar).
- A full day of 1-second bars (gold, S&P 500): every second in order, no inconsistent bars.
- Binance daily and monthly files: checksums verified; microsecond timestamps (2025 on) handled; reruns
  import nothing.
- Live: 40 seconds of 1-second bars for 3 pairs, no repeats; a forced 2-minute gap filled from Binance's
  1-second history, and quiet seconds (no trades) not mistaken for gaps.
