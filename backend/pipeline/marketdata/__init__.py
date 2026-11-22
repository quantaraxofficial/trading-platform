"""Market data from other sources than the Vantage MT5 terminal, into ClickHouse, every row marked
with its source:

  binance_history    Binance spot 1-second bars (its published daily / monthly files)
  binance_live       Binance spot trades, tick by tick, live over its WebSocket (1-second bars built
                     from them in ClickHouse)
  dukascopy_history  Dukascopy tick history (forex, metals, oil, index CFDs) as 1-second bars

See README.md for the tables and how to run each one.
"""
