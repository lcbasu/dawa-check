-- create alerts schema
--
-- Every table here is read and written only by the app's server code
-- (db-js, as amplify_admin). Browsers never query these tables: RLS is on,
-- and anon/authenticated get no grants and no policies, so the Data API
-- serves them nothing.

create extension if not exists "pg_trgm" with schema extensions cascade;

-- One row per batch that a government lab reported as failing.
create table public.alerts (
  id               bigint generated always as identity primary key,
  kind             text not null check (kind in ('nsq', 'spurious')),
  report_month     date not null,          -- first day of the alert's month
  product_name     text not null,
  brand_name       text,
  batch_no         text not null,          -- as printed in the alert
  batch_key        text not null,          -- upper-case, letters and digits only
  batch_skeleton   text not null,          -- batch_key with look-alike characters folded (O->0, I->1, ...)
  mfg_date         text,
  expiry_date      text,
  manufacturer     text not null,
  manufacturer_key text not null,          -- lower-case name before the address
  reason           text,
  reported_by      text,
  reporting_source text,
  firm_reply       text,
  remarks          text,
  source_hash      text not null unique,   -- sha256 of the source row: re-syncs are idempotent
  created_at       timestamptz not null default now()
);

create index alerts_batch_key_idx on public.alerts (batch_key);
create index alerts_batch_skeleton_idx on public.alerts (batch_skeleton);
create index alerts_batch_trgm_idx on public.alerts using gin (batch_key extensions.gin_trgm_ops);
create index alerts_mfr_trgm_idx on public.alerts using gin (manufacturer_key extensions.gin_trgm_ops);
create index alerts_month_idx on public.alerts (report_month desc);

alter table public.alerts enable row level security;

-- Drug combinations the Government of India has prohibited (Section 26A).
create table public.banned_fdc (
  id            bigint generated always as identity primary key,
  combination   text not null,              -- as written in the notification
  salts         text[] not null,            -- normalised salt names, sorted
  salt_key      text not null unique,       -- salts joined with '+'
  notification  text not null,              -- e.g. S.O. 3068(E)
  notified_on   date not null,
  source_url    text not null,
  created_at    timestamptz not null default now()
);

create index banned_fdc_salts_idx on public.banned_fdc using gin (salts);

alter table public.banned_fdc enable row level security;

-- A log of every data refresh, shown on the Sources page.
create table public.sync_runs (
  id            bigint generated always as identity primary key,
  started_at    timestamptz not null default now(),
  finished_at   timestamptz,
  months        integer not null default 0,
  rows_seen     integer not null default 0,
  rows_added    integer not null default 0,
  ok            boolean,
  note          text
);

alter table public.sync_runs enable row level security;

-- Per-day request counters, so a public URL can't run up the AI bill.
create table public.usage_counters (
  day        date not null,
  bucket     text not null,                -- 'global' or a salted hash of the caller's IP
  action     text not null,                -- 'read_label' | 'speak'
  count      integer not null default 0,
  primary key (day, bucket, action)
);

alter table public.usage_counters enable row level security;
