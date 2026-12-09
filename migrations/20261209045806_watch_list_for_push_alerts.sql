-- watch list for push alerts
--
-- A phone that turns on alerts is stored as its Web Push address only: no name,
-- no number, no account. Its watched batches are re-checked whenever a new CDSCO
-- list arrives. Like every table here, only the server reads it: RLS on, no grants.

create table public.watchers (
  id               uuid primary key default gen_random_uuid(),
  endpoint         text not null unique,      -- the browser's push service URL for this phone
  p256dh           text not null,             -- the browser's public key for encrypting messages
  auth             text not null,
  lang             text not null default 'en' check (lang in ('en', 'hi')),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

alter table public.watchers enable row level security;

create table public.watched_batches (
  watcher_id       uuid not null references public.watchers (id) on delete cascade,
  batch_key        text not null,             -- normalised like alerts.batch_key
  manufacturer_key text not null default '',  -- normalised like alerts.manufacturer_key; '' if unknown
  label            text,                      -- what the phone calls it, e.g. "Paracetamol 500"
  notified_at      timestamptz,               -- last time this batch triggered an alert
  primary key (watcher_id, batch_key, manufacturer_key)
);

create index watched_batches_batch_key_idx on public.watched_batches (batch_key);

alter table public.watched_batches enable row level security;
