# Market updates for the public demo

From the repository root, run this command with Python 3.10 or newer.

```sh
python3 voice/serve.py --markets-only --open --port 0
```

Select **Start market updates** on any dashboard page. The market strip shows the
weighted sterling move, individual proxy moves, the last check and the oldest
quote in London time. **Stop and reset** restores the original starting capital
and keeps your model settings. Press Ctrl-C in Terminal to shut down the server.

This mode disables the AI endpoints and needs no OpenAI API key. The standard
assistant launcher also includes the market strip. Opening
`demo/Parallax-Demo.html` directly still runs entirely offline.

## What changes

The fictional portfolio has a fixed reference value of £100,000 at the
proxies' respective previous closes. The local launcher requests only the
following public instruments from Yahoo Finance after you opt in.

| Fictional allocation | USD proxy |
| --- | --- |
| World equities | VT |
| Small companies | VB |
| Government bonds | GOVT |
| Corporate bonds | LQD |
| Gold | GLD |
| Sterling cash | No price movement |

The sixth quote, GBPUSD=X, represents dollars per pound. Each proxy's sterling
price factor equals its latest price divided by its previous close, multiplied
by the previous exchange rate divided by the latest rate. Cash has a factor
of one. Multiplying the reference value by the weighted average factor gives
the new starting capital. Slider edits recalculate the mark using the selected
mix. Every refresh starts from the reference value, so repeated quotes do
not compound and the demo does not maintain a cumulative trading history.
The funds and FX may have different closing times. Price moves omit dividends,
fees and taxes.

The active page redraws automatically. Forecast, allocation, synthetic replay,
stress tests, charts, CSV exports and read-only assistant calculations all use
the same starting capital. The selected model runs with its existing seed,
horizon, contribution and inflation settings. GBM, Merton, Heston and Bates
keep the fictional drifts, covariance and other simulation assumptions.
Percentage outputs can stay unchanged when only the capital changes.

The quote service sends no weights, balances, prompts or credentials. It polls
about every five minutes while the page is visible, checks again when due on
return and honours provider backoff. All tabs on the same server share an
in-memory cache. Quotes can be delayed or unavailable. Use the feed only
where permitted. The application flags quotes older than 30 minutes and
rejects quotes older than 96 hours. A missing price, missing previous close,
invalid currency, timestamp regression or mixed fund dates keeps the last
complete valuation with a warning. The old valuation expires after 96 hours
from its oldest quote. On expiry the original capital applies.

## Check locally without a data provider

```sh
node demo/test_markets.mjs
cd voice
python3 -m unittest -v
node test_client.mjs
node test_panel.mjs
node test_translation.mjs
```
