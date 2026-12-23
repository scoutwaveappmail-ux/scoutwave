-- 008: error_events (reconstructed from the live database; this migration was applied
-- directly on the project but was missing from the repo).
-- Idempotent: safe to run on a project that already has it.

create table if not exists public.error_events (
  fingerprint text primary key,
  source      text not null,
  message     text not null,
  stack       text not null default '',
  route       text not null default '',
  version     text not null default '',
  ua          text not null default '',
  count       integer not null default 1,
  first_seen  timestamptz not null default now(),
  last_seen   timestamptz not null default now()
);

create index if not exists error_events_last_idx on public.error_events (last_seen desc);

-- RLS on with no policies: only the service role / SECURITY DEFINER function can touch it.
alter table public.error_events enable row level security;

create or replace function public.report_error(
  p_fingerprint text, p_source text, p_message text, p_stack text,
  p_route text, p_version text, p_ua text
) returns void
language plpgsql
security definer
set search_path to 'public'
as $function$
begin
  insert into public.error_events (fingerprint, source, message, stack, route, version, ua)
  values (p_fingerprint, p_source, p_message, p_stack, p_route, p_version, p_ua)
  on conflict (fingerprint) do update
    set count = error_events.count + 1, last_seen = now(), route = excluded.route, version = excluded.version, ua = excluded.ua;
  if random() < 0.02 then
    delete from public.error_events where last_seen < now() - interval '30 days';
    delete from public.error_events where fingerprint in (select fingerprint from public.error_events order by last_seen desc offset 500);
  end if;
end $function$;

revoke all on function public.report_error(text,text,text,text,text,text,text) from public, anon, authenticated;
grant execute on function public.report_error(text,text,text,text,text,text,text) to service_role;
