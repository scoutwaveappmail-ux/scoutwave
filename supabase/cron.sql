-- NOT NEEDED while vercel.json has a "crons" block: running both would start every job twice.
-- The jobs call the backend on Vercel (https://myscoutwave.com/api/cron). Change the address if your domain differs.
-- 1. First store the same value as the CRON_SECRET environment variable in Vercel, once, in the SQL editor:
--      select vault.create_secret('PASTE_YOUR_CRON_SECRET_HERE', 'cron_secret');
-- 2. Then run this whole file.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.call_scoutwave_job(task text) returns bigint
language sql security definer set search_path = '' as $$
  select net.http_get(
    url := 'https://myscoutwave.com/api/cron?task=' || task,
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    timeout_milliseconds := 305000
  );
$$;
revoke all on function public.call_scoutwave_job(text) from public, anon, authenticated;

select cron.schedule('scoutwave-grade', '30 4 * * *', $$select public.call_scoutwave_job('grade')$$);
-- Hourly from 05:15 to 23:15 UTC (after grading). A run does nothing when tomorrow is already done.
select cron.schedule('scoutwave-predict', '15 5-23 * * *', $$select public.call_scoutwave_job('predict')$$);
-- DeepSeek: every 10 minutes, until every listed match has a prediction (finished ones are skipped).
select cron.schedule('scoutwave-ai', '*/10 * * * *', $$select public.call_scoutwave_job('ai')$$);
-- Push alerts were removed. If the old every-minute job exists, run once: select cron.unschedule('scoutwave-push');

-- Blend the model with market odds and outside tips shortly before kick-off (no football API requests).
select cron.schedule('scoutwave-blend', '*/30 * * * *', $$select public.call_scoutwave_job('blend')$$);
