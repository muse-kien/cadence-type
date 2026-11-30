# cadence-type

Distraction-free offline typing-speed benchmark. Measures gross and net WPM, accuracy, and live error telemetry — entirely in the browser, no server, no account, no network needed after the page loads.

## What it does

- **Curated offline passage bank** — prose, technical, and punctuation modes, with selectable durations (15s / 30s / 60s) or word counts (25 / 50 words).
- **Character-by-character live caret** — pending, correct, incorrect, and corrected states, with a smooth iridescent caret that never shifts the layout.
- **Live telemetry** — Net WPM, Raw WPM, and accuracy percentage recomputed on every keystroke from keystroke timestamps.
- **Post-run summary** — Canvas WPM-over-time sparkline, top 5 mistyped characters, and a personal-best flag.
- **Personal-best history** — top 10 runs per mode stored in `localStorage`, shown in a table under the test.
- **Instant restart** — press `Tab` then `Enter` (or click Restart) for a fresh passage.

## How to run

No build step. Open `index.html` in any modern browser (double-click it, or serve the folder with any static server, e.g. `python3 -m http.server` and visit `http://localhost:8000`).

## Files

| File | Purpose |
| --- | --- |
| `index.html` | Page structure + Astryx styling (8px grid, tabular-nums KPIs) |
| `app.js` | UI: passage rendering, caret, timer, sparkline, history |
| `logic.js` | Pure functions: `diffKeystrokes`, `computeTypingMetrics`, `extractWeakKeys`, `sampleWpmSeries`, `updatePersonalBest` |
| `test.mjs` | Node tests for the three acceptance tests in the spec |

## Tests

```sh
node test.mjs
```

All tests must pass (exit code 0). They cover:

1. 250 correct chars in 60,000 ms → raw/net WPM 50, accuracy 100%; 5 uncorrected errors lower net WPM (to 48) and accuracy (to 98%) deterministically.
2. Backspacing a mistyped character restores its status to `pending` and clears the error state.
3. A finished run produces a sparkline with at least 2 points and flags a new personal best when WPM beats prior runs in that mode.

## Scoring

- Raw WPM = (total typed chars / 5) / minutes elapsed.
- Net WPM = ((correct chars − uncorrected errors) / 5) / minutes elapsed, clamped at 0.
- Accuracy = correct chars / total typed chars × 100.

## License

MIT — see [LICENSE](LICENSE).
