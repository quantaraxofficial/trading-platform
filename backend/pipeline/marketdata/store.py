"""Where the market data goes: ClickHouse (over its HTTP interface, like the rest of the pipeline),
or, with --dry-run, small local files for checking a run without a database.

Every table is keyed by (source, symbol, …): the same symbol from two sources ("BTCUSDT" from
Binance, "BTCUSD" from Dukascopy, or one name on both) never mixes.

Tables (database MD_CLICKHOUSE_DATABASE, default "market"):

  bars_1s     1-second bars: a source's history files (Binance 1s klines, Dukascopy ticks made into
              seconds) and Binance's live 1-second stream. ReplacingMergeTree(ver): re-importing a
              period replaces it.
  ingest_log  which file / period of which source and symbol is already in: reruns skip it.

The connection is its own (MD_CLICKHOUSE_*), falling back to the pipeline's CLICKHOUSE_*: the market
data can live in another database server than the site's gold bars. A ClickHouse Cloud host (ending
in .clickhouse.cloud) is reached over HTTPS on port 8443 by itself.
"""
import csv
import gzip
import json
import logging
import os
import time
from datetime import datetime, timezone
from pathlib import Path

import requests

log = logging.getLogger("pipeline.marketdata.store")


def _env(name: str, fallback: str, default: str) -> str:
    return os.getenv(name) or os.getenv(fallback) or default


def _ts(ms: int) -> str:
    """ClickHouse DateTime64(3) in TSV: unix seconds with milliseconds"""
    return f"{ms // 1000}.{ms % 1000:03d}"


def schema_sql(db: str, ttl_days: int) -> list[str]:
    ttl = f" TTL toDateTime(ts) + toIntervalDay({ttl_days})" if ttl_days > 0 else ""
    return [
        f"CREATE DATABASE IF NOT EXISTS {db}",
        f"""CREATE TABLE IF NOT EXISTS {db}.bars_1s (
            source LowCardinality(String),
            symbol LowCardinality(String),
            ts     DateTime64(3, 'UTC') CODEC(Delta, ZSTD(3)),
            open   Float64 CODEC(Gorilla, ZSTD(3)),
            high   Float64 CODEC(Gorilla, ZSTD(3)),
            low    Float64 CODEC(Gorilla, ZSTD(3)),
            close  Float64 CODEC(Gorilla, ZSTD(3)),
            volume Float64 CODEC(Gorilla, ZSTD(3)),
            trades UInt32  CODEC(T64, ZSTD(3)),
            ver    UInt8,
            buy_volume Float64 DEFAULT 0 CODEC(Gorilla, ZSTD(3))
        ) ENGINE = ReplacingMergeTree(ver)
        PARTITION BY (source, toYYYYMM(ts))
        ORDER BY (source, symbol, ts){ttl}""",
        f"""CREATE TABLE IF NOT EXISTS {db}.ingest_log (
            source  LowCardinality(String),
            dataset LowCardinality(String),
            symbol  LowCardinality(String),
            period  String,
            rows    UInt64,
            done_at DateTime('UTC')
        ) ENGINE = ReplacingMergeTree(done_at)
        ORDER BY (source, dataset, symbol, period)""",
    ]


class Store:
    """ClickHouse over HTTP(S): one large gzipped INSERT per batch"""

    def __init__(self) -> None:
        host = _env("MD_CLICKHOUSE_HOST", "CLICKHOUSE_HOST", "127.0.0.1")
        cloud = host.endswith(".clickhouse.cloud") or os.getenv("MD_CLICKHOUSE_CLOUD", "").lower() in {"1", "true", "yes"}
        port = os.getenv("MD_CLICKHOUSE_PORT") or ("8443" if cloud else _env("MD_CLICKHOUSE_PORT", "CLICKHOUSE_PORT", "8123"))
        secure = cloud or os.getenv("MD_CLICKHOUSE_SECURE", "").lower() in {"1", "true", "yes"}
        self.base = f"{'https' if secure else 'http'}://{host}:{port}/"
        self.db = os.getenv("MD_CLICKHOUSE_DATABASE", "market")
        self.s = requests.Session()
        self.s.auth = (_env("MD_CLICKHOUSE_USER", "CLICKHOUSE_USER", "default"), _env("MD_CLICKHOUSE_PASSWORD", "CLICKHOUSE_PASSWORD", ""))
        self.ttl_days = int(os.getenv("MD_TTL_DAYS", "0"))  # 0: keep for ever

    # ------------------------------------------------------------------ plumbing
    def _sql(self, sql: str) -> str:
        for attempt in range(5):
            try:
                r = self.s.post(self.base, data=sql.encode(), timeout=120)
                if r.status_code == 200:
                    return r.text
                raise RuntimeError(f"ClickHouse {r.status_code}: {r.text[:300]}")
            except (requests.ConnectionError, requests.Timeout) as e:
                log.warning("ClickHouse unreachable (%s), retrying", e)
                time.sleep(5 * (attempt + 1))
        raise RuntimeError("ClickHouse unreachable")

    def _insert(self, table: str, lines: list[str], columns: str = "") -> None:
        if not lines:
            return
        body = gzip.compress(("\n".join(lines) + "\n").encode(), compresslevel=5)
        params = {"query": f"INSERT INTO {self.db}.{table}{f' ({columns})' if columns else ''} FORMAT TabSeparated"}
        for attempt in range(6):
            try:
                r = self.s.post(self.base, params=params, data=body, headers={"Content-Encoding": "gzip"}, timeout=300)
                if r.status_code == 200:
                    return
                raise RuntimeError(f"insert into {table}: {r.status_code} {r.text[:300]}")
            except (requests.ConnectionError, requests.Timeout) as e:
                log.warning("insert into %s failed (%s), retrying", table, e)
                time.sleep(5 * (attempt + 1))
        raise RuntimeError(f"insert into {table}: ClickHouse unreachable")

    # ------------------------------------------------------------------ schema
    def ensure_schema(self) -> None:
        for stmt in schema_sql(self.db, self.ttl_days):
            self._sql(stmt)
        # (tables made before buy_volume: the column is added, existing rows read 0)
        self._sql(f"ALTER TABLE {self.db}.bars_1s ADD COLUMN IF NOT EXISTS buy_volume Float64 DEFAULT 0 CODEC(Gorilla, ZSTD(3))")

    # ------------------------------------------------------------------ writes
    def insert_bars(self, source: str, symbol: str, rows: list[tuple], ver: int) -> None:
        """rows: (ts_ms, open, high, low, close, volume, trades[, buy_volume]). buy_volume: the volume
        bought by takers (aggressive buyers; Binance's taker buy base volume), 0 where a source has none"""
        self._insert("bars_1s", [
            f"{source}\t{symbol}\t{_ts(r[0])}\t{r[1]!r}\t{r[2]!r}\t{r[3]!r}\t{r[4]!r}\t{r[5]!r}\t{r[6]}\t{ver}\t{(r[7] if len(r) > 7 else 0.0)!r}"
            for r in rows
        ], columns="source, symbol, ts, open, high, low, close, volume, trades, ver, buy_volume")

    def mark_done(self, source: str, dataset: str, symbol: str, period: str, rows: int) -> None:
        now = datetime.now(timezone.utc).strftime("%Y-%m-%d %H:%M:%S")
        self._insert("ingest_log", [f"{source}\t{dataset}\t{symbol}\t{period}\t{rows}\t{now}"])

    # ------------------------------------------------------------------ reads
    def done_periods(self, source: str, dataset: str, symbol: str) -> set[str]:
        out = self._sql(
            f"SELECT period FROM {self.db}.ingest_log FINAL WHERE source = '{_q(source)}' "
            f"AND dataset = '{_q(dataset)}' AND symbol = '{_q(symbol)}' FORMAT TabSeparated")
        return {ln for ln in out.split("\n") if ln}

    def last_bar_times(self, source: str, symbols: list[str]) -> dict[str, int]:
        """The newest 1-second bar's open time (ms) per symbol"""
        names = ", ".join(f"'{_q(s)}'" for s in symbols)
        out = self._sql(f"SELECT symbol, toUnixTimestamp64Milli(max(ts)) FROM {self.db}.bars_1s "
                        f"WHERE source = '{_q(source)}' AND symbol IN ({names}) GROUP BY symbol FORMAT TabSeparated")
        res = {}
        for ln in out.split("\n"):
            if ln:
                sym, t = ln.split("\t")
                res[sym] = int(t)
        return res


class DryRunStore:
    """No database: rows go to local CSV files under MD_DRYRUN_DIR (default ./md_dryrun), only the
    first MD_DRYRUN_KEEP of each (enough to check them), counts for all; ingest_log in a JSON file"""

    def __init__(self) -> None:
        self.dir = Path(os.getenv("MD_DRYRUN_DIR", "md_dryrun"))
        self.dir.mkdir(parents=True, exist_ok=True)
        self.keep = int(os.getenv("MD_DRYRUN_KEEP", "20000"))
        self.counts: dict[str, int] = {}
        self._log_file = self.dir / "ingest_log.json"
        self._log = json.loads(self._log_file.read_text()) if self._log_file.exists() else {}

    def ensure_schema(self) -> None:
        log.info("dry run: no database; files in %s", self.dir.resolve())

    def insert_bars(self, source: str, symbol: str, rows: list[tuple], ver: int) -> None:
        name = f"bars_1s_{source}_{symbol}"
        seen = self.counts.get(name, 0)
        self.counts[name] = seen + len(rows)
        room = max(0, self.keep - seen)
        if not room:
            return
        path = self.dir / f"{name}.csv"
        new = not path.exists()
        with path.open("a", newline="") as f:
            w = csv.writer(f)
            if new:
                w.writerow(["ts_ms", "open", "high", "low", "close", "volume", "trades"])
            w.writerows(rows[:room])

    def mark_done(self, source: str, dataset: str, symbol: str, period: str, rows: int) -> None:
        self._log[f"{source}|{dataset}|{symbol}|{period}"] = rows
        self._log_file.write_text(json.dumps(self._log, indent=0))

    def done_periods(self, source: str, dataset: str, symbol: str) -> set[str]:
        pre = f"{source}|{dataset}|{symbol}|"
        return {k[len(pre):] for k in self._log if k.startswith(pre)}

    def last_bar_times(self, source: str, symbols: list[str]) -> dict[str, int]:
        return {}


def _q(s: str) -> str:
    return s.replace("\\", "\\\\").replace("'", "\\'")


def open_store(dry_run: bool):
    return DryRunStore() if dry_run else Store()
