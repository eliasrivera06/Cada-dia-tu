-- ============================================================================
-- Cada Día Tú · Etapa 1: Esquema relacional, índices, RLS y Storage privado
-- ============================================================================

create extension if not exists pgcrypto;

-- ----------------------------------------------------------------------------
-- 1. Tablas principales
-- ----------------------------------------------------------------------------

create table if not exists public.calendars (
  id uuid primary key default gen_random_uuid(),
  creator_name text not null check (char_length(trim(creator_name)) between 1 and 120),
  recipient_name text not null check (char_length(trim(recipient_name)) between 1 and 120),
  start_date date not null,
  number_of_days integer not null check (number_of_days between 1 and 31),
  unlock_time time not null default '08:00:00',
  timezone text not null default 'America/Lima' check (char_length(trim(timezone)) between 1 and 64),
  theme text not null default 'rosa' check (theme in ('rosa', 'navidad', 'noche', 'crema')),
  editor_token_hash text not null unique check (editor_token_hash ~ '^[a-f0-9]{64}$'),
  simple_view boolean not null default false,
  version integer not null default 1 check (version >= 1),
  migration_key text unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.calendar_days (
  id uuid primary key default gen_random_uuid(),
  calendar_id uuid not null references public.calendars(id) on delete cascade,
  day_number integer not null check (day_number between 1 and 31),
  content_type text not null default '' check (
    content_type in (
      '',
      'photo',
      'gallery',
      'video',
      'audio',
      'spotify',
      'apple',
      'youtube',
      'tiktok',
      'letter',
      'voucher',
      'quiz',
      'puzzle',
      'map',
      'reasons',
      'ba',
      'open',
      'count',
      'gif',
      'link'
    )
  ),
  content_data jsonb not null default '{}'::jsonb,
  version integer not null default 1 check (version >= 1),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint uq_calendar_days_calendar_day unique (calendar_id, day_number)
);

create table if not exists public.redemptions (
  id uuid primary key default gen_random_uuid(),
  calendar_day_id uuid not null unique references public.calendar_days(id) on delete cascade,
  redeemed boolean not null default false,
  redeemed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- ----------------------------------------------------------------------------
-- 2. Índices
-- ----------------------------------------------------------------------------

create index if not exists idx_calendars_created_at
  on public.calendars (created_at desc);

create index if not exists idx_calendar_days_calendar_day
  on public.calendar_days (calendar_id, day_number);

create index if not exists idx_redemptions_calendar_day_id
  on public.redemptions (calendar_day_id);

-- ----------------------------------------------------------------------------
-- 3. Triggers de updated_at y control de versión optimista
-- ----------------------------------------------------------------------------

create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

create or replace function public.handle_versioned_update()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  new.version := old.version + 1;
  return new;
end;
$$;

drop trigger if exists trg_calendars_versioned_update on public.calendars;
create trigger trg_calendars_versioned_update
  before update on public.calendars
  for each row
  execute function public.handle_versioned_update();

drop trigger if exists trg_calendar_days_versioned_update on public.calendar_days;
create trigger trg_calendar_days_versioned_update
  before update on public.calendar_days
  for each row
  execute function public.handle_versioned_update();

drop trigger if exists trg_redemptions_updated_at on public.redemptions;
create trigger trg_redemptions_updated_at
  before update on public.redemptions
  for each row
  execute function public.handle_updated_at();

-- ----------------------------------------------------------------------------
-- 4. Row Level Security (RLS): denegación total a clientes anónimos directos
--    Todas las lecturas y escrituras pasan por la Edge Function `calendar-api`
--    tras verificar el hash SHA-256 del token privado de edición.
-- ----------------------------------------------------------------------------

alter table public.calendars enable row level security;
alter table public.calendar_days enable row level security;
alter table public.redemptions enable row level security;

alter table public.calendars force row level security;
alter table public.calendar_days force row level security;
alter table public.redemptions force row level security;

revoke all on table public.calendars from anon, authenticated;
revoke all on table public.calendar_days from anon, authenticated;
revoke all on table public.redemptions from anon, authenticated;

-- ----------------------------------------------------------------------------
-- 5. Bucket privado de Supabase Storage para archivos multimedia
-- ----------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'calendar-media',
  'calendar-media',
  false,
  157286400, -- 150 MB
  array[
    'image/jpeg',
    'image/png',
    'image/webp',
    'image/gif',
    'video/mp4',
    'video/webm',
    'video/quicktime',
    'audio/mpeg',
    'audio/mp4',
    'audio/x-m4a',
    'audio/aac',
    'audio/ogg',
    'audio/wav',
    'audio/webm'
  ]
)
on conflict (id) do update set
  public = false,
  file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;
