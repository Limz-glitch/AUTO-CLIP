/* Auto Clipping — server
 * Serves the static frontend and a small JSON API.
 * All database access goes through the Supabase SERVICE ROLE key (server only).
 * Every API call validates the caller's Supabase session token first.
 */
const path = require('path');
const express = require('express');
const { createClient } = require('@supabase/supabase-js');

const PORT = process.env.PORT || 3000;
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_ANON_KEY = process.env.SUPABASE_ANON_KEY;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const OWNER_EMAIL = (process.env.OWNER_EMAIL || '').trim().toLowerCase();

if (!SUPABASE_URL || !SUPABASE_ANON_KEY || !SUPABASE_SERVICE_ROLE_KEY) {
  console.error('Missing env vars: SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY are required.');
  process.exit(1);
}

// Service-role client: full DB access, NEVER sent to the browser.
const db = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, {
  auth: { autoRefreshToken: false, persistSession: false }
});

const app = express();
app.use(express.json({ limit: '1mb' }));

// Flat layout: frontend files live in the repo root next to server.js.
// Serve ONLY these three files explicitly — express.static(__dirname) would
// also expose server.js, package.json and schema.sql to anyone who asks.
const FRONTEND_FILES = {
  '/': 'index.html',
  '/index.html': 'index.html',
  '/style.css': 'style.css',
  '/app.js': 'app.js'
};
for (const [route, file] of Object.entries(FRONTEND_FILES)) {
  app.get(route, (req, res) => res.sendFile(path.join(__dirname, file)));
}

/* ---------------- helpers ---------------- */

async function getOrCreateProfile(user) {
  const { data: existing, error } = await db
    .from('profiles').select('*').eq('id', user.id).maybeSingle();
  if (error) throw error;
  if (existing) return existing;

  const isOwner = OWNER_EMAIL && (user.email || '').toLowerCase() === OWNER_EMAIL;
  const profile = {
    id: user.id,
    email: user.email,
    role: isOwner ? 'owner' : 'user',
    plan_id: 'free',
    credits_balance: 10,
    plan_period_end: null
  };
  const { data: created, error: insErr } = await db
    .from('profiles').insert(profile).select('*').single();
  if (insErr) throw insErr;
  await db.from('credit_ledger').insert({
    user_id: user.id, delta: 10, balance_after: 10,
    kind: 'signup_bonus', note: 'Free plan starter credits'
  });
  return created;
}

async function setBalance(userId, newBalance, delta, kind, note) {
  const { error } = await db.from('profiles')
    .update({ credits_balance: newBalance }).eq('id', userId);
  if (error) throw error;
  const { error: ledErr } = await db.from('credit_ledger')
    .insert({ user_id: userId, delta, balance_after: newBalance, kind, note: note || null });
  if (ledErr) throw ledErr;
}

/* ---------------- auth middleware ---------------- */

async function requireAuth(req, res, next) {
  try {
    const header = req.headers.authorization || '';
    const token = header.startsWith('Bearer ') ? header.slice(7) : null;
    if (!token) return res.status(401).json({ error: 'Not logged in.' });
    const { data, error } = await db.auth.getUser(token);
    if (error || !data.user) return res.status(401).json({ error: 'Session expired. Log in again.' });
    req.user = data.user;
    req.profile = await getOrCreateProfile(data.user);
    next();
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Server error.' });
  }
}

function requireOwner(req, res, next) {
  const emailOk = OWNER_EMAIL && (req.user.email || '').toLowerCase() === OWNER_EMAIL;
  if (req.profile.role !== 'owner' && !emailOk) {
    return res.status(403).json({ error: 'Owner only.' });
  }
  next();
}

/* ---------------- public config (safe values only) ---------------- */

app.get('/api/config', (req, res) => {
  res.json({ supabaseUrl: SUPABASE_URL, supabaseAnonKey: SUPABASE_ANON_KEY });
});

app.get('/api/plans', async (req, res) => {
  const { data, error } = await db.from('plans').select('*').order('price_php');
  if (error) return res.status(500).json({ error: 'Could not load plans.' });
  res.json({ plans: data });
});

/* ---------------- user endpoints ---------------- */

app.get('/api/me', requireAuth, async (req, res) => {
  const { data: plan } = await db.from('plans')
    .select('*').eq('id', req.profile.plan_id).maybeSingle();
  res.json({
    profile: req.profile,
    plan,
    isOwner: req.profile.role === 'owner' ||
      (OWNER_EMAIL && (req.user.email || '').toLowerCase() === OWNER_EMAIL)
  });
});

app.get('/api/history', requireAuth, async (req, res) => {
  const [{ data: ledger }, { data: exportsLog }] = await Promise.all([
    db.from('credit_ledger').select('*').eq('user_id', req.user.id)
      .order('created_at', { ascending: false }).limit(50),
    db.from('export_log').select('*').eq('user_id', req.user.id)
      .order('created_at', { ascending: false }).limit(50)
  ]);
  res.json({ ledger: ledger || [], exports: exportsLog || [] });
});

// Spend credits for one export. Call BEFORE rendering; refund if the render fails.
app.post('/api/exports', requireAuth, async (req, res) => {
  try {
    const { title, format, quality } = req.body || {};
    const cost = quality === 'hd' ? 3 : 1;
    const balance = req.profile.credits_balance;
    if (balance < cost) {
      return res.status(402).json({ error: `Not enough credits. You have ${balance}, this export costs ${cost}.` });
    }
    const newBalance = balance - cost;
    const { data: log, error } = await db.from('export_log').insert({
      user_id: req.user.id, title: title || 'Untitled clip',
      format: format || '9:16', quality: quality || 'standard',
      credits_spent: cost
    }).select('*').single();
    if (error) throw error;
    await setBalance(req.user.id, newBalance, -cost, 'export',
      `Export: ${title || 'Untitled clip'} (${format || '9:16'}${quality === 'hd' ? ', HD' : ''})`);
    res.json({ exportId: log.id, balance: newBalance, cost });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not start the export.' });
  }
});

// Refund one export (render failed in the browser). Once only.
app.post('/api/exports/:id/refund', requireAuth, async (req, res) => {
  try {
    const { data: log } = await db.from('export_log').select('*')
      .eq('id', req.params.id).eq('user_id', req.user.id).maybeSingle();
    if (!log) return res.status(404).json({ error: 'Export not found.' });
    if (log.refunded) return res.json({ balance: req.profile.credits_balance, alreadyRefunded: true });
    await db.from('export_log').update({ refunded: true }).eq('id', log.id);
    const newBalance = req.profile.credits_balance + log.credits_spent;
    await setBalance(req.user.id, newBalance, log.credits_spent, 'refund',
      `Refund for failed export #${log.id}`);
    res.json({ balance: newBalance });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not refund.' });
  }
});

/* ---------------- owner endpoints ---------------- */

app.get('/api/admin/users', requireAuth, requireOwner, async (req, res) => {
  const [{ data: users }, { data: plans }] = await Promise.all([
    db.from('profiles').select('*').order('created_at'),
    db.from('plans').select('*')
  ]);
  const planById = Object.fromEntries((plans || []).map(p => [p.id, p]));
  res.json({
    users: (users || []).map(u => ({ ...u, plan: planById[u.plan_id] || null })),
    plans: plans || []
  });
});

app.post('/api/admin/adjust', requireAuth, requireOwner, async (req, res) => {
  try {
    const { userId, delta, note, method, amount } = req.body || {};
    const d = parseInt(delta, 10);
    if (!userId || !Number.isFinite(d) || d === 0) {
      return res.status(400).json({ error: 'Give a user and a credit amount (not zero).' });
    }
    const { data: target } = await db.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (!target) return res.status(404).json({ error: 'User not found.' });
    const newBalance = target.credits_balance + d;
    if (newBalance < 0) return res.status(400).json({ error: 'Balance cannot go below zero.' });
    await setBalance(userId, newBalance, d, 'owner_adjust', note || null);
    if (amount && Number(amount) > 0) {
      await db.from('payments').insert({
        user_id: userId, amount_php: Number(amount),
        method: method || null, note: note || null
      });
    }
    res.json({ userId, balance: newBalance });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not adjust credits.' });
  }
});

app.post('/api/admin/assign-plan', requireAuth, requireOwner, async (req, res) => {
  try {
    const { userId, planId, grantCredits } = req.body || {};
    const { data: plan } = await db.from('plans').select('*').eq('id', planId).maybeSingle();
    if (!plan) return res.status(400).json({ error: 'Unknown plan.' });
    const { data: target } = await db.from('profiles').select('*').eq('id', userId).maybeSingle();
    if (!target) return res.status(404).json({ error: 'User not found.' });

    const periodEnd = plan.period_days
      ? new Date(Date.now() + plan.period_days * 86400000).toISOString()
      : null;
    const { error } = await db.from('profiles')
      .update({ plan_id: plan.id, plan_period_end: periodEnd }).eq('id', userId);
    if (error) throw error;

    let balance = target.credits_balance;
    if (grantCredits && plan.credits > 0) {
      balance = target.credits_balance + plan.credits;
      await setBalance(userId, balance, plan.credits, 'plan_grant',
        `${plan.name} plan assigned by owner`);
    }
    res.json({ userId, planId: plan.id, balance, planPeriodEnd: periodEnd });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not assign the plan.' });
  }
});

app.put('/api/admin/plans/:id', requireAuth, requireOwner, async (req, res) => {
  try {
    const { name, price_php, credits, period_days } = req.body || {};
    const patch = {};
    if (name !== undefined) patch.name = String(name);
    if (price_php !== undefined) patch.price_php = Number(price_php);
    if (credits !== undefined) patch.credits = parseInt(credits, 10);
    if (period_days !== undefined) patch.period_days = period_days === null || period_days === '' ? null : parseInt(period_days, 10);
    const { data, error } = await db.from('plans')
      .update(patch).eq('id', req.params.id).select('*').single();
    if (error) throw error;
    res.json({ plan: data });
  } catch (e) {
    console.error(e);
    res.status(500).json({ error: 'Could not update the plan.' });
  }
});

app.listen(PORT, () => console.log(`Auto Clipping running on port ${PORT}`));
