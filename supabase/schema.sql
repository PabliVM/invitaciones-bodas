-- Ejecutar en Supabase → SQL Editor. Se puede ejecutar varias veces.
-- Instalación nueva: después ejecutar fase1_auth.sql … fase5_planes.sql en orden.

create table if not exists weddings (
  id text primary key default gen_random_uuid()::text,
  data jsonb not null default '{}'::jsonb,
  creado_en timestamptz not null default now(),
  actualizado_en timestamptz not null default now()
);

create table if not exists rsvps (
  id bigint generated always as identity primary key,
  boda_id text not null references weddings(id) on delete cascade,
  nombre text,
  asistencia text,
  mensaje text,
  enviado_en timestamptz not null default now()
);

create table if not exists formularios (
  id bigint generated always as identity primary key,
  boda_id text not null references weddings(id) on delete cascade,
  respuestas jsonb not null default '{}'::jsonb,
  enviado_en timestamptz not null default now()
);

alter table weddings enable row level security;
alter table rsvps enable row level security;
alter table formularios enable row level security;

-- Políticas: NO se crean aquí (están en fase1_auth.sql y fase3_web_novios.sql).
-- Retira el acceso abierto de la versión antigua por si existiera. No toca datos ni otras políticas.
drop policy if exists "weddings_all" on weddings;
drop policy if exists "rsvps_insert" on rsvps;
drop policy if exists "formularios_insert" on formularios;
