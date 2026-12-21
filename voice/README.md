# Optional Parallax assistant

The original dashboard still works offline. This launcher runs a local copy
with an Assistant button. A blank key enables a local risk and forecast
preview. No model request runs when you open the dashboard.

## Start

Use Python 3.10 or newer and a modern browser. No Python packages are needed
for the launcher. On macOS, double-click **Start Parallax AI.command** in the
repository folder. Alternatively run the following command from the repository
root in Terminal.

```sh
python3 voice/serve.py --ask-key --open --port 0
```

On Windows use `python` instead of `python3`. Press Enter at the hidden
prompt for local preview or enter an [OpenAI project key](https://platform.openai.com/api-keys)
for online actions. A previously exported `OPENAI_API_KEY` takes precedence.
To use preview with an exported key, unset it first. The script prints the
local address and opens your browser. Use Ctrl-C in Terminal to stop it.
The original `python3 voice/serve.py` command still works with an environment
key, port 8765 and manual browser opening.

One project key can serve all five tools if the project has access and
available API credits. Check [billing](https://platform.openai.com/settings/organization/billing/overview)
and [model access](https://platform.openai.com/settings/organization/limits).
The panel only checks whether a key was supplied. It cannot verify a credit
balance. Never share your key or paste it into a prompt or source file.

## Use the tools

- **Analyse** previews portfolio risk or the current forecast locally. Refresh
  after changing dashboard inputs. Sending a question to GPT-6.3 Astra includes
  only your text unless you tick the box to include the displayed figures.
  Ratios use decimal fractions internally. Each request is independent. Astra
  has no web search or live price feed in this implementation.
- **Voice** uses GPT-Realtime-2.1. Agree to share audio and read-only tool
  results, then connect the microphone. Ask “Open Forecast” or “Explain the
  chance of loss using my current assumptions”. Controls support mute,
  disconnect and local transcript clearing. Change financial inputs manually.
- **Transcribe** sends one selected recording (up to 25 MB) to GPT-Transcribe.
  Use only recordings you have permission to share. The app replaces the
  filename before upload. Review in Analyse copies text into the editor without
  sending it. Review any truncation before your next request.
- **Translate** uses GPT-Realtime-Translate for live microphone interpretation.
  Choose English, French, German, Spanish, Italian, Portuguese or Japanese as
  the output language. Use headphones. Closing the panel or switching tools
  stops either microphone mode. Muting can still incur usage.
- **Image** sends only your brief to GPT-Image-2.6 Sunburst. Download the
  result as a PNG. Use generated artwork for illustration. Use the dashboard's
  own numerical charts for quantitative reporting.

The public demo uses fictional inputs. Voice uses the existing four models,
5,000 paths and preset stress scenarios. No personal accounts are connected.

## Data and usage

Everything you type, upload or speak into an enabled online tool can reach
OpenAI. Avoid sensitive material in prompts, recordings and spoken requests.
The launcher does not save keys, transcripts, recordings or responses to disk.
Changing dashboard privacy clears the assistant and stops microphone sessions.
While figures are hidden, portfolio calculations cannot be attached or read by
the assistant. Clear session removes local results, stops live audio and
discards pending responses. It cannot retract data already sent or cancel
charges already incurred. Usage totals remain until reload.

The footer shows approximate costs in USD from reported tokens or duration,
with translation measured when a session ends. Input transcription for voice,
caching, failed or interrupted work and project pricing can change charges.
No estimate is a billing cap. Check [actual usage](https://platform.openai.com/usage)
and [current prices](https://developers.openai.com/api/docs/pricing).
Both microphone modes have a ten-minute client timer. Voice also stops after
20 tool rounds. Voice input captions still use the legacy WebRTC transcription
option. Recheck its compatibility before the [February 2027 retirement](https://developers.openai.com/api/docs/deprecations).

Run this on a trusted, single-user machine only. The launcher binds to
127.0.0.1, checks Host and Origin, requires a per-launch request token and
accepts a fixed set of endpoints. The project key stays in Python. Do not
publish this server, tunnel it or forward its port. See [OpenAI data controls](https://platform.openai.com/docs/guides/your-data).

## Tests

From the repository root, run these commands with Python and Node.js 24.

```sh
cd voice
python3 -m unittest -v
node test_client.mjs
node test_panel.mjs
node test_translation.mjs
```

The tests use simulated API responses, microphone events and browser elements.
For a live check, start in preview mode and inspect the risk and forecast
figures. Then restart with a working project key. Try a short question without
attaching figures, a voice navigation request and a microphone disconnect.
Confirm each paid model separately in your project's usage dashboard.
