-- Backup providers' league and team ids are larger than a 32-bit integer.
alter table public.predictions
  alter column league_id type bigint,
  alter column home_id type bigint,
  alter column away_id type bigint;
