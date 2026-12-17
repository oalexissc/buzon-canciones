-- Pega esto completo en Supabase > SQL Editor > Run

create table if not exists songs (
  id uuid primary key default gen_random_uuid(),
  room text not null,                       -- hash del código secreto
  author text not null,
  kind text not null default 'song',        -- song | album | playlist
  title text,
  artist text,
  thumbnail text,
  spotify_url text,
  apple_url text,
  page_url text,
  note text,
  tracks jsonb,                             -- canciones de una playlist
  comments jsonb not null default '[]'::jsonb,   -- comentarios de cada canción
  reactions jsonb not null default '{}'::jsonb,
  pinned boolean not null default false,    -- canción del día
  created_at timestamptz not null default now()
);

create index if not exists songs_room_created_idx on songs (room, created_at desc);

-- Seguridad: sin políticas, nadie puede leer ni escribir desde el navegador.
-- Solo las funciones de Vercel (con la service key) acceden a la tabla.
alter table songs enable row level security;

-- Si ya habías corrido la versión anterior de este archivo, corre solo esta línea:
alter table songs add column if not exists tracks jsonb;
alter table songs add column if not exists comments jsonb not null default '[]'::jsonb;

-- Lista de cosas por hacer juntos (si ya habías corrido lo anterior, corre solo desde aquí hasta el final)
create table if not exists todos (
  id uuid primary key default gen_random_uuid(),
  room text not null,
  text text not null,
  added_by text not null,
  done boolean not null default false,
  done_by text,
  done_at timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists todos_room_idx on todos (room, created_at);
alter table todos enable row level security;

-- Avisos en el celular (notificaciones push): corre desde aquí hasta el final
create table if not exists push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  room text not null,
  who text not null,                  -- Sapito o Sapita
  endpoint text not null unique,      -- dirección del celular en el servicio de avisos
  subscription jsonb not null,
  created_at timestamptz not null default now()
);
create index if not exists push_room_idx on push_subscriptions (room);
alter table push_subscriptions enable row level security;
