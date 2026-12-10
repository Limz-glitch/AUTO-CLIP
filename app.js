/* Auto Clipping — frontend
 * - Accounts: Supabase Auth (email + password) in the browser.
 * - Money/credits: only through our server API (the server holds the keys).
 * - Clipping: 100% in the browser. The video file never leaves this device.
 */
'use strict';

/* ================= state ================= */
let sb = null;              // supabase client
let session = null;
let me = null;              // { profile, plan, isOwner }
let videoFile = null;       // the chosen File
let videoURL = null;
let clips = [];             // { start, end, title }
let manualStart = null, manualEnd = null;
let audioCtx = null, mediaSource = null; // for export audio (created once per video element)
let decodedAudioPromise = null; // cached decode of the source file (energy/captions/peaks)
const sfxBuffers = {};          // decoded SFX, filled lazily

/* Embedded SFX from the owner's own pack (trimmed, mono 64kbps):
   fast-whoosh (clip start + zoom punches), pop (caption word beats),
   quick-ting (biggest-moment flash). */
const SFX_B64 = {
  whoosh: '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qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqq//tSxO8DDDR/EAwk0oE4CmJI9hh4qqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqr/+1LE2gPODISixiTJSAAANIAAAASqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqqg==',
  pop: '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',
  ting: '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'
};

const $ = (id) => document.getElementById(id);
const COLOUR_PAIRS = [
  ['#FFC20E', '#F5285A'], // yellow + pink-red
  ['#2ED573', '#FFC20E'], // green + yellow
  ['#38B6FF', '#F5285A'], // light blue + pink-red
  ['#FFC20E', '#A55EEA'], // yellow + purple
  ['#FF3838', '#2ED573']  // red + green
];

function toast(msg, ms = 3500) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.remove('hidden');
  clearTimeout(t._h);
  t._h = setTimeout(() => t.classList.add('hidden'), ms);
}
function fmtTime(s) {
  s = Math.max(0, Math.floor(s));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ================= API ================= */
async function api(path, opts = {}) {
  const token = session?.access_token;
  const res = await fetch(path, {
    ...opts,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
      ...(opts.headers || {})
    }
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || `Request failed (${res.status})`);
  return data;
}

/* ================= auth ================= */
let authMode = 'login';
function setAuthMode(mode) {
  authMode = mode;
  $('tabLogin').classList.toggle('active', mode === 'login');
  $('tabRegister').classList.toggle('active', mode === 'register');
  $('authSubmit').textContent = mode === 'login' ? 'Log in' : 'Register';
  $('authPassword').autocomplete = mode === 'login' ? 'current-password' : 'new-password';
  $('authMsg').textContent = '';
}

async function initAuth() {
  const cfg = await (await fetch('/api/config')).json();
  sb = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseAnonKey);

  const plans = await api('/api/plans').catch(() => ({ plans: [] }));
  $('plansPreview').innerHTML = plans.plans.map(p => `
    <div class="planbox">
      <div>${esc(p.name)} — <span class="price">₱${Number(p.price_php).toLocaleString()}</span></div>
      <div class="muted">${p.credits} credits${p.period_days ? ` · ${p.period_days} days` : ''}</div>
    </div>`).join('');

  const { data } = await sb.auth.getSession();
  session = data.session;
  sb.auth.onAuthStateChange((_evt, s) => {
    session = s;
    if (s) enterApp(); else showAuth();
  });
  if (session) enterApp(); else showAuth();
}

function showAuth() {
  $('authView').classList.remove('hidden');
  $('appView').classList.add('hidden');
}

async function enterApp() {
  try {
    me = await api('/api/me');
  } catch (e) {
    toast('Could not load your account: ' + e.message);
    return;
  }
  $('authView').classList.add('hidden');
  $('appView').classList.remove('hidden');
  $('ownerTabBtn').classList.toggle('hidden', !me.isOwner);
  $('ownerBadge').classList.toggle('hidden', !me.isOwner);
  renderBilling();
  loadHistory();
  if (me.isOwner) loadOwner();
}

function renderBilling() {
  if (!me) return;
  $('planBadge').textContent = me.plan ? me.plan.name : me.profile.plan_id;
  $('balanceBadge').textContent = `⭐ ${me.profile.credits_balance} credits`;
  $('whoami').textContent = `Logged in as ${me.profile.email}` +
    (me.profile.plan_period_end ? ` · plan until ${new Date(me.profile.plan_period_end).toLocaleDateString()}` : '');
}

$('tabLogin').addEventListener('click', () => setAuthMode('login'));
$('tabRegister').addEventListener('click', () => setAuthMode('register'));
$('authForm').addEventListener('submit', async (e) => {
  e.preventDefault();
  const email = $('authEmail').value.trim();
  const password = $('authPassword').value;
  const msg = $('authMsg');
  msg.className = 'msg'; msg.textContent = 'Please wait…';
  try {
    if (authMode === 'register') {
      const { data, error } = await sb.auth.signUp({ email, password });
      if (error) throw error;
      if (!data.session) {
        msg.className = 'msg ok';
        msg.textContent = 'Registered! Check your email to confirm, then log in. (The owner can turn off email confirmation in Supabase → Authentication → Providers → Email.)';
        setAuthMode('login');
        return;
      }
    } else {
      const { error } = await sb.auth.signInWithPassword({ email, password });
      if (error) throw error;
    }
    msg.textContent = '';
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = err.message;
  }
});
$('logoutBtn').addEventListener('click', async () => { await sb.auth.signOut(); });

/* ================= tabs ================= */
document.querySelectorAll('.main-tabs .tab').forEach(btn => {
  btn.addEventListener('click', () => {
    document.querySelectorAll('.main-tabs .tab').forEach(b => b.classList.toggle('active', b === btn));
    ['clipper', 'history', 'owner'].forEach(name => {
      $('tab-' + name).classList.toggle('hidden', name !== btn.dataset.tab);
    });
    if (btn.dataset.tab === 'history') loadHistory();
    if (btn.dataset.tab === 'owner') loadOwner();
  });
});

/* ================= video loading ================= */
const player = $('player');
function loadVideo(file) {
  videoFile = file;
  if (videoURL) URL.revokeObjectURL(videoURL);
  videoURL = URL.createObjectURL(file);
  player.src = videoURL;
  player.classList.remove('hidden');
  mediaSource = null; // audio graph must be rebuilt for the new source
  decodedAudioPromise = null;
  player.onloadedmetadata = () => {
    $('videoInfo').textContent = `${file.name} · ${fmtTime(player.duration)} long · ${player.videoWidth}×${player.videoHeight}`;
  };
}
$('dropzone').addEventListener('click', () => $('fileInput').click());
$('fileInput').addEventListener('change', (e) => { if (e.target.files[0]) loadVideo(e.target.files[0]); });
$('dropzone').addEventListener('dragover', (e) => { e.preventDefault(); $('dropzone').classList.add('over'); });
$('dropzone').addEventListener('dragleave', () => $('dropzone').classList.remove('over'));
$('dropzone').addEventListener('drop', (e) => {
  e.preventDefault(); $('dropzone').classList.remove('over');
  const f = e.dataTransfer.files && e.dataTransfer.files[0];
  if (f) loadVideo(f);
});

/* ================= find clips ================= */
function getDecodedAudio() {
  if (!decodedAudioPromise) {
    decodedAudioPromise = (async () => {
      const buf = await videoFile.arrayBuffer();
      const ctx = new (window.AudioContext || window.webkitAudioContext)();
      try { return await ctx.decodeAudioData(buf.slice(0)); }
      finally { ctx.close(); }
    })();
    decodedAudioPromise.catch(() => { decodedAudioPromise = null; });
  }
  return decodedAudioPromise;
}

async function audioEnergies() {
  const audio = await getDecodedAudio();
  const ch = audio.getChannelData(0);
  const winSec = 0.5;
  const winSize = Math.floor(audio.sampleRate * winSec);
  const energies = [];
  for (let i = 0; i + winSize <= ch.length; i += winSize) {
    let sum = 0;
    for (let j = 0; j < winSize; j += 97) { const v = ch[i + j]; sum += v * v; }
    energies.push({ t: i / audio.sampleRate, e: sum });
  }
  return energies;
}

/* Fine-grained RMS energy (0.1s bins) inside one clip, times relative to
   clip start. Used for zoom/flash peak detection + caption timing.
   Returns null when the audio cannot be decoded (callers fall back). */
async function clipEnergyBins(clip) {
  try {
    const audio = await getDecodedAudio();
    const sr = audio.sampleRate;
    const bin = Math.floor(sr * 0.1);
    const from = Math.floor(clip.start * sr), to = Math.min(audio.length, Math.floor(clip.end * sr));
    const chans = [];
    for (let c = 0; c < Math.min(2, audio.numberOfChannels); c++) chans.push(audio.getChannelData(c));
    const bins = [];
    for (let i = from; i + bin <= to; i += bin) {
      let sum = 0, n = 0;
      for (const ch of chans) for (let j = 0; j < bin; j += 23) { const v = ch[i + j]; sum += v * v; n++; }
      bins.push({ t: (i - from) / sr, e: Math.sqrt(sum / Math.max(1, n)) });
    }
    return bins.length ? bins : null;
  } catch (e) { return null; }
}

/* Top loud moments -> zoom punch + flash (+ whoosh). Max 3, >=2s apart,
   never in the first 0.3s. Strongest peak is flagged for the ting/flash. */
function findPeaks(bins, dur) {
  if (!bins || bins.length < 5) return [];
  const sm = bins.map((b, i) => {
    const a = bins[Math.max(0, i - 1)].e, c = bins[Math.min(bins.length - 1, i + 1)].e;
    return { t: b.t, e: (a + b.e * 2 + c) / 4 };
  });
  const sorted = [...sm].map(b => b.e).sort((a, b) => a - b);
  const median = sorted[Math.floor(sorted.length / 2)] || 0;
  const floor = Math.max(0.03, median * 1.25);
  const cands = sm.filter((b, i) =>
    b.t >= 0.3 && b.t <= dur - 0.35 && b.e >= floor &&
    b.e >= (sm[i - 1]?.e ?? 0) && b.e >= (sm[i + 1]?.e ?? 0));
  cands.sort((a, b) => b.e - a.e);
  const picked = [];
  for (const c of cands) {
    if (picked.length >= 3) break;
    if (picked.every(p => Math.abs(p.t - c.t) >= 2)) picked.push(c);
  }
  picked.sort((a, b) => a.t - b.t);
  if (picked.length) picked.reduce((m, p) => (p.e > m.e ? p : m)).strongest = true;
  return picked;
}

/* Word-by-word caption schedule. Words are laid over the clip weighted by
   speech energy (louder bins pull more words; silences are mostly skipped),
   longer words get a slightly bigger share. Even split without energy. */
function captionSchedule(text, dur, bins) {
  const words = (text || '').toUpperCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length || dur <= 0) return [];
  const shares = words.map(w => 0.6 + Math.min(12, w.length) / 8);
  const totalShare = shares.reduce((a, b) => a + b, 0);
  const starts = [];
  if (bins && bins.length > 2) {
    const es = bins.map(b => b.e).sort((a, b) => a - b);
    const baseline = es[Math.floor(es.length * 0.2)] || 0;
    const maxE = es[es.length - 1] || 1;
    // trim leading/trailing silence so word 1 lands on the first speech
    const thresh = baseline + 0.15 * (maxE - baseline);
    let lo = bins.findIndex(b => b.e > thresh);
    let hi = bins.length - 1;
    while (hi > 0 && bins[hi].e <= thresh) hi--;
    const speech = (lo >= 0 && hi > lo) ? bins.slice(lo, hi + 1) : bins;
    const weights = speech.map(b => Math.max(0.02 * maxE, b.e - baseline));
    const cum = [0];
    weights.forEach(w => cum.push(cum[cum.length - 1] + w));
    const total = cum[cum.length - 1];
    let acc = 0, bi = 0;
    for (let i = 0; i < words.length; i++) {
      const target = (acc / totalShare) * total;
      while (bi < speech.length - 1 && cum[bi + 1] < target) bi++;
      starts.push(Math.min(dur - 0.1, speech[bi].t));
      acc += shares[i];
    }
  } else {
    let acc = 0;
    for (let i = 0; i < words.length; i++) { starts.push((acc / totalShare) * dur); acc += shares[i]; }
  }
  // enforce monotonic + minimum on-screen time
  for (let i = 1; i < starts.length; i++) starts[i] = Math.max(starts[i], starts[i - 1] + 0.12);
  return words.map((word, i) => ({
    word,
    start: starts[i],
    end: i + 1 < words.length ? Math.max(starts[i] + 0.12, starts[i + 1]) : dur
  }));
}

function scoreWindow(energies, start, len) {
  let s = 0, n = 0;
  for (const w of energies) if (w.t >= start && w.t < start + len) { s += w.e; n++; }
  return n ? s / n : 0;
}

$('findBtn').addEventListener('click', async () => {
  if (!videoFile || !player.duration) { toast('Add a video first.'); return; }
  const mode = $('modeSelect').value;
  const len = Math.min(60, Math.max(10, Number($('clipLen').value) || 30));
  const count = Math.min(20, Math.max(1, Number($('clipCount').value) || 10));
  const dur = player.duration;
  const msg = $('findMsg');
  msg.className = 'msg'; msg.textContent = '';
  let starts = [];

  try {
    if (mode === 'manual') { msg.textContent = 'Manual mode: play the video, use “Set start / Set end”, then “Add clip”.'; return; }
    if (mode === 'chunks') {
      for (let t = 0; t + 10 <= dur && starts.length < count; t += len) starts.push(t);
    } else if (mode === 'spread') {
      const usable = Math.max(0, dur - len);
      for (let i = 0; i < count; i++) starts.push(count === 1 ? 0 : (usable * i) / (count - 1 || 1));
    } else if (mode === 'loudest') {
      msg.textContent = 'Scanning audio… this can take a few seconds.';
      const energies = await audioEnergies();
      const candidates = [];
      for (let t = 0; t + len <= dur; t += 2) candidates.push({ t, s: scoreWindow(energies, t, len) });
      candidates.sort((a, b) => b.s - a.s);
      const picked = [];
      for (const c of candidates) {
        if (picked.length >= count) break;
        if (picked.every(p => Math.abs(p - c.t) >= len)) picked.push(c.t);
      }
      starts = picked.sort((a, b) => a - b);
      msg.textContent = '';
    }
  } catch (err) {
    msg.className = 'msg err';
    msg.textContent = 'Could not scan this video: ' + err.message;
    return;
  }

  if (!starts.length) { toast('No clips found — try a shorter clip length.'); return; }
  clips = starts.map((t, i) => ({
    start: Math.round(t * 10) / 10,
    end: Math.round(Math.min(dur, t + len) * 10) / 10,
    title: `CLIP NUMBER ${i + 1}`, caption: ''
  }));
  renderClips();
  toast(`${clips.length} clips found. Edit the titles, then export.`);
});

/* manual clipping */
function updateManualLabel() {
  $('manualRange').textContent =
    `start: ${manualStart === null ? '–' : fmtTime(manualStart)} · end: ${manualEnd === null ? '–' : fmtTime(manualEnd)}`;
}
$('setStartBtn').addEventListener('click', () => { manualStart = player.currentTime; updateManualLabel(); });
$('setEndBtn').addEventListener('click', () => { manualEnd = player.currentTime; updateManualLabel(); });
$('addManualBtn').addEventListener('click', () => {
  if (manualStart === null || manualEnd === null || manualEnd <= manualStart) {
    toast('Set a start and an end first (end must be after start).'); return;
  }
  clips.push({ start: Math.round(manualStart * 10) / 10, end: Math.round(manualEnd * 10) / 10, title: `CLIP NUMBER ${clips.length + 1}`, caption: '' });
  renderClips();
});

/* ================= clip list + export ================= */
function renderClips() {
  const box = $('clipList');
  if (!clips.length) { box.innerHTML = '<p class="muted">No clips yet.</p>'; return; }
  box.innerHTML = '';
  clips.forEach((clip, i) => {
    const div = document.createElement('div');
    div.className = 'clip';
    div.innerHTML = `
      <div class="times">Clip ${i + 1} · ${fmtTime(clip.start)} → ${fmtTime(clip.end)} · ${Math.round(clip.end - clip.start)}s</div>
      <input class="title" type="text" value="${esc(clip.title)}" maxlength="60" aria-label="Clip title">
      <textarea class="caption" rows="2" maxlength="600" aria-label="Caption words"
        placeholder="💬 Caption words — type/paste what is said, shown one word at a time (optional)">${esc(clip.caption || '')}</textarea>
      <div class="row">
        <button class="btn small" data-act="preview" type="button">▶ Preview</button>
        <button class="btn small primary" data-act="export" type="button">⬇ Export</button>
        <button class="btn small" data-act="remove" type="button">✕ Remove</button>
      </div>
      <progress class="hidden" max="100" value="0"></progress>`;
    div.querySelector('.title').addEventListener('input', (e) => { clip.title = e.target.value; });
    div.querySelector('.caption').addEventListener('input', (e) => { clip.caption = e.target.value; });
    div.querySelector('[data-act="preview"]').addEventListener('click', () => {
      player.currentTime = clip.start; player.play();
    });
    div.querySelector('[data-act="remove"]').addEventListener('click', () => {
      clips.splice(i, 1); renderClips();
    });
    div.querySelector('[data-act="export"]').addEventListener('click', (e) => {
      exportClip(clip, i, e.currentTarget, div.querySelector('progress'));
    });
    box.appendChild(div);
  });
}

function exportDims(format, quality) {
  const hd = quality === 'hd';
  if (format === '1:1') return hd ? [1080, 1080] : [720, 720];
  if (format === '16:9') return hd ? [1920, 1080] : [1280, 720];
  return hd ? [1080, 1920] : [720, 1280]; // 9:16 blur-fill and 9:16-full
}

function drawCover(ctx, video, W, H) {
  const scale = Math.max(W / video.videoWidth, H / video.videoHeight);
  const w = video.videoWidth * scale, h = video.videoHeight * scale;
  ctx.drawImage(video, (W - w) / 2, (H - h) / 2, w, h);
}
function drawContain(ctx, video, W, H, maxHFrac) {
  const scale = Math.min(W / video.videoWidth, (H * maxHFrac) / video.videoHeight);
  const w = video.videoWidth * scale, h = video.videoHeight * scale;
  const x = (W - w) / 2, y = (H - h) / 2;
  ctx.drawImage(video, x, y, w, h);
  return { x, y, w, h };
}

function drawTitle(ctx, title, pair, W, frontTop) {
  const words = (title || '').toUpperCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return;
  let size = Math.round(W * 0.075);
  ctx.textBaseline = 'alphabetic';
  const measure = () => {
    ctx.font = `900 ${size}px Arial, sans-serif`;
    const widths = words.map(w => ctx.measureText(w).width);
    const space = ctx.measureText(' ').width;
    return { widths, space, total: widths.reduce((a, b) => a + b, 0) + space * (words.length - 1) };
  };
  let m = measure();
  while (m.total > W * 0.92 && size > 18) { size -= 4; m = measure(); }
  let x = (W - m.total) / 2;
  const y = Math.max(size + 14, frontTop - 26);
  ctx.lineWidth = Math.max(2, size * 0.06);
  ctx.strokeStyle = 'rgba(0,0,0,0.55)';
  ctx.shadowColor = 'rgba(0,0,0,0.45)';
  ctx.shadowBlur = size * 0.12;
  words.forEach((word, i) => {
    ctx.fillStyle = i === 0 ? pair[0] : (i === words.length - 1 && words.length > 1 ? pair[1] : '#FFFFFF');
    ctx.strokeText(word, x, y);
    ctx.fillText(word, x, y);
    x += m.widths[i] + m.space;
  });
  ctx.shadowBlur = 0;
}

function drawCaption(ctx, sched, t, W, H) {
  const cur = sched.find(w => t >= w.start && t < w.end);
  if (!cur) return;
  let size = Math.round(W * 0.115);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const setFont = () => { ctx.font = `900 ${size}px "Arial Black", Arial, sans-serif`; };
  setFont();
  while (ctx.measureText(cur.word).width > W * 0.9 && size > 20) { size -= 4; setFont(); }
  const age = t - cur.start;
  let scale = 1;
  if (age < 0.13) { // pop-in with slight overshoot
    const k = age / 0.13, c = 1.70158;
    scale = 0.6 + 0.4 * (1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2));
  }
  ctx.save();
  ctx.translate(W / 2, H * 0.57);
  ctx.scale(scale, scale);
  ctx.lineJoin = 'round';
  ctx.lineWidth = Math.max(4, size * 0.18);
  ctx.strokeStyle = '#000';
  ctx.shadowColor = 'rgba(0,0,0,0.5)';
  ctx.shadowBlur = size * 0.08;
  ctx.fillStyle = '#FFE600';
  ctx.strokeText(cur.word, 0, 0);
  ctx.fillText(cur.word, 0, 0);
  ctx.restore();
  ctx.textAlign = 'left';
}

function punchScale(t, peaks) {
  let s = 1;
  for (const p of peaks) {
    const dt = t - p.t;
    if (dt < 0 || dt >= 0.38) continue;
    const k = dt < 0.09
      ? 1 - Math.pow(1 - dt / 0.09, 2)                    // fast punch in
      : 1 - Math.pow((dt - 0.09) / 0.29, 2);              // ease back out
    s = Math.max(s, 1 + 0.15 * Math.max(0, k));
  }
  return s;
}

function flashAlpha(t, peaks) {
  let a = 0;
  for (const p of peaks) {
    const dt = t - p.t;
    if (dt < 0 || dt >= 0.14) continue;
    a = Math.max(a, (p.strongest ? 0.34 : 0.22) * (1 - dt / 0.14));
  }
  return a;
}

async function loadSfx(name) {
  if (sfxBuffers[name]) return sfxBuffers[name];
  const bin = atob(SFX_B64[name]);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  sfxBuffers[name] = await audioCtx.decodeAudioData(bytes.buffer);
  return sfxBuffers[name];
}

function playSfx(buf, when, gainVal, dest) {
  const src = audioCtx.createBufferSource();
  src.buffer = buf;
  const g = audioCtx.createGain();
  g.gain.value = gainVal;
  src.connect(g); g.connect(dest); g.connect(audioCtx.destination);
  src.start(when);
}

async function exportClip(clip, index, btn, progress) {
  const format = $('formatSelect').value;
  const quality = $('qualitySelect').value;
  btn.disabled = true;
  const oldText = btn.textContent;
  btn.textContent = '⏳ Starting…';
  let exportId = null;
  try {
    const spend = await api('/api/exports', {
      method: 'POST',
      body: JSON.stringify({ title: clip.title, format, quality })
    });
    exportId = spend.exportId;
    if (me) { me.profile.credits_balance = spend.balance; renderBilling(); }

    const blob = await renderClip(clip, format, quality, index, (pct) => {
      progress.classList.remove('hidden');
      progress.value = pct;
      btn.textContent = `⏳ Rendering… ${pct}%`;
    });

    const ext = blob.type.includes('mp4') ? 'mp4' : 'webm';
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = `clip_${String(index + 1).padStart(2, '0')}.${ext}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(a.href), 5000);
    toast(`Clip ${index + 1} exported. ${spend.balance} credits left.`);
  } catch (err) {
    // No self-service refund: the server cannot verify a browser render
    // actually failed, so auto-refunds would let anyone loop
    // export -> refund for free credits. The owner refunds manually
    // from the owner panel after checking the export history.
    toast('Export failed: ' + err.message + (exportId ? ' Credits were charged — contact the owner with a screenshot for a manual refund.' : ''), 8000);
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
    progress.classList.add('hidden');
    loadHistory();
  }
}

async function renderClip(clip, format, quality, index, onProgress) {
  const dur = clip.end - clip.start;
  const sfxOn = $('sfxToggle')?.checked !== false;
  const fxOn = $('fxToggle')?.checked !== false;
  const captionsOn = $('captionsToggle')?.checked !== false;

  // analyse the clip's audio once: peaks for zoom/flash/SFX, energy for captions
  let peaks = [], sched = [];
  if (fxOn || sfxOn || (captionsOn && clip.caption?.trim())) {
    const bins = await clipEnergyBins(clip);
    if (fxOn || sfxOn) peaks = findPeaks(bins, dur);
    if (captionsOn) sched = captionSchedule(clip.caption, dur, bins);
  }

  return new Promise((resolve, reject) => {
    const [W, H] = exportDims(format, quality);
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const pair = COLOUR_PAIRS[index % COLOUR_PAIRS.length];
    const fullFrame = format === '9:16-full' || format === '16:9';

    // audio graph (built once per video element)
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    if (!mediaSource) {
      mediaSource = audioCtx.createMediaElementSource(player);
      mediaSource.connect(audioCtx.destination);
    }
    const audioDest = audioCtx.createMediaStreamDestination();
    mediaSource.connect(audioDest);

    const stream = canvas.captureStream(30);
    if (audioDest.stream.getAudioTracks().length) {
      stream.addTrack(audioDest.stream.getAudioTracks()[0]);
    }
    const mime = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm']
      .find(m => window.MediaRecorder && MediaRecorder.isTypeSupported(m));
    if (!mime) { mediaSource.disconnect(audioDest); return reject(new Error('MediaRecorder is not supported in this browser. Try Chrome.')); }

    const rec = new MediaRecorder(stream, { mimeType: mime, videoBitsPerSecond: 8_000_000 });
    const chunks = [];
    rec.ondataavailable = (e) => { if (e.data.size) chunks.push(e.data); };
    rec.onstop = () => {
      mediaSource.disconnect(audioDest);
      player.pause();
      resolve(new Blob(chunks, { type: mime.split(';')[0] }));
    };
    rec.onerror = () => { mediaSource.disconnect(audioDest); reject(new Error('Recording error.')); };

    let rafId = null;
    const draw = () => {
      const t = player.currentTime - clip.start;
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);

      // --- scene (zoom punch applies to the video, not the text) ---
      ctx.save();
      if (fxOn) {
        const z = punchScale(t, peaks);
        if (z !== 1) { ctx.translate(W / 2, H / 2); ctx.scale(z, z); ctx.translate(-W / 2, -H / 2); }
      }
      let front = null;
      if (fullFrame) {
        drawCover(ctx, player, W, H); // 9:16 full-frame / 16:9: centre-crop, no blur bars
      } else {
        // blurred background fill
        ctx.save();
        ctx.filter = 'blur(28px) brightness(0.8)';
        const pad = 60;
        const scale = Math.max((W + pad * 2) / player.videoWidth, (H + pad * 2) / player.videoHeight);
        const w = player.videoWidth * scale, h = player.videoHeight * scale;
        ctx.drawImage(player, (W - w) / 2, (H - h) / 2, w, h);
        ctx.restore();
        front = drawContain(ctx, player, W, H, format === '9:16' ? 0.55 : 0.8);
      }
      ctx.restore();

      // --- green flash on big moments ---
      if (fxOn) {
        const a = flashAlpha(t, peaks);
        if (a > 0) { ctx.fillStyle = `rgba(0,255,90,${a.toFixed(3)})`; ctx.fillRect(0, 0, W, H); }
      }

      // --- text: hook title on top, word captions mid-frame ---
      drawTitle(ctx, clip.title, pair, W, front ? front.y : 0);
      if (sched.length) drawCaption(ctx, sched, t, W, H);

      const pct = Math.min(100, Math.round((t / dur) * 100));
      onProgress(Math.max(0, pct));
      if (player.currentTime >= clip.end - 0.05 || player.ended) { rec.stop(); return; }
      if (player.requestVideoFrameCallback) player.requestVideoFrameCallback(draw);
      else rafId = requestAnimationFrame(draw);
    };

    player.pause();
    player.currentTime = clip.start;
    const onSeeked = async () => {
      player.removeEventListener('seeked', onSeeked);
      try {
        await audioCtx.resume();
        // preload SFX, then schedule against the audio clock at play start
        let whoosh = null, pop = null, ting = null;
        if (sfxOn) {
          [whoosh, pop, ting] = await Promise.all([
            loadSfx('whoosh').catch(() => null),
            loadSfx('pop').catch(() => null),
            loadSfx('ting').catch(() => null)
          ]);
        }
        rec.start(250);
        await player.play();
        if (sfxOn) {
          const base = audioCtx.currentTime + 0.03;
          if (whoosh) playSfx(whoosh, base, 0.32, audioDest);                    // clip start
          for (const pk of peaks) {
            if (whoosh) playSfx(whoosh, base + pk.t, 0.3, audioDest);            // zoom punch
            if (pk.strongest && ting) playSfx(ting, base + pk.t, 0.22, audioDest); // big moment
          }
          if (pop) for (const w of sched) playSfx(pop, base + w.start, 0.1, audioDest); // word beats
        }
        draw();
        // safety stop
        setTimeout(() => { if (rec.state !== 'inactive') rec.stop(); }, (dur + 4) * 1000);
      } catch (e) { reject(e); }
    };
    player.addEventListener('seeked', onSeeked);
  });
}

/* ================= history ================= */
async function loadHistory() {
  if (!session) return;
  try {
    const { ledger, exports: exps } = await api('/api/history');
    $('exportHistory').innerHTML = exps.length ? `<table>
      <tr><th>When</th><th>Title</th><th>Format</th><th>Credits</th></tr>
      ${exps.map(x => `<tr><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.title)}</td><td>${esc(String(x.format).replace('-full', ' full-frame'))}${x.quality === 'hd' ? ' HD' : ''}</td><td>${x.credits_spent}${x.refunded ? ' (refunded)' : ''}</td></tr>`).join('')}
    </table>` : '<p class="muted">No exports yet.</p>';
    $('ledgerHistory').innerHTML = ledger.length ? `<table>
      <tr><th>When</th><th>Change</th><th>Balance</th><th>Note</th></tr>
      ${ledger.map(l => `<tr><td>${new Date(l.created_at).toLocaleString()}</td><td>${l.delta > 0 ? '+' : ''}${l.delta}</td><td>${l.balance_after}</td><td>${esc(l.note || l.kind)}</td></tr>`).join('')}
    </table>` : '<p class="muted">No credit movements yet.</p>';
  } catch (e) { /* history is best-effort */ }
}

/* ================= owner panel ================= */
async function loadOwner() {
  if (!me?.isOwner) return;
  try {
    const { users, plans } = await api('/api/admin/users');
    $('ownerPlans').innerHTML = plans.map(p => `
      <div class="planbox">
        <strong>${esc(p.name)}</strong> <span class="muted">(${esc(p.id)})</span>
        <div class="inline-form">
          <input type="number" id="price-${p.id}" value="${p.price_php}" aria-label="Price in pesos">
          <input type="number" id="credits-${p.id}" value="${p.credits}" aria-label="Credits">
          <input type="number" id="days-${p.id}" value="${p.period_days ?? ''}" placeholder="days (blank = none)" aria-label="Period days">
          <button class="btn small" data-saveplan="${p.id}" type="button">Save</button>
        </div>
      </div>`).join('');
    document.querySelectorAll('[data-saveplan]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.saveplan;
        try {
          await api(`/api/admin/plans/${id}`, {
            method: 'PUT',
            body: JSON.stringify({
              price_php: Number($('price-' + id).value),
              credits: Number($('credits-' + id).value),
              period_days: $('days-' + id).value === '' ? null : Number($('days-' + id).value)
            })
          });
          toast('Plan updated.');
        } catch (e) { toast(e.message); }
      });
    });

    $('ownerUsers').innerHTML = users.map(u => `
      <div class="planbox">
        <strong>${esc(u.email)}</strong>
        <span class="badge">${esc(u.plan ? u.plan.name : u.plan_id)}</span>
        <span class="badge credits">⭐ ${u.credits_balance}</span>
        ${u.role === 'owner' ? '<span class="badge owner">OWNER</span>' : ''}
        <div class="inline-form">
          <input type="number" id="delta-${u.id}" placeholder="+150 or -20" aria-label="Credit change">
          <input type="text" id="note-${u.id}" placeholder="Note (e.g. Paid via GCash)" aria-label="Note">
          <input type="number" id="amount-${u.id}" placeholder="₱ paid (optional)" aria-label="Amount paid">
          <button class="btn small primary" data-adjust="${u.id}" type="button">Apply credits</button>
        </div>
        <div class="inline-form">
          <select id="assign-${u.id}">
            ${plans.map(p => `<option value="${p.id}" ${p.id === u.plan_id ? 'selected' : ''}>${esc(p.name)}</option>`).join('')}
          </select>
          <label style="margin:0"><input type="checkbox" id="grant-${u.id}" checked style="width:auto;min-height:0"> Grant plan credits</label>
          <button class="btn small" data-assign="${u.id}" type="button">Assign plan</button>
        </div>
      </div>`).join('');

    document.querySelectorAll('[data-adjust]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.adjust;
        try {
          const r = await api('/api/admin/adjust', {
            method: 'POST',
            body: JSON.stringify({
              userId: id,
              delta: Number($('delta-' + id).value),
              note: $('note-' + id).value || null,
              amount: $('amount-' + id).value || null,
              method: 'Manual'
            })
          });
          toast(`Credits updated. New balance: ${r.balance}`);
          if (id === me.profile.id) { me.profile.credits_balance = r.balance; renderBilling(); }
          loadOwner();
        } catch (e) { toast(e.message); }
      });
    });
    document.querySelectorAll('[data-assign]').forEach(btn => {
      btn.addEventListener('click', async () => {
        const id = btn.dataset.assign;
        try {
          const r = await api('/api/admin/assign-plan', {
            method: 'POST',
            body: JSON.stringify({
              userId: id,
              planId: $('assign-' + id).value,
              grantCredits: $('grant-' + id).checked
            })
          });
          toast(`Plan assigned. Balance: ${r.balance}`);
          if (id === me.profile.id) { me = await api('/api/me'); renderBilling(); }
          loadOwner();
        } catch (e) { toast(e.message); }
      });
    });
  } catch (e) {
    toast('Owner panel: ' + e.message);
  }
}

/* ================= boot ================= */
initAuth().catch(e => {
  $('authMsg').className = 'msg err';
  $('authMsg').textContent = 'Could not start: ' + e.message;
});
