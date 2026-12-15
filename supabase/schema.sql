-- Ratio schema. Run once in Supabase: SQL Editor > New query > paste > Run.
-- Every table is locked to the signed-in user (row level security).

create table if not exists macro_defs (
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  key text not null,
  label text not null,
  unit text not null check (unit in ('g', 'mg', 'kcal')),
  target numeric,
  is_core boolean not null default false,
  sort_order int not null default 0,
  primary key (user_id, key)
);

create table if not exists user_settings (
  user_id uuid primary key default auth.uid() references auth.users on delete cascade,
  meals_per_day int not null default 3,
  snacks_per_day int not null default 2,
  weight_unit text not null default 'g' check (weight_unit in ('g', 'oz'))
);

-- Used by the Pantry piece (next). Created now so we don't need a migration later.
create table if not exists pantry_foods (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  name text not null,
  serving_g numeric not null,
  nutrients jsonb not null default '{}'::jsonb,
  in_stock boolean not null default true,
  created_at timestamptz not null default now()
);

alter table macro_defs enable row level security;
alter table user_settings enable row level security;
alter table pantry_foods enable row level security;

drop policy if exists "own rows" on macro_defs;
drop policy if exists "own rows" on user_settings;
drop policy if exists "own rows" on pantry_foods;
create policy "own rows" on macro_defs for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own rows" on user_settings for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
create policy "own rows" on pantry_foods for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

-- Lets signed-in users reach the tables (row level security still limits them to their own rows).
grant usage on schema public to authenticated;
grant select, insert, update, delete on macro_defs, user_settings, pantry_foods to authenticated;

create table if not exists recipes (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  title text not null,
  servings numeric not null default 1 check (servings > 0),
  ingredients jsonb not null default '[]'::jsonb,
  steps text not null default '',
  source_url text,
  source text not null default 'manual',
  created_at timestamptz not null default now()
);

alter table recipes enable row level security;
drop policy if exists "own rows" on recipes;
create policy "own rows" on recipes for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update, delete on recipes to authenticated;

create table if not exists meal_plan (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users on delete cascade,
  plan_date date not null,
  slot_type text not null check (slot_type in ('meal', 'snack')),
  slot_index int not null default 1,
  title text not null,
  recipe_id uuid references recipes(id) on delete set null,
  ingredients jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists meal_plan_user_date on meal_plan (user_id, plan_date);

alter table meal_plan enable row level security;
drop policy if exists "own rows" on meal_plan;
create policy "own rows" on meal_plan for all using (auth.uid() = user_id) with check (auth.uid() = user_id);

grant select, insert, update, delete on meal_plan to authenticated;

alter table recipes add column if not exists category text;
alter table recipes add column if not exists original_text text;

alter table pantry_foods add column if not exists always_have boolean not null default false;
