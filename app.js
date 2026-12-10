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
async function audioEnergies() {
  const buf = await videoFile.arrayBuffer();
  const ctx = new (window.AudioContext || window.webkitAudioContext)();
  const audio = await ctx.decodeAudioData(buf.slice(0));
  const ch = audio.getChannelData(0);
  const winSec = 0.5;
  const winSize = Math.floor(audio.sampleRate * winSec);
  const energies = [];
  for (let i = 0; i + winSize <= ch.length; i += winSize) {
    let sum = 0;
    for (let j = 0; j < winSize; j += 97) { const v = ch[i + j]; sum += v * v; }
    energies.push({ t: i / audio.sampleRate, e: sum });
  }
  ctx.close();
  return energies;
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
    title: `CLIP NUMBER ${i + 1}`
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
  clips.push({ start: Math.round(manualStart * 10) / 10, end: Math.round(manualEnd * 10) / 10, title: `CLIP NUMBER ${clips.length + 1}` });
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
      <div class="row">
        <button class="btn small" data-act="preview" type="button">▶ Preview</button>
        <button class="btn small primary" data-act="export" type="button">⬇ Export</button>
        <button class="btn small" data-act="remove" type="button">✕ Remove</button>
      </div>
      <progress class="hidden" max="100" value="0"></progress>`;
    div.querySelector('.title').addEventListener('input', (e) => { clip.title = e.target.value; });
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
  return hd ? [1080, 1920] : [720, 1280]; // 9:16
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
    if (exportId) {
      const r = await api(`/api/exports/${exportId}/refund`, { method: 'POST' }).catch(() => null);
      if (r && me) { me.profile.credits_balance = r.balance; renderBilling(); }
    }
    toast('Export failed: ' + err.message + (exportId ? ' (credits refunded)' : ''), 6000);
  } finally {
    btn.disabled = false;
    btn.textContent = oldText;
    progress.classList.add('hidden');
    loadHistory();
  }
}

function renderClip(clip, format, quality, index, onProgress) {
  return new Promise((resolve, reject) => {
    const [W, H] = exportDims(format, quality);
    const canvas = document.createElement('canvas');
    canvas.width = W; canvas.height = H;
    const ctx = canvas.getContext('2d');
    const pair = COLOUR_PAIRS[index % COLOUR_PAIRS.length];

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

    const dur = clip.end - clip.start;
    let rafId = null;
    const draw = () => {
      ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
      if (format === '16:9') {
        drawCover(ctx, player, W, H);
        drawTitle(ctx, clip.title, pair, W, 120);
      } else {
        // blurred background fill
        ctx.save();
        ctx.filter = 'blur(28px) brightness(0.8)';
        const pad = 60;
        const scale = Math.max((W + pad * 2) / player.videoWidth, (H + pad * 2) / player.videoHeight);
        const w = player.videoWidth * scale, h = player.videoHeight * scale;
        ctx.drawImage(player, (W - w) / 2, (H - h) / 2, w, h);
        ctx.restore();
        const front = drawContain(ctx, player, W, H, format === '9:16' ? 0.55 : 0.8);
        drawTitle(ctx, clip.title, pair, W, front.y);
      }
      const pct = Math.min(100, Math.round(((player.currentTime - clip.start) / dur) * 100));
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
        rec.start(250);
        await player.play();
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
      ${exps.map(x => `<tr><td>${new Date(x.created_at).toLocaleString()}</td><td>${esc(x.title)}</td><td>${esc(x.format)}${x.quality === 'hd' ? ' HD' : ''}</td><td>${x.credits_spent}${x.refunded ? ' (refunded)' : ''}</td></tr>`).join('')}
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
