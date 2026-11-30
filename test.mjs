// Node tests for cadence-type logic.js — run with: node test.mjs
import {
  diffKeystrokes,
  computeTypingMetrics,
  extractWeakKeys,
  sampleWpmSeries,
  updatePersonalBest,
} from './logic.js';

let passed = 0;
let failed = 0;
function check(name, cond, detail = '') {
  if (cond) { passed++; console.log(`  PASS ${name}`); }
  else { failed++; console.log(`  FAIL ${name}${detail ? ' — ' + detail : ''}`); }
}
const approx = (a, b, eps = 1e-9) => Math.abs(a - b) <= eps;

// --- Acceptance test 1: 250 correct chars in 60s -> raw/net 50 WPM, 100% accuracy;
//     5 uncorrected errors lower net WPM and accuracy deterministically. ---
console.log('Acceptance 1 — metrics');
{
  const m = computeTypingMetrics({ correctChars: 250, totalTyped: 250, uncorrectedErrors: 0, elapsedMs: 60000 });
  check('rawWpm is 50', approx(m.rawWpm, 50), `got ${m.rawWpm}`);
  check('netWpm is 50', approx(m.netWpm, 50), `got ${m.netWpm}`);
  check('accuracyPct is 100', approx(m.accuracyPct, 100), `got ${m.accuracyPct}`);

  const withErrors = computeTypingMetrics({ correctChars: 245, totalTyped: 250, uncorrectedErrors: 5, elapsedMs: 60000 });
  check('5 errors: rawWpm still 50', approx(withErrors.rawWpm, 50), `got ${withErrors.rawWpm}`);
  check('5 errors: netWpm is 48', approx(withErrors.netWpm, 48), `got ${withErrors.netWpm}`);
  check('5 errors: accuracyPct is 98', approx(withErrors.accuracyPct, 98), `got ${withErrors.accuracyPct}`);
  check('5 errors: net < raw and accuracy < 100',
    withErrors.netWpm < withErrors.rawWpm && withErrors.accuracyPct < 100);

  // Deterministic: same input twice gives the same output.
  const again = computeTypingMetrics({ correctChars: 245, totalTyped: 250, uncorrectedErrors: 5, elapsedMs: 60000 });
  check('metrics are deterministic', JSON.stringify(again) === JSON.stringify(withErrors));

  // Clamping: errors can never push net WPM below zero.
  const worst = computeTypingMetrics({ correctChars: 2, totalTyped: 50, uncorrectedErrors: 40, elapsedMs: 60000 });
  check('netWpm clamped >= 0', worst.netWpm === 0, `got ${worst.netWpm}`);
}

// --- Acceptance test 2: backspace restores pending; error state clears. ---
console.log('Acceptance 2 — backspace / diffKeystrokes');
{
  const target = 'hello world';
  const typedWithError = 'hellx';
  const d1 = diffKeystrokes(target, typedWithError);
  check('mistyped char is error', d1.perCharStatus[4] === 'error', `got ${d1.perCharStatus[4]}`);
  check('errorChars counts 1', d1.errorChars === 1, `got ${d1.errorChars}`);
  check('correctChars counts 4', d1.correctChars === 4, `got ${d1.correctChars}`);

  // Simulate backspace: typed string loses its last char.
  const afterBackspace = typedWithError.slice(0, -1);
  const d2 = diffKeystrokes(target, afterBackspace);
  check('after backspace char is pending again', d2.perCharStatus[4] === 'pending', `got ${d2.perCharStatus[4]}`);
  check('after backspace errorChars is 0', d2.errorChars === 0, `got ${d2.errorChars}`);
  check('after backspace totalTyped is 4', d2.totalTyped === 4, `got ${d2.totalTyped}`);

  // Re-typing correctly marks it correct.
  const d3 = diffKeystrokes(target, 'hello');
  check('re-typed char is correct', d3.perCharStatus[4] === 'correct');
  check('weak keys list the mistyped target char', (() => {
    const weak = extractWeakKeys(target, typedWithError);
    return weak.length === 1 && weak[0].char === 'o' && weak[0].misses === 1;
  })(), JSON.stringify(extractWeakKeys(target, typedWithError)));
  check('weak keys sorted most-missed first', (() => {
    const weak = extractWeakKeys('banana band', 'banaaa band');
    return weak[0].misses >= weak[weak.length - 1].misses;
  })());
}

// --- Acceptance test 3: finishing freezes input, sparkline >= 2 points,
//     new personal best flagged in history. ---
console.log('Acceptance 3 — finish / sparkline / personal best');
{
  // Simulate a 60s run: one correct keystroke per 240ms = 250 keystrokes.
  const keystrokes = [];
  for (let i = 0; i < 250; i++) keystrokes.push({ tMs: i * 240, correct: true });
  const series = sampleWpmSeries(keystrokes, 5);
  check('sparkline has >= 2 points', series.length >= 2, `got ${series.length}`);
  check('sparkline points carry tSec and wpm', series.every((p) => typeof p.tSec === 'number' && typeof p.wpm === 'number'));
  check('sparkline WPM is ~50 across buckets', series.every((p) => p.wpm > 40 && p.wpm < 60),
    JSON.stringify(series));

  // Personal best: first run in a mode is a new best; a slower run is not;
  // a faster run is.
  const run1 = { mode: 'prose', wpm: 50, accuracy: 100, dateISO: '2026-11-30T10:00:00.000Z', lengthLabel: '60s' };
  const r1 = updatePersonalBest([], run1);
  check('first run is a new best', r1.isNewBest === true);
  check('first run stored', r1.history.length === 1 && r1.history[0].wpm === 50);

  const run2 = { ...run1, wpm: 42, dateISO: '2026-11-30T10:05:00.000Z' };
  const r2 = updatePersonalBest(r1.history, run2);
  check('slower run is not a new best', r2.isNewBest === false);
  check('history keeps both runs, best first', r2.history.length === 2 && r2.history[0].wpm === 50);

  const run3 = { ...run1, wpm: 61, dateISO: '2026-11-30T10:10:00.000Z' };
  const r3 = updatePersonalBest(r2.history, run3);
  check('faster run is a new best', r3.isNewBest === true);
  check('new best leads the table', r3.history[0].wpm === 61);

  // Other modes are untouched and history caps at top 10 per mode.
  const other = { mode: 'technical', wpm: 30, accuracy: 99, dateISO: '2026-11-30T10:11:00.000Z', lengthLabel: '30s' };
  const r4 = updatePersonalBest(r3.history, other);
  check('other-mode run is a new best for its mode', r4.isNewBest === true);
  check('other mode does not disturb prose records',
    r4.history.filter((r) => r.mode === 'prose').length === 3);
  let h = [];
  for (let i = 0; i < 12; i++) {
    h = updatePersonalBest(h, { mode: 'prose', wpm: 20 + i, accuracy: 100, dateISO: `2026-11-30T11:${String(i).padStart(2, '0')}:00.000Z`, lengthLabel: '30s' }).history;
  }
  check('history caps at top 10 per mode', h.filter((r) => r.mode === 'prose').length === 10, `got ${h.length}`);
}

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed === 0 ? 0 : 1);
