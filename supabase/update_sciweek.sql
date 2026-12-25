-- =====================================================================
-- ระบบสัปดาห์วิทยาศาสตร์: สมัคร → ตัดสิน → ประกาศผล (แยกรายปี) — รันซ้ำได้
-- วางทั้งไฟล์ใน Supabase > SQL Editor แล้วกด Run
-- =====================================================================

-- ปีการจัดงาน (หนึ่งแถว = หนึ่งปี เช่น 2569)
create table if not exists public.sci_sw_events (
  id          text primary key default ('SWE' || (extract(epoch from clock_timestamp()) * 1000)::bigint || floor(random() * 1000)::int),
  seq         bigint generated always as identity,
  year        text not null default '',          -- พ.ศ. เช่น 2569
  title       text not null default '',
  description text not null default '',
  start_date  text not null default '',          -- วันจัดงาน (YYYY-MM-DD)
  end_date    text not null default '',
  reg_open    text not null default '',          -- เปิดรับสมัคร (YYYY-MM-DD)
  reg_close   text not null default '',          -- ปิดรับสมัคร (รวมวันนี้)
  status      text not null default 'draft' check (status in ('draft', 'published')),
  created_at  text not null default to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI')
);

-- รายการแข่งขัน/กิจกรรมในแต่ละปี
create table if not exists public.sci_sw_activities (
  id           text primary key default ('SWA' || (extract(epoch from clock_timestamp()) * 1000)::bigint || floor(random() * 1000)::int),
  seq          bigint generated always as identity,
  event_id     text not null references public.sci_sw_events(id) on delete cascade,
  name         text not null default '',
  category     text not null default '',         -- เช่น แข่งขัน / ประกวด / ฐานกิจกรรม
  level        text not null default '',         -- ระดับชั้น เช่น ม.ต้น
  description  text not null default '',
  venue        text not null default '',
  activity_date text not null default '',
  team_min     text not null default '1',
  team_max     text not null default '1',
  max_teams    text not null default '',         -- ว่าง = ไม่จำกัด
  reg_open     text not null default 'yes' check (reg_open in ('yes', 'no')),
  criteria     text not null default '[]',       -- [{"name":"ความคิดสร้างสรรค์","max":20}, ...]
  award_rule   text not null default '{"mode":"percent","gold":80,"silver":70,"bronze":60}',
  results_public text not null default 'no' check (results_public in ('yes', 'no')),
  order_no     text not null default '0'
);
create index if not exists sci_swa_event on public.sci_sw_activities (event_id);

-- ใบสมัคร (ผู้ใช้ทั่วไปสมัครผ่านฟังก์ชัน sci_sw_register เท่านั้น อ่านไม่ได้โดยตรง)
create table if not exists public.sci_sw_registrations (
  id          text primary key default ('SWR' || (extract(epoch from clock_timestamp()) * 1000)::bigint || floor(random() * 1000)::int),
  seq         bigint generated always as identity,
  event_id    text not null references public.sci_sw_events(id) on delete cascade,
  activity_id text not null references public.sci_sw_activities(id) on delete cascade,
  code        text not null default '',
  team_name   text not null default '',
  members     text not null default '[]',        -- [{"name":"...","class":"..."}]
  school      text not null default '',
  advisor     text not null default '',
  phone       text not null default '',
  email       text not null default '',
  note        text not null default '',
  status      text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'withdrawn')),
  admin_note  text not null default '',
  created_at  text not null default to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI')
);
create index if not exists sci_swr_activity on public.sci_sw_registrations (activity_id);
create index if not exists sci_swr_event on public.sci_sw_registrations (event_id);
create unique index if not exists sci_swr_code on public.sci_sw_registrations (code) where code <> '';

-- คะแนนจากกรรมการ (1 กรรมการ ต่อ 1 ทีม ต่อ 1 แถว)
create table if not exists public.sci_sw_scores (
  id              text primary key default ('SWS' || (extract(epoch from clock_timestamp()) * 1000)::bigint || floor(random() * 1000)::int),
  registration_id text not null references public.sci_sw_registrations(id) on delete cascade,
  judge           text not null default '',
  scores          text not null default '[]',    -- คะแนนตามลำดับเกณฑ์
  total           numeric not null default 0,
  comment         text not null default '',
  updated_at      text not null default to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI'),
  unique (registration_id, judge)
);

-- ผลการแข่งขันที่ประกาศ (สำเนา ณ เวลาประกาศ)
create table if not exists public.sci_sw_results (
  id          text primary key default ('SWP' || (extract(epoch from clock_timestamp()) * 1000)::bigint || floor(random() * 1000)::int),
  seq         bigint generated always as identity,
  event_id    text not null references public.sci_sw_events(id) on delete cascade,
  activity_id text not null references public.sci_sw_activities(id) on delete cascade,
  registration_id text not null default '',
  rank        int  not null default 0,
  team_name   text not null default '',
  members_text text not null default '',
  school      text not null default '',
  score       text not null default '',
  award       text not null default ''
);
create index if not exists sci_swp_activity on public.sci_sw_results (activity_id);

alter table public.sci_sw_events enable row level security;
alter table public.sci_sw_activities enable row level security;
alter table public.sci_sw_registrations enable row level security;
alter table public.sci_sw_scores enable row level security;
alter table public.sci_sw_results enable row level security;

drop policy if exists pub_read on public.sci_sw_events;
create policy pub_read on public.sci_sw_events for select to anon, authenticated using (status = 'published' or public.sci_is_admin());
drop policy if exists adm_write on public.sci_sw_events;
create policy adm_write on public.sci_sw_events for all to authenticated using (public.sci_is_admin()) with check (public.sci_is_admin());

drop policy if exists pub_read on public.sci_sw_activities;
create policy pub_read on public.sci_sw_activities for select to anon, authenticated
  using (public.sci_is_admin() or exists (select 1 from public.sci_sw_events e where e.id = event_id and e.status = 'published'));
drop policy if exists adm_write on public.sci_sw_activities;
create policy adm_write on public.sci_sw_activities for all to authenticated using (public.sci_is_admin()) with check (public.sci_is_admin());

drop policy if exists adm_all on public.sci_sw_registrations;
create policy adm_all on public.sci_sw_registrations for all to authenticated using (public.sci_is_admin()) with check (public.sci_is_admin());
drop policy if exists adm_all on public.sci_sw_scores;
create policy adm_all on public.sci_sw_scores for all to authenticated using (public.sci_is_admin()) with check (public.sci_is_admin());

drop policy if exists pub_read on public.sci_sw_results;
create policy pub_read on public.sci_sw_results for select to anon, authenticated
  using (public.sci_is_admin() or exists (select 1 from public.sci_sw_activities a join public.sci_sw_events e on e.id = a.event_id
                                          where a.id = activity_id and a.results_public = 'yes' and e.status = 'published'));
drop policy if exists adm_write on public.sci_sw_results;
create policy adm_write on public.sci_sw_results for all to authenticated using (public.sci_is_admin()) with check (public.sci_is_admin());

-- สมัครแข่งขัน (เรียกได้โดยไม่ต้องเข้าสู่ระบบ) — ตรวจช่วงเวลา จำนวนสมาชิก โควตา และความซ้ำซ้อน
create or replace function public.sci_sw_register(p_activity text, p_team text, p_members jsonb, p_school text, p_advisor text,
                                                  p_phone text, p_email text, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare a sci_sw_activities; e sci_sw_events; today text := to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD');
        n int; cnt int; mn int; mx int; seqn int; v_code text; m jsonb; ph text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  select * into a from sci_sw_activities where id = p_activity;
  if not found then raise exception 'ไม่พบรายการแข่งขันนี้'; end if;
  select * into e from sci_sw_events where id = a.event_id;
  if e.status <> 'published' then raise exception 'ยังไม่เปิดรับสมัครรายการนี้'; end if;
  if a.reg_open <> 'yes' then raise exception 'รายการนี้ปิดรับสมัครแล้ว'; end if;
  if e.reg_open <> '' and today < e.reg_open then raise exception 'ยังไม่ถึงวันเปิดรับสมัคร (เปิด %)', e.reg_open; end if;
  if e.reg_close <> '' and today > e.reg_close then raise exception 'หมดเขตรับสมัครแล้ว (ปิด %)', e.reg_close; end if;
  if jsonb_typeof(p_members) <> 'array' then raise exception 'รูปแบบรายชื่อสมาชิกไม่ถูกต้อง'; end if;
  n := jsonb_array_length(p_members);
  mn := greatest(1, coalesce(nullif(a.team_min, '')::int, 1)); mx := greatest(mn, coalesce(nullif(a.team_max, '')::int, 1));
  if n < mn or n > mx then raise exception 'จำนวนสมาชิกต้องอยู่ระหว่าง % - % คน', mn, mx; end if;
  for m in select * from jsonb_array_elements(p_members) loop
    if coalesce(trim(m->>'name'), '') = '' or length(m->>'name') > 120 or length(coalesce(m->>'class', '')) > 60 then raise exception 'กรุณากรอกชื่อสมาชิกให้ครบ'; end if;
  end loop;
  if coalesce(trim(p_school), '') = '' or length(p_school) > 200 then raise exception 'กรุณากรอกชื่อโรงเรียน/หน่วยงาน'; end if;
  if length(ph) < 9 or length(ph) > 12 then raise exception 'กรุณากรอกเบอร์โทรศัพท์ให้ถูกต้อง'; end if;
  if length(coalesce(p_team, '')) > 150 or length(coalesce(p_advisor, '')) > 150 or length(coalesce(p_email, '')) > 200 or length(coalesce(p_note, '')) > 1000 then raise exception 'ข้อมูลยาวเกินกำหนด'; end if;
  perform pg_advisory_xact_lock(hashtext('sci_sw_register'));
  if a.max_teams <> '' then
    select count(*) into cnt from sci_sw_registrations where activity_id = a.id and status in ('pending', 'approved');
    if cnt >= a.max_teams::int then raise exception 'รายการนี้รับสมัครครบจำนวนแล้ว (% ทีม)', a.max_teams; end if;
  end if;
  if exists (select 1 from sci_sw_registrations where activity_id = a.id and status in ('pending', 'approved')
             and regexp_replace(phone, '[^0-9]', '', 'g') = ph and lower(team_name) = lower(coalesce(p_team, ''))) then
    raise exception 'มีใบสมัครของทีมนี้ในรายการนี้แล้ว';
  end if;
  select count(*) + 1 into seqn from sci_sw_registrations where event_id = e.id;
  loop
    v_code := 'SW' || right(e.year, 2) || '-' || lpad(seqn::text, 4, '0');
    exit when not exists (select 1 from sci_sw_registrations where code = v_code);
    seqn := seqn + 1;
  end loop;
  insert into sci_sw_registrations (event_id, activity_id, code, team_name, members, school, advisor, phone, email, note)
    values (e.id, a.id, v_code, coalesce(trim(p_team), ''), p_members::text, trim(p_school), coalesce(trim(p_advisor), ''), ph, coalesce(trim(p_email), ''), coalesce(trim(p_note), ''));
  return jsonb_build_object('success', true, 'code', v_code, 'activity', a.name);
end $$;

-- ตรวจสอบสถานะใบสมัคร: ต้องใส่รหัสใบสมัคร + เบอร์โทรที่ใช้สมัคร
create or replace function public.sci_sw_lookup(p_code text, p_phone text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare r sci_sw_registrations; a sci_sw_activities; ph text := regexp_replace(coalesce(p_phone, ''), '[^0-9]', '', 'g');
begin
  select * into r from sci_sw_registrations where code = upper(trim(coalesce(p_code, ''))) and regexp_replace(phone, '[^0-9]', '', 'g') = ph;
  if not found then return null; end if;
  select * into a from sci_sw_activities where id = r.activity_id;
  return jsonb_build_object('code', r.code, 'team_name', r.team_name, 'members', r.members::jsonb, 'school', r.school, 'status', r.status,
    'admin_note', r.admin_note, 'activity', a.name, 'level', a.level, 'venue', a.venue, 'activity_date', a.activity_date, 'created_at', r.created_at);
end $$;

-- บันทึกผลที่ประกาศของรายการแข่งขันหนึ่งรายการ (แทนที่ผลเดิมทั้งหมด) แล้วเปิด/ปิดการแสดงผลต่อสาธารณะ
create or replace function public.sci_sw_save_results(p_activity text, p_rows jsonb, p_public boolean) returns jsonb
language plpgsql security definer set search_path = public as $$
declare a sci_sw_activities; r jsonb; n int := 0;
begin
  if not sci_is_admin() then raise exception 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'; end if;
  select * into a from sci_sw_activities where id = p_activity;
  if not found then raise exception 'ไม่พบรายการแข่งขัน'; end if;
  delete from sci_sw_results where activity_id = a.id;
  for r in select * from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) loop
    insert into sci_sw_results (event_id, activity_id, registration_id, rank, team_name, members_text, school, score, award)
      values (a.event_id, a.id, coalesce(r->>'registration_id', ''), coalesce((r->>'rank')::int, 0), coalesce(r->>'team_name', ''),
              coalesce(r->>'members_text', ''), coalesce(r->>'school', ''), coalesce(r->>'score', ''), coalesce(r->>'award', ''));
    n := n + 1;
  end loop;
  update sci_sw_activities set results_public = case when p_public then 'yes' else 'no' end where id = a.id;
  return jsonb_build_object('success', true, 'saved', n);
end $$;

grant select on public.sci_sw_events, public.sci_sw_activities, public.sci_sw_results to anon;
grant select, insert, update, delete on public.sci_sw_events, public.sci_sw_activities, public.sci_sw_registrations, public.sci_sw_scores, public.sci_sw_results to authenticated;
revoke execute on function public.sci_sw_register(text, text, jsonb, text, text, text, text, text), public.sci_sw_lookup(text, text), public.sci_sw_save_results(text, jsonb, boolean) from public;
grant execute on function public.sci_sw_register(text, text, jsonb, text, text, text, text, text), public.sci_sw_lookup(text, text) to anon, authenticated;
grant execute on function public.sci_sw_save_results(text, jsonb, boolean) to authenticated;
grant all on public.sci_sw_events, public.sci_sw_activities, public.sci_sw_registrations, public.sci_sw_scores, public.sci_sw_results to service_role;
grant execute on all functions in schema public to service_role;
