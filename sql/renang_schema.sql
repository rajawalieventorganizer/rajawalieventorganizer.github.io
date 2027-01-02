-- RAJAWALI SWIMMING CHAMPIONSHIP
-- Migration terpisah; tidak mengubah tabel event umum REO.
-- Jalankan satu kali pada Supabase SQL Editor setelah meninjau backup.
-- BAGIAN I. PEMERIKSAAN AWAL
do $preflight$
declare v_table regclass; v_type text;
begin
 v_table:=to_regclass('public.organizer_admins');
 -- Project staging yang masih kosong belum memiliki tabel admin REO.
 -- Buat tabel kompatibilitas minimal hanya jika tabel tersebut belum ada.
 -- Pada database REO yang sudah memiliki tabel ini, struktur existing tidak diubah.
 if v_table is null then
  execute 'create table public.organizer_admins (user_id uuid primary key references auth.users(id) on delete cascade)';
  execute 'alter table public.organizer_admins enable row level security';
  v_table:=to_regclass('public.organizer_admins');
  raise notice 'PREFLIGHT: tabel organizer_admins minimal dibuat untuk staging. Tambahkan UUID pengguna Auth penguji sebagai admin setelah migrasi.';
 end if;
 select format_type(a.atttypid,a.atttypmod) into v_type from pg_attribute a where a.attrelid=v_table and a.attname='user_id' and not a.attisdropped;
 if v_type is null then raise exception 'PREFLIGHT GAGAL: organizer_admins.user_id tidak ditemukan.'; end if;
 if v_type<>'uuid' then raise exception 'PREFLIGHT GAGAL: organizer_admins.user_id harus uuid, ditemukan %.',v_type; end if;
 raise notice 'PREFLIGHT LULUS: organizer_admins.user_id bertipe uuid.';
end
$preflight$;

begin;

create extension if not exists pgcrypto;

-- 1. Master kejuaraan
create table if not exists public.swim_meets (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  slug text not null unique,
  organizer text,
  venue text,
  address text,
  city text,
  province text,
  start_date date,
  end_date date,
  pool_length_m smallint not null default 50 check (pool_length_m in (25,50)),
  lane_count smallint not null default 8 check (lane_count between 1 and 20),
  age_reference_date date,
  status text not null default 'draft'
    check (status in ('draft','registration','running','completed','archived')),
  is_public boolean not null default false,
  public_participant_list boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (end_date is null or start_date is null or end_date >= start_date)
);

create table if not exists public.swim_clubs (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  city text,
  province text,
  coach_name text,
  contact_name text,
  contact_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name, city, province)
);

create table if not exists public.swim_schools (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  address text,
  city text,
  province text,
  contact_name text,
  contact_phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (name, city, province)
);

create table if not exists public.swim_athletes (
  id uuid primary key default gen_random_uuid(),
  athlete_code text unique,
  full_name text not null,
  sex text not null check (sex in ('male','female')),
  birth_date date not null,
  club_id uuid references public.swim_clubs(id) on delete set null,
  school_id uuid references public.swim_schools(id) on delete set null,
  coach_name text,
  admin_notes text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- 2. KU dan nomor perlombaan bersifat per-kejuaraan.
create table if not exists public.swim_age_groups (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  label text not null,
  min_age smallint not null check (min_age >= 0),
  max_age smallint not null check (max_age >= min_age),
  sex text check (sex in ('male','female')),
  sort_order smallint not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (meet_id, label, sex)
);

create table if not exists public.swim_events (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  age_group_id uuid not null references public.swim_age_groups(id) on delete restrict,
  event_code text,
  stroke text not null check (stroke in ('freestyle','breaststroke','backstroke','butterfly','medley')),
  distance_m integer not null check (distance_m in (25,50,100,200,400,800,1500)),
  sex text not null check (sex in ('male','female','mixed')),
  is_relay boolean not null default false,
  race_format text not null default 'timed_final'
    check (race_format in ('prelims_finals','timed_final')),
  qualifier_count smallint check (qualifier_count is null or qualifier_count > 0),
  sort_order integer not null default 0,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (meet_id, event_code),
  check ((race_format = 'timed_final' and qualifier_count is null) or race_format = 'prelims_finals')
);

create table if not exists public.swim_sessions (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  session_name text not null,
  session_date date not null,
  start_time time,
  warmup_start time,
  notes text,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.swim_session_events (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  session_id uuid not null references public.swim_sessions(id) on delete cascade,
  event_id uuid not null references public.swim_events(id) on delete cascade,
  sort_order integer not null default 0,
  unique(session_id,event_id)
);

-- 3. Pendaftaran dan susunan pertandingan.
create table if not exists public.swim_entries (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  event_id uuid not null references public.swim_events(id) on delete cascade,
  athlete_id uuid not null references public.swim_athletes(id) on delete restrict,
  entry_status text not null default 'accepted'
    check (entry_status in ('pending','accepted','rejected','scratched')),
  seed_time_ms integer check (seed_time_ms is null or seed_time_ms > 0),
  registration_batch_id uuid,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (event_id, athlete_id)
);

create table if not exists public.swim_heats (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  event_id uuid not null references public.swim_events(id) on delete cascade,
  session_id uuid references public.swim_sessions(id) on delete set null,
  round_type text not null check (round_type in ('prelim','final','timed_final','swim_off')),
  heat_number smallint not null check (heat_number > 0),
  status text not null default 'scheduled'
    check (status in ('scheduled','in_progress','completed','locked')),
  sort_order integer not null default 0,
  created_at timestamptz not null default now(),
  unique (event_id, round_type, heat_number)
);

create table if not exists public.swim_lanes (
  id uuid primary key default gen_random_uuid(),
  heat_id uuid not null references public.swim_heats(id) on delete cascade,
  lane_number smallint not null check (lane_number > 0),
  entry_id uuid not null references public.swim_entries(id) on delete restrict,
  created_at timestamptz not null default now(),
  unique (heat_id, lane_number),
  unique (heat_id, entry_id)
);

-- 4. Hasil. Status publik hanya dapat diubah melalui fungsi persetujuan/publikasi.
create table if not exists public.swim_results (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  event_id uuid not null references public.swim_events(id) on delete cascade,
  heat_id uuid not null references public.swim_heats(id) on delete cascade,
  lane_id uuid not null references public.swim_lanes(id) on delete cascade,
  time_ms integer check (time_ms is null or time_ms > 0),
  result_status text not null default 'valid'
    check (result_status in ('valid','DNS','DNF','DSQ','SCR','EXH')),
  dsq_reason text,
  notes text,
  recorded_by uuid references auth.users(id) on delete set null,
  verified_by uuid references auth.users(id) on delete set null,
  approved_by uuid references auth.users(id) on delete set null,
  verified_at timestamptz,
  approved_at timestamptz,
  publication_status text not null default 'hidden'
    check (publication_status in ('hidden','published','withdrawn')),
  published_at timestamptz,
  updated_at timestamptz not null default now(),
  unique (heat_id, lane_id),
  check ((result_status = 'valid' and time_ms is not null) or result_status <> 'valid')
);

create table if not exists public.swim_committee_members (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  display_name text,
  role_label text not null default 'Petugas',
  can_manage_entries boolean not null default false,
  can_manage_heats boolean not null default false,
  can_record_times boolean not null default false,
  can_verify_results boolean not null default false,
  can_approve_results boolean not null default false,
  can_publish_results boolean not null default false,
  can_view_reports boolean not null default false,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  unique (meet_id, user_id)
);

create table if not exists public.swim_import_batches (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  file_name text not null,
  total_rows integer not null default 0,
  imported_rows integer not null default 0,
  rejected_rows integer not null default 0,
  status text not null default 'validated'
    check (status in ('validated','imported','partial','failed')),
  uploaded_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.swim_medals (
  id uuid primary key default gen_random_uuid(),
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  event_id uuid not null references public.swim_events(id) on delete cascade,
  athlete_id uuid not null references public.swim_athletes(id) on delete restrict,
  medal_type text not null check (medal_type in ('gold','silver','bronze')),
  rank smallint not null check (rank between 1 and 3),
  result_id uuid references public.swim_results(id) on delete set null,
  awarded_at timestamptz not null default now(),
  unique (event_id, athlete_id),
  unique (event_id, rank, athlete_id)
);

create table if not exists public.swim_audit_logs (
  id bigint generated always as identity primary key,
  meet_id uuid references public.swim_meets(id) on delete set null,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create table if not exists public.swim_publication_logs (
  id bigint generated always as identity primary key,
  meet_id uuid not null references public.swim_meets(id) on delete cascade,
  actor_id uuid references auth.users(id) on delete set null,
  action text not null check (action in ('publish','withdraw','republish')),
  reason text,
  created_at timestamptz not null default now()
);

-- 5. Indeks untuk query panel dan laporan.
create index if not exists swim_meets_public_idx on public.swim_meets(is_public,status,start_date);
create index if not exists swim_athletes_name_idx on public.swim_athletes using gin (to_tsvector('simple', full_name));
create index if not exists swim_age_groups_meet_idx on public.swim_age_groups(meet_id,sort_order);
create index if not exists swim_events_meet_idx on public.swim_events(meet_id,sort_order);
create index if not exists swim_entries_meet_event_idx on public.swim_entries(meet_id,event_id,entry_status);
create index if not exists swim_entries_athlete_idx on public.swim_entries(athlete_id);
create index if not exists swim_session_events_idx on public.swim_session_events(meet_id,session_id,sort_order);
create index if not exists swim_heats_event_idx on public.swim_heats(event_id,round_type,heat_number);
create index if not exists swim_lanes_heat_idx on public.swim_lanes(heat_id,lane_number);
create index if not exists swim_results_meet_idx on public.swim_results(meet_id,event_id,publication_status);
create index if not exists swim_committee_user_idx on public.swim_committee_members(user_id,meet_id,is_active);

-- 6. Fungsi pemeriksaan akses. SECURITY DEFINER mencegah rekursi RLS.
create or replace function public.swim_is_admin()
returns boolean language sql stable security definer
set search_path = public, auth, pg_temp
as $$
  select exists (select 1 from public.organizer_admins a where a.user_id = auth.uid());
$$;

create or replace function public.swim_can_access_meet(p_meet_id uuid)
returns boolean language sql stable security definer
set search_path = public, auth, pg_temp
as $$
  select public.swim_is_admin() or exists (
    select 1 from public.swim_committee_members c
    where c.meet_id = p_meet_id and c.user_id = auth.uid() and c.is_active
  );
$$;

create or replace function public.swim_has_permission(p_meet_id uuid, p_permission text)
returns boolean language sql stable security definer
set search_path = public, auth, pg_temp
as $$
  select public.swim_is_admin() or exists (
    select 1
    from public.swim_committee_members c
    where c.meet_id = p_meet_id and c.user_id = auth.uid() and c.is_active
      and case p_permission
        when 'manage_entries' then c.can_manage_entries
        when 'manage_heats' then c.can_manage_heats
        when 'record_times' then c.can_record_times
        when 'verify_results' then c.can_verify_results
        when 'approve_results' then c.can_approve_results
        when 'publish_results' then c.can_publish_results
        when 'view_reports' then c.can_view_reports
        else false
      end
  );
$$;

create or replace function public.swim_log(p_meet_id uuid,p_action text,p_entity_type text,p_entity_id text,p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
begin
  if not public.swim_is_admin() then
    raise exception 'Hanya Master Admin yang dapat menulis audit log melalui fungsi ini';
  end if;
  insert into public.swim_audit_logs(meet_id,actor_id,action,entity_type,entity_id,details)
  values(p_meet_id,auth.uid(),p_action,p_entity_type,p_entity_id,coalesce(p_details,'{}'::jsonb));
end;
$$;

-- Validasi dan persetujuan hasil.
-- Audit internal dipanggil oleh RPC workflow SECURITY DEFINER.
-- Tidak diberi EXECUTE kepada role aplikasi agar pengguna tidak dapat memalsukan log.
create or replace function public.swim_write_audit(p_meet_id uuid,p_action text,p_entity_type text,p_entity_id text,p_details jsonb default '{}'::jsonb)
returns void language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
begin
  insert into public.swim_audit_logs(meet_id,actor_id,action,entity_type,entity_id,details)
  values(p_meet_id,auth.uid(),p_action,p_entity_type,p_entity_id,coalesce(p_details,'{}'::jsonb));
end;
$$;
revoke all on function public.swim_write_audit(uuid,text,text,text,jsonb) from public,anon,authenticated;

create or replace function public.swim_verify_result(p_result_id uuid,p_verified boolean,p_reason text default null)
returns void language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_meet_id uuid;
begin
  select meet_id into v_meet_id from public.swim_results where id=p_result_id for update;
  if v_meet_id is null or not public.swim_has_permission(v_meet_id,'verify_results') then
    raise exception 'Tidak memiliki hak verifikasi hasil';
  end if;
  update public.swim_results
    set verified_by = case when p_verified then auth.uid() else null end,
        verified_at = case when p_verified then now() else null end,
        approved_by = null, approved_at = null,
        publication_status = 'hidden',
        notes = case when p_reason is not null and btrim(p_reason) <> '' then concat_ws(E'\n',notes,'Verifikasi: '||p_reason) else notes end,
        updated_at = now()
    where id=p_result_id;
  perform public.swim_write_audit(v_meet_id,case when p_verified then 'verify_result' else 'unverify_result' end,'swim_results',p_result_id::text,jsonb_build_object('reason',p_reason));
end;
$$;

create or replace function public.swim_approve_result(p_result_id uuid,p_approved boolean,p_reason text default null)
returns void language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_meet_id uuid; v_verified_at timestamptz;
begin
  select meet_id,verified_at into v_meet_id,v_verified_at
  from public.swim_results where id=p_result_id for update;
  if v_meet_id is null or not public.swim_has_permission(v_meet_id,'approve_results') then
    raise exception 'Tidak memiliki hak persetujuan hasil';
  end if;
  if p_approved and v_verified_at is null then
    raise exception 'Hasil harus diverifikasi sebelum disetujui';
  end if;
  update public.swim_results
    set approved_by = case when p_approved then auth.uid() else null end,
        approved_at = case when p_approved then now() else null end,
        publication_status = 'hidden',
        updated_at = now()
    where id=p_result_id;
  perform public.swim_write_audit(v_meet_id,case when p_approved then 'approve_result' else 'revoke_approval' end,'swim_results',p_result_id::text,jsonb_build_object('reason',p_reason));
end;
$$;

create or replace function public.swim_publish_meet_results(p_meet_id uuid,p_publish boolean,p_reason text default null)
returns integer language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_count integer;
begin
  if not public.swim_has_permission(p_meet_id,'publish_results') then
    raise exception 'Tidak memiliki hak publikasi hasil';
  end if;
  if p_publish then
    update public.swim_results
      set publication_status='published',published_at=now(),updated_at=now()
      where meet_id=p_meet_id and approved_at is not null and result_status='valid';
    get diagnostics v_count = row_count;
    insert into public.swim_publication_logs(meet_id,actor_id,action,reason)
      values(p_meet_id,auth.uid(),'publish',p_reason);
  else
    update public.swim_results
      set publication_status='withdrawn',published_at=null,updated_at=now()
      where meet_id=p_meet_id and publication_status='published';
    get diagnostics v_count = row_count;
    insert into public.swim_publication_logs(meet_id,actor_id,action,reason)
      values(p_meet_id,auth.uid(),'withdraw',p_reason);
  end if;
  perform public.swim_recalculate_medals(p_meet_id);
  perform public.swim_write_audit(p_meet_id,case when p_publish then 'publish_results' else 'withdraw_results' end,'swim_meet',p_meet_id::text,jsonb_build_object('rows',v_count,'reason',p_reason));
  return v_count;
end;
$$;

revoke all on function public.swim_is_admin() from public;
revoke all on function public.swim_can_access_meet(uuid) from public;
revoke all on function public.swim_has_permission(uuid,text) from public;
revoke all on function public.swim_log(uuid,text,text,text,jsonb) from public,anon;
revoke all on function public.swim_verify_result(uuid,boolean,text) from public;
revoke all on function public.swim_approve_result(uuid,boolean,text) from public;
revoke all on function public.swim_publish_meet_results(uuid,boolean,text) from public;
grant execute on function public.swim_is_admin() to authenticated;
grant execute on function public.swim_can_access_meet(uuid) to authenticated;
grant execute on function public.swim_has_permission(uuid,text) to authenticated;
grant execute on function public.swim_log(uuid,text,text,text,jsonb) to authenticated;
grant execute on function public.swim_verify_result(uuid,boolean,text) to authenticated;
grant execute on function public.swim_approve_result(uuid,boolean,text) to authenticated;
grant execute on function public.swim_publish_meet_results(uuid,boolean,text) to authenticated;

-- 7. RLS. Tidak ada akses tulis publik/anonim.
do $$
declare t text;
begin
  foreach t in array array[
    'swim_meets','swim_clubs','swim_schools','swim_athletes','swim_age_groups',
    'swim_events','swim_sessions','swim_session_events','swim_entries','swim_heats','swim_lanes',
    'swim_results','swim_committee_members','swim_import_batches','swim_medals',
    'swim_audit_logs','swim_publication_logs'
  ] loop
    execute format('alter table public.%I enable row level security',t);
  end loop;
end $$;

-- Hak SQL dasar. RLS di bawah tetap menjadi pembatas utama setiap baris.
grant usage on schema public to anon,authenticated;
grant select,insert,update,delete on public.swim_meets,public.swim_clubs,public.swim_schools,
  public.swim_athletes,public.swim_age_groups,public.swim_events,public.swim_sessions,
  public.swim_session_events,public.swim_entries,public.swim_heats,public.swim_lanes,
  public.swim_committee_members,public.swim_import_batches
to authenticated;
grant select on public.swim_results,public.swim_medals,public.swim_audit_logs,public.swim_publication_logs to authenticated;

-- Kejuaraan: publik hanya dapat melihat yang dibuka untuk publik dan bukan draft.
drop policy if exists swim_meets_read on public.swim_meets;
create policy swim_meets_read on public.swim_meets for select
using ((is_public and status <> 'draft') or public.swim_can_access_meet(id));
drop policy if exists swim_meets_admin_write on public.swim_meets;
create policy swim_meets_admin_write on public.swim_meets for all to authenticated
using (public.swim_is_admin()) with check (public.swim_is_admin());

-- Data master global hanya terbaca bagi admin atau panitia yang memiliki entry terkait.
drop policy if exists swim_clubs_read on public.swim_clubs;
create policy swim_clubs_read on public.swim_clubs for select to authenticated
using (public.swim_is_admin() or exists(select 1 from public.swim_entries e join public.swim_athletes a on a.id=e.athlete_id where a.club_id=swim_clubs.id and public.swim_can_access_meet(e.meet_id)));
drop policy if exists swim_clubs_admin on public.swim_clubs;
create policy swim_clubs_admin on public.swim_clubs for all to authenticated using(public.swim_is_admin()) with check(public.swim_is_admin());

drop policy if exists swim_schools_read on public.swim_schools;
create policy swim_schools_read on public.swim_schools for select to authenticated
using (public.swim_is_admin() or exists(select 1 from public.swim_athletes a join public.swim_entries e on e.athlete_id=a.id where a.school_id=swim_schools.id and public.swim_can_access_meet(e.meet_id)));
drop policy if exists swim_schools_admin on public.swim_schools;
create policy swim_schools_admin on public.swim_schools for all to authenticated using(public.swim_is_admin()) with check(public.swim_is_admin());

drop policy if exists swim_athletes_read on public.swim_athletes;
create policy swim_athletes_read on public.swim_athletes for select to authenticated
using (public.swim_is_admin() or exists(select 1 from public.swim_entries e where e.athlete_id=swim_athletes.id and public.swim_can_access_meet(e.meet_id)));
drop policy if exists swim_athletes_admin on public.swim_athletes;
create policy swim_athletes_admin on public.swim_athletes for all to authenticated using(public.swim_is_admin()) with check(public.swim_is_admin());

-- Fungsi umum: seluruh tabel per-kejuaraan hanya dapat diakses panitia pada meet penugasannya.
drop policy if exists swim_age_groups_read on public.swim_age_groups;
create policy swim_age_groups_read on public.swim_age_groups for select using (
  public.swim_can_access_meet(meet_id) or exists(select 1 from public.swim_meets m where m.id=meet_id and m.is_public and m.status<>'draft')
);
drop policy if exists swim_age_groups_admin on public.swim_age_groups;
create policy swim_age_groups_admin on public.swim_age_groups for all to authenticated using(public.swim_is_admin()) with check(public.swim_is_admin());

drop policy if exists swim_events_read on public.swim_events;
create policy swim_events_read on public.swim_events for select using (
  public.swim_can_access_meet(meet_id) or exists(select 1 from public.swim_meets m where m.id=meet_id and m.is_public and m.status<>'draft')
);
drop policy if exists swim_events_admin on public.swim_events;
create policy swim_events_admin on public.swim_events for all to authenticated using(public.swim_is_admin()) with check(public.swim_is_admin());

drop policy if exists swim_sessions_read on public.swim_sessions;
create policy swim_sessions_read on public.swim_sessions for select using (
  public.swim_can_access_meet(meet_id) or exists(select 1 from public.swim_meets m where m.id=meet_id and m.is_public and m.status<>'draft')
);
drop policy if exists swim_sessions_admin on public.swim_sessions;
create policy swim_sessions_admin on public.swim_sessions for all to authenticated using(public.swim_is_admin()) with check(public.swim_is_admin());

drop policy if exists swim_session_events_read on public.swim_session_events;
create policy swim_session_events_read on public.swim_session_events for select using (
  public.swim_can_access_meet(meet_id) or exists(select 1 from public.swim_meets m where m.id=meet_id and m.is_public and m.status<>'draft')
);
drop policy if exists swim_session_events_admin on public.swim_session_events;
create policy swim_session_events_admin on public.swim_session_events for all to authenticated using(public.swim_is_admin()) with check(public.swim_is_admin());
drop policy if exists swim_session_events_heat_insert on public.swim_session_events;
create policy swim_session_events_heat_insert on public.swim_session_events for insert to authenticated
with check(public.swim_has_permission(meet_id,'manage_heats'));

drop policy if exists swim_entries_read on public.swim_entries;
create policy swim_entries_read on public.swim_entries for select to authenticated using(public.swim_can_access_meet(meet_id));
drop policy if exists swim_entries_manage on public.swim_entries;
create policy swim_entries_manage on public.swim_entries for all to authenticated
using(public.swim_has_permission(meet_id,'manage_entries'))
with check(public.swim_has_permission(meet_id,'manage_entries'));

drop policy if exists swim_heats_read on public.swim_heats;
create policy swim_heats_read on public.swim_heats for select using (
  public.swim_can_access_meet(meet_id) or exists(select 1 from public.swim_meets m where m.id=meet_id and m.is_public and m.status<>'draft')
);
drop policy if exists swim_heats_manage on public.swim_heats;
create policy swim_heats_manage on public.swim_heats for all to authenticated
using(public.swim_has_permission(meet_id,'manage_heats'))
with check(public.swim_has_permission(meet_id,'manage_heats'));

drop policy if exists swim_lanes_read on public.swim_lanes;
create policy swim_lanes_read on public.swim_lanes for select to authenticated
using(exists(select 1 from public.swim_heats h where h.id=heat_id and public.swim_can_access_meet(h.meet_id)));
drop policy if exists swim_lanes_manage on public.swim_lanes;
create policy swim_lanes_manage on public.swim_lanes for all to authenticated
using(exists(select 1 from public.swim_heats h where h.id=heat_id and public.swim_has_permission(h.meet_id,'manage_heats')))
with check(exists(select 1 from public.swim_heats h where h.id=heat_id and public.swim_has_permission(h.meet_id,'manage_heats')));

drop policy if exists swim_results_read on public.swim_results;
create policy swim_results_read on public.swim_results for select to authenticated using(public.swim_can_access_meet(meet_id));
drop policy if exists swim_results_record on public.swim_results;
create policy swim_results_record on public.swim_results for insert to authenticated
with check(public.swim_has_permission(meet_id,'record_times'));
drop policy if exists swim_results_update on public.swim_results;
-- Petugas pencatat hanya dapat memperbarui input waktu. Verifikasi/persetujuan
-- dilakukan melalui RPC SECURITY DEFINER sehingga tidak dapat dipalsukan lewat browser.
create policy swim_results_update on public.swim_results for update to authenticated
-- Petugas hanya boleh mengubah baris yang belum diverifikasi dan belum disetujui.
-- RPC SECURITY DEFINER tetap dapat melakukan pencabutan verifikasi/persetujuan.
using(
  public.swim_has_permission(meet_id,'record_times')
  and verified_at is null
  and approved_at is null
)
with check(
  public.swim_has_permission(meet_id,'record_times')
  and verified_at is null
  and approved_at is null
);

drop policy if exists swim_committee_read on public.swim_committee_members;
create policy swim_committee_read on public.swim_committee_members for select to authenticated
using(user_id=auth.uid() or public.swim_is_admin());
drop policy if exists swim_committee_admin on public.swim_committee_members;
create policy swim_committee_admin on public.swim_committee_members for all to authenticated
using(public.swim_is_admin()) with check(public.swim_is_admin());

drop policy if exists swim_import_read on public.swim_import_batches;
create policy swim_import_read on public.swim_import_batches for select to authenticated using(public.swim_can_access_meet(meet_id));
drop policy if exists swim_import_admin on public.swim_import_batches;
create policy swim_import_admin on public.swim_import_batches for all to authenticated using(public.swim_is_admin()) with check(public.swim_is_admin());

drop policy if exists swim_medals_read on public.swim_medals;
create policy swim_medals_read on public.swim_medals for select to authenticated using(public.swim_can_access_meet(meet_id));
drop policy if exists swim_medals_admin on public.swim_medals;
create policy swim_medals_admin on public.swim_medals for all to authenticated using(public.swim_is_admin()) with check(public.swim_is_admin());

drop policy if exists swim_audit_read on public.swim_audit_logs;
create policy swim_audit_read on public.swim_audit_logs for select to authenticated using(public.swim_is_admin());

drop policy if exists swim_publication_read on public.swim_publication_logs;
create policy swim_publication_read on public.swim_publication_logs for select to authenticated using(public.swim_can_access_meet(meet_id));
drop policy if exists swim_publication_admin on public.swim_publication_logs;
create policy swim_publication_admin on public.swim_publication_logs for all to authenticated using(public.swim_is_admin()) with check(public.swim_is_admin());

create or replace function public.swim_recalculate_medals(p_meet_id uuid)
returns integer language plpgsql security definer
set search_path = public, auth, pg_temp
as $$
declare v_count integer;
begin
  if not public.swim_has_permission(p_meet_id,'publish_results') then
    raise exception 'Tidak memiliki hak publikasi untuk menghitung medali';
  end if;
  delete from public.swim_medals where meet_id=p_meet_id;
  with ranked as (
    select r.meet_id,r.event_id,en.athlete_id,r.id as result_id,r.time_ms,
      rank() over(partition by r.event_id order by r.time_ms asc) as position
    from public.swim_results r
    join public.swim_heats h on h.id=r.heat_id
    join public.swim_lanes l on l.id=r.lane_id
    join public.swim_entries en on en.id=l.entry_id
    where r.meet_id=p_meet_id and r.publication_status='published'
      and r.approved_at is not null and r.result_status='valid' and r.time_ms is not null
      and h.round_type in ('final','timed_final')
  )
  insert into public.swim_medals(meet_id,event_id,athlete_id,medal_type,rank,result_id)
  select meet_id,event_id,athlete_id,
    case position when 1 then 'gold' when 2 then 'silver' when 3 then 'bronze' end,
    position,result_id
  from ranked where position between 1 and 3;
  get diagnostics v_count = row_count;
  return v_count;
end;
$$;
revoke all on function public.swim_recalculate_medals(uuid) from public;
grant execute on function public.swim_recalculate_medals(uuid) to authenticated;

-- 8. Public views hanya menampilkan informasi yang memang aman untuk publik.
create or replace view public.swim_public_meets as
select id,name,slug,organizer,venue,address,city,province,start_date,end_date,pool_length_m,lane_count,status
from public.swim_meets where is_public and status <> 'draft';

create or replace view public.swim_public_schedule as
select s.id,s.meet_id,s.session_name,s.session_date,s.start_time,s.warmup_start,s.sort_order,
       se.sort_order as event_sort_order,e.id as event_id,e.event_code,e.stroke,e.distance_m,e.sex,e.is_relay,e.race_format,
       ag.label as ku
from public.swim_sessions s
join public.swim_session_events se on se.session_id=s.id and se.meet_id=s.meet_id
join public.swim_events e on e.id=se.event_id and e.meet_id=s.meet_id
left join public.swim_age_groups ag on ag.id=e.age_group_id
join public.swim_meets m on m.id=s.meet_id
where m.is_public and m.status <> 'draft' and e.is_active;

create or replace view public.swim_public_participants as
select distinct m.id as meet_id,a.id as athlete_id,a.full_name,a.sex,
       c.name as club_name,sc.name as school_name,ag.label as ku,e.event_code,e.stroke,e.distance_m,e.sex as event_sex
from public.swim_entries en
join public.swim_athletes a on a.id=en.athlete_id
join public.swim_events e on e.id=en.event_id
join public.swim_age_groups ag on ag.id=e.age_group_id
join public.swim_meets m on m.id=en.meet_id
left join public.swim_clubs c on c.id=a.club_id
left join public.swim_schools sc on sc.id=a.school_id
where m.is_public and m.public_participant_list and m.status <> 'draft'
  and en.entry_status='accepted' and a.is_active;

create or replace view public.swim_public_results as
select r.id,r.meet_id,r.event_id,r.heat_id,h.round_type,h.heat_number,l.lane_number,a.full_name,a.sex,
       c.name as club_name,sc.name as school_name,e.event_code,ag.label as ku,
       e.stroke,e.distance_m,e.sex as event_sex,r.time_ms,r.result_status,r.approved_at,r.published_at
from public.swim_results r
join public.swim_heats h on h.id=r.heat_id
join public.swim_lanes l on l.id=r.lane_id
join public.swim_entries en on en.id=l.entry_id
join public.swim_athletes a on a.id=en.athlete_id
join public.swim_events e on e.id=r.event_id
join public.swim_age_groups ag on ag.id=e.age_group_id
join public.swim_meets m on m.id=r.meet_id
left join public.swim_clubs c on c.id=a.club_id
left join public.swim_schools sc on sc.id=a.school_id
where m.is_public and r.publication_status='published' and r.approved_at is not null
  and r.result_status='valid';

create or replace view public.swim_public_medals as
select md.meet_id,md.event_id,md.medal_type,md.rank,a.full_name,c.name as club_name,sc.name as school_name,
       e.event_code,ag.label as ku,e.stroke,e.distance_m,e.sex as event_sex
from public.swim_medals md
join public.swim_athletes a on a.id=md.athlete_id
join public.swim_events e on e.id=md.event_id
join public.swim_age_groups ag on ag.id=e.age_group_id
join public.swim_meets m on m.id=md.meet_id
left join public.swim_clubs c on c.id=a.club_id
left join public.swim_schools sc on sc.id=a.school_id
where m.is_public and m.status <> 'draft'
  and exists(select 1 from public.swim_results r where r.id=md.result_id and r.publication_status='published' and r.approved_at is not null);

grant select on public.swim_public_meets,public.swim_public_schedule,
  public.swim_public_participants,public.swim_public_results,public.swim_public_medals
to anon,authenticated;

-- Menjamin jadwal sesi dan nomor perlombaan berasal dari kejuaraan yang sama.
create or replace function public.swim_validate_session_event()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare v_session_meet uuid; v_event_meet uuid;
begin
  select meet_id into v_session_meet from public.swim_sessions where id=new.session_id;
  select meet_id into v_event_meet from public.swim_events where id=new.event_id;
  if v_session_meet is null or v_session_meet<>new.meet_id or v_event_meet<>new.meet_id then
    raise exception 'Sesi dan nomor perlombaan harus berasal dari kejuaraan yang sama';
  end if;
  return new;
end $$;
drop trigger if exists swim_session_event_guard on public.swim_session_events;
create trigger swim_session_event_guard before insert or update on public.swim_session_events
for each row execute function public.swim_validate_session_event();

-- Pastikan heat, event, dan sesi berada pada kejuaraan yang sama.
create or replace function public.swim_validate_heat_links()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare v_event_meet uuid; v_session_meet uuid;
begin
  select meet_id into v_event_meet from public.swim_events where id=new.event_id;
  if new.session_id is not null then
    select meet_id into v_session_meet from public.swim_sessions where id=new.session_id;
  end if;
  if v_event_meet is null or v_event_meet<>new.meet_id
     or (new.session_id is not null and (v_session_meet is null or v_session_meet<>new.meet_id)) then
    raise exception 'Heat, nomor lomba, dan sesi harus berasal dari kejuaraan yang sama';
  end if;
  return new;
end $$;
drop trigger if exists swim_heat_links_guard on public.swim_heats;
create trigger swim_heat_links_guard before insert or update on public.swim_heats
for each row execute function public.swim_validate_heat_links();

-- Relasi silang meet/event/age group dan lane/entry dijaga trigger agar tidak ada data lintas kejuaraan.
create or replace function public.swim_validate_event_age_group()
returns trigger language plpgsql set search_path=public,pg_temp as $$
begin
  if not exists(select 1 from public.swim_age_groups ag where ag.id=new.age_group_id and ag.meet_id=new.meet_id) then
    raise exception 'KU harus berasal dari kejuaraan yang sama';
  end if;
  return new;
end $$;
drop trigger if exists swim_event_age_group_guard on public.swim_events;
create trigger swim_event_age_group_guard before insert or update on public.swim_events
for each row execute function public.swim_validate_event_age_group();

create or replace function public.swim_validate_entry_event()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare
  v_min smallint; v_max smallint; v_group_sex text; v_event_sex text;
  v_reference date; v_birth date; v_athlete_sex text; v_age integer;
begin
  select ag.min_age,ag.max_age,ag.sex,e.sex,m.age_reference_date
    into v_min,v_max,v_group_sex,v_event_sex,v_reference
  from public.swim_events e
  join public.swim_age_groups ag on ag.id=e.age_group_id
  join public.swim_meets m on m.id=e.meet_id
  where e.id=new.event_id and e.meet_id=new.meet_id;
  if v_min is null then
    raise exception 'Nomor perlombaan tidak sesuai kejuaraan atau KU';
  end if;
  select birth_date,sex into v_birth,v_athlete_sex
    from public.swim_athletes where id=new.athlete_id and is_active;
  if v_birth is null then raise exception 'Atlet tidak ditemukan atau tidak aktif'; end if;
  if v_reference is null then raise exception 'Tanggal acuan usia KU belum ditetapkan pada kejuaraan'; end if;
  v_age := extract(year from age(v_reference,v_birth))::integer;
  if v_age < v_min or v_age > v_max then
    raise exception 'Usia atlet tidak memenuhi rentang KU (%–% tahun)',v_min,v_max;
  end if;
  if v_group_sex is not null and v_group_sex <> v_athlete_sex then
    raise exception 'Jenis kelamin atlet tidak sesuai dengan KU';
  end if;
  if v_event_sex <> 'mixed' and v_event_sex <> v_athlete_sex then
    raise exception 'Jenis kelamin atlet tidak sesuai dengan nomor perlombaan';
  end if;
  return new;
end $$;
drop trigger if exists swim_entry_event_guard on public.swim_entries;
create trigger swim_entry_event_guard before insert or update on public.swim_entries
for each row execute function public.swim_validate_entry_event();

create or replace function public.swim_validate_lane_entry()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare v_meet uuid; v_event uuid; v_entry_meet uuid; v_entry_event uuid; v_lane_count integer;
begin
  select h.meet_id,h.event_id,m.lane_count into v_meet,v_event,v_lane_count
  from public.swim_heats h join public.swim_meets m on m.id=h.meet_id where h.id=new.heat_id;
  select meet_id,event_id into v_entry_meet,v_entry_event from public.swim_entries where id=new.entry_id;
  if v_meet is null or v_meet<>v_entry_meet or v_event<>v_entry_event then
    raise exception 'Atlet/entry tidak cocok dengan heat dan kejuaraan';
  end if;
  if new.lane_number > v_lane_count then
    raise exception 'Nomor lintasan melebihi jumlah lintasan kejuaraan';
  end if;
  return new;
end $$;
drop trigger if exists swim_lane_entry_guard on public.swim_lanes;
create trigger swim_lane_entry_guard before insert or update on public.swim_lanes
for each row execute function public.swim_validate_lane_entry();

-- Pastikan hasil tidak dapat menghubungkan meet/event/heat/lane/entry yang berbeda.
create or replace function public.swim_validate_result_links()
returns trigger language plpgsql set search_path=public,pg_temp as $$
declare
  v_meet_id uuid;
  v_event_id uuid;
  v_lane_heat_id uuid;
  v_entry_event_id uuid;
begin
  select h.meet_id,h.event_id,l.heat_id,en.event_id
    into v_meet_id,v_event_id,v_lane_heat_id,v_entry_event_id
  from public.swim_heats h
  join public.swim_lanes l on l.id=new.lane_id
  join public.swim_entries en on en.id=l.entry_id
  where h.id=new.heat_id;
  if v_meet_id is null
     or new.meet_id<>v_meet_id
     or new.event_id<>v_event_id
     or v_lane_heat_id<>new.heat_id
     or v_entry_event_id<>v_event_id then
    raise exception 'Hasil, heat, lintasan, dan pendaftaran harus berasal dari nomor lomba dan kejuaraan yang sama';
  end if;
  return new;
end $$;
drop trigger if exists swim_result_links_guard on public.swim_results;
create trigger swim_result_links_guard before insert or update on public.swim_results
for each row execute function public.swim_validate_result_links();

-- Batasi kolom hasil yang boleh ditulis langsung oleh petugas pencatat waktu.
-- Kolom verifikasi, persetujuan, dan publikasi hanya diubah oleh RPC di atas.
create or replace function public.swim_stamp_result()
returns trigger language plpgsql set search_path=public,auth,pg_temp as $$
begin
  if tg_op='INSERT' then
    new.recorded_by := auth.uid();
    new.verified_by := null;
    new.verified_at := null;
    new.approved_by := null;
    new.approved_at := null;
    new.publication_status := 'hidden';
    new.published_at := null;
    new.updated_at := now();
  else
    new.updated_at := now();
  end if;
  return new;
end $$;
drop trigger if exists swim_result_stamp on public.swim_results;
create trigger swim_result_stamp before insert or update on public.swim_results
for each row execute function public.swim_stamp_result();

revoke insert, update on public.swim_results from public,anon,authenticated;
grant insert (meet_id,event_id,heat_id,lane_id,time_ms,result_status,dsq_reason,notes)
  on public.swim_results to authenticated;
grant update (time_ms,result_status,dsq_reason,notes)
  on public.swim_results to authenticated;

commit;

-- BAGIAN III. PENGUJIAN AKHIR
do $final_test$
declare
 expected text[]:=array['swim_meets','swim_clubs','swim_schools','swim_athletes','swim_age_groups','swim_events','swim_sessions','swim_session_events','swim_entries','swim_heats','swim_lanes','swim_results','swim_committee_members','swim_import_batches','swim_medals','swim_audit_logs','swim_publication_logs'];
 nm text; missing text[]:='{}'; no_rls text[]:='{}'; no_views text[]:='{}'; policies integer; funcs integer; triggers integer;
begin
 foreach nm in array expected loop
  if to_regclass('public.'||nm) is null then missing:=array_append(missing,nm); end if;
  if not exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname=nm and c.relrowsecurity) then no_rls:=array_append(no_rls,nm); end if;
 end loop;
 if cardinality(missing)>0 then raise exception 'UJI GAGAL: tabel hilang %',array_to_string(missing,','); end if;
 if cardinality(no_rls)>0 then raise exception 'UJI GAGAL: RLS tidak aktif %',array_to_string(no_rls,','); end if;
 foreach nm in array array['swim_public_meets','swim_public_schedule','swim_public_participants','swim_public_results','swim_public_medals'] loop
  if to_regclass('public.'||nm) is null then no_views:=array_append(no_views,nm); end if;
 end loop;
 if cardinality(no_views)>0 then raise exception 'UJI GAGAL: view hilang %',array_to_string(no_views,','); end if;
 select count(*) into funcs from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname=any(array['swim_is_admin','swim_can_access_meet','swim_has_permission','swim_log','swim_write_audit','swim_verify_result','swim_approve_result','swim_publish_meet_results','swim_recalculate_medals','swim_validate_result_links','swim_stamp_result','swim_validate_heat_links']);
 if funcs<11 then raise exception 'UJI GAGAL: fungsi inti % dari 11.',funcs; end if;
 select count(*) into triggers from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal and ((c.relname='swim_results' and t.tgname in ('swim_result_links_guard','swim_result_stamp')) or (c.relname='swim_entries' and t.tgname='swim_entry_event_guard') or (c.relname='swim_lanes' and t.tgname='swim_lane_entry_guard') or (c.relname='swim_heats' and t.tgname='swim_heat_links_guard'));
 if triggers<5 then raise exception 'UJI GAGAL: trigger validasi % dari 5.',triggers; end if;
 select count(*) into policies from pg_policies where schemaname='public' and tablename=any(expected);
 if policies<17 then raise exception 'UJI GAGAL: policy RLS hanya %.',policies; end if;
 if has_table_privilege('authenticated','public.swim_audit_logs','INSERT') then
  raise exception 'UJI GAGAL: authenticated masih memiliki hak INSERT langsung ke audit log.';
 end if;
 if not has_function_privilege('authenticated','public.swim_log(uuid,text,text,text,jsonb)','EXECUTE') then
  raise exception 'UJI GAGAL: RPC audit log tidak dapat dipanggil Master Admin.';
 end if;
 if has_function_privilege('authenticated','public.swim_write_audit(uuid,text,text,text,jsonb)','EXECUTE') then
  raise exception 'UJI GAGAL: fungsi audit internal tidak boleh dapat dipanggil langsung.';
 end if;
 if not exists(select 1 from information_schema.columns where table_schema='public' and table_name='organizer_admins' and column_name='user_id' and data_type='uuid') then raise exception 'UJI GAGAL: dependensi admin REO tidak valid.'; end if;
 if not (exists(select 1 from information_schema.columns where table_schema='public' and table_name='swim_results' and column_name='verified_at') and exists(select 1 from information_schema.columns where table_schema='public' and table_name='swim_results' and column_name='approved_at') and exists(select 1 from information_schema.columns where table_schema='public' and table_name='swim_results' and column_name='publication_status')) then raise exception 'UJI GAGAL: kolom workflow hasil tidak lengkap.'; end if;
 raise notice 'UJI LULUS: 17 tabel, RLS aktif, % policy, % fungsi inti, % trigger kritis, 5 view publik.',policies,funcs,triggers;
end
$final_test$;
