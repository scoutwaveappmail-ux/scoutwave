-- Scheduled jobs (replaces the "crons" block that was in vercel.json).
-- The jobs call the backend on Vercel (https://app.myscoutwave.com/api/cron). Change the address if your domain differs.
-- 1. First store the same value as the CRON_SECRET environment variable in Vercel, once, in the SQL editor:
--      select vault.create_secret('PASTE_YOUR_CRON_SECRET_HERE', 'cron_secret');
-- 2. Then run this whole file.
create extension if not exists pg_cron;
create extension if not exists pg_net;

create or replace function public.call_scoutwave_job(task text) returns bigint
language sql security definer set search_path = '' as $$
  select net.http_get(
    url := 'https://app.myscoutwave.com/api/cron?task=' || task,
    headers := jsonb_build_object('Authorization', 'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'cron_secret')),
    timeout_milliseconds := 65000
  );
$$;
revoke all on function public.call_scoutwave_job(text) from public, anon, authenticated;

select cron.schedule('scoutwave-grade', '30 4 * * *', $$select public.call_scoutwave_job('grade')$$);
select cron.schedule('scoutwave-predict', '0 6 * * *', $$select public.call_scoutwave_job('predict')$$);
-- Goal/kick-off alerts, every minute. Uncomment ONLY if no outside scheduler (cron-job.org) already calls task=push.
-- select cron.schedule('scoutwave-push', '* * * * *', $$select public.call_scoutwave_job('push')$$);
