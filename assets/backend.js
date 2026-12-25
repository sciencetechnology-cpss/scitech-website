/*!
 * backend.js — ชั้นเชื่อมต่อให้หน้าเว็บเดิม (ที่เรียก google.script.run.api_xxx) ทำงานบน GitHub Pages
 *   ฐานข้อมูล/ล็อกอิน = Supabase  |  ไฟล์ Drive + อ่านชีต = Apps Script Bridge
 * ไฟล์นี้สร้างจาก build/backend.tpl.js + ตรรกะเดิมใน Code.gs (ดู build/build.py) — อย่าใส่ความลับใดๆ ในไฟล์นี้
 */
(function () {
'use strict';
var C = window.CPS_CONFIG || {};
var CONFIGURED = !!(C.SUPABASE_URL && C.SUPABASE_ANON_KEY && !/YOUR-/.test(C.SUPABASE_URL + C.SUPABASE_ANON_KEY));
var LOGIN_DOMAIN = C.LOGIN_EMAIL_DOMAIN || 'cpss.ac.th';

// ================= ตรรกะล้วนจากระบบเดิม (ไม่แตะฐานข้อมูล) =================
var SCHEDULE_MAIN_SHEET_ = 'แบบตรวจสอบตารางสอน';
var SCHEDULE_SUMMARY_SHEET_ = 'สรุปคาบสอน';
var DEFAULT_ACTIVITIES_ = ['อบรมพัฒนา', 'ลูกเสือ-ยุวกาชาด', 'ชุมนุม']; // ใช้เมื่อครูมีกิจกรรม 3 คาบ

function normalizeThaiName_(name) {
  var n = String(name || '').replace(/[​-‍﻿]/g, '').replace(/\s+/g, ' ').trim();
  var prefixes = ['นางสาว','น.ส.','นาย','นาง','ว่าที่ ร.ต.','ว่าที่ร.ต.','ผศ.ดร.','รศ.ดร.','ศ.ดร.','ดร.','ผศ.','รศ.','ครู','อาจารย์','อ.','Mr.','Mrs.','Miss','Ms.'];
  var changed = true;
  while (changed) {
    changed = false;
    for (var i = 0; i < prefixes.length; i++) {
      if (n.indexOf(prefixes[i]) === 0) { n = n.substring(prefixes[i].length).trim(); changed = true; }
    }
  }
  return n.replace(/\s+/g, '').toLowerCase();
}

function schedClean_(v) { return String(v === null || v === undefined ? '' : v).replace(/\s+/g, ' ').trim(); }

function parseScheduleSheets_(mainVals, sumVals) {
  var term = '';
  for (var i = 0; i < Math.min(mainVals.length, 10) && !term; i++) {
    var m = schedClean_(mainVals[i].join(' ')).match(/ภาคเรียนที่\s*(\d+)\s*ปีการศึกษา\s*(\d{4})/);
    if (m) term = m[1] + '/' + m[2];
  }

  // ---- ชีตหลัก: หาแถวหัวตาราง ----
  var h = -1;
  for (var r = 0; r < mainVals.length; r++) {
    if (mainVals[r].some(function (c) { return schedClean_(c) === 'รหัสวิชา'; })) { h = r; break; }
  }
  if (h === -1) throw new Error('ไม่พบหัวตาราง "รหัสวิชา" ในชีต "' + SCHEDULE_MAIN_SHEET_ + '"');
  var head = mainVals[h].map(schedClean_);
  var col = function (pred) { for (var c = 0; c < head.length; c++) if (pred(head[c])) return c; return -1; };
  var codeCol = col(function (x) { return x === 'รหัสวิชา'; });
  var nameCol = col(function (x) { return x === 'ชื่อวิชา'; });
  var levelTextCol = col(function (x) { return x === 'ชั้น'; });
  var creditCol = col(function (x) { return x.indexOf('หน่วยกิต') !== -1; });
  var periodCol = col(function (x) { return x.indexOf('คาบ') !== -1 && x.indexOf('สัปดาห์') !== -1; });
  var levelCol = col(function (x) { return x === 'หมายเหตุ'; });
  if (nameCol === -1 || periodCol === -1) throw new Error('หัวตารางในชีต "' + SCHEDULE_MAIN_SHEET_ + '" ไม่ครบ (ต้องมี ชื่อวิชา, คาบ / สัปดาห์)');
  var roomCols = [];
  (mainVals[h + 1] || []).forEach(function (c, idx) { if (/^\d{1,2}$/.test(schedClean_(c))) roomCols.push({ col: idx, n: schedClean_(c) }); });
  if (!roomCols.length) throw new Error('ไม่พบคอลัมน์ห้อง (1, 2, 3 ...) ใต้หัวตาราง');

  var rows = [];
  for (var k = h + 2; k < mainVals.length; k++) {
    var row = mainVals[k];
    var first = schedClean_(row[0]);
    if (first === 'รวม') break;
    if (!/^\d+$/.test(first)) continue;
    var level = levelCol === -1 ? '' : schedClean_(row[levelCol]);
    var levelText = levelTextCol === -1 ? '' : schedClean_(row[levelTextCol]);
    var periods = Number(schedClean_(row[periodCol])) || 0;
    roomCols.forEach(function (rc) {
      var cell = schedClean_(row[rc.col]);
      if (!cell) return;
      var room = /^ม\.\d$/.test(level) ? level + '/' + rc.n : (levelText || level);
      cell.split(',').map(schedClean_).filter(Boolean).forEach(function (t) {
        rows.push({ teacherKey: t, subject_code: codeCol === -1 ? '' : schedClean_(row[codeCol]), subject_name: schedClean_(row[nameCol]),
          credit: creditCol === -1 ? '' : schedClean_(row[creditCol]), class_room: room, periods: periods });
      });
    });
  }

  // ---- ชีตสรุป: ชื่อต้น -> คำนำหน้า/ชื่อ/สกุล/จำนวนกิจกรรม ----
  var people = {};
  var sh = -1, nc = -1, ac = -1;
  for (var q = 0; q < sumVals.length && sh === -1; q++) {
    for (var c2 = 0; c2 < sumVals[q].length; c2++) {
      var t2 = schedClean_(sumVals[q][c2]);
      if (t2.indexOf('ชื่อ') === 0 && t2.indexOf('สกุล') !== -1) { sh = q; nc = c2; break; }
    }
  }
  if (sh === -1) throw new Error('ไม่พบหัวคอลัมน์ "ชื่อ - สกุล" ในชีต "' + SCHEDULE_SUMMARY_SHEET_ + '"');
  sumVals[sh].forEach(function (c3, idx) { if (schedClean_(c3) === 'กิจกรรม') ac = idx; });
  for (var u = sh + 1; u < sumVals.length; u++) {
    var fn = schedClean_(sumVals[u][nc]);
    if (!fn || fn === 'รวม') continue;
    people[fn] = { prefix: nc > 0 ? schedClean_(sumVals[u][nc - 1]) : '', first: fn, last: schedClean_(sumVals[u][nc + 1]),
      acts: ac === -1 ? 0 : (Number(sumVals[u][ac]) || 0) };
  }
  return { term: term, rows: rows, people: people };
}

function extractSpreadsheetId_(link) {
  var s = String(link || '').trim();
  var m = s.match(/\/d\/([a-zA-Z0-9_-]{20,})/) || s.match(/[?&]id=([a-zA-Z0-9_-]{20,})/);
  if (m) return m[1];
  if (/^[a-zA-Z0-9_-]{25,}$/.test(s)) return s;
  return '';
}

function termSortKey_(t) {
  var m = String(t).match(/(\d+)\s*\/\s*(\d{4})/);
  return m ? Number(m[2]) * 10 + Number(m[1]) : 0;
}

// ==SUB_PURE_START==
// 'yyyy-mm-dd' -> วันในสัปดาห์ 1=จันทร์ ... 7=อาทิตย์ (ไม่ขึ้นกับเขตเวลา)
function subDow_(dateStr) {
  var m = String(dateStr).match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) return 0;
  var d = new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]))).getUTCDay();
  return d === 0 ? 7 : d;
}

// เดาภาคเรียนจากวันที่ (ภาค 1: พ.ค.–ต.ค. / ภาค 2: พ.ย.–เม.ย.) คืนรูปแบบ "2/2569"
function subGuessTerm_(dateStr) {
  var m = String(dateStr).match(/^(\d{4})-(\d{2})-/);
  if (!m) return '';
  var y = Number(m[1]) + 543, mo = Number(m[2]);
  if (mo >= 5 && mo <= 10) return '1/' + y;
  if (mo >= 11) return '2/' + y;
  return '2/' + (y - 1);
}

function subDateInLeave_(leave, dateStr) {
  return String(leave.date_from) <= dateStr && dateStr <= String(leave.date_to || leave.date_from);
}
function subLeaveCovers_(leave, dateStr, period) {
  if (!subDateInLeave_(leave, dateStr)) return false;
  var pf = Number(leave.period_from) || 1, pt = Number(leave.period_to) || 10;
  return period >= pf && period <= pt;
}

// ctx: { date, term, leaves[], slots[] (เฉพาะภาคเรียนนั้น), subs[] (เฉพาะวันนั้น), staff[{id,name}], history{staffId:count} }
// คืน { dow, items:[...คาบที่ต้องหาคนสอนแทน], noTimetable:[staffId] }
function subBuildPlan_(ctx) {
  var dow = subDow_(ctx.date);
  var out = { dow: dow, items: [], noTimetable: [] };
  if (dow < 1 || dow > 5) return out; // เสาร์-อาทิตย์ไม่มีคาบสอน

  var nameOf = {};
  ctx.staff.forEach(function (s) { nameOf[String(s.id)] = s.name; });

  var daySlots = ctx.slots.filter(function (x) { return Number(x.day) === dow; });
  var busy = {};      // staff|period -> true (มีสอนตามตาราง)
  var load = {};      // staff -> จำนวนคาบสอนวันนั้น
  var hasTable = {};  // staff -> มีข้อมูลตารางสอนในภาคเรียนนี้
  ctx.slots.forEach(function (x) { hasTable[String(x.staff_id)] = true; });
  daySlots.forEach(function (x) {
    busy[x.staff_id + '|' + x.period] = true;
    load[x.staff_id] = (load[x.staff_id] || 0) + 1;
  });

  var todayLeaves = ctx.leaves.filter(function (l) { return subDateInLeave_(l, ctx.date); });
  var subByKey = {};
  var takenSub = {}; // substitute|period -> true (รับสอนแทนไปแล้วในคาบนั้น)
  var todaySub = {}; // substitute -> จำนวนคาบที่รับสอนแทนไปแล้ววันนี้ (คำนวณใหม่ทุกครั้งที่จัด เพื่อกระจายภาระ)
  ctx.subs.forEach(function (sb) {
    subByKey[sb.leave_id + '|' + sb.period] = sb;
    if (sb.status === 'assigned' && sb.substitute_staff_id) {
      takenSub[sb.substitute_staff_id + '|' + sb.period] = true;
      todaySub[sb.substitute_staff_id] = (todaySub[sb.substitute_staff_id] || 0) + 1;
    }
  });

  todayLeaves.forEach(function (lv) {
    var sid = String(lv.staff_id);
    if (!hasTable[sid]) out.noTimetable.push(sid);
    daySlots.filter(function (x) { return String(x.staff_id) === sid && subLeaveCovers_(lv, ctx.date, Number(x.period)); })
      .sort(function (a, b) { return Number(a.period) - Number(b.period); })
      .forEach(function (slot) {
        var period = Number(slot.period);
        var cands = [];
        ctx.staff.forEach(function (st) {
          var id = String(st.id);
          if (id === sid || !hasTable[id]) return;
          if (busy[id + '|' + period]) return;                       // มีสอนคาบนี้
          if (takenSub[id + '|' + period]) return;                   // รับสอนแทนคาบนี้แล้ว
          var onLeave = todayLeaves.some(function (l2) { return String(l2.staff_id) === id && subLeaveCovers_(l2, ctx.date, period); });
          if (onLeave) return;                                       // ลา/ไปราชการ
          var near = (busy[id + '|' + (period - 1)] ? 1 : 0) + (busy[id + '|' + (period + 1)] ? 1 : 0);
          cands.push({ staff_id: id, name: st.name, subCount: (ctx.history && ctx.history[id]) || 0, todaySub: todaySub[id] || 0, dayLoad: load[id] || 0, near: near });
        });
        // เรียง: สอนแทนสะสมน้อยที่สุดก่อน (รวมที่จัดไปแล้วในวันนี้) -> ภาระรวมวันนี้ (คาบสอน + คาบสอนแทน) น้อยกว่า -> ชื่อ
        cands.sort(function (a, b) {
          return ((a.subCount + a.todaySub) - (b.subCount + b.todaySub)) || ((a.dayLoad + a.todaySub) - (b.dayLoad + b.todaySub)) ||
            String(a.name).localeCompare(String(b.name), 'th');
        });
        var cur = subByKey[lv.id + '|' + period] || null;
        // ถ้ามีผู้สอนแทนที่เลือกไว้แล้ว ให้แสดงในรายชื่อด้วยแม้ไม่ผ่านเงื่อนไข (เช่น ตารางสอนเปลี่ยนภายหลัง)
        out.items.push({
          leave_id: lv.id, staff_id: sid, name: nameOf[sid] || sid, leave_type: lv.leave_type,
          day: dow, period: period, label: slot.label || '', place: slot.place || '', subject_code: slot.subject_code || '', class_room: slot.class_room || '',
          sub: cur ? { id: cur.id, staff_id: cur.substitute_staff_id, name: nameOf[String(cur.substitute_staff_id)] || '', status: cur.status, note: cur.note || '' } : null,
          candidates: cands
        });
      });
  });
  return out;
}
// ==SUB_PURE_END==

// ================= Supabase client =================
var mem = {};
var STORE_MODE = 'local';
function lsGet(st, k) { try { return st.getItem(k); } catch (e) { return null; } }
try { for (var i = 0; i < sessionStorage.length; i++) if (/^cps-sci-auth/.test(sessionStorage.key(i))) STORE_MODE = 'session'; } catch (e) {}
try { for (var j = 0; j < localStorage.length; j++) if (/^cps-sci-auth/.test(localStorage.key(j))) STORE_MODE = 'local'; } catch (e) {}
var authStorage = {
  getItem: function (k) { var v = lsGet(localStorage, k); if (v == null) v = lsGet(sessionStorage, k); return v != null ? v : (mem[k] || null); },
  setItem: function (k, v) {
    var primary = STORE_MODE === 'session' ? sessionStorage : localStorage, other = STORE_MODE === 'session' ? localStorage : sessionStorage;
    try { primary.setItem(k, v); try { other.removeItem(k); } catch (e) {} } catch (e) { mem[k] = v; }
  },
  removeItem: function (k) { try { localStorage.removeItem(k); } catch (e) {} try { sessionStorage.removeItem(k); } catch (e) {} delete mem[k]; }
};
var sb = null;
if (CONFIGURED && window.supabase) {
  sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
    auth: { storage: authStorage, storageKey: 'cps-sci-auth', persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
  });
}
function needSb() {
  if (!CONFIGURED) throw new Error('ยังไม่ได้ตั้งค่า Supabase — แก้ไฟล์ assets/config.js (SUPABASE_URL และ SUPABASE_ANON_KEY)');
  if (!sb) throw new Error('โหลดไลบรารี Supabase ไม่สำเร็จ — ตรวจสอบอินเทอร์เน็ต');
  return sb;
}
function sessErr() { return new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่'); }
function ck(res) {
  if (res.error) {
    var e = res.error, msg = e.message || String(e);
    if (e.code === '42501' || /row-level security/i.test(msg)) msg = 'ไม่มีสิทธิ์ทำรายการนี้ หรือเซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่';
    else if (/Failed to fetch|NetworkError|Load failed/i.test(msg)) msg = 'เชื่อมต่อเซิร์ฟเวอร์ไม่ได้ กรุณาตรวจสอบอินเทอร์เน็ต';
    else if (e.code === '23505') msg = 'ข้อมูลซ้ำกับรายการที่มีอยู่แล้ว';
    var err = new Error(msg); err.code = e.code; throw err;
  }
  return res.data;
}
function clean(r) { if (r && typeof r === 'object') { delete r.seq; } return r; }
function cleanAll(a) { return (a || []).map(clean); }
async function fetchAll(make) {
  var out = [], from = 0, size = 1000;
  for (;;) {
    var d = ck(await make().range(from, from + size - 1));
    out = out.concat(d);
    if (d.length < size) break;
    from += size;
  }
  return out;
}
function nowStr() { return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 16).replace('T', ' '); }
function todayBkk() { return new Date(Date.now() + 7 * 3600e3).toISOString().slice(0, 10); }
function str(v) { return v == null ? '' : String(v); }
function byOrder(a, b) { return (Number(a.order_no) || 0) - (Number(b.order_no) || 0); }
function dateDesc(f) { return function (a, b) { return new Date(b[f]) - new Date(a[f]); }; }

// ---------- ตรวจสิทธิ์ (แคช 30 วินาที) ----------
var ME = null, ME_AT = 0;
async function me(force) {
  needSb();
  if (!force && ME && Date.now() - ME_AT < 30000) return ME;
  var s = (await sb.auth.getSession()).data.session;
  if (!s) { ME = null; throw sessErr(); }
  var d = ck(await sb.rpc('sci_whoami'));
  if (!d || !d.device_ok) { ME = null; throw sessErr(); }
  ME = d; ME_AT = Date.now();
  return d;
}
async function needSuper() {
  var d = await me();
  if (d.role !== 'super_admin') throw new Error('เฉพาะ Super Admin เท่านั้นที่ทำรายการนี้ได้');
  return d;
}

// ---------- Bridge (Apps Script) ----------
async function bridge(action, payload, anon) {
  if (!C.BRIDGE_URL) throw new Error('ยังไม่ได้ตั้งค่า BRIDGE_URL ใน assets/config.js (ฟังก์ชันนี้ใช้ Google Drive/Sheets)');
  var tok = null;
  if (!anon) {
    needSb();
    var s = (await sb.auth.getSession()).data.session;
    if (!s) throw sessErr();
    tok = s.access_token;
  }
  var res;
  try {
    res = await fetch(C.BRIDGE_URL, { method: 'POST', headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ action: action, token: tok }, payload || {})) });
  } catch (e) { throw new Error('เชื่อมต่อ Bridge ไม่ได้ — ตรวจสอบลิงก์ BRIDGE_URL และการ Deploy (Who has access = Anyone)'); }
  var j;
  try { j = await res.json(); } catch (e) { throw new Error('Bridge ตอบกลับไม่ถูกต้อง — ตรวจสอบการ Deploy (ต้องเลือก Who has access = Anyone)'); }
  if (!j.ok) { var er = new Error(j.error || 'Bridge ผิดพลาด'); throw er; }
  return j.data;
}

// ================= ตารางและคอลัมน์ =================
var TABLE = { News: 'sci_news', Staff: 'sci_staff', Curriculum: 'sci_curriculum', CalendarEvents: 'sci_calendar_events', StudentWorks: 'sci_student_works',
  Documents: 'sci_documents', ExamBank: 'sci_exam_bank', Gallery: 'sci_gallery' };
var COLS = {
  News: 'title,content,image_url,category,published_date,author,status,created_at',
  Staff: 'prefix,full_name,position,role_in_group,photo_url,email,phone,order_no,status,education,edu_field,attachment_folder_id',
  Curriculum: 'level,subject_name,code,description,teacher,file_url,order_no,status',
  Gallery: 'album_name,event_date,cover_url,photo_count,photos_json,external_link,folder_id,status,synced_at',
  CalendarEvents: 'event_name,event_date,start_time,end_time,location,description,created_at',
  StudentWorks: 'title,student_name,class_room,description,award,image_url,file_url,work_date,status,advisor_teacher_id,advisor_teacher_ids,attachment_folder_id',
  Documents: 'title,category,description,file_url,file_name,upload_date',
  ExamBank: 'title,tags,year,description,file_url,answer_key_url,status,upload_date'
};
function managed(sheet) { if (!TABLE[sheet]) throw new Error('ไม่อนุญาตให้เข้าถึงตารางนี้'); return TABLE[sheet]; }
function pickCols(sheet, data) {
  var o = {}; COLS[sheet].split(',').forEach(function (c) { if (data && data[c] !== undefined) o[c] = str(data[c]); });
  return o;
}
var WORK_ATTACH = ['StudentWorks', 'Staff'];

// ================= API =================
var API = {};

// ---------- ล็อกอิน / อุปกรณ์ ----------
API.api_login = async function (username, password, remember, deviceName, revokeId) {
  needSb();
  var u = String(username || '').trim().toLowerCase();
  STORE_MODE = remember ? 'local' : 'session';
  var r = await sb.auth.signInWithPassword({ email: (u.indexOf('@') > -1 ? u : u + '@' + LOGIN_DOMAIN), password: String(password || '') });
  if (r.error) {
    var m = r.error.message || '';
    if (/invalid login/i.test(m)) return { success: false, message: 'ชื่อผู้ใช้งานหรือรหัสผ่านไม่ถูกต้อง' };
    if (/rate limit|too many/i.test(m)) return { success: false, message: 'พยายามเข้าสู่ระบบบ่อยเกินไป กรุณารอสักครู่แล้วลองใหม่' };
    return { success: false, message: m };
  }
  var reg;
  try { reg = ck(await sb.rpc('sci_register_device', { p_name: deviceName || '', p_ephemeral: !remember, p_revoke: revokeId || null })); }
  catch (e) { await sb.auth.signOut({ scope: 'local' }); return { success: false, message: e.message }; }
  if (!reg.ok) {
    await sb.auth.signOut({ scope: 'local' });
    return { success: false, needRevoke: true, max: reg.max, devices: reg.devices,
      message: 'บัญชีนี้เข้าใช้งานครบ ' + reg.max + ' เครื่องแล้ว เลือกเครื่องที่จะออกจากระบบเพื่อเข้าที่เครื่องนี้แทน' };
  }
  ME = null;
  var w = await me(true);
  return { success: true, fullName: w.full_name, role: w.role };
};
API.api_checkSession = async function () {
  if (!CONFIGURED || !sb) return { valid: false };
  try { var w = await me(true); return { valid: true, fullName: w.full_name, role: w.role }; }
  catch (e) { try { await sb.auth.signOut({ scope: 'local' }); } catch (e2) {} return { valid: false }; }
};
API.api_logout = async function () {
  try { if (sb) await sb.rpc('sci_logout_device'); } catch (e) {}
  try { if (sb) await sb.auth.signOut({ scope: 'local' }); } catch (e) {}
  ME = null;
  return { success: true };
};
API.api_adminListDevices = async function (t, all) { await me(); return ck(await sb.rpc('sci_list_devices', { p_all: !!all })); };
API.api_adminRevokeDevice = async function (t, id) { await me(); return ck(await sb.rpc('sci_revoke_device', { p_id: String(id) })); };
API.api_changePassword = async function (t, oldP, newP) {
  await me();
  if (String(newP).length < 8) return { success: false, message: 'รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร' };
  try { await bridge('changePassword', { oldPassword: oldP, newPassword: newP }); }
  catch (e) { return { success: false, message: e.message }; }
  try { await sb.rpc('sci_revoke_other_devices'); } catch (e) {}
  return { success: true };
};
API.api_getAdminList = async function () {
  await needSuper();
  var rows = ck(await sb.from('sci_admins').select('id,username,full_name,role,last_login').order('created_at', { ascending: false }));
  return rows;
};
API.api_createAdmin = async function (t, username, password, fullName, role) {
  await needSuper();
  username = String(username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(username)) return { success: false, message: 'ชื่อผู้ใช้งานใช้ได้เฉพาะ a-z 0-9 . _ - ความยาว 3–30 ตัวอักษร' };
  if (String(password || '').length < 8) return { success: false, message: 'รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร' };
  try { await bridge('createAdmin', { username: username, password: password, fullName: fullName, role: role === 'super_admin' ? 'super_admin' : 'admin' }); }
  catch (e) { return { success: false, message: e.message }; }
  return { success: true };
};
API.api_deleteAdmin = async function (t, id) { await needSuper(); await bridge('deleteAdmin', { id: id }); return { success: true }; };

// ---------- ข้อมูลสาธารณะ ----------
API.api_getSiteConfig = async function () {
  needSb();
  var rows = ck(await sb.from('sci_config').select('key,value'));
  var cfg = {}; rows.forEach(function (r) { if (!/^sub_/.test(r.key)) cfg[r.key] = r.value; });
  return cfg;
};
API.api_getNews = async function (limit) {
  needSb();
  var rows = cleanAll(await fetchAll(function () { return sb.from('sci_news').select('*').eq('status', 'published').order('seq'); }));
  rows.sort(dateDesc('published_date'));
  return limit ? rows.slice(0, limit) : rows;
};
API.api_getStaff = async function () {
  needSb();
  var rows = cleanAll(await fetchAll(function () { return sb.from('sci_staff').select('*').neq('status', 'inactive').order('seq'); }));
  return rows.sort(byOrder);
};
API.api_getCurriculum = async function () {
  needSb();
  var rows = cleanAll(await fetchAll(function () { return sb.from('sci_curriculum').select('*').neq('status', 'inactive').order('seq'); }));
  return rows.sort(byOrder);
};
API.api_getGallery = async function () {
  needSb();
  var rows = cleanAll(await fetchAll(function () { return sb.from('sci_gallery').select('*').neq('status', 'draft').order('seq'); }));
  return rows.map(function (r) {
    var photos = []; try { photos = r.photos_json ? JSON.parse(r.photos_json) : []; } catch (e) { photos = []; }
    return { id: r.id, name: r.album_name, eventDate: r.event_date, coverUrl: r.cover_url, photoCount: photos.length, photos: photos, externalLink: r.external_link || '' };
  }).filter(function (a) { return a.photos.length > 0 || a.externalLink; }).sort(dateDesc('eventDate'));
};
API.api_getCalendarEvents = async function () {
  needSb();
  var rows = cleanAll(await fetchAll(function () { return sb.from('sci_calendar_events').select('*').order('seq'); }));
  return rows.sort(function (a, b) { return new Date(a.event_date) - new Date(b.event_date); });
};
API.api_getStudentWorks = async function () {
  needSb();
  var res = await Promise.all([
    fetchAll(function () { return sb.from('sci_staff').select('id,prefix,full_name').order('seq'); }),
    fetchAll(function () { return sb.from('sci_student_works').select('*').eq('status', 'published').order('seq'); })]);
  var staffMap = {}; res[0].forEach(function (s) { staffMap[s.id] = (s.prefix || '') + s.full_name; });
  return cleanAll(res[1]).map(function (r) {
    var idsStr = r.advisor_teacher_ids || r.advisor_teacher_id || '';
    r.advisor_teacher_name = String(idsStr).split(',').map(function (id) { return staffMap[id.trim()]; }).filter(Boolean).join(', ');
    return r;
  }).sort(dateDesc('work_date'));
};
var ATT_CACHE = {};
API.api_getWorkAttachments = async function (sheet, workId) {
  needSb();
  if (WORK_ATTACH.indexOf(sheet) === -1) return { title: '', files: [] };
  var tb = TABLE[sheet];
  var sel = sheet === 'Staff' ? 'full_name,attachment_folder_id' : 'title,attachment_folder_id';
  var rows = ck(await sb.from(tb).select(sel).eq('id', String(workId)).limit(1));
  var w = rows[0];
  if (!w) return { title: '', files: [] };
  var title = sheet === 'Staff' ? w.full_name : w.title;
  if (!w.attachment_folder_id) return { title: title, files: [] };
  var key = w.attachment_folder_id;
  if (ATT_CACHE[key] && Date.now() - ATT_CACHE[key].at < 300000) return { title: title, files: ATT_CACHE[key].files };
  var files = await bridge('listAttachments', { sheet: sheet, id: String(workId) }, true);
  ATT_CACHE[key] = { at: Date.now(), files: files };
  return { title: title, files: files };
};
API.api_getDocuments = async function () {
  needSb();
  return cleanAll(await fetchAll(function () { return sb.from('sci_documents').select('*').order('seq'); })).sort(dateDesc('upload_date'));
};
API.api_getExamBank = async function () {
  needSb();
  return cleanAll(await fetchAll(function () { return sb.from('sci_exam_bank').select('*').eq('status', 'published').order('seq'); })).sort(dateDesc('upload_date'));
};
API.api_getHomeFeedData = async function () {
  var r = await Promise.all([API.api_getNews(3), API.api_getCalendarEvents(), API.api_getStudentWorks()]);
  return { news: r[0], events: r[1], works: r[2] };
};
API.api_submitContact = async function (data) {
  needSb();
  if (!data || !data.name || !data.message) return { success: false, message: 'กรุณากรอกชื่อและข้อความ' };
  var r = await sb.from('sci_contact_messages').insert({ name: str(data.name).slice(0, 200), email: str(data.email).slice(0, 200), phone: str(data.phone).slice(0, 50),
    subject: str(data.subject).slice(0, 300), message: str(data.message).slice(0, 5000), submitted_at: nowStr(), status: 'new' });
  if (r.error) return { success: false, message: 'ส่งข้อความไม่สำเร็จ กรุณาลองใหม่อีกครั้ง' };
  return { success: true, message: 'ส่งข้อความเรียบร้อยแล้ว ขอบคุณครับ/ค่ะ' };
};
API.api_getTeachingSchedule = async function (staffId) {
  needSb();
  var rows = await fetchAll(function () { return sb.from('sci_teaching_schedule').select('*').eq('staff_id', String(staffId)).order('seq'); });
  return rows.map(function (r) { return { term: String(r.term), subject_code: r.subject_code, subject_name: r.subject_name, credit: r.credit,
    kind: r.kind, class_room: r.class_room, periods: Number(r.periods) || 0 }; });
};
function ttUrl(fileId, size) { return 'https://drive.google.com/thumbnail?id=' + fileId + '&sz=' + (size || 'w1600'); }
API.api_getStaffTimetables = async function (staffId) {
  needSb();
  var rows = ck(await sb.from('sci_teacher_timetables').select('term,file_id').eq('staff_id', String(staffId)).neq('file_id', ''));
  return rows.map(function (r) { return { term: String(r.term), url: ttUrl(r.file_id), thumb: ttUrl(r.file_id, 'w800') }; });
};
API.api_getPeriodTimes = async function () {
  needSb();
  var rows = ck(await sb.from('sci_config').select('value').eq('key', 'period_times'));
  var out = []; try { out = rows[0] && rows[0].value ? JSON.parse(rows[0].value) : []; } catch (e) { out = []; }
  return out.filter(function (x) { return x && Number(x.p) >= 1 && Number(x.p) <= 10; })
    .map(function (x) { return { p: Number(x.p), start: String(x.start || ''), end: String(x.end || '') }; });
};


// ---------- ค้นหาเกียรติบัตร (อ่านชีตเดิมผ่าน Bridge) ----------
var CERT_ACTS = null;
API.api_certActivities = async function () {
  if (CERT_ACTS) return CERT_ACTS;
  CERT_ACTS = await bridge('certActivities', {}, true);
  return CERT_ACTS;
};
API.api_certSearch = async function (sheet, q) { return bridge('certSearch', { sheet: String(sheet || ''), q: String(q || '') }, true); };
API.api_certCount = async function (sheet, row) { try { return await bridge('certCount', { sheet: String(sheet), row: Number(row) }, true); } catch (e) { return { counted: false }; } };

// ---------- แอดมิน: จัดการเนื้อหาทั่วไป ----------
API.api_adminGetAll = async function (t, sheet) {
  await me(); var tb = managed(sheet);
  var rows = cleanAll(await fetchAll(function () { return sb.from(tb).select('*').order('seq'); }));
  if (sheet === 'Staff') return rows.sort(function (a, b) { return String(a.id).localeCompare(String(b.id)); });
  return rows.reverse();
};
API.api_adminAddRecord = async function (t, sheet, data) {
  await me(); var tb = managed(sheet);
  var row = pickCols(sheet, data);
  if (COLS[sheet].indexOf('created_at') !== -1 && !row.created_at) row.created_at = todayBkk();
  return clean(ck(await sb.from(tb).insert(row).select().single()));
};
API.api_adminUpdateRecord = async function (t, sheet, id, data) {
  await me(); var tb = managed(sheet);
  var rows = ck(await sb.from(tb).update(pickCols(sheet, data)).eq('id', String(id)).select());
  if (!rows.length) throw new Error('ไม่พบรายการที่ต้องการแก้ไข');
  return clean(rows[0]);
};
API.api_adminDeleteRecord = async function (t, sheet, id) {
  await me(); var tb = managed(sheet);
  var rows = ck(await sb.from(tb).delete().eq('id', String(id)).select('id'));
  if (!rows.length) throw new Error('ไม่พบรายการที่ต้องการลบ');
  return { success: true };
};
API.api_adminUpdateConfig = async function (t, obj) {
  await needSuper();
  var rows = Object.keys(obj || {}).map(function (k) { return { key: k, value: str(obj[k]) }; });
  if (rows.length) ck(await sb.from('sci_config').upsert(rows, { onConflict: 'key' }));
  return { success: true };
};
API.api_getContactMessages = async function () {
  await me();
  return cleanAll(await fetchAll(function () { return sb.from('sci_contact_messages').select('*').order('seq'); })).sort(dateDesc('submitted_at'));
};
API.api_markMessageRead = async function (t, id) { await me(); ck(await sb.from('sci_contact_messages').update({ status: 'read' }).eq('id', String(id))); return { success: true }; };
API.api_deleteMessage = async function (t, id) { await me(); ck(await sb.from('sci_contact_messages').delete().eq('id', String(id))); return { success: true }; };

// ---------- แอดมิน: Drive ผ่าน Bridge ----------
API.api_uploadFile = async function (t, base64, fileName, mime, folderKey) {
  await me();
  return bridge('upload', { base64: base64, fileName: fileName, mimeType: mime, folderKey: folderKey });
};
API.api_adminCreateAlbum = async function (t, name) { await me(); return bridge('createAlbum', { name: name }); };
API.api_adminGetGalleryRootUrl = async function () { await me(); return bridge('galleryRootUrl', {}); };
API.api_adminSyncGalleryFromDrive = async function () {
  await me();
  var albums = await bridge('scanGallery', {});
  var existing = await fetchAll(function () { return sb.from('sci_gallery').select('id,folder_id').order('seq'); });
  var byFolder = {}; existing.forEach(function (r) { if (r.folder_id) byFolder[r.folder_id] = r.id; });
  var stamp = nowStr(), seen = {};
  for (var i = 0; i < albums.length; i++) {
    var a = albums[i]; seen[a.folder_id] = 1;
    var row = { album_name: a.album_name, event_date: a.event_date, cover_url: a.cover_url, photo_count: String(a.photos.length),
      photos_json: JSON.stringify(a.photos), folder_id: a.folder_id, status: 'published', synced_at: stamp };
    if (byFolder[a.folder_id]) ck(await sb.from('sci_gallery').update(row).eq('id', byFolder[a.folder_id]));
    else ck(await sb.from('sci_gallery').insert(row));
  }
  // อัลบั้มที่ระบุตำแหน่งเอง (อยู่นอกโฟลเดอร์ Gallery): อัปเดตรูปแต่คงชื่อ/วันที่ที่ตั้งไว้
  var manual = 0, failed = 0;
  for (var j = 0; j < existing.length; j++) {
    var e = existing[j]; if (!e.folder_id || seen[e.folder_id]) continue;
    try {
      var m = await bridge('scanFolder', { folder: e.folder_id });
      ck(await sb.from('sci_gallery').update({ cover_url: m.cover_url, photo_count: String(m.photos.length), photos_json: JSON.stringify(m.photos), synced_at: stamp }).eq('id', e.id));
      manual++;
    } catch (err) { failed++; }
  }
  return { success: true, count: albums.length, manual: manual, failed: failed };
};
// เพิ่ม/อัปเดตอัลบั้มจากโฟลเดอร์ Drive ที่ระบุลิงก์เอง (ที่ไหนก็ได้ที่ Bridge เข้าถึงได้)
API.api_adminAddAlbumByFolder = async function (t, link, name, date) {
  await me();
  var a = await bridge('scanFolder', { folder: String(link || '') });
  var row = { album_name: str(name).trim() || a.album_name, event_date: /^\d{4}-\d{2}-\d{2}$/.test(str(date)) ? date : a.event_date, cover_url: a.cover_url,
    photo_count: String(a.photos.length), photos_json: JSON.stringify(a.photos), folder_id: a.folder_id, status: 'published', synced_at: nowStr() };
  var ex = ck(await sb.from('sci_gallery').select('id').eq('folder_id', a.folder_id));
  if (ex.length) ck(await sb.from('sci_gallery').update(row).eq('id', ex[0].id)); else ck(await sb.from('sci_gallery').insert(row));
  return { success: true, name: row.album_name, photos: a.photos.length, updated: ex.length > 0 };
};
API.api_adminCreateWorkAttachmentFolder = async function (t, sheet, workId) {
  await me();
  if (WORK_ATTACH.indexOf(sheet) === -1) throw new Error('ไม่อนุญาตให้เข้าถึงตารางนี้');
  var res = await bridge('createAttachmentFolder', { sheet: sheet, workId: String(workId) });
  var upd = ck(await sb.from(TABLE[sheet]).update({ attachment_folder_id: res.folderId }).eq('id', String(workId)).select('id'));
  if (!upd.length) throw new Error('ไม่พบรายการ');
  return res;
};
API.api_adminFixWorkAttachmentSharing = async function (t, sheet) {
  await me();
  if (WORK_ATTACH.indexOf(sheet) === -1) throw new Error('ไม่อนุญาตให้เข้าถึงตารางนี้');
  var rows = ck(await sb.from(TABLE[sheet]).select('attachment_folder_id').neq('attachment_folder_id', ''));
  return bridge('fixSharing', { folderIds: rows.map(function (r) { return r.attachment_folder_id; }) });
};

// ---------- ตารางสอน (Super Admin) ----------
function summarizeTerms_(rows) {
  var map = {};
  rows.forEach(function (r) {
    var t = String(r.term || '');
    if (!map[t]) map[t] = { term: t, count: 0, synced: '' };
    map[t].count++;
    var sy = r.synced_at ? String(r.synced_at) : '';
    if (sy > map[t].synced) map[t].synced = sy;
  });
  return Object.keys(map).map(function (k) { return map[k]; }).sort(function (a, b) { return termSortKey_(b.term) - termSortKey_(a.term); });
}
async function getSetting(key) { var r = ck(await sb.from('sci_settings').select('value').eq('key', key)); return r[0] ? r[0].value : ''; }
async function setSetting(key, value) { ck(await sb.from('sci_settings').upsert({ key: key, value: value }, { onConflict: 'key' })); }
API.api_adminGetScheduleSettings = async function () {
  await needSuper();
  var res = await Promise.all([fetchAll(function () { return sb.from('sci_teaching_schedule').select('term,synced_at').order('seq'); }),
    getSetting('schedule_source_link'), getSetting('schedule_last_sync')]);
  return { link: res[1], lastSync: res[2], rowCount: res[0].length, terms: summarizeTerms_(res[0]) };
};
API.api_adminImportTeachingSchedule = async function (t, link, termOverride) {
  await needSuper();
  var id = extractSpreadsheetId_(link);
  if (!id) throw new Error('ลิงก์ไม่ถูกต้อง — กรุณาวางลิงก์ Google Sheet (https://docs.google.com/spreadsheets/d/...)');
  var raw = await bridge('readSchedule', { spreadsheetId: id, mainSheet: SCHEDULE_MAIN_SHEET_, summarySheet: SCHEDULE_SUMMARY_SHEET_ });
  var parsed = parseScheduleSheets_(raw.main, raw.summary);
  var term = String(termOverride || '').trim() || parsed.term;
  if (!term) throw new Error('ไม่พบภาคเรียนในไฟล์ — กรุณากรอกภาคเรียน (เช่น 2/2569) ในช่อง "ภาคเรียน" แล้วนำเข้าอีกครั้ง');
  var staff = await fetchAll(function () { return sb.from('sci_staff').select('id,full_name').order('seq'); });
  var staffByName = {}; staff.forEach(function (st) { staffByName[normalizeThaiName_(st.full_name)] = st; });
  function fullKey(p) { return normalizeThaiName_(String(p.first).replace(/[（(].*?[)）]/g, '') + ' ' + p.last); }
  var stamp = nowStr(), seq = 0, newRows = [], matched = {}, unmatched = {};
  function addRow(st, teacherName, o) {
    newRows.push({ id: 'SC' + Date.now() + (seq++) + Math.floor(Math.random() * 100), staff_id: st.id, teacher_name: teacherName, subject_code: o.subject_code || '',
      subject_name: o.subject_name || '', credit: str(o.credit), kind: o.kind || 'teach', class_room: o.class_room || '', periods: str(o.periods || 0), synced_at: stamp });
  }
  var staffOf = {};
  Object.keys(parsed.people).forEach(function (fk) {
    var p = parsed.people[fk];
    staffOf[fk] = { st: staffByName[fullKey(p)], name: (p.prefix + ' ' + p.first + ' ' + p.last).trim(), p: p };
  });
  parsed.rows.forEach(function (r) {
    var who = staffOf[r.teacherKey];
    if (!who) { unmatched[r.teacherKey] = (unmatched[r.teacherKey] || 0) + 1; return; }
    if (!who.st) { unmatched[who.name] = (unmatched[who.name] || 0) + 1; return; }
    matched[who.st.id] = true;
    addRow(who.st, who.name, r);
  });
  Object.keys(staffOf).forEach(function (fk) {
    var who = staffOf[fk];
    if (!who.st || !matched[who.st.id] || !who.p.acts) return;
    if (who.p.acts === DEFAULT_ACTIVITIES_.length) DEFAULT_ACTIVITIES_.forEach(function (n) { addRow(who.st, who.name, { subject_name: n, kind: 'activity', periods: 1 }); });
    else addRow(who.st, who.name, { subject_name: 'กิจกรรม', kind: 'activity', periods: who.p.acts });
  });
  ck(await sb.rpc('sci_import_schedule', { p_term: term, p_rows: newRows }));
  await setSetting('schedule_source_link', String(link).trim());
  await setSetting('schedule_last_sync', stamp);
  return { success: true, term: term, imported: newRows.length, staffMatched: Object.keys(matched).length, lastSync: stamp,
    unmatched: Object.keys(unmatched).map(function (n) { return { name: n, count: unmatched[n] }; }) };
};
API.api_adminDeleteScheduleTerm = async function (t, term) { await needSuper(); return ck(await sb.rpc('sci_delete_schedule_term', { p_term: String(term) })); };
API.api_adminListTimetableAliases = async function () {
  await needSuper();
  return ck(await sb.from('sci_timetable_aliases').select('staff_id,alias_name'));
};
API.api_adminAddTimetableAlias = async function (t, staffId, alias) {
  await needSuper();
  alias = String(alias || '').trim();
  if (!alias) throw new Error('ไม่มีชื่อ');
  var dup = ck(await sb.from('sci_timetable_aliases').select('id').eq('staff_id', String(staffId)).eq('alias_name', alias));
  if (!dup.length) ck(await sb.from('sci_timetable_aliases').insert({ staff_id: String(staffId), alias_name: alias, created_at: nowStr() }));
  return { success: true };
};
API.api_adminListTimetables = async function () {
  await needSuper();
  var rows = await fetchAll(function () { return sb.from('sci_teacher_timetables').select('id,staff_id,term,uploaded_at').order('seq'); });
  return rows.map(function (r) { return { id: r.id, staff_id: r.staff_id, term: String(r.term), uploaded_at: String(r.uploaded_at) }; });
};
API.api_adminSaveTimetable = async function (t, staffId, term, base64, page, slotsJson) {
  await needSuper();
  term = String(term || '').trim();
  if (!term) throw new Error('กรุณาระบุภาคเรียน');
  var up = await bridge('uploadTimetable', { base64: base64, fileName: 'timetable_' + term.replace('/', '-') + '_' + staffId + '.jpg' });
  var slots = null;
  if (slotsJson) slots = (typeof slotsJson === 'string' ? JSON.parse(slotsJson) : slotsJson).map(function (s) {
    return { day: str(s.day), period: str(s.period), label: str(s.label), place: str(s.place), subject_code: str(s.subject_code), class_room: str(s.class_room) }; });
  var res;
  try { res = ck(await sb.rpc('sci_save_timetable', { p_staff: String(staffId), p_term: term, p_file_id: up.fileId, p_page: str(page), p_slots: slots })); }
  catch (e) { try { await bridge('trashFiles', { fileIds: [up.fileId] }); } catch (e2) {} throw e; }
  if (res.old_file_ids && res.old_file_ids.length) { try { await bridge('trashFiles', { fileIds: res.old_file_ids }); } catch (e) {} }
  return { success: true };
};
API.api_adminDeleteTimetableTerm = async function (t, term) {
  await needSuper();
  var res = ck(await sb.rpc('sci_delete_timetable_term', { p_term: String(term) }));
  if (res.old_file_ids && res.old_file_ids.length) { try { await bridge('trashFiles', { fileIds: res.old_file_ids }); } catch (e) {} }
  return { success: true, deleted: res.deleted };
};

// ---------- จัดสอนแทน ----------
function subValidDate_(d) {
  d = String(d || '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d)) throw new Error('รูปแบบวันที่ไม่ถูกต้อง');
  return d;
}
async function subStaffList() {
  var rows = await fetchAll(function () { return sb.from('sci_staff').select('id,prefix,full_name,status,edu_field').neq('status', 'inactive').order('seq'); });
  return rows.map(function (s) { return { id: String(s.id), name: (s.prefix || '') + s.full_name, edu: s.edu_field || '' }; });
}
async function subPeriodTimes() { return API.api_getPeriodTimes(); }
API.api_adminSubSavePeriodTimes = async function (t, timesJson) {
  await needSuper();
  var times = typeof timesJson === 'string' ? JSON.parse(timesJson) : timesJson, clean_ = [];
  (times || []).forEach(function (x) {
    var p = Number(x.p), st = String(x.start || '').trim(), en = String(x.end || '').trim();
    if (!st && !en) return;
    if (!(p >= 1 && p <= 10)) throw new Error('คาบต้องอยู่ระหว่าง 1–10');
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(st) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(en)) throw new Error('คาบ ' + p + ': รูปแบบเวลาต้องเป็น HH:MM เช่น 08:30');
    if (en <= st) throw new Error('คาบ ' + p + ': เวลาสิ้นสุดต้องหลังเวลาเริ่ม');
    clean_.push({ p: p, start: st, end: en });
  });
  clean_.sort(function (a, b) { return a.p - b.p; });
  for (var i = 1; i < clean_.length; i++) if (clean_[i].start < clean_[i - 1].end) throw new Error('คาบ ' + clean_[i].p + ' เริ่มก่อนคาบ ' + clean_[i - 1].p + ' จบ');
  ck(await sb.from('sci_config').upsert({ key: 'period_times', value: JSON.stringify(clean_) }, { onConflict: 'key' }));
  return { success: true, times: clean_ };
};
API.api_adminSubGetData = async function (t, dateStr, term) {
  var who = await me();
  dateStr = subValidDate_(dateStr);
  var res = await Promise.all([
    ck(await sb.from('sci_teacher_timetables').select('term')),
    subStaffList(),
    fetchAll(function () { return sb.from('sci_leaves').select('*').lte('date_from', dateStr).order('seq'); }),
    subPeriodTimes()]);
  var seen = {}; res[0].forEach(function (r) { if (r.term) seen[String(r.term)] = true; });
  var terms = Object.keys(seen).sort(function (a, b) { return termSortKey_(b) - termSortKey_(a); });
  term = String(term || '').trim();
  if (!term) { var guess = subGuessTerm_(dateStr); term = terms.indexOf(guess) !== -1 ? guess : (terms[0] || guess); }
  var staff = res[1];
  var leaves = res[2].map(function (l) {
    return { id: String(l.id), staff_id: String(l.staff_id), date_from: String(l.date_from), date_to: String(l.date_to || l.date_from),
      leave_type: l.leave_type, period_from: l.period_from, period_to: l.period_to, reason: l.reason };
  }).filter(function (l) { return l.date_to >= dateStr; });
  var res2 = await Promise.all([
    fetchAll(function () { return sb.from('sci_teaching_slots').select('*').eq('term', term).order('seq'); }),
    fetchAll(function () { return sb.from('sci_substitutions').select('*').eq('term', term).lte('date', dateStr).order('seq'); }),
    fetchAll(function () { return sb.from('sci_teaching_schedule').select('subject_code,subject_name').eq('term', term).order('seq'); })]);
  var slots = res2[0];
  var allSubs = res2[1].map(function (r) {
    return { id: String(r.id), leave_id: String(r.leave_id), date: String(r.date), period: Number(r.period), absent_staff_id: String(r.absent_staff_id),
      substitute_staff_id: String(r.substitute_staff_id || ''), status: r.status, note: r.note, term: String(r.term), plan: String(r.plan || '') };
  });
  var history = {};
  allSubs.forEach(function (r) { if (r.status === 'assigned' && r.date < dateStr) history[r.substitute_staff_id] = (history[r.substitute_staff_id] || 0) + 1; });
  var plan = subBuildPlan_({ date: dateStr, term: term, leaves: leaves, slots: slots, subs: allSubs.filter(function (r) { return r.date === dateStr; }), staff: staff, history: history });
  var nameOf = {}; staff.forEach(function (s) { nameOf[s.id] = s.name; });
  var subjName = {};
  res2[2].forEach(function (r) { if (r.subject_code && r.subject_name && !subjName[r.subject_code]) subjName[r.subject_code] = r.subject_name; });
  plan.items.forEach(function (it) { it.subject_name = subjName[String(it.subject_code).split(', ')[0]] || ''; });
  var hist2 = {};
  allSubs.forEach(function (r) { if (r.status === 'assigned' && r.substitute_staff_id && r.date !== dateStr) hist2[r.substitute_staff_id] = (hist2[r.substitute_staff_id] || 0) + 1; });
  var cfgRows = ck(await sb.from('sci_config').select('key,value').in('key', ['sub_cfg', 'sub_sign']));
  var cfgMap = {}; cfgRows.forEach(function (r) { try { cfgMap[r.key] = JSON.parse(r.value); } catch (e) { cfgMap[r.key] = null; } });
  var slim = slots.map(function (x) { return { staff_id: String(x.staff_id), day: Number(x.day), period: Number(x.period), subject_code: x.subject_code || '', class_room: x.class_room || '' }; });
  return { date: dateStr, dow: plan.dow, term: term, terms: terms, staff: staff, items: plan.items, periodTimes: res[3], isSuper: who.role === 'super_admin',
    savedPlan: (allSubs.filter(function (r) { return r.date === dateStr && r.plan; })[0] || {}).plan || '', slots: slim, hist: hist2, cfg: subCfgNorm_(cfgMap.sub_cfg), sign: cfgMap.sub_sign || {},
    noTimetable: plan.noTimetable.map(function (id) { return { staff_id: id, name: nameOf[id] || id }; }),
    leaves: leaves.filter(function (l) { return l.date_from <= dateStr && dateStr <= l.date_to; }).map(function (l) { l.name = nameOf[l.staff_id] || l.staff_id; return l; }) };
};
API.api_adminSubAddLeave = async function (t, staffId, dateFrom, dateTo, leaveType, periodFrom, periodTo, reason) {
  var who = await me();
  dateFrom = subValidDate_(dateFrom);
  dateTo = dateTo ? subValidDate_(dateTo) : dateFrom;
  if (dateTo < dateFrom) throw new Error('วันที่สิ้นสุดต้องไม่ก่อนวันที่เริ่มต้น');
  var staff = (await subStaffList()).filter(function (s) { return s.id === String(staffId); })[0];
  if (!staff) throw new Error('ไม่พบบุคลากร');
  var pf = Math.max(1, Math.min(10, Number(periodFrom) || 1)), pt = Math.max(1, Math.min(10, Number(periodTo) || 10));
  if (pt < pf) throw new Error('คาบสิ้นสุดต้องไม่ก่อนคาบเริ่มต้น');
  ck(await sb.from('sci_leaves').insert({ staff_id: String(staffId), date_from: dateFrom, date_to: dateTo, leave_type: String(leaveType || 'ลา'),
    period_from: String(pf), period_to: String(pt), reason: String(reason || ''), created_by: who.username, created_at: nowStr() }));
  return { success: true };
};
API.api_adminSubDeleteLeave = async function (t, id) { await me(); ck(await sb.rpc('sci_sub_delete_leave', { p_id: String(id) })); return { success: true }; };
API.api_adminSubAssign = async function (t, leaveId, dateStr, term, period, subId, note) {
  await me();
  ck(await sb.rpc('sci_sub_assign', { p_leave: String(leaveId), p_date: subValidDate_(dateStr), p_term: String(term), p_period: Number(period), p_sub: String(subId || ''), p_note: String(note || '') }));
  return { success: true };
};
API.api_adminSubSavePlan = async function (t, dateStr, term, planId, itemsJson) {
  await me();
  var items = typeof itemsJson === 'string' ? JSON.parse(itemsJson) : itemsJson;
  if (!Array.isArray(items)) throw new Error('ข้อมูลแผนไม่ถูกต้อง');
  var clean_ = items.filter(function (x) { return x && x.sub; }).map(function (x) { return { leave: String(x.leave), period: Number(x.period), sub: String(x.sub) }; });
  var r = ck(await sb.rpc('sci_sub_save_plan', { p_date: subValidDate_(dateStr), p_term: String(term), p_plan: String(planId || ''), p_items: clean_ }));
  return r;
};
API.api_adminSubSaveSettings = async function (t, cfgJson, signJson) {
  await needSuper();
  var cfg = subCfgNorm_(typeof cfgJson === 'string' ? JSON.parse(cfgJson) : cfgJson);
  var sign = typeof signJson === 'string' ? JSON.parse(signJson) : (signJson || {});
  var s2 = {}; ['maker', 'makerPos', 'deputy', 'deputyPos', 'director', 'directorPos'].forEach(function (k) { s2[k] = String(sign[k] || '').slice(0, 120); });
  ck(await sb.from('sci_config').upsert([{ key: 'sub_cfg', value: JSON.stringify(cfg) }, { key: 'sub_sign', value: JSON.stringify(s2) }], { onConflict: 'key' }));
  return { success: true, cfg: cfg, sign: s2 };
};
API.api_adminSubClear = async function (t, id) { await me(); ck(await sb.from('sci_substitutions').delete().eq('id', String(id))); return { success: true }; };
API.api_adminSubHistory = async function (t, fromDate, toDate) {
  await me();
  fromDate = subValidDate_(fromDate); toDate = subValidDate_(toDate);
  var res = await Promise.all([subStaffList(), fetchAll(function () { return sb.from('sci_substitutions').select('*').gte('date', fromDate).lte('date', toDate).order('seq'); })]);
  var nameOf = {}; res[0].forEach(function (s) { nameOf[s.id] = s.name; });
  var rows = res[1].map(function (r) {
    return { id: String(r.id), date: String(r.date), period: Number(r.period), label: r.label, place: r.place, status: r.status, note: r.note,
      absent: nameOf[String(r.absent_staff_id)] || '', substitute: nameOf[String(r.substitute_staff_id)] || '' };
  }).sort(function (a, b) { return (b.date.localeCompare(a.date)) || (a.period - b.period); });
  var counts = {};
  rows.forEach(function (r) { if (r.status === 'assigned' && r.substitute) counts[r.substitute] = (counts[r.substitute] || 0) + 1; });
  return { rows: rows, counts: Object.keys(counts).map(function (k) { return { name: k, count: counts[k] }; }).sort(function (a, b) { return b.count - a.count; }) };
};



// ================= สัปดาห์วิทยาศาสตร์: สมัคร / ตัดสิน / ประกาศผล (รายปี) =================
function swJson_(v, d) { try { var x = JSON.parse(v); return x == null ? d : x; } catch (e) { return d; } }
function swEventOut_(e, acts) {
  return { id: e.id, year: e.year, title: e.title, description: e.description, start_date: e.start_date, end_date: e.end_date,
    reg_open: e.reg_open, reg_close: e.reg_close, status: e.status,
    activities: acts.filter(function (a) { return a.event_id === e.id; }).sort(byOrder).map(function (a) {
      return { id: a.id, event_id: a.event_id, name: a.name, category: a.category, level: a.level, description: a.description, venue: a.venue,
        activity_date: a.activity_date, team_min: Number(a.team_min) || 1, team_max: Number(a.team_max) || 1, max_teams: a.max_teams === '' ? 0 : Number(a.max_teams) || 0,
        reg_open: a.reg_open, criteria: swJson_(a.criteria, []), award_rule: swJson_(a.award_rule, {}), results_public: a.results_public, order_no: a.order_no };
    }) };
}
// รายการปีที่เผยแพร่ (หน้าสาธารณะ) — ผู้ดูแลที่ล็อกอินอยู่จะเห็นฉบับร่างด้วย
API.api_swGetEvents = async function () {
  needSb();
  var ev = ck(await sb.from('sci_sw_events').select('*').order('year', { ascending: false }));
  var ac = ck(await sb.from('sci_sw_activities').select('*').order('seq'));
  return ev.map(function (e) { return swEventOut_(e, ac); });
};
API.api_swGetResults = async function (eventId) {
  needSb();
  var rows = ck(await sb.from('sci_sw_results').select('*').eq('event_id', String(eventId)).order('seq'));
  return rows.map(function (r) { return { activity_id: r.activity_id, rank: r.rank, team_name: r.team_name, members_text: r.members_text, school: r.school, score: r.score, award: r.award }; });
};
API.api_swRegister = async function (activityId, team, members, school, advisor, phone, email, note) {
  needSb();
  return ck(await sb.rpc('sci_sw_register', { p_activity: String(activityId), p_team: String(team || ''), p_members: members || [], p_school: String(school || ''),
    p_advisor: String(advisor || ''), p_phone: String(phone || ''), p_email: String(email || ''), p_note: String(note || '') }));
};
API.api_swLookup = async function (code, phone) {
  needSb();
  return ck(await sb.rpc('sci_sw_lookup', { p_code: String(code || ''), p_phone: String(phone || '') }));
};

// --- ผู้ดูแล ---
function swNum_(v) { return v === '' || v == null ? '' : String(Math.max(0, Math.floor(Number(v) || 0))); }
API.api_swAdminSaveEvent = async function (t, o) {
  await me();
  var row = { year: str(o.year).trim(), title: str(o.title).trim(), description: str(o.description), start_date: str(o.start_date), end_date: str(o.end_date),
    reg_open: str(o.reg_open), reg_close: str(o.reg_close), status: o.status === 'published' ? 'published' : 'draft' };
  if (!/^\d{4}$/.test(row.year)) throw new Error('ปี พ.ศ. ต้องเป็นตัวเลข 4 หลัก เช่น 2569');
  if (!row.title) throw new Error('กรุณาตั้งชื่องาน');
  if (row.reg_open && row.reg_close && row.reg_open > row.reg_close) throw new Error('วันปิดรับสมัครต้องไม่ก่อนวันเปิดรับสมัคร');
  if (o.id) return ck(await sb.from('sci_sw_events').update(row).eq('id', String(o.id)).select('*'))[0];
  return ck(await sb.from('sci_sw_events').insert(row).select('*'))[0];
};
API.api_swAdminDeleteEvent = async function (t, id) { await me(); ck(await sb.from('sci_sw_events').delete().eq('id', String(id))); return { success: true }; };
API.api_swAdminSaveActivity = async function (t, o) {
  await me();
  var crit = (Array.isArray(o.criteria) ? o.criteria : []).map(function (c) { return { name: str(c.name).trim().slice(0, 80), max: Math.max(1, Math.min(1000, Number(c.max) || 0)) }; }).filter(function (c) { return c.name && c.max; });
  var tmin = Math.max(1, Math.floor(Number(o.team_min) || 1)), tmax = Math.max(tmin, Math.floor(Number(o.team_max) || tmin));
  var ar = o.award_rule || {};
  var rule = ar.mode === 'rank' ? { mode: 'rank', honor: Math.max(0, Math.floor(Number(ar.honor) || 0)) }
    : { mode: 'percent', gold: Number(ar.gold) || 80, silver: Number(ar.silver) || 70, bronze: Number(ar.bronze) || 60 };
  var row = { event_id: str(o.event_id), name: str(o.name).trim(), category: str(o.category), level: str(o.level), description: str(o.description), venue: str(o.venue),
    activity_date: str(o.activity_date), team_min: String(tmin), team_max: String(tmax), max_teams: swNum_(o.max_teams), reg_open: o.reg_open === 'no' ? 'no' : 'yes',
    criteria: JSON.stringify(crit), award_rule: JSON.stringify(rule), order_no: String(Number(o.order_no) || 0) };
  if (!row.event_id) throw new Error('ไม่พบปีที่จะเพิ่มรายการ');
  if (!row.name) throw new Error('กรุณากรอกชื่อรายการ');
  if (o.id) return ck(await sb.from('sci_sw_activities').update(row).eq('id', String(o.id)).select('*'))[0];
  return ck(await sb.from('sci_sw_activities').insert(row).select('*'))[0];
};
API.api_swAdminDeleteActivity = async function (t, id) { await me(); ck(await sb.from('sci_sw_activities').delete().eq('id', String(id))); return { success: true }; };
// คัดลอกรายการแข่งขันทั้งหมดจากปีที่แล้วไปปีใหม่ (ไม่คัดลอกใบสมัคร/คะแนน/ผล)
API.api_swAdminCopyEvent = async function (t, fromId, year, title) {
  await me();
  var src = ck(await sb.from('sci_sw_events').select('*').eq('id', String(fromId)))[0];
  if (!src) throw new Error('ไม่พบปีต้นทาง');
  if (!/^\d{4}$/.test(String(year))) throw new Error('ปี พ.ศ. ต้องเป็นตัวเลข 4 หลัก');
  var ne = ck(await sb.from('sci_sw_events').insert({ year: String(year), title: str(title) || ('สัปดาห์วิทยาศาสตร์ ' + year), description: src.description, status: 'draft' }).select('*'))[0];
  var acts = ck(await sb.from('sci_sw_activities').select('*').eq('event_id', src.id).order('seq'));
  if (acts.length) ck(await sb.from('sci_sw_activities').insert(acts.map(function (a) {
    return { event_id: ne.id, name: a.name, category: a.category, level: a.level, description: a.description, venue: a.venue, activity_date: '', team_min: a.team_min, team_max: a.team_max,
      max_teams: a.max_teams, reg_open: 'yes', criteria: a.criteria, award_rule: a.award_rule, results_public: 'no', order_no: a.order_no };
  })));
  return { success: true, id: ne.id, copied: acts.length };
};
API.api_swAdminRegs = async function (t, eventId) {
  await me();
  var rows = ck(await sb.from('sci_sw_registrations').select('*').eq('event_id', String(eventId)).order('seq'));
  return rows.map(function (r) { r.members = swJson_(r.members, []); delete r.seq; return r; });
};
API.api_swAdminSetRegStatus = async function (t, id, status, note) {
  await me();
  if (['pending', 'approved', 'rejected', 'withdrawn'].indexOf(status) < 0) throw new Error('สถานะไม่ถูกต้อง');
  var upd = { status: status }; if (note != null) upd.admin_note = str(note).slice(0, 500);
  ck(await sb.from('sci_sw_registrations').update(upd).eq('id', String(id)));
  return { success: true };
};
API.api_swAdminDeleteReg = async function (t, id) { await me(); ck(await sb.from('sci_sw_registrations').delete().eq('id', String(id))); return { success: true }; };
API.api_swAdminUpdateReg = async function (t, o) {
  await me();
  var members = (Array.isArray(o.members) ? o.members : []).map(function (m) { return { name: str(m.name).trim(), class: str(m.class).trim() }; }).filter(function (m) { return m.name; });
  ck(await sb.from('sci_sw_registrations').update({ team_name: str(o.team_name), members: JSON.stringify(members), school: str(o.school), advisor: str(o.advisor), phone: str(o.phone), email: str(o.email) }).eq('id', String(o.id)));
  return { success: true };
};
// ใบสมัครที่อนุมัติ + คะแนนของทุกกรรมการ ในรายการหนึ่ง
API.api_swAdminScoreSheet = async function (t, activityId) {
  var who = await me();
  var regs = ck(await sb.from('sci_sw_registrations').select('*').eq('activity_id', String(activityId)).eq('status', 'approved').order('seq'));
  var ids = regs.map(function (r) { return r.id; });
  var scores = ids.length ? ck(await sb.from('sci_sw_scores').select('*').in('registration_id', ids)) : [];
  return { judge: who.username, regs: regs.map(function (r) { r.members = swJson_(r.members, []); delete r.seq; return r; }),
    scores: scores.map(function (x) { return { registration_id: x.registration_id, judge: x.judge, scores: swJson_(x.scores, []), total: Number(x.total) || 0, comment: x.comment }; }) };
};
API.api_swAdminSaveScore = async function (t, regId, scoresArr, comment) {
  var who = await me();
  var reg = ck(await sb.from('sci_sw_registrations').select('activity_id').eq('id', String(regId)))[0];
  if (!reg) throw new Error('ไม่พบใบสมัคร');
  var act = ck(await sb.from('sci_sw_activities').select('criteria').eq('id', reg.activity_id))[0];
  var crit = swJson_(act && act.criteria, []);
  if (!crit.length) throw new Error('ยังไม่ได้ตั้งเกณฑ์การให้คะแนนของรายการนี้');
  var vals = crit.map(function (c, i) {
    var v = Number((scoresArr || [])[i]); if (!isFinite(v)) v = 0;
    if (v < 0 || v > c.max) throw new Error('คะแนน "' + c.name + '" ต้องอยู่ระหว่าง 0 - ' + c.max);
    return Math.round(v * 100) / 100;
  });
  var total = vals.reduce(function (a, b) { return a + b; }, 0);
  ck(await sb.from('sci_sw_scores').upsert({ registration_id: String(regId), judge: who.username, scores: JSON.stringify(vals), total: total, comment: str(comment).slice(0, 500),
    updated_at: nowStr() }, { onConflict: 'registration_id,judge' }));
  return { success: true, total: total };
};
API.api_swAdminSaveResults = async function (t, activityId, rows, isPublic) {
  await me();
  return ck(await sb.rpc('sci_sw_save_results', { p_activity: String(activityId), p_rows: rows || [], p_public: !!isPublic }));
};
API.api_swAdminResults = async function (t, activityId) {
  await me();
  return ck(await sb.from('sci_sw_results').select('*').eq('activity_id', String(activityId)).order('rank'));
};

// คำนวณอันดับ/รางวัล (ฟังก์ชันล้วน ใช้ได้ทั้งหน้าแอดมินและทดสอบ)
// regs: ใบสมัครที่อนุมัติ | scores: [{registration_id, judge, total}] | act: รายการแข่งขัน (criteria, award_rule)
function swComputeResults(act, regs, scores) {
  var maxTotal = (act.criteria || []).reduce(function (a, c) { return a + (Number(c.max) || 0); }, 0);
  var rule = act.award_rule || { mode: 'percent', gold: 80, silver: 70, bronze: 60 };
  var rows = regs.map(function (r) {
    var mine = scores.filter(function (x) { return x.registration_id === r.id; });
    var avg = mine.length ? mine.reduce(function (a, x) { return a + (Number(x.total) || 0); }, 0) / mine.length : null;
    return { reg: r, judges: mine.length, avg: avg, pct: avg == null || !maxTotal ? null : avg / maxTotal * 100 };
  });
  var scored = rows.filter(function (x) { return x.avg != null; }).sort(function (a, b) { return b.avg - a.avg; });
  var rank = 0, prev = null;
  scored.forEach(function (x, i) { if (prev === null || Math.abs(x.avg - prev) > 1e-9) rank = i + 1; x.rank = rank; prev = x.avg; });
  scored.forEach(function (x) {
    if (rule.mode === 'rank') x.award = x.rank === 1 ? 'ชนะเลิศ' : x.rank === 2 ? 'รองชนะเลิศอันดับ 1' : x.rank === 3 ? 'รองชนะเลิศอันดับ 2' : (x.rank <= 3 + (rule.honor || 0) ? 'ชมเชย' : 'เข้าร่วม');
    else x.award = x.pct >= rule.gold ? 'เหรียญทอง' : x.pct >= rule.silver ? 'เหรียญเงิน' : x.pct >= rule.bronze ? 'เหรียญทองแดง' : 'เข้าร่วม';
  });
  rows.filter(function (x) { return x.avg == null; }).forEach(function (x) { x.rank = 0; x.award = ''; });
  return scored.concat(rows.filter(function (x) { return x.avg == null; }));
}
if (typeof window !== 'undefined') window.swComputeResults = swComputeResults;
if (typeof module !== 'undefined') module.exports.swComputeResults = swComputeResults;

// ================= จัดสอนแทน: เครื่องมือเสนอแผน (แบบ EasyTeach — 3 แผน ให้คะแนนตามเกณฑ์) =================
var SUB_CRIT = {
  similar: ['วิชาใกล้เคียง', 'สอนวิชาเดียวกัน วิชาในกลุ่มเดียวกัน หรือสอนชั้นนี้อยู่แล้ว'],
  major:   ['วุฒิตรงสาขา', 'สาขาวิชาของครูตรงกับสาขาของวิชาที่ต้องสอนแทน (ฟิสิกส์ เคมี ชีววิทยา คอมพิวเตอร์ วิทยาศาสตร์ทั่วไป)'],
  fewDay:  ['วันนั้นสอนน้อย', 'วันนั้นมีคาบสอนรวมคาบสอนแทนน้อย'],
  fewSub:  ['สอนแทนมาแล้วน้อย', 'จำนวนครั้งที่เคยสอนแทนสะสมน้อย เพื่อความเป็นธรรม'],
  near:    ['อยู่ใกล้คาบสอนเดิม', 'ครูมีคาบสอนติดกับคาบที่ต้องแทน (ไม่ต้องรอนาน)']
};
function subCfgNorm_(c) {
  c = c || {};
  var d = { order: ['similar', 'major', 'fewDay', 'fewSub', 'near'], on: { similar: true, major: true, fewDay: true, fewSub: true, near: true },
            w: { similar: 8, major: 6, fewDay: 4, fewSub: 2, near: 1 }, maxDay: 7, maxSubDay: 2, plans: 3, exclude: [] };
  var o = {};
  Object.keys(d).forEach(function (k) { o[k] = d[k]; });
  Object.keys(c).forEach(function (k) { if (k !== 'on' && k !== 'w') o[k] = c[k]; });
  o.on = {}; o.w = {};
  Object.keys(d.on).forEach(function (k) { o.on[k] = c.on && k in c.on ? !!c.on[k] : d.on[k]; o.w[k] = c.w && k in c.w ? Number(c.w[k]) || 0 : d.w[k]; });
  var ord = (c.order || []).filter(function (k, i, a) { return d.on.hasOwnProperty(k) && a.indexOf(k) === i; });
  d.order.forEach(function (k) { if (ord.indexOf(k) < 0) ord.push(k); });   // เกณฑ์ใหม่ที่ยังไม่มีในค่าที่บันทึกไว้ ต่อท้ายลำดับ
  o.order = ord;
  o.maxDay = Math.max(1, Math.min(14, Number(o.maxDay) || 7));
  o.maxSubDay = Math.max(1, Math.min(14, Number(o.maxSubDay) || 2));
  o.plans = Math.max(1, Math.min(3, Number(o.plans) || 3));
  o.exclude = (o.exclude || []).map(String);
  return o;
}

// สาขาของวิชา: เดาจากชื่อวิชา/รหัสวิชา → ฟิสิกส์ | เคมี | ชีววิทยา | คอมพิวเตอร์ | วิทยาศาสตร์ทั่วไป
var SUB_FIELDS = ['วิทยาศาสตร์ทั่วไป', 'ฟิสิกส์', 'เคมี', 'ชีววิทยา', 'คอมพิวเตอร์'];
function subFieldOf_(name, code) {
  var t = String(name || '') + ' ' + String(code || '');
  if (/ฟิสิกส์|physics/i.test(t)) return 'ฟิสิกส์';
  if (/เคมี|chem/i.test(t)) return 'เคมี';
  if (/ชีววิทยา|ชีวะ|bio/i.test(t)) return 'ชีววิทยา';
  if (/คอมพิวเตอร์|วิทยาการคำนวณ|เทคโนโลยี|การออกแบบ|programming|computer|ict/i.test(t)) return 'คอมพิวเตอร์';
  return 'วิทยาศาสตร์ทั่วไป';
}
// 1 = ตรงสาขา, 0.7 = วุฒิเฉพาะสาขาสอนวิชาวิทยาศาสตร์ทั่วไป, 0.5 = วุฒิวิทยาศาสตร์ทั่วไปสอนวิชาเฉพาะสาขา, 0 = ไม่ตรง
function subMajorScore_(edu, field) {
  if (!edu || !field) return 0;
  var have = edu ? [edu] : [];
  if (!have.length) return 0;
  if (have.indexOf(field) >= 0) return 1;
  if (field === 'วิทยาศาสตร์ทั่วไป') return have.some(function (f) { return f !== 'คอมพิวเตอร์'; }) ? 0.7 : 0;
  if (field !== 'คอมพิวเตอร์' && have.indexOf('วิทยาศาสตร์ทั่วไป') >= 0) return 0.5;
  return 0;
}
function subCodeOf_(v) { return String(v || '').split(/[,\s]+/).filter(Boolean)[0] || ''; }
function subClassKey_(v) { var m = String(v || '').match(/(\d+)\s*\/\s*(\d+)/); return m ? m[1] + '/' + m[2] : ''; }

// data: ผลจาก api_adminSubGetData  |  ovr: ข้อกำหนดเฉพาะราย (ไม่ใช้ในการคำนวณ)
function SubEngine(data) {
  var self = this;
  var cfg = subCfgNorm_(data.cfg);
  var dow = data.dow;
  var N = Math.max(1, (data.periodTimes || []).length || 8);
  var prof = {}, teach = {}, hasTable = {}, busy = {};
  (data.slots || []).forEach(function (x) {
    var id = String(x.staff_id); hasTable[id] = true;
    var p = prof[id] = prof[id] || { codes: {}, grps: {}, letters: {}, classes: {} };
    var c = subCodeOf_(x.subject_code);
    if (c) { p.codes[c] = 1; p.grps[c.slice(0, 3)] = 1; p.letters[c.charAt(0)] = 1; }
    var ck_ = subClassKey_(x.class_room); if (ck_) p.classes[ck_] = 1;
    if (Number(x.day) === dow) { busy[id + '|' + x.period] = true; teach[id] = (teach[id] || 0) + 1; }
  });
  var leaveOn = function (id, period) {
    return (data.leaves || []).some(function (l) { return String(l.staff_id) === id && period >= (Number(l.period_from) || 1) && period <= (Number(l.period_to) || 10); });
  };
  var hist = data.hist || {};
  var histMax = 1; Object.keys(hist).forEach(function (k) { histMax = Math.max(histMax, hist[k]); });
  self.cfg = cfg;
  self.key = function (it) { return it.leave_id + '~' + it.period; };
  // ครูร่วมสอน: ครูอื่นที่สอนวิชา+ชั้นเดียวกันในคาบเดียวกัน และไม่ได้ลา
  self.coTeachers = function (it) {
    var cr = subClassKey_(it.class_room), code = subCodeOf_(it.subject_code);
    if (!cr || !code) return [];
    var ids = {};
    (data.slots || []).forEach(function (x) {
      var id = String(x.staff_id);
      if (id !== String(it.staff_id) && Number(x.day) === dow && Number(x.period) === it.period && subClassKey_(x.class_room) === cr && subCodeOf_(x.subject_code) === code && !leaveOn(id, it.period)) ids[id] = 1;
    });
    return Object.keys(ids);
  };
  // ctx: { busy:{ 'id|period':1 }, dayCnt:{ id:n } } = ภาระสอนแทนที่จัดไปแล้วในวันนี้
  self.candidates = function (it, ctx) {
    var out = [], code = subCodeOf_(it.subject_code), grp = code.slice(0, 3), letter = code.charAt(0), cls = subClassKey_(it.class_room);
    var field = subFieldOf_(it.subject_name, it.subject_code);
    data.staff.forEach(function (st) {
      var id = String(st.id);
      if (id === String(it.staff_id) || cfg.exclude.indexOf(id) >= 0 || !hasTable[id]) return;
      if (busy[id + '|' + it.period] || ctx.busy[id + '|' + it.period] || leaveOn(id, it.period)) return;
      var tc = teach[id] || 0, sd = ctx.dayCnt[id] || 0;
      if (tc + sd + 1 > cfg.maxDay || sd + 1 > cfg.maxSubDay) return;
      var pr = prof[id] || { codes: {}, grps: {}, letters: {}, classes: {} };
      var v = {
        similar: code && pr.codes[code] ? 1 : code && pr.grps[grp] ? 0.7 : cls && pr.classes[cls] ? 0.5 : code && pr.letters[letter] ? 0.35 : 0,
        major: subMajorScore_(st.edu, field),
        fewDay: Math.max(0, 1 - (tc + sd) / N),
        fewSub: 1 - (hist[id] || 0) / histMax,
        near: (busy[id + '|' + (it.period - 1)] || busy[id + '|' + (it.period + 1)]) ? 1 : 0
      };
      var score = 0; cfg.order.forEach(function (k) { if (cfg.on[k]) score += (Number(cfg.w[k]) || 0) * v[k]; });
      var why = [];
      if (v.similar === 1) why.push('สอนวิชานี้'); else if (v.similar >= 0.7) why.push('วิชากลุ่มเดียวกัน'); else if (v.similar >= 0.5) why.push('สอนชั้นนี้');
      if (v.major === 1) why.push('วุฒิตรงสาขา' + field); else if (v.major > 0) why.push('วุฒิใกล้เคียง (' + field + ')');
      if (v.near) why.push('ติดคาบสอนเดิม');
      why.push('วันนั้นสอน ' + tc + (sd ? '+' + sd : '') + ' คาบ'); why.push('สอนแทนแล้ว ' + (hist[id] || 0) + ' ครั้ง');
      out.push({ staff_id: id, name: st.name, score: score, why: why });
    });
    return out.sort(function (a, b) { return (b.score - a.score) || String(a.name).localeCompare(String(b.name), 'th'); });
  };
  self.baseCtx = function (items) {   // ภาระสอนแทนที่ "ไม่อยู่ในรายการที่กำลังจัด" (เช่น ลาคนละช่วงแต่วันเดียวกัน)
    return { busy: {}, dayCnt: {} };
  };
  self.makePlans = function () {
    var items = data.items, sumW = 0;
    cfg.order.forEach(function (k) { if (cfg.on[k]) sumW += Number(cfg.w[k]) || 0; }); sumW = sumW || 1;
    var ST = [{ id: 'A', lab: 'แผน A · ตามเกณฑ์', desc: 'เลือกครูคะแนนสูงสุดตามลำดับเกณฑ์ที่ตั้งไว้' },
              { id: 'B', lab: 'แผน B · กระจายภาระ', desc: 'หลีกเลี่ยงให้ครูคนเดียวรับหลายคาบ' },
              { id: 'C', lab: 'แผน C · ทางเลือกสำรอง', desc: 'ใช้ครูลำดับถัดไป ไม่ซ้ำกับแผน A' }].slice(0, cfg.plans);
    var plans = [];
    ST.forEach(function (st) {
      var ctx = { busy: {}, dayCnt: {} }, used = {}, asg = {};
      var order = items.map(function (it) { return [it, self.coTeachers(it).length ? 99 : self.candidates(it, ctx).length]; })
        .sort(function (a, b) { return a[1] - b[1]; }).map(function (x) { return x[0]; });
      order.forEach(function (it) {
        var k = self.key(it);
        if (self.coTeachers(it).length) { asg[k] = { v: '__co', score: 0 }; return; }
        var cs = self.candidates(it, ctx);
        if (st.id === 'B') cs = cs.map(function (c) { c.adj = c.score - (used[c.staff_id] || 0) * sumW * 0.7; return c; }).sort(function (a, b) { return b.adj - a.adj; });
        if (st.id === 'C') { var a = plans[0] && plans[0].asg[k] && plans[0].asg[k].v; if (cs.length > 1 && cs[0].staff_id === a) cs = cs.slice(1).concat([cs[0]]); }
        var pick = cs[0];
        if (!pick) { asg[k] = { v: '__self', score: 0 }; return; }
        asg[k] = { v: pick.staff_id, score: pick.score };
        ctx.busy[pick.staff_id + '|' + it.period] = 1; ctx.dayCnt[pick.staff_id] = (ctx.dayCnt[pick.staff_id] || 0) + 1; used[pick.staff_id] = (used[pick.staff_id] || 0) + 1;
      });
      var vals = Object.keys(asg).map(function (k) { return asg[k]; });
      var real = vals.filter(function (x) { return x.v && x.v.charAt(0) !== '_'; });
      var people = {}; real.forEach(function (x) { people[x.v] = 1; });
      plans.push({ id: st.id, lab: st.lab, desc: st.desc, asg: asg, filled: real.length, self: vals.filter(function (x) { return x.v === '__self'; }).length,
        co: vals.filter(function (x) { return x.v === '__co'; }).length, people: Object.keys(people).length,
        score: real.length ? real.reduce(function (a, x) { return a + x.score; }, 0) / real.length / sumW * 100 : 0 });
    });
    return plans;
  };
}
if (typeof window !== 'undefined') window.SubEngine = SubEngine;
if (typeof module !== 'undefined') module.exports = Object.assign(module.exports || {}, { SubEngine: SubEngine, subCfgNorm_: subCfgNorm_, subFieldOf_: subFieldOf_, subMajorScore_: subMajorScore_ });

// ================= ตัวห่อ google.script.run =================
function makeRunner() {
  var ok = null, bad = null;
  var proxy = new Proxy({}, { get: function (_, name) {
    if (name === 'withSuccessHandler') return function (f) { ok = f; return proxy; };
    if (name === 'withFailureHandler') return function (f) { bad = f; return proxy; };
    if (name === 'withUserObject') return function () { return proxy; };
    return function () {
      var args = Array.prototype.slice.call(arguments);
      Promise.resolve().then(function () {
        if (!API[name]) throw new Error('ไม่พบฟังก์ชัน ' + String(name));
        return API[name].apply(null, args);
      }).then(function (r) { if (ok) ok(r); }, function (e) {
        var err = (e && e.message) ? e : new Error(String(e));
        if (bad) bad(err); else console.error(name, err);
      });
    };
  } });
  return proxy;
}
window.google = window.google || {};
window.google.script = window.google.script || {};
Object.defineProperty(window.google.script, 'run', { get: makeRunner });
window.CPS = { api: API, sb: sb, configured: CONFIGURED };
})();
