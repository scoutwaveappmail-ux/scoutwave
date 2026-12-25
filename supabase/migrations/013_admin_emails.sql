-- Who may open the admin dashboard (/mingt-t). Read only by the server (service-role key):
-- Row Level Security is on with no policies, so the browser can neither read nor change it.
-- Emails in the ADMIN_EMAIL environment variable still work as well.
create table if not exists public.admin_emails (
  email    text primary key check (email = lower(btrim(email))),
  added_at timestamptz not null default now()
);
alter table public.admin_emails enable row level security;
revoke all on table public.admin_emails from anon, authenticated;

insert into public.admin_emails (email) values
  ('chimekenechukwuprosper@gmail.com'),
  ('scoutwave.appmail@gmail.com'),
  ('michealkingg2006@gmail.com'),
  ('michealking200k@gmail.com')
on conflict (email) do nothing;
