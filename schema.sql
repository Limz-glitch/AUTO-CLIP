-- ============================================================
-- AUTO CLIPPING — Supabase schema
-- Paste this whole file into Supabase → SQL Editor → New query → Run.
-- It is safe to run once on a fresh project.
-- ============================================================

-- ---------- PLANS ----------
create table if not exists public.plans (
  id          text primary key,              -- 'free', 'pro_monthly', 'pro_yearly'
  name        text not null,
  price_php   numeric not null default 0,    -- display price in pesos
  credits     int  not null default 0,       -- credits granted when the plan is assigned/bought
  period_days int,                           -- null = no expiry (Free)
  created_at  timestamptz not null default now()
);

-- ---------- PROFILES (one row per registered user) ----------
create table if not exists public.profiles (
  id              uuid primary key references auth.users(id) on delete cascade,
  email           text not null,
  role            text not null default 'user' check (role in ('user','owner')),
  plan_id         text references public.plans(id) default 'free',
  credits_balance int  not null default 0,
  plan_period_end timestamptz,               -- when the current paid plan period ends
  created_at      timestamptz not null default now()
);

-- ---------- CREDIT LEDGER (every credit movement) ----------
create table if not exists public.credit_ledger (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  delta         int  not null,               -- + credits added, - credits spent
  balance_after int  not null,
  kind          text not null,               -- signup_bonus | export | refund | owner_adjust | plan_grant
  note          text,                        -- e.g. "Paid via GCash" (owner entries)
  created_at    timestamptz not null default now()
);

-- ---------- EXPORT LOG ----------
create table if not exists public.export_log (
  id            bigint generated always as identity primary key,
  user_id       uuid not null references public.profiles(id) on delete cascade,
  title         text,
  format        text,                        -- '9:16' | '1:1' | '16:9'
  quality       text,                        -- 'standard' | 'hd'
  credits_spent int  not null default 0,
  refunded      boolean not null default false,
  created_at    timestamptz not null default now()
);

-- ---------- PAYMENTS (optional — owner's manual payment records) ----------
create table if not exists public.payments (
  id         bigint generated always as identity primary key,
  user_id    uuid references public.profiles(id) on delete set null,
  amount_php numeric not null default 0,
  method     text,                           -- 'GCash' | 'Maya' | 'Cash' | ...
  note       text,
  created_at timestamptz not null default now()
);

-- ---------- SEED PLANS ----------
insert into public.plans (id, name, price_php, credits, period_days) values
  ('free',        'Free',        0,    10,   null),
  ('pro_monthly', 'Pro Monthly', 299,  150,  30),
  ('pro_yearly',  'Pro Yearly',  2990, 2400, 365)
on conflict (id) do nothing;

-- ---------- ROW LEVEL SECURITY ----------
-- The app's server talks to these tables with the SERVICE ROLE key,
-- which bypasses RLS. RLS is enabled with NO public policies on purpose:
-- nobody can read or write these tables directly from a browser.
alter table public.plans         enable row level security;
alter table public.profiles      enable row level security;
alter table public.credit_ledger enable row level security;
alter table public.export_log    enable row level security;
alter table public.payments      enable row level security;

-- Helpful indexes
create index if not exists idx_ledger_user   on public.credit_ledger(user_id, created_at desc);
create index if not exists idx_exports_user  on public.export_log(user_id, created_at desc);
create index if not exists idx_payments_user on public.payments(user_id, created_at desc);
