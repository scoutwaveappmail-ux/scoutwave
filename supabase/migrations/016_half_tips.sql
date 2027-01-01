-- Lets prediction_benchmarks hold outside half-time tips (source "ht:<site>") beside 'market' and 'forebet'.
-- Only needed to import such tips. Half-time grading itself needs no database change.
alter table public.prediction_benchmarks drop constraint if exists prediction_benchmarks_source_check;
alter table public.prediction_benchmarks add constraint prediction_benchmarks_source_check
  check (source in ('market','forebet') or source ~ '^ht:[a-z0-9_-]{2,30}$');
