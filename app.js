import {
  diffKeystrokes,
  computeTypingMetrics,
  extractWeakKeys,
  sampleWpmSeries,
  updatePersonalBest,
} from './logic.js';

// ---------------------------------------------------------------------------
// Offline passage bank
// ---------------------------------------------------------------------------
const PASSAGES = {
  prose: [
    'The morning light fell across the kitchen table while the kettle sang its low note and the street outside woke in slow layers. She opened the notebook, found the page where she had stopped, and let the sentence finish itself before the coffee had time to cool.',
    'A good walk clears the mind better than any list of tricks. The rhythm of feet on pavement, the cold air on the face, and the simple act of moving forward have a way of loosening thoughts that hours of staring at a screen only tighten.',
    'He kept the old radio on the shelf not because it worked well but because it remembered every kitchen it had ever lived in. When the dial finally caught a station, the static fell away and a song from another decade filled the room like a guest.',
    'The library closed at nine, but the reading room kept its own quiet hours in the minds of those who had sat there. Long tables, green lamps, and the soft turning of pages made time feel less like a deadline and more like a companion.',
    'Rain on a tin roof is the oldest lullaby in the village, and the children who grew up under it still fall asleep faster when a storm rolls in. The sound asks nothing of anyone; it only keeps time, steady and patient, until morning.',
    'She learned to mend nets from her grandmother, whose hands moved faster than her eyes could follow. Every knot was a small promise: that what was torn could be made whole again, and that patience was a kind of strength.',
  ],
  technical: [
    'A hash map stores key value pairs in buckets chosen by a hash function, giving average constant time lookup. When two keys collide in the same bucket, the implementation chains entries or probes for the next free slot until the load factor triggers a resize.',
    'The event loop processes a queue of callbacks one at a time, never blocking on input or output. Timers, network responses, and user events are scheduled as tasks, while promises resolve through a separate microtask queue that runs before the next macrotask.',
    'In a relational database, an index is a separate data structure that maps column values to row locations. A B-tree index keeps keys sorted, so range queries and ordered scans avoid a full table scan at the cost of extra writes on every insert.',
    'Garbage collection reclaims memory that is no longer reachable from any root reference. A tracing collector marks live objects starting from globals and stack frames, then sweeps the rest, while generational collectors focus most work on the young generation where objects die fastest.',
    'A binary search halves the search space on every step, so finding an element in a sorted array of one million entries takes at most twenty comparisons. The invariant is simple: the target, if present, always lies within the current interval.',
    'TCP guarantees ordered, reliable delivery by numbering every byte and retransmitting what is lost. The receiver acknowledges the highest contiguous sequence it has seen, and the sender adjusts its window to match the capacity the network can actually carry.',
  ],
  punctuation: [
    'Wait — did you see that? The sign read: "Closed on Sundays, except holidays," and yet the door stood open. Well, rules are rules, unless (as my aunt used to say) the rule-maker forgot to check the calendar!',
    'Dear Ms. Alvarez, thank you for your letter of 12 March. We enclose the figures — Q1: $4,250; Q2: $5,100; Q3: $4,980 — and trust they answer your questions. Yours sincerely, the Accounts Team (ext. 214).',
    'It\'s 7:45 a.m., and the train — the 8:02 to Central, not the 7:58 — is already late. "Typical," muttered Tom, checking his watch; "first Monday, first delay." The platform clock ticked on: 7:46, 7:47, 7:48...',
    'The recipe calls for 250 g flour, 2 eggs, 1/2 tsp salt, and a pinch (just a pinch!) of nutmeg. Mix — don\'t beat — until smooth, then rest the batter for 30 min. Serve with berries, cream, or, if you\'re feeling bold, both.',
    'Question 3 (10 marks): Explain, with examples, why "its" has no apostrophe while "it\'s" does. Note: answers must use complete sentences; bullet points will not be accepted — sorry!',
    'At the meeting, Dr. Chen (Ph.D., M.I.T.) presented three options: (a) delay launch, (b) cut features, or (c) hire more staff. "None is painless," she warned, "but (a) costs least: ~$20,000 vs. $75,000+ for the others."',
  ],
};

// ---------------------------------------------------------------------------
// State
// ---------------------------------------------------------------------------
const STORAGE_KEY = 'cadence-type-history-v1';
const passageEl = document.getElementById('passage');
const caretEl = document.getElementById('caret');
const netWpmEl = document.getElementById('net-wpm');
const rawWpmEl = document.getElementById('raw-wpm');
const accuracyEl = document.getElementById('accuracy');
const timeLeftEl = document.getElementById('time-left');
const resultsEl = document.getElementById('results');
const summaryLineEl = document.getElementById('summary-line');
const bestBadgeEl = document.getElementById('best-badge');
const weakKeysEl = document.getElementById('weak-keys');
const restartBtn = document.getElementById('restart-btn');
const historyTable = document.getElementById('history-table');
const historyBody = document.getElementById('history-body');
const historyEmpty = document.getElementById('history-empty');
const sparkCanvas = document.getElementById('sparkline');

let mode = 'prose';
let lengthSel = '30s';
let target = '';
let typed = '';
let everMistyped = new Set();
let keystrokes = []; // { tMs, correct }
let startedAt = null;
let finished = false;
let timerId = null;
let lastPassageIdx = -1;

function isTimed() { return lengthSel.endsWith('s'); }
function durationMs() { return parseInt(lengthSel, 10) * 1000; }
function wordCount() { return parseInt(lengthSel, 10); }

function pickPassage() {
  const pool = PASSAGES[mode];
  let idx = Math.floor(Math.random() * pool.length);
  if (pool.length > 1 && idx === lastPassageIdx) idx = (idx + 1) % pool.length;
  lastPassageIdx = idx;
  let text = pool[idx];
  if (isTimed()) {
    // Concatenate same-mode passages until long enough for the duration.
    let i = idx;
    while (text.length < 1400) {
      i = (i + 1) % pool.length;
      text += ' ' + pool[i];
    }
  } else {
    const words = text.split(' ');
    if (words.length < wordCount()) {
      let i = idx;
      while (text.split(' ').length < wordCount()) {
        i = (i + 1) % pool.length;
        text += ' ' + pool[i];
      }
    }
    text = text.split(' ').slice(0, wordCount()).join(' ');
  }
  return text;
}

function renderPassage() {
  const diff = diffKeystrokes(target, typed);
  passageEl.innerHTML = '';
  const frag = document.createDocumentFragment();
  for (let i = 0; i < target.length; i++) {
    const span = document.createElement('span');
    span.className = 'ch';
    span.textContent = target[i];
    if (i < typed.length) {
      if (typed[i] === target[i]) {
        span.classList.add(everMistyped.has(i) ? 'corrected' : 'correct');
      } else {
        span.classList.add('error');
      }
    }
    frag.appendChild(span);
  }
  passageEl.appendChild(frag);
  positionCaret();
  void diff;
}

function positionCaret() {
  const spans = passageEl.querySelectorAll('.ch');
  const idx = Math.min(typed.length, target.length - 1);
  const span = spans[idx];
  if (!span) { caretEl.style.display = 'none'; return; }
  const containerRect = passageEl.getBoundingClientRect();
  const r = span.getBoundingClientRect();
  const atEnd = typed.length >= target.length;
  const left = atEnd ? r.right - containerRect.left : r.left - containerRect.left;
  caretEl.style.display = 'block';
  caretEl.style.left = `${left - 1}px`;
  caretEl.style.top = `${r.top - containerRect.top + 2}px`;
  caretEl.style.height = `${r.height - 4}px`;
}

function elapsedMs() { return startedAt === null ? 0 : Date.now() - startedAt; }

function updateTelemetry() {
  const diff = diffKeystrokes(target, typed);
  const metrics = computeTypingMetrics({
    correctChars: diff.correctChars,
    totalTyped: diff.totalTyped,
    uncorrectedErrors: diff.errorChars,
    elapsedMs: elapsedMs(),
  });
  netWpmEl.textContent = Math.round(metrics.netWpm);
  rawWpmEl.textContent = Math.round(metrics.rawWpm);
  accuracyEl.textContent = Math.round(metrics.accuracyPct);
  if (isTimed()) {
    const remaining = Math.max(0, Math.ceil((durationMs() - elapsedMs()) / 1000));
    timeLeftEl.textContent = remaining;
  } else {
    timeLeftEl.textContent = `${typed.length}/${target.length}`;
  }
}

function loadHistory() {
  try { return JSON.parse(localStorage.getItem(STORAGE_KEY)) || []; }
  catch { return []; }
}
function saveHistory(h) { localStorage.setItem(STORAGE_KEY, JSON.stringify(h)); }

function renderHistory() {
  const rows = loadHistory().filter((r) => r.mode === mode).slice(0, 10);
  historyEmpty.hidden = rows.length > 0;
  historyTable.hidden = rows.length === 0;
  historyBody.innerHTML = '';
  for (const r of rows) {
    const tr = document.createElement('tr');
    const date = new Date(r.dateISO);
    tr.innerHTML = `<td>${r.mode}</td><td>${r.wpm}</td><td>${Math.round(r.accuracy)}%</td>` +
      `<td>${r.lengthLabel}</td><td>${date.toLocaleDateString()} ${date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</td>`;
    historyBody.appendChild(tr);
  }
}

function drawSparkline(series) {
  const ctx = sparkCanvas.getContext('2d');
  const W = sparkCanvas.width, H = sparkCanvas.height;
  ctx.clearRect(0, 0, W, H);
  ctx.strokeStyle = '#E4E3DE';
  ctx.lineWidth = 1;
  for (let g = 1; g < 4; g++) {
    ctx.beginPath(); ctx.moveTo(0, (H / 4) * g); ctx.lineTo(W, (H / 4) * g); ctx.stroke();
  }
  if (series.length === 0) return;
  const maxWpm = Math.max(10, ...series.map((p) => p.wpm));
  const grad = ctx.createLinearGradient(0, 0, W, 0);
  grad.addColorStop(0, '#93C5FD'); grad.addColorStop(0.5, '#C4B5FD'); grad.addColorStop(1, '#F9A8D4');
  ctx.strokeStyle = grad; ctx.lineWidth = 2; ctx.lineJoin = 'round';
  ctx.beginPath();
  series.forEach((p, i) => {
    const x = series.length === 1 ? W / 2 : (i / (series.length - 1)) * (W - 16) + 8;
    const y = H - 12 - (p.wpm / maxWpm) * (H - 28);
    if (i === 0) ctx.moveTo(x, y); else ctx.lineTo(x, y);
  });
  ctx.stroke();
  ctx.fillStyle = '#171716';
  series.forEach((p, i) => {
    const x = series.length === 1 ? W / 2 : (i / (series.length - 1)) * (W - 16) + 8;
    const y = H - 12 - (p.wpm / maxWpm) * (H - 28);
    ctx.beginPath(); ctx.arc(x, y, 3, 0, Math.PI * 2); ctx.fill();
  });
}

function finishRun() {
  if (finished) return;
  finished = true;
  clearInterval(timerId);
  timerId = null;
  const diff = diffKeystrokes(target, typed);
  const totalMs = elapsedMs();
  const metrics = computeTypingMetrics({
    correctChars: diff.correctChars,
    totalTyped: diff.totalTyped,
    uncorrectedErrors: diff.errorChars,
    elapsedMs: totalMs,
  });
  const series = sampleWpmSeries(keystrokes, 5);
  const weak = extractWeakKeys(target, typed).slice(0, 5);
  const record = {
    mode,
    wpm: Math.round(metrics.netWpm * 10) / 10,
    accuracy: Math.round(metrics.accuracyPct * 10) / 10,
    dateISO: new Date().toISOString(),
    lengthLabel: lengthSel,
  };
  const { history, isNewBest } = updatePersonalBest(loadHistory(), record);
  saveHistory(history);
  renderHistory();

  summaryLineEl.textContent =
    `${Math.round(metrics.netWpm)} net WPM · ${Math.round(metrics.rawWpm)} raw WPM · ` +
    `${Math.round(metrics.accuracyPct)}% accuracy · ${diff.correctChars} correct / ${diff.totalTyped} typed · ${(totalMs / 1000).toFixed(1)}s`;
  bestBadgeEl.hidden = !isNewBest;
  drawSparkline(series.length >= 2 ? series : [{ tSec: 0, wpm: 0 }, ...series]);
  weakKeysEl.innerHTML = '';
  if (weak.length === 0) {
    const li = document.createElement('li');
    li.textContent = 'No mistakes — clean run';
    weakKeysEl.appendChild(li);
  } else {
    for (const w of weak) {
      const li = document.createElement('li');
      const label = w.char === ' ' ? '␣ space' : JSON.stringify(w.char);
      li.innerHTML = `${label} <span class="miss">× ${w.misses}</span>`;
      weakKeysEl.appendChild(li);
    }
  }
  resultsEl.hidden = false;
  restartBtn.focus();
}

function startRun() {
  target = pickPassage();
  typed = '';
  everMistyped = new Set();
  keystrokes = [];
  startedAt = null;
  finished = false;
  clearInterval(timerId);
  timerId = null;
  resultsEl.hidden = true;
  renderPassage();
  netWpmEl.textContent = '0';
  rawWpmEl.textContent = '0';
  accuracyEl.textContent = '100';
  timeLeftEl.textContent = isTimed() ? String(parseInt(lengthSel, 10)) : `0/${target.length}`;
  caretEl.classList.add('blink');
  passageEl.focus();
}

function onKey(e) {
  if (finished) {
    if (e.key === 'Enter' && document.activeElement === restartBtn) return; // let button click
    if (e.key === 'Tab') { e.preventDefault(); restartBtn.focus(); }
    return;
  }
  if (e.key === 'Tab') { e.preventDefault(); restartBtn.focus(); return; }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (e.key === 'Backspace') {
    e.preventDefault();
    if (typed.length === 0) return;
    typed = typed.slice(0, -1);
    renderPassage();
    updateTelemetry();
    return;
  }
  if (e.key.length !== 1) return; // ignore arrows, F-keys, etc.
  e.preventDefault();
  if (startedAt === null) {
    startedAt = Date.now();
    caretEl.classList.remove('blink');
    timerId = setInterval(() => {
      updateTelemetry();
      if (isTimed() && elapsedMs() >= durationMs()) finishRun();
    }, 100);
  }
  if (typed.length >= target.length) return;
  const idx = typed.length;
  const correct = e.key === target[idx];
  if (!correct) everMistyped.add(idx);
  typed += e.key;
  keystrokes.push({ tMs: elapsedMs(), correct });
  renderPassage();
  updateTelemetry();
  if (!isTimed() && typed.length >= target.length) finishRun();
}

document.addEventListener('keydown', onKey);
passageEl.addEventListener('click', () => passageEl.focus());
restartBtn.addEventListener('click', startRun);

document.getElementById('mode-seg').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-mode]');
  if (!btn) return;
  mode = btn.dataset.mode;
  document.querySelectorAll('#mode-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  renderHistory();
  startRun();
});
document.getElementById('length-seg').addEventListener('click', (e) => {
  const btn = e.target.closest('button[data-length]');
  if (!btn) return;
  lengthSel = btn.dataset.length;
  document.querySelectorAll('#length-seg button').forEach((b) => b.setAttribute('aria-pressed', String(b === btn)));
  startRun();
});

startRun();
renderHistory();
