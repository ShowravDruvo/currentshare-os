-- Migration: Add real energy accounting columns to runs table
alter table public.runs
  add column if not exists energy_budget_kwh numeric not null default 210 check (energy_budget_kwh > 0),
  add column if not exists end_reason text check (end_reason in ('all_done', 'budget_exhausted'));
