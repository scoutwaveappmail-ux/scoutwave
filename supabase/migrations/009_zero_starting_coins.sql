-- New accounts start with no coins. Existing balances are not touched.
alter table public.entitlements alter column coins set default 0;
