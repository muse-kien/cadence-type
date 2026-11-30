// cadence-type — pure typing logic (no DOM, no I/O).
// Works in the browser (ES module) and in Node (test.mjs imports it).

/**
 * Compare typed input against the target passage, char by char.
 * @param {string} targetText
 * @param {string} typedText  current typed string (backspaces already applied)
 * @returns {{ correctChars:number, errorChars:number, totalTyped:number,
 *   perCharStatus:Array<'pending'|'correct'|'error'> }}
 */
export function diffKeystrokes(targetText, typedText) {
  const perCharStatus = [];
  let correctChars = 0;
  let errorChars = 0;
  const totalTyped = typedText.length;
  for (let i = 0; i < targetText.length; i++) {
    if (i >= typedText.length) {
      perCharStatus.push('pending');
    } else if (typedText[i] === targetText[i]) {
      perCharStatus.push('correct');
      correctChars++;
    } else {
      perCharStatus.push('error');
      errorChars++;
    }
  }
  // Typed chars beyond the target length count as errors too.
  if (typedText.length > targetText.length) {
    errorChars += typedText.length - targetText.length;
  }
  return { correctChars, errorChars, totalTyped, perCharStatus };
}

/**
 * Gross / net WPM and accuracy from keystroke counts.
 * rawWpm  = (totalTyped / 5) / minutes
 * netWpm  = ((correctChars - uncorrectedErrors) / 5) / minutes, clamped >= 0
 * accuracyPct = correctChars / totalTyped * 100 (100 when nothing typed yet)
 * @param {{ correctChars:number, totalTyped:number, uncorrectedErrors:number, elapsedMs:number }}
 * @returns {{ rawWpm:number, netWpm:number, accuracyPct:number }}
 */
export function computeTypingMetrics({ correctChars, totalTyped, uncorrectedErrors, elapsedMs }) {
  const minutes = elapsedMs / 60000;
  if (!Number.isFinite(minutes) || minutes <= 0) {
    return { rawWpm: 0, netWpm: 0, accuracyPct: totalTyped === 0 ? 100 : 0 };
  }
  const rawWpm = Math.max(0, (totalTyped / 5) / minutes);
  const netWpm = Math.max(0, ((correctChars - uncorrectedErrors) / 5) / minutes);
  const accuracyPct = totalTyped === 0 ? 100 : Math.max(0, Math.min(100, (correctChars / totalTyped) * 100));
  return { rawWpm, netWpm, accuracyPct };
}

/**
 * Most frequently mistyped target characters, most-missed first.
 * @param {string} targetText
 * @param {string} typedText
 * @returns {Array<{ char:string, misses:number }>}
 */
export function extractWeakKeys(targetText, typedText) {
  const counts = new Map();
  const n = Math.min(targetText.length, typedText.length);
  for (let i = 0; i < n; i++) {
    if (typedText[i] !== targetText[i]) {
      const ch = targetText[i];
      counts.set(ch, (counts.get(ch) || 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([char, misses]) => ({ char, misses }))
    .sort((a, b) => b.misses - a.misses || (a.char < b.char ? -1 : a.char > b.char ? 1 : 0));
}

/**
 * Per-bucket WPM series for the post-run sparkline.
 * @param {Array<{ tMs:number, correct:boolean }>} keystrokeTimestamps
 * @param {number} bucketSec  bucket width in seconds (default 5)
 * @returns {Array<{ tSec:number, wpm:number }>} one point per non-empty bucket,
 *   starting at the first bucket that contains a keystroke.
 */
export function sampleWpmSeries(keystrokeTimestamps, bucketSec = 5) {
  if (!keystrokeTimestamps || keystrokeTimestamps.length === 0) return [];
  const bucketMs = bucketSec * 1000;
  const buckets = new Map(); // bucketIndex -> correct char count
  for (const k of keystrokeTimestamps) {
    if (!k.correct) continue;
    const idx = Math.floor(k.tMs / bucketMs);
    buckets.set(idx, (buckets.get(idx) || 0) + 1);
  }
  const indices = [...buckets.keys()].sort((a, b) => a - b);
  if (indices.length === 0) return [{ tSec: 0, wpm: 0 }];
  const first = indices[0];
  const last = indices[indices.length - 1];
  const series = [];
  for (let i = first; i <= last; i++) {
    const correct = buckets.get(i) || 0;
    const wpm = (correct / 5) / (bucketSec / 60);
    series.push({ tSec: i * bucketSec, wpm: Math.round(wpm * 10) / 10 });
  }
  return series;
}

/**
 * Pure personal-best update: top-10 records per mode, newest best flagged.
 * @param {Array<{ mode:string, wpm:number, accuracy:number, dateISO:string }>} history
 * @param {{ mode:string, wpm:number, accuracy:number, dateISO:string }} runRecord
 * @returns {{ history:Array, isNewBest:boolean }}
 */
export function updatePersonalBest(history, runRecord) {
  const sameMode = history.filter((r) => r.mode === runRecord.mode);
  const prevBest = sameMode.length ? Math.max(...sameMode.map((r) => r.wpm)) : -Infinity;
  const isNewBest = runRecord.wpm > prevBest;
  const updated = [...history, runRecord]
    .filter((r) => r.mode === runRecord.mode)
    .sort((a, b) => b.wpm - a.wpm || (a.dateISO < b.dateISO ? -1 : 1))
    .slice(0, 10);
  const otherModes = history.filter((r) => r.mode !== runRecord.mode);
  return { history: [...otherModes, ...updated], isNewBest };
}
