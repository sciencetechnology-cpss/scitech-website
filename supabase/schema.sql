-- =====================================================================
-- เว็บไซต์กลุ่มสาระวิทยาศาสตร์และเทคโนโลยี โรงเรียนชุมแพศึกษา — ฐานข้อมูล Supabase
-- วางทั้งไฟล์ใน Supabase > SQL Editor แล้วกด Run (รันซ้ำได้ ไม่ลบข้อมูลเดิม)
-- ทุกตารางขึ้นต้นด้วย sci_ จึงใช้ร่วมกับโปรเจกต์/แอปอื่นในโปรเจกต์เดียวกันได้โดยไม่ชนกัน
-- =====================================================================

-- ---------- 1) ตารางข้อมูลทั่วไป (คอลัมน์เหมือนชีตเดิม เป็นข้อความทั้งหมด) ----------
do $$
declare t record;
begin
  for t in select * from (values
    ('sci_news',             'title,content,image_url,category,published_date,author,status,created_at'),
    ('sci_staff',            'prefix,full_name,position,role_in_group,photo_url,email,phone,order_no,status,education,edu_field,attachment_folder_id'),
    ('sci_curriculum',       'level,subject_name,code,description,teacher,file_url,order_no,status'),
    ('sci_gallery',          'album_name,event_date,cover_url,photo_count,photos_json,external_link,folder_id,status,synced_at'),
    ('sci_calendar_events',  'event_name,event_date,start_time,end_time,location,description,created_at'),
    ('sci_student_works',    'title,student_name,class_room,description,award,image_url,file_url,work_date,status,advisor_teacher_id,advisor_teacher_ids,attachment_folder_id'),
    ('sci_documents',        'title,category,description,file_url,file_name,upload_date'),
    ('sci_exam_bank',        'title,tags,year,description,file_url,answer_key_url,status,upload_date'),
    ('sci_teaching_schedule','staff_id,teacher_name,term,subject_code,subject_name,credit,kind,class_room,periods,note,synced_at'),
    ('sci_teacher_timetables','staff_id,term,file_id,page,uploaded_at'),
    ('sci_teaching_slots',   'staff_id,term,day,period,label,place,subject_code,class_room'),
    ('sci_timetable_aliases','staff_id,alias_name,created_at'),
    ('sci_leaves',           'staff_id,date_from,date_to,leave_type,period_from,period_to,reason,created_by,created_at'),
    ('sci_substitutions',    'leave_id,date,term,day,period,absent_staff_id,substitute_staff_id,label,place,status,note,created_by,created_at'),
    ('sci_contact_messages', 'name,email,phone,subject,message,submitted_at,status')
  ) as v(name, cols) loop
    execute format(
      'create table if not exists public.%I (
         id  text primary key default (''ID'' || (extract(epoch from clock_timestamp()) * 1000)::bigint || floor(random() * 1000)::int),
         seq bigint generated always as identity,
         %s )',
      t.name,
      (select string_agg(format('%I text not null default ''''', c), ', ') from unnest(string_to_array(t.cols, ',')) as c));
    execute format('alter table public.%I enable row level security', t.name);
  end loop;
end $$;

create table if not exists public.sci_config (
  key   text primary key,
  value text not null default ''
);
alter table public.sci_config enable row level security;

create index if not exists sci_slots_staff_term on public.sci_teaching_slots (staff_id, term);
create index if not exists sci_slots_term_day   on public.sci_teaching_slots (term, day);
create index if not exists sci_sched_staff      on public.sci_teaching_schedule (staff_id);
create index if not exists sci_sched_term       on public.sci_teaching_schedule (term);
create index if not exists sci_tt_staff         on public.sci_teacher_timetables (staff_id);
create index if not exists sci_subs_date        on public.sci_substitutions (date);
create index if not exists sci_subs_leave       on public.sci_substitutions (leave_id);
create index if not exists sci_leaves_dates     on public.sci_leaves (date_from, date_to);
-- กันครูคนเดียวรับสอนแทนซ้ำคาบเดียวกันในวันเดียวกัน (ชั้นสุดท้าย แม้มีสองคนกดพร้อมกัน)
create unique index if not exists sci_subs_no_double
  on public.sci_substitutions (date, period, substitute_staff_id) where status = 'assigned' and substitute_staff_id <> '';

-- ตั้งค่าภายใน (เช่น ลิงก์ไฟล์ตารางสอนต้นทาง) — เห็นเฉพาะ Super Admin ไม่เปิดสาธารณะ
create table if not exists public.sci_settings (
  key   text primary key,
  value text not null default ''
);
alter table public.sci_settings enable row level security;

-- ---------- 2) บัญชีผู้ดูแลระบบ + อุปกรณ์ ----------
create table if not exists public.sci_admins (
  id         text primary key default ('AD' || (extract(epoch from clock_timestamp()) * 1000)::bigint || floor(random() * 1000)::int),
  user_id    uuid not null unique references auth.users(id) on delete cascade,
  username   text not null unique,
  full_name  text not null default '',
  role       text not null default 'admin' check (role in ('admin', 'super_admin')),
  created_at text not null default to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI'),
  last_login text not null default ''
);
alter table public.sci_admins enable row level security;

create table if not exists public.sci_devices (
  id          text primary key default ('DV' || (extract(epoch from clock_timestamp()) * 1000)::bigint || floor(random() * 1000)::int),
  user_id     uuid not null references auth.users(id) on delete cascade,
  session_id  text not null unique,
  device_name text not null default '',
  ephemeral   boolean not null default false,
  created_at  timestamptz not null default now(),
  last_used   timestamptz not null default now()
);
alter table public.sci_devices enable row level security;

-- ---------- 3) ฟังก์ชันตรวจสิทธิ์ (ใช้ใน RLS) ----------
-- แอดมินที่ใช้งานได้ = เป็นแอดมิน + เครื่อง/เซสชันนี้ถูกลงทะเบียนและยังไม่ถูกเพิกถอน
create or replace function public.sci_is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sci_admins a join sci_devices d on d.user_id = a.user_id
    where a.user_id = auth.uid() and d.session_id = (auth.jwt() ->> 'session_id'));
$$;

create or replace function public.sci_is_super() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from sci_admins a join sci_devices d on d.user_id = a.user_id
    where a.user_id = auth.uid() and a.role = 'super_admin' and d.session_id = (auth.jwt() ->> 'session_id'));
$$;

-- ---------- 4) RLS: ใครอ่าน/เขียนอะไรได้ ----------
-- ข้อมูลสาธารณะ: ทุกคนอ่านได้ (เฉพาะรายการที่เผยแพร่) | แอดมินจัดการได้ทั้งหมด
do $$
declare t record;
begin
  for t in select * from (values
    ('sci_news',          'status = ''published'''),
    ('sci_staff',         'status <> ''inactive'''),
    ('sci_curriculum',    'status <> ''inactive'''),
    ('sci_gallery',       'status <> ''draft'''),
    ('sci_student_works', 'status = ''published'''),
    ('sci_exam_bank',     'status = ''published'''),
    ('sci_calendar_events','true'),
    ('sci_documents',     'true')
  ) as v(name, cond) loop
    execute format('drop policy if exists pub_read on public.%I', t.name);
    execute format('create policy pub_read on public.%I for select to anon, authenticated using (%s or public.sci_is_admin())', t.name, t.cond);
    execute format('drop policy if exists adm_write on public.%I', t.name);
    execute format('create policy adm_write on public.%I for all to authenticated using (public.sci_is_admin()) with check (public.sci_is_admin())', t.name);
  end loop;

  -- ตั้งค่าเว็บ + ตารางสอน/ภาพตารางสอน: ทุกคนอ่านได้ | เฉพาะ Super Admin แก้ไข
  for t in select * from (values ('sci_config'), ('sci_teaching_schedule'), ('sci_teacher_timetables')) as v(name) loop
    execute format('drop policy if exists pub_read on public.%I', t.name);
    execute format('create policy pub_read on public.%I for select to anon, authenticated using (true)', t.name);
    execute format('drop policy if exists super_write on public.%I', t.name);
    execute format('create policy super_write on public.%I for all to authenticated using (public.sci_is_super()) with check (public.sci_is_super())', t.name);
  end loop;

  -- ข้อมูลภายใน: อ่านได้เฉพาะแอดมิน (ช่องคาบสอน อ่านได้ทุกแอดมิน แต่แก้ได้เฉพาะ Super Admin)
  drop policy if exists adm_read on public.sci_teaching_slots;
  create policy adm_read on public.sci_teaching_slots for select to authenticated using (public.sci_is_admin());
  drop policy if exists super_write on public.sci_teaching_slots;
  create policy super_write on public.sci_teaching_slots for all to authenticated using (public.sci_is_super()) with check (public.sci_is_super());

  drop policy if exists super_all on public.sci_settings;
  create policy super_all on public.sci_settings for all to authenticated using (public.sci_is_super()) with check (public.sci_is_super());

  drop policy if exists super_all on public.sci_timetable_aliases;
  create policy super_all on public.sci_timetable_aliases for all to authenticated using (public.sci_is_super()) with check (public.sci_is_super());

  drop policy if exists adm_all on public.sci_leaves;
  create policy adm_all on public.sci_leaves for all to authenticated using (public.sci_is_admin()) with check (public.sci_is_admin());
  drop policy if exists adm_all on public.sci_substitutions;
  create policy adm_all on public.sci_substitutions for all to authenticated using (public.sci_is_admin()) with check (public.sci_is_admin());

  -- ข้อความติดต่อ: ใครก็ส่งได้ (จำกัดขนาด) | อ่าน/จัดการเฉพาะแอดมิน
  drop policy if exists anyone_insert on public.sci_contact_messages;
  create policy anyone_insert on public.sci_contact_messages for insert to anon, authenticated
    with check (name <> '' and message <> '' and length(name) <= 200 and length(message) <= 5000 and status = 'new');
  drop policy if exists adm_all on public.sci_contact_messages;
  create policy adm_all on public.sci_contact_messages for all to authenticated using (public.sci_is_admin()) with check (public.sci_is_admin());

  -- บัญชีแอดมิน/อุปกรณ์: ดูของตัวเอง (Super Admin ดูได้ทั้งหมด) | เขียนผ่านฟังก์ชันด้านล่างและตัวกลาง Drive เท่านั้น
  drop policy if exists own_or_super on public.sci_admins;
  create policy own_or_super on public.sci_admins for select to authenticated using (user_id = auth.uid() or public.sci_is_super());
  drop policy if exists own_or_super on public.sci_devices;
  create policy own_or_super on public.sci_devices for select to authenticated using (user_id = auth.uid() or public.sci_is_super());
end $$;

-- ---------- 5) ฟังก์ชันลงทะเบียน/จัดการอุปกรณ์ (เข้าได้พร้อมกันสูงสุด 3 เครื่อง) ----------
create or replace function public.sci_whoami() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare a sci_admins; ok boolean;
begin
  select * into a from sci_admins where user_id = auth.uid();
  if not found then return null; end if;
  ok := exists (select 1 from sci_devices where user_id = a.user_id and session_id = (auth.jwt() ->> 'session_id'));
  return jsonb_build_object('username', a.username, 'full_name', a.full_name, 'role', a.role, 'device_ok', ok);
end $$;

create or replace function public.sci_register_device(p_name text, p_ephemeral boolean default false, p_revoke text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare uid uuid := auth.uid(); sid text := auth.jwt() ->> 'session_id'; n int; devs jsonb;
begin
  if uid is null or sid is null then raise exception 'ไม่ได้เข้าสู่ระบบ'; end if;
  if not exists (select 1 from sci_admins where user_id = uid) then raise exception 'บัญชีนี้ไม่ได้รับสิทธิ์ผู้ดูแลระบบ'; end if;
  perform pg_advisory_xact_lock(hashtext(uid::text));
  delete from sci_devices where ephemeral and created_at < now() - interval '1 day';
  if exists (select 1 from sci_devices where session_id = sid) then
    update sci_devices set last_used = now() where session_id = sid;
    return jsonb_build_object('ok', true);
  end if;
  if p_revoke is not null and p_revoke <> '' then delete from sci_devices where id = p_revoke and user_id = uid; end if;
  if not p_ephemeral then
    select count(*) into n from sci_devices where user_id = uid and not ephemeral;
    if n >= 3 then
      select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', device_name, 'created_at', created_at, 'last_used', last_used) order by last_used desc), '[]'::jsonb)
        into devs from sci_devices where user_id = uid and not ephemeral;
      return jsonb_build_object('ok', false, 'need_revoke', true, 'max', 3, 'devices', devs);
    end if;
  end if;
  insert into sci_devices (user_id, session_id, device_name, ephemeral) values (uid, sid, left(coalesce(p_name, ''), 80), coalesce(p_ephemeral, false));
  update sci_admins set last_login = to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI') where user_id = uid;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.sci_touch_device() returns void
language sql security definer set search_path = public as $$
  update sci_devices set last_used = now()
  where session_id = (auth.jwt() ->> 'session_id') and last_used < now() - interval '12 hours';
$$;

create or replace function public.sci_logout_device() returns void
language sql security definer set search_path = public as $$
  delete from sci_devices where session_id = (auth.jwt() ->> 'session_id');
$$;

create or replace function public.sci_list_devices(p_all boolean default false) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sid text := auth.jwt() ->> 'session_id'; seeall boolean := false;
begin
  if auth.uid() is null then raise exception 'ไม่ได้เข้าสู่ระบบ'; end if;
  if p_all and exists (select 1 from sci_admins where user_id = auth.uid() and role = 'super_admin') then seeall := true; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', d.id, 'username', a.username, 'name', d.device_name,
           'created_at', d.created_at, 'last_used', d.last_used, 'current', d.session_id = sid) order by d.last_used desc)
         from sci_devices d join sci_admins a on a.user_id = d.user_id
         where seeall or d.user_id = auth.uid()), '[]'::jsonb);
end $$;

create or replace function public.sci_revoke_device(p_id text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare d sci_devices; sid text := auth.jwt() ->> 'session_id';
begin
  select * into d from sci_devices where id = p_id;
  if not found then return jsonb_build_object('success', true); end if;
  if d.user_id <> auth.uid() and not exists (select 1 from sci_admins where user_id = auth.uid() and role = 'super_admin') then
    raise exception 'ไม่มีสิทธิ์จัดการอุปกรณ์ของผู้อื่น'; end if;
  delete from sci_devices where id = p_id;
  return jsonb_build_object('success', true, 'self', d.session_id = sid);
end $$;

-- เปลี่ยนรหัสผ่านแล้ว ให้อุปกรณ์อื่นของบัญชีนี้ต้องเข้าสู่ระบบใหม่ (คงเครื่องปัจจุบันไว้)
create or replace function public.sci_revoke_other_devices() returns void
language sql security definer set search_path = public as $$
  delete from sci_devices where user_id = auth.uid() and session_id <> (auth.jwt() ->> 'session_id');
$$;

-- ---------- 6) ฟังก์ชันงานที่ต้องทำทั้งชุดในครั้งเดียว ----------
create or replace function public.sci_import_schedule(p_term text, p_rows jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not sci_is_super() then raise exception 'เฉพาะ Super Admin เท่านั้นที่ทำรายการนี้ได้'; end if;
  delete from sci_teaching_schedule where term = p_term;
  insert into sci_teaching_schedule (id, staff_id, teacher_name, term, subject_code, subject_name, credit, kind, class_room, periods, note, synced_at)
  select r.id, r.staff_id, r.teacher_name, p_term, coalesce(r.subject_code, ''), coalesce(r.subject_name, ''), coalesce(r.credit, ''), coalesce(r.kind, 'teach'),
         coalesce(r.class_room, ''), coalesce(r.periods, '0'), '', r.synced_at
  from jsonb_to_recordset(p_rows) as r(id text, staff_id text, teacher_name text, subject_code text, subject_name text, credit text, kind text, class_room text, periods text, synced_at text);
  get diagnostics n = row_count;
  return jsonb_build_object('imported', n);
end $$;

create or replace function public.sci_delete_schedule_term(p_term text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare n int;
begin
  if not sci_is_super() then raise exception 'เฉพาะ Super Admin เท่านั้นที่ทำรายการนี้ได้'; end if;
  delete from sci_teaching_schedule where term = p_term;
  get diagnostics n = row_count;
  return jsonb_build_object('success', true, 'deleted', n);
end $$;

-- บันทึกภาพตารางสอน 1 คน/1 ภาคเรียน (แทนที่ของเดิม) + ช่องคาบสอน คืนรหัสไฟล์ Drive เก่าที่ควรลบ
create or replace function public.sci_save_timetable(p_staff text, p_term text, p_file_id text, p_page text, p_slots jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare old_ids jsonb;
begin
  if not sci_is_super() then raise exception 'เฉพาะ Super Admin เท่านั้นที่ทำรายการนี้ได้'; end if;
  if coalesce(p_term, '') = '' then raise exception 'กรุณาระบุภาคเรียน'; end if;
  if not exists (select 1 from sci_staff where id = p_staff) then raise exception 'ไม่พบบุคลากร'; end if;
  select coalesce(jsonb_agg(file_id), '[]'::jsonb) into old_ids from sci_teacher_timetables where staff_id = p_staff and term = p_term and file_id <> '';
  delete from sci_teacher_timetables where staff_id = p_staff and term = p_term;
  insert into sci_teacher_timetables (staff_id, term, file_id, page, uploaded_at)
    values (p_staff, p_term, p_file_id, coalesce(p_page, ''), to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI'));
  if p_slots is not null and jsonb_typeof(p_slots) = 'array' then
    delete from sci_teaching_slots where staff_id = p_staff and term = p_term;
    insert into sci_teaching_slots (staff_id, term, day, period, label, place, subject_code, class_room)
    select p_staff, p_term, s.day, s.period, coalesce(s.label, ''), coalesce(s.place, ''), coalesce(s.subject_code, ''), coalesce(s.class_room, '')
    from jsonb_to_recordset(p_slots) as s(day text, period text, label text, place text, subject_code text, class_room text)
    where s.day ~ '^[1-5]$' and s.period ~ '^([1-9]|10)$';
  end if;
  return jsonb_build_object('success', true, 'old_file_ids', old_ids);
end $$;

create or replace function public.sci_delete_timetable_term(p_term text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare old_ids jsonb; n int;
begin
  if not sci_is_super() then raise exception 'เฉพาะ Super Admin เท่านั้นที่ทำรายการนี้ได้'; end if;
  select coalesce(jsonb_agg(file_id), '[]'::jsonb) into old_ids from sci_teacher_timetables where term = p_term and file_id <> '';
  delete from sci_teacher_timetables where term = p_term;
  get diagnostics n = row_count;
  delete from sci_teaching_slots where term = p_term;
  return jsonb_build_object('success', true, 'deleted', n, 'old_file_ids', old_ids);
end $$;

create or replace function public.sci_sub_delete_leave(p_id text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not sci_is_admin() then raise exception 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'; end if;
  delete from sci_substitutions where leave_id = p_id;
  delete from sci_leaves where id = p_id;
end $$;

-- สาขาวิชาของบุคลากร (วิทยาศาสตร์ทั่วไป/ฟิสิกส์/เคมี/ชีววิทยา/คอมพิวเตอร์) ใช้ประกอบการจัดสอนแทน
alter table public.sci_staff add column if not exists edu_field text not null default '';

-- แผนการสอนแทน (เก็บชื่อแผน A/B/C ที่เลือก)
alter table public.sci_substitutions add column if not exists plan text not null default '';

-- ตรวจและบันทึกการสอนแทน 1 คาบ (ใช้ร่วมกัน) p_sub = รหัสบุคลากร | 'NONE' ไม่ต้องจัด | 'SELF' นักเรียนศึกษาด้วยตนเอง | 'CO' ครูร่วมสอนดูแลแทน
create or replace function public.sci_sub_put_one(p_leave text, p_date text, p_term text, p_period int, p_sub text, p_note text, p_plan text, p_user text) returns void
language plpgsql security definer set search_path = public as $$
declare lv sci_leaves; slot sci_teaching_slots; dow int; st text := 'assigned'; sid text := coalesce(p_sub, ''); lbl text;
begin
  select * into lv from sci_leaves where id = p_leave;
  if not found then raise exception 'ไม่พบรายการลา'; end if;
  dow := extract(isodow from p_date::date)::int;
  select * into slot from sci_teaching_slots
    where term = p_term and staff_id = lv.staff_id and day = dow::text and period = p_period::text limit 1;
  if not found then raise exception 'ไม่พบคาบสอนนี้ในตารางสอนของผู้ลา'; end if;
  if sid = 'NONE' then st := 'none'; sid := '';
  elsif sid = 'SELF' then st := 'self'; sid := '';
  elsif sid = 'CO' then st := 'co'; sid := '';
  else
    if not exists (select 1 from sci_staff where id = sid and status <> 'inactive') then raise exception 'ไม่พบครูผู้สอนแทน'; end if;
    if exists (select 1 from sci_teaching_slots where term = p_term and staff_id = sid and day = dow::text and period = p_period::text) then
      raise exception 'ครูท่านนี้มีสอนในคาบดังกล่าว'; end if;
    if exists (select 1 from sci_leaves l where l.staff_id = sid and l.date_from <= p_date and p_date <= coalesce(nullif(l.date_to, ''), l.date_from)
               and p_period >= coalesce(nullif(l.period_from, '')::int, 1) and p_period <= coalesce(nullif(l.period_to, '')::int, 10)) then
      raise exception 'ครูท่านนี้ลา/ไปราชการในคาบดังกล่าว'; end if;
    if exists (select 1 from sci_substitutions where date = p_date and period = p_period::text and status = 'assigned' and substitute_staff_id = sid and leave_id <> p_leave) then
      raise exception 'ครูท่านนี้รับสอนแทนคาบนี้ให้รายการอื่นแล้ว'; end if;
  end if;
  lbl := array_to_string(array(select x from unnest(array[slot.subject_code, slot.class_room, slot.label]) x where x <> ''), ' ');
  delete from sci_substitutions where leave_id = p_leave and date = p_date and period = p_period::text;
  insert into sci_substitutions (leave_id, date, term, day, period, absent_staff_id, substitute_staff_id, label, place, status, note, plan, created_by, created_at)
    values (p_leave, p_date, p_term, dow::text, p_period::text, lv.staff_id, sid, lbl, slot.place, st, coalesce(p_note, ''), coalesce(p_plan, ''), coalesce(p_user, ''),
            to_char(now() at time zone 'Asia/Bangkok', 'YYYY-MM-DD HH24:MI'));
end $$;

create or replace function public.sci_sub_assign(p_leave text, p_date text, p_term text, p_period int, p_sub text, p_note text default '') returns jsonb
language plpgsql security definer set search_path = public as $$
declare uname text;
begin
  if not sci_is_admin() then raise exception 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'; end if;
  if p_date !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'รูปแบบวันที่ไม่ถูกต้อง'; end if;
  perform pg_advisory_xact_lock(hashtext('sci_sub_assign'));
  select username into uname from sci_admins where user_id = auth.uid();
  perform sci_sub_put_one(p_leave, p_date, p_term, p_period, p_sub, p_note, '', uname);
  return jsonb_build_object('success', true);
end $$;

-- บันทึกแผนทั้งวันในครั้งเดียว: แทนที่การจัดเดิมของวันนั้นทั้งหมด (ถ้ามีข้อผิดพลาดแม้ 1 รายการ จะไม่บันทึกเลย)
-- p_items = [{"leave":"..","period":3,"sub":"<รหัสครู>|NONE|SELF|CO"}, ...]
create or replace function public.sci_sub_save_plan(p_date text, p_term text, p_plan text, p_items jsonb) returns jsonb
language plpgsql security definer set search_path = public as $$
declare it jsonb; uname text; n int := 0;
begin
  if not sci_is_admin() then raise exception 'เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'; end if;
  if p_date !~ '^\d{4}-\d{2}-\d{2}$' then raise exception 'รูปแบบวันที่ไม่ถูกต้อง'; end if;
  perform pg_advisory_xact_lock(hashtext('sci_sub_assign'));
  select username into uname from sci_admins where user_id = auth.uid();
  delete from sci_substitutions where date = p_date and term = p_term;
  for it in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    perform sci_sub_put_one(it->>'leave', p_date, p_term, (it->>'period')::int, it->>'sub', 'จัดตามแผน ' || coalesce(p_plan, ''), p_plan, uname);
    n := n + 1;
  end loop;
  return jsonb_build_object('success', true, 'saved', n);
end $$;

-- ---------- 7) สิทธิ์การเรียกใช้ ----------
grant usage on schema public to anon, authenticated;
grant select on public.sci_news, public.sci_staff, public.sci_curriculum, public.sci_gallery, public.sci_calendar_events,
  public.sci_student_works, public.sci_documents, public.sci_exam_bank, public.sci_config,
  public.sci_teaching_schedule, public.sci_teacher_timetables to anon;
grant insert on public.sci_contact_messages to anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
revoke all on public.sci_admins, public.sci_devices from anon;
revoke insert, update, delete on public.sci_admins, public.sci_devices from authenticated;

revoke execute on all functions in schema public from public;
grant execute on function public.sci_is_admin(), public.sci_is_super() to anon, authenticated;
grant execute on function public.sci_whoami(), public.sci_register_device(text, boolean, text), public.sci_touch_device(),
  public.sci_logout_device(), public.sci_list_devices(boolean), public.sci_revoke_device(text), public.sci_revoke_other_devices(),
  public.sci_import_schedule(text, jsonb), public.sci_delete_schedule_term(text), public.sci_save_timetable(text, text, text, text, jsonb),
  public.sci_delete_timetable_term(text), public.sci_sub_delete_leave(text), public.sci_sub_assign(text, text, text, int, text, text), public.sci_sub_save_plan(text, text, text, jsonb) to authenticated;

-- สิทธิ์ของ service_role (ใช้โดย Bridge: ย้ายข้อมูล สำรองข้อมูล สร้างบัญชีแอดมิน)
grant usage on schema public to service_role;
grant all on all tables in schema public to service_role;
grant all on all sequences in schema public to service_role;
grant execute on all functions in schema public to service_role;

-- ---------- 8) ค่าตั้งต้นของเว็บไซต์ ----------
insert into public.sci_config (key, value) values
  ('site_name', 'กลุ่มสาระการเรียนรู้วิทยาศาสตร์และเทคโนโลยี'), ('school_name', 'โรงเรียนชุมแพศึกษา'),
  ('site_description', 'มุ่งพัฒนาผู้เรียนด้านวิทยาศาสตร์และเทคโนโลยีสู่ความเป็นเลิศ'), ('primary_color', '#0d5c8c'),
  ('logo_url', ''), ('address', ''), ('phone', ''), ('email', ''), ('facebook_url', ''), ('line_id', ''), ('map_embed_url', '')
on conflict (key) do nothing;

-- ---------- 8.5) ระบบสัปดาห์วิทยาศาสตร์ (สมัคร/ตัดสิน/ประกาศผล) ----------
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

-- ---------- 9) สร้าง Super Admin คนแรก ----------
-- ขั้นที่ 1: Supabase > Authentication > Users > Add user (ใส่อีเมลกับรหัสผ่าน ติ๊ก Auto Confirm User)
-- ขั้นที่ 2: รันคำสั่งนี้ (แก้อีเมล ชื่อผู้ใช้ ชื่อ-นามสกุล) ครั้งเดียว:
--   select public.sci_bootstrap_super('อีเมลที่สร้างไว้', 'admin', 'ชื่อ นามสกุล');
create or replace function public.sci_bootstrap_super(p_email text, p_username text, p_full_name text) returns text
language plpgsql security definer set search_path = public, auth as $$
declare uid uuid;
begin
  if exists (select 1 from sci_admins where role = 'super_admin') then raise exception 'มี Super Admin อยู่แล้ว สร้างเพิ่มได้จากเมนู "บัญชีผู้ใช้งาน" ในหน้าแอดมิน'; end if;
  select id into uid from auth.users where lower(email) = lower(p_email);
  if uid is null then raise exception 'ไม่พบผู้ใช้อีเมลนี้ใน Authentication > Users'; end if;
  insert into sci_admins (user_id, username, full_name, role) values (uid, lower(trim(p_username)), p_full_name, 'super_admin');
  return 'สร้าง Super Admin แล้ว: ' || p_username;
end $$;
revoke execute on function public.sci_bootstrap_super(text, text, text) from public, anon, authenticated;
