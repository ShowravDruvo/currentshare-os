-- CurrentShare Database Schema (5 tables)
-- Run this in your Supabase SQL Editor

create extension if not exists "pgcrypto";

-- 1. zones
create table if not exists public.zones (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  capacity_kw integer not null check (capacity_kw > 0),
  created_at timestamptz not null default now()
);

-- 2. consumers
create table if not exists public.consumers (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.zones(id) on delete cascade,
  name text not null,
  type text not null check (type in ('Hospital', 'School', 'Housing', 'Others')),
  created_at timestamptz not null default now()
);

-- 3. runs
create table if not exists public.runs (
  id uuid primary key default gen_random_uuid(),
  zone_id uuid not null references public.zones(id) on delete cascade,
  quantum_min integer not null default 30 check (quantum_min > 0),
  energy_budget_kwh numeric not null default 210 check (energy_budget_kwh > 0),
  status text not null default 'draft' check (status in ('draft', 'running', 'paused', 'stopped', 'completed')),
  end_reason text check (end_reason in ('all_done', 'budget_exhausted')),
  started_at timestamptz,
  ended_at timestamptz,
  sim_minute integer not null default 0 check (sim_minute >= 0)
);

-- 4. demands
create table if not exists public.demands (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs(id) on delete cascade,
  consumer_id uuid not null references public.consumers(id) on delete cascade,
  kw_needed integer not null check (kw_needed >= 5),
  minutes_needed integer not null check (minutes_needed >= 1 and minutes_needed <= 600),
  minutes_received integer not null default 0 check (minutes_received >= 0),
  urgent boolean not null default false,
  arrival_order integer not null,
  status text not null default 'waiting' check (status in ('waiting', 'running', 'done')),
  total_waited_min integer not null default 0 check (total_waited_min >= 0),
  finished_at_min integer,
  unique (run_id, consumer_id)
);

-- 5. turns
create table if not exists public.turns (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references public.runs(id) on delete cascade,
  demand_id uuid not null references public.demands(id) on delete cascade,
  start_min integer not null check (start_min >= 0),
  end_min integer not null check (end_min >= start_min)
);

-- Row Level Security: public read, admin-only write
alter table public.zones enable row level security;
alter table public.consumers enable row level security;
alter table public.runs enable row level security;
alter table public.demands enable row level security;
alter table public.turns enable row level security;

-- Public read policies
create policy "Public read zones" on public.zones for select using (true);
create policy "Public read consumers" on public.consumers for select using (true);
create policy "Public read runs" on public.runs for select using (true);
create policy "Public read demands" on public.demands for select using (true);
create policy "Public read turns" on public.turns for select using (true);

-- Authenticated admin write policies
create policy "Admin write zones" on public.zones for all to authenticated using (true) with check (true);
create policy "Admin write consumers" on public.consumers for all to authenticated using (true) with check (true);
create policy "Admin write runs" on public.runs for all to authenticated using (true) with check (true);
create policy "Admin write demands" on public.demands for all to authenticated using (true) with check (true);
create policy "Admin write turns" on public.turns for all to authenticated using (true) with check (true);

-- Enable Realtime for live board updates
alter publication supabase_realtime add table public.runs;
alter publication supabase_realtime add table public.demands;
alter publication supabase_realtime add table public.turns;
