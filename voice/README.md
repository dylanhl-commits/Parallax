# Optional Parallax voice assistant

The standalone dashboard remains entirely offline and unchanged. This optional
launcher serves a copy in memory with a **Voice assistant** panel, using OpenAI's
Realtime API (`gpt-realtime-2.1`, WebRTC, speech-to-speech and function calling).
It does not require Node.js or Python packages to run (Python 3.10+). The API
requires a funded OpenAI API project with access to the model, and is billed
separately from ChatGPT.

## Start on macOS/Linux

From the repository root, in a terminal:

```sh
read -rs "OPENAI_API_KEY?OpenAI API key: " # zsh (default macOS shell)
echo
export OPENAI_API_KEY
python3 voice/serve.py
```

For Bash use `read -rsp "OpenAI API key: " OPENAI_API_KEY; echo; export OPENAI_API_KEY`.
On Windows PowerShell, set the environment variable securely using
`$env:OPENAI_API_KEY = [System.Net.NetworkCredential]::new("", (Read-Host "OpenAI API key" -AsSecureString)).Password`
then `python voice/serve.py`. Do not put credentials into files, source, URLs or
GitHub. Create a project key at <https://platform.openai.com/api-keys>.

Open <http://127.0.0.1:8765/> (not the ordinary HTML file), open Voice assistant,
read and tick the consent checkbox, then select **Connect microphone**. Grant
microphone permission. The key stays in the loopback launcher; the browser sends
an SDP offer and receives the WebRTC answer, not the API key. Use headphones for
best results. Disconnect to stop streaming; close the terminal with Ctrl-C.
Unset the environment variable when finished (`unset OPENAI_API_KEY` in zsh/Bash,
`Remove-Item Env:OPENAI_API_KEY` in PowerShell). Use `--port 8766` if needed.

## Example prompts

- "Open Allocation."
- "What is the base annualised volatility?"
- "Run the current forecast and explain the lower tail."
- "What happens under the Downturn stress scenario?"

The demo's 5,000-path simulation, allocation and stress functions run locally.
Only selected synthetic analytics are returned to the model. The assistant does
not apply portfolio changes, alter assumptions, execute trades, export records
or run arbitrary commands. Change inputs yourself before requesting calculations.

## Privacy and costs

Voice is off until opted in and can be muted or disconnected. The input audio,
conversation and selected tool outputs are sent to OpenAI while connected.
Transcripts remain in page memory only, can be cleared, and are not written to
disk. Privacy-button changes disconnect and clear the displayed transcript;
masked portfolios deny analytical tool calls. Clearing the local display does
not delete remotely processed conversation data. No promises about provider
retention are made. See <https://platform.openai.com/docs/guides/your-data>.

Usage tracks response token counts and estimated USD at the December 2026 rates:
$4/$24 per million text input/output and $32/$64 per million audio input/output;
cached text/audio input $0.40 per million if detail is available. Transcription,
other billing adjustments and incomplete/cancelled responses may differ; check
the actual API usage dashboard. The 10-minute client timer and tool-call limit
are convenience controls, **not a hard billing cap**. Set an API project budget
and monitor usage.

The localhost service checks Host, Origin, a random per-process request token,
content type and length; it serves only the dashboard and signalling endpoint.
It is deliberately not a hosted or multi-user application. Do not bind it to
the internet, publish it with credentials, or use it as a shared proxy.

## Tests

From the repository root:

```sh
python demo/test.py
cd voice
python -m unittest -v
node test_client.mjs
```

Tests use a mocked API exchange and actual dashboard modelling JavaScript.
A real microphone/API session needs your own funded key, browser and network.
The existing offline build is not modified.

Official references: <https://developers.openai.com/api/docs/guides/realtime-webrtc>,
<https://developers.openai.com/api/docs/guides/realtime-conversations>,
<https://developers.openai.com/api/docs/models/gpt-realtime-2.1>.
