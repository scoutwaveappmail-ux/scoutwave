-- Pages the admin has chosen for the AI to read. Server only (RLS on, no policies).
create table if not exists public.ai_sources (
  id uuid primary key default gen_random_uuid(),
  url text not null unique,
  created_at timestamptz not null default now(),
  collected_at timestamptz,
  facts jsonb,
  error text
);
alter table public.ai_sources enable row level security;
