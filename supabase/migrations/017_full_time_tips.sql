-- Lets prediction_benchmarks hold full-time tips from any outside site (source "ft:<site>").
alter table public.prediction_benchmarks drop constraint if exists prediction_benchmarks_source_check;
alter table public.prediction_benchmarks add constraint prediction_benchmarks_source_check
  check (source in ('market','forebet') or source ~ '^(ht|ft):[a-z0-9_-]{2,30}$');
