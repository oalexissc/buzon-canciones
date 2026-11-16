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

-- Tono compartido de los dibujos, aislado por buzón y personaje.
create table if not exists avatar_colors (
  room text not null,
  author text not null check (author in ('Sapito', 'Sapita')),
  color text not null default '#1c2b6e' check (color ~ '^#[0-9A-Fa-f]{6}$'),
  skin_color text not null default '#f2c7a6' check (skin_color ~ '^#[0-9A-Fa-f]{6}$'),
  hair_color text not null default '#26223e' check (hair_color ~ '^#[0-9A-Fa-f]{6}$'),
  primary key (room, author)
);
alter table avatar_colors enable row level security;
alter table avatar_colors add column if not exists skin_color text not null default '#f2c7a6' check (skin_color ~ '^#[0-9A-Fa-f]{6}$');
alter table avatar_colors add column if not exists hair_color text not null default '#26223e' check (hair_color ~ '^#[0-9A-Fa-f]{6}$');
