-- supabase/migrations/0027_calendario.sql
--
-- Calendario 2027: a shared day-by-day calendar. calendar_plans holds
-- free-text plans for a date (title + optional time), editable/deletable
-- by any space member (unlike Tablón's author-only posts — this is meant
-- to work like a shared agenda, not individually-owned content), so plain
-- RLS policies are enough; no SECURITY DEFINER functions needed.
--
-- calendar_day_photos holds at most one photo per space+date (unique
-- constraint), uploaded to a fixed Storage path so a replacement upload
-- overwrites in place via upsert instead of accumulating orphaned files
-- (same reasoning as the avatars bucket in 0022_profile_avatar.sql). This
-- table is also where the future WhatsApp-bot photo-of-the-day
-- integration will write to — no schema change needed for that later.

create table public.calendar_plans (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  date date not null,
  title text not null check (char_length(btrim(title)) > 0),
  time time,
  created_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

create index calendar_plans_space_date_idx on public.calendar_plans (space_id, date);

alter table public.calendar_plans enable row level security;

create policy "space members can read calendar plans"
  on public.calendar_plans for select
  using (public.is_space_member(space_id));

create policy "space members can add calendar plans"
  on public.calendar_plans for insert
  with check (public.is_space_member(space_id) and created_by = auth.uid());

create policy "space members can edit any calendar plan"
  on public.calendar_plans for update
  using (public.is_space_member(space_id));

create policy "space members can delete any calendar plan"
  on public.calendar_plans for delete
  using (public.is_space_member(space_id));

create table public.calendar_day_photos (
  id uuid primary key default gen_random_uuid(),
  space_id uuid not null references public.spaces(id) on delete cascade,
  date date not null,
  storage_path text not null,
  uploaded_by uuid not null references auth.users(id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (space_id, date)
);

alter table public.calendar_day_photos enable row level security;

create policy "space members can read calendar day photos"
  on public.calendar_day_photos for select
  using (public.is_space_member(space_id));

create policy "space members can add calendar day photos"
  on public.calendar_day_photos for insert
  with check (public.is_space_member(space_id) and uploaded_by = auth.uid());

create policy "space members can replace calendar day photos"
  on public.calendar_day_photos for update
  using (public.is_space_member(space_id));

create policy "space members can delete calendar day photos"
  on public.calendar_day_photos for delete
  using (public.is_space_member(space_id));

insert into storage.buckets (id, name, public)
values ('calendar-photos', 'calendar-photos', false)
on conflict (id) do nothing;

create policy "space members can read calendar photos"
  on storage.objects for select
  using (
    bucket_id = 'calendar-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can upload calendar photos"
  on storage.objects for insert
  with check (
    bucket_id = 'calendar-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can replace calendar photos"
  on storage.objects for update
  using (
    bucket_id = 'calendar-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );

create policy "space members can delete calendar photos"
  on storage.objects for delete
  using (
    bucket_id = 'calendar-photos'
    and public.is_space_member((storage.foldername(name))[1]::uuid)
  );
