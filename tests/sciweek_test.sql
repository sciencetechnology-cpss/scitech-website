\pset format unaligned
\pset tuples_only on
\set ON_ERROR_STOP off
reset role;
delete from sci_sw_events;
insert into sci_sw_events(id,year,title,reg_open,reg_close,status) values ('E69','2569','สัปดาห์วิทยาศาสตร์ 2569','2020-01-01','2099-12-31','published'),('E70','2570','ร่างปีหน้า','','','draft');
insert into sci_sw_activities(id,event_id,name,level,team_min,team_max,max_teams) values ('A1','E69','ตอบปัญหา','ม.ต้น','2','3','2'),('A2','E70','ลับ','','1','1','');
set role anon;
select 'anon sees events=' || count(*) from sci_sw_events;
select 'anon sees activities=' || count(*) from sci_sw_activities;
select 'anon cannot read regs -> expect permission denied'; select * from sci_sw_registrations;
select 'reg ok=' || (sci_sw_register('A1','ทีมดาว','[{"name":"ก","class":"ม.2"},{"name":"ข","class":"ม.2"}]','รร.ทดสอบ','ครู','081-234-5678','a@b.c',''))::text;
select 'dup team -> expect error'; select sci_sw_register('A1','ทีมดาว','[{"name":"ก"},{"name":"ข"}]','รร.ทดสอบ','','0812345678','','');
select 'too few members -> expect error'; select sci_sw_register('A1','ทีมx','[{"name":"ก"}]','รร','','0899999999','','');
select 'too many -> expect error'; select sci_sw_register('A1','ทีมx','[{"name":"ก"},{"name":"ข"},{"name":"ค"},{"name":"ง"}]','รร','','0899999999','','');
select 'reg2 ok=' || (sci_sw_register('A1','ทีมที่สอง','[{"name":"ก"},{"name":"ข"}]','รร.อื่น','','0899999999','',''))::text;
select 'quota full -> expect error'; select sci_sw_register('A1','ทีมที่สาม','[{"name":"ก"},{"name":"ข"}]','รร','','0877777777','','');
select 'draft event -> expect error'; select sci_sw_register('A2','x','[{"name":"ก"}]','รร','','0877777777','','');
select 'lookup wrong phone -> expect null=' || coalesce((sci_sw_lookup('SW69-0001','0000000000'))::text, 'NULL');
select 'lookup ok team=' || (sci_sw_lookup('sw69-0001','081 234 5678')->>'team_name') || ' status=' || (sci_sw_lookup('SW69-0001','0812345678')->>'status');
select 'anon save_results -> expect denied'; select sci_sw_save_results('A1','[]'::jsonb,true);
reset role;
update sci_sw_events set reg_close='2020-02-01' where id='E69';
set role anon; select 'closed window -> expect error'; select sci_sw_register('A1','ทีมใหม่','[{"name":"ก"},{"name":"ข"}]','รร','','0866666666','','');
reset role;
update sci_sw_events set reg_close='2099-12-31' where id='E69';
-- ผู้ดูแล: บันทึกผล + เปิดเผยต่อสาธารณะ
insert into auth.users(id,email) values ('00000000-0000-0000-0000-0000000000b1','sw@x') on conflict do nothing;
insert into sci_admins(user_id,username,full_name,role) values ('00000000-0000-0000-0000-0000000000b1','swadmin','SW','admin') on conflict do nothing;
insert into sci_devices(user_id,session_id,device_name) values ('00000000-0000-0000-0000-0000000000b1','swsess','t') on conflict do nothing;
set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-0000000000b1'; set request.jwt.claims='{"session_id":"swsess"}';
select 'admin reads regs=' || count(*) from sci_sw_registrations;
select 'save results=' || (sci_sw_save_results('A1','[{"registration_id":"x","rank":1,"team_name":"ทีมดาว","score":"92.5","award":"ทอง"}]'::jsonb,false))::text;
reset role; reset request.jwt.claim.sub; reset request.jwt.claims; set role anon;
select 'results hidden before publish=' || count(*) from sci_sw_results;
reset role; set role authenticated; set request.jwt.claim.sub='00000000-0000-0000-0000-0000000000b1'; set request.jwt.claims='{"session_id":"swsess"}';
select 'publish=' || (sci_sw_save_results('A1','[{"registration_id":"x","rank":1,"team_name":"ทีมดาว","score":"92.5","award":"ทอง"}]'::jsonb,true))::text;
reset role; reset request.jwt.claim.sub; reset request.jwt.claims; set role anon;
select 'results visible after publish=' || count(*) from sci_sw_results;
