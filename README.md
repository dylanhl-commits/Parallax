# Parallax

A portfolio risk dashboard and a Python study of one-month downside forecasts.

**Does a more complex model give a better warning of a bad month?** In a 36-month retrospective test on the S&P 500 total return index in sterling, GARCH and historical simulation were almost tied when fitted on five years of data. The difference was less than 0.002 basis points of quantile loss. With two years of data, historical simulation scored better on average. Both confidence intervals included zero.

[Explore the dashboard](#try-the-dashboard) · [Run eight models](models/) · [Reproduce the comparison](research/)

![A fictional sterling portfolio with forecast bands, editable assumptions and allocation weights](assets/forecast.png)

## Try the dashboard

Download the repository, then open [Parallax-Demo.html](demo/Parallax-Demo.html) in a browser. It runs offline with a fictional £100,000 portfolio. The browser demo uses four models and 5,000 paths. The separate Python study compares eight methods.

Select the eye beside **Export CSV** to hide monetary amounts on screen. Percentages stay visible.

1. Start on **Forecast**. Switch from GBM to Bates and compare the lower fifth percentile with the median.
2. Open **Allocation**, change an asset weight and check how its contribution to risk changes.
3. Use **Stress tests** to explore a shock, then open **Method** to see the assumptions behind it.

The demo uses synthetic inputs throughout. Its charts illustrate the models and do not represent an investment record.

## Reproduce the research

| Directory | What it contains |
| --- | --- |
| [research](research/) | Monthly forecast scores, paired block bootstrap, numerical checks and interpretation |
| [models](models/) | A one-month downside forecast with eight methods, synthetic data and an optional local index CSV |
| [demo](demo/) | Python allocation builder, JavaScript simulation engine, browser interface and tests |

The following commands use Python 3.12. The demo tests also use Node.js 24. Run them from the project root.

```sh
python -m venv .venv
source .venv/bin/activate
python -m pip install -r requirements.txt
python research/compare.py
python models/run.py
python demo/test.py
python -m unittest discover -s research -v
python -m unittest discover -s models -v
```

On Windows PowerShell, activate the environment with `.venv\Scripts\Activate.ps1`.

### What the scores mean

Each method estimates a threshold that monthly returns would fall below about 5% of the time. A quantile loss penalises both overly cautious thresholds and losses beyond the threshold. Lower scores are better.

| Training window | Historical simulation | GARCH | 95% interval for GARCH minus historical |
| --- | ---: | ---: | ---: |
| 24 months | 40.95 | 43.40 | −8.69 to +9.79 |
| 60 months | 44.31 | 44.30 | −6.63 to +4.30 |

These are forecast losses in basis points for December 2023 through November 2026. The test is retrospective. At a 5% threshold, only 1.8 breaches would be expected in 36 months. The sample gives little evidence about rare market crashes.

The comparison script uses derived scores. This repository contains no raw index prices or personal account records. Running the models on synthetic data produces different results. See the [research notes](research/README.md) for the source, test design and limitations.

## Optional market updates

On macOS, open **Start Parallax Markets.command**. On any platform you can
run `python3 voice/serve.py --markets-only --open --port 0`. Select
**Start market updates**. No OpenAI key is needed. The dashboard checks
five public fund proxies and GBP/USD about every five minutes while visible.
The fictional starting amount updates across the dashboard. Quotes can be
delayed. The [market guide](demo/MARKETS.md) explains the proxy mix, expiry
rules and how to return to the original demo. The assistant launcher also
includes these controls.

## Optional assistant

On macOS, open **Start Parallax AI.command**. You can also run
`python3 voice/serve.py --ask-key --open --port 0`. Press Enter for a local
preview or supply an OpenAI project key for text analysis, voice, transcription,
live translation and illustrations. The dashboard still works offline.
See [setup, privacy and testing](voice/README.md).
