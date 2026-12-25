/**
 * Bridge.gs — ตัวกลางเล็ก ๆ ระหว่างเว็บบน GitHub Pages กับ Google Drive / Google Sheets
 *
 * ไฟล์นี้ทำงานได้เอง ไม่ต้องพึ่ง Code.gs จะวางในโปรเจกต์ใหม่หรือเดิมก็ได้
 * ถ้าจะย้ายข้อมูลเดิม ให้ใส่ OLD_SHEET_ID และ OLD_ROOT_FOLDER_ID ใน setupBridge
 *
 * หน้าที่:
 *   • อัปโหลดไฟล์/รูปขึ้น Drive, สร้างอัลบั้ม, สแกนโฟลเดอร์แกลเลอรี่, โฟลเดอร์ไฟล์แนบ
 *   • อ่านไฟล์ Google Sheet "แบบตรวจสอบตารางสอน" ให้ Super Admin นำเข้า
 *   • สร้าง/ลบบัญชีแอดมิน, เปลี่ยนรหัสผ่าน (ต้องใช้ service_role key จึงต้องอยู่ฝั่งนี้เท่านั้น)
 *   • สำรองข้อมูล Supabase ลง Google Sheet และย้ายข้อมูลเดิมเข้า Supabase (รันจาก Editor)
 *
 * ความปลอดภัย: ทุกคำสั่งของแอดมินต้องแนบ access token ของ Supabase — Bridge เรียก sci_whoami ด้วย token นั้นเพื่อยืนยันตัวตน
 * บทบาท และอุปกรณ์ที่ยังไม่ถูกเพิกถอน ความลับ (SERVICE_KEY) เก็บใน Script Properties เท่านั้น ไม่อยู่ในโค้ดหรือเว็บ
 */

var BR_ = {
  props: function () { return PropertiesService.getScriptProperties(); },
  get: function (k) { return PropertiesService.getScriptProperties().getProperty(k) || ''; }
};

// ------------------------------------------------------------------
// 0) ตั้งค่าครั้งแรก — แก้ 3 ค่าด้านล่างแล้วรัน setupBridge() หนึ่งครั้งจาก Editor
// ------------------------------------------------------------------
function setupBridge() {
  var SUPABASE_URL = 'https://YOUR-PROJECT-REF.supabase.co';
  var SUPABASE_ANON_KEY = 'YOUR-ANON-PUBLIC-KEY';
  var SUPABASE_SERVICE_KEY = 'YOUR-SERVICE-ROLE-KEY';   // Supabase > Project Settings > API > service_role (ความลับ! ห้ามส่งให้ใคร)
  var OLD_SHEET_ID = '';        // (ไม่บังคับ) รหัส Google Sheet ฐานข้อมูลเดิม = ค่า SHEET_ID ในโปรเจกต์เดิม — ใช้ตอนย้ายข้อมูล
  var CERT_SHEET_ID = '1Ftk0qfIjppi9afKajXXnRHzpxu-vvvjAjZm1Y-Ce-Cs';  // Google Sheet "ฐานข้อมูลเกียรติบัตร" (ระบบค้นหาเกียรติบัตร)
  var OLD_ROOT_FOLDER_ID = '';  // (ไม่บังคับ) รหัสโฟลเดอร์ Drive เดิม = ค่า ROOT_FOLDER_ID ในโปรเจกต์เดิม — ใส่ถ้าต้องการใช้โฟลเดอร์เดิมต่อ
  if (/YOUR-/.test(SUPABASE_URL + SUPABASE_ANON_KEY + SUPABASE_SERVICE_KEY)) throw new Error('กรุณาแก้ค่า 3 ค่าในฟังก์ชัน setupBridge ก่อนรัน');
  if (CERT_SHEET_ID) BR_.props().setProperty('CERT_SHEET_ID', CERT_SHEET_ID);
  if (OLD_SHEET_ID) BR_.props().setProperty('SHEET_ID', OLD_SHEET_ID);
  if (OLD_ROOT_FOLDER_ID) BR_.props().setProperty('ROOT_FOLDER_ID', OLD_ROOT_FOLDER_ID);
  BR_.props().setProperties({ SUPABASE_URL: SUPABASE_URL.replace(/\/+$/, ''), SUPABASE_ANON_KEY: SUPABASE_ANON_KEY, SUPABASE_SERVICE_KEY: SUPABASE_SERVICE_KEY,
    LOGIN_EMAIL_DOMAIN: 'cpss.ac.th' });
  Logger.log('บันทึกค่าเรียบร้อย — ขั้นต่อไป: ลบค่าความลับออกจากโค้ดฟังก์ชันนี้ (เปลี่ยนกลับเป็น YOUR-...) แล้ว Deploy เป็น Web app');
}


// ------------------------------------------------------------------
// 0.5) ตัวช่วย Drive / Sheets (ทำงานเอง ไม่พึ่ง Code.gs)
// ------------------------------------------------------------------
var BR_SUBFOLDERS_ = ['News', 'Staff', 'Curriculum', 'Gallery', 'StudentWorks', 'Documents', 'ExamBank', 'Timetables', 'Other'];

function brRoot_() {
  var id = BR_.get('ROOT_FOLDER_ID');
  if (id) return DriveApp.getFolderById(id);
  var root = DriveApp.createFolder('WebsiteFiles - กลุ่มสาระวิทยาศาสตร์ฯ ชุมแพศึกษา');
  BR_.props().setProperty('ROOT_FOLDER_ID', root.getId());
  return root;
}
function brSub_(name) {
  var root = brRoot_(), it = root.getFoldersByName(name);
  return it.hasNext() ? it.next() : root.createFolder(name);
}
function brSheet_(name) {
  var id = BR_.get('SHEET_ID');
  if (!id) throw new Error('ยังไม่ได้ตั้ง SHEET_ID (ใส่ OLD_SHEET_ID ใน setupBridge) — จำเป็นเฉพาะตอนย้ายข้อมูลเดิม');
  var sh = SpreadsheetApp.openById(id).getSheetByName(name);
  if (!sh) throw new Error('ไม่พบชีต ' + name + ' ในไฟล์ฐานข้อมูลเดิม');
  return sh;
}
function brRows_(sheet) {
  var data = sheet.getDataRange().getValues();
  if (data.length < 2) return [];
  var out = [];
  for (var r = 1; r < data.length; r++) {
    var o = {};
    for (var c = 0; c < data[0].length; c++) {
      var v = data[r][c];
      o[data[0][c]] = (v instanceof Date) ? Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd') : v;
    }
    out.push(o);
  }
  return out;
}
function brWorkAttachments_(folderId) {
  var list = [];
  if (!folderId) return list;
  var folder;
  try { folder = DriveApp.getFolderById(folderId); } catch (e) { return list; }
  var files = folder.getFiles();
  while (files.hasNext()) {
    var f = files.next(), mime = f.getMimeType(), img = mime && mime.indexOf('image/') === 0;
    list.push({ name: f.getName(), isImage: img,
      url: img ? 'https://drive.google.com/thumbnail?id=' + f.getId() + '&sz=w1600' : 'https://drive.google.com/uc?export=download&id=' + f.getId(),
      thumbUrl: img ? 'https://drive.google.com/thumbnail?id=' + f.getId() + '&sz=w400' : '' });
  }
  list.sort(function (a, b) { return a.name.localeCompare(b.name, 'th'); });
  return list;
}
// เปิดไฟล์ตารางสอน: Google Sheet เปิดตรง ๆ; ถ้าเป็น .xlsx ต้องเปิด Drive Advanced Service หรือบันทึกเป็น Google ชีตก่อน
function brOpenSpreadsheet_(id) {
  try { return { ss: SpreadsheetApp.openById(id), tempId: '' }; }
  catch (e) {
    if (typeof Drive === 'undefined') throw new Error('เปิดไฟล์ไม่ได้ — ตรวจสอบว่าบัญชีเจ้าของ Bridge มีสิทธิ์เข้าถึงไฟล์นี้ และถ้าเป็นไฟล์ .xlsx ให้เปิดใน Drive แล้วเลือก ไฟล์ > บันทึกเป็น Google ชีต แล้วใช้ลิงก์ใหม่');
    var f = Drive.Files.create({ name: 'tmp-schedule-import', mimeType: 'application/vnd.google-apps.spreadsheet' }, DriveApp.getFileById(id).getBlob());
    return { ss: SpreadsheetApp.openById(f.id), tempId: f.id };
  }
}

// ------------------------------------------------------------------
// 1) จุดรับคำขอ
// ------------------------------------------------------------------
function doPost(e) {
  var out;
  try {
    var req = JSON.parse((e && e.postData && e.postData.contents) || '{}');
    out = { ok: true, data: brDispatch_(req) };
  } catch (err) {
    out = { ok: false, error: String(err && err.message ? err.message : err) };
  }
  return ContentService.createTextOutput(JSON.stringify(out)).setMimeType(ContentService.MimeType.JSON);
}

function brDispatch_(req) {
  var a = String(req.action || '');
  if (a === 'listAttachments') return brListAttachments_(req);            // สาธารณะ (ตรวจสิทธิ์ผ่านข้อมูลที่เปิดสาธารณะอยู่แล้ว)
  if (a === 'certActivities') return brCertActivities_();                 // สาธารณะ: ระบบค้นหาเกียรติบัตร
  if (a === 'certSearch') return brCertSearch_(req);
  if (a === 'certCount') return brCertCount_(req);
  var who = brRequireAdmin_(req.token);
  var supers = ['readSchedule', 'uploadTimetable', 'trashFiles', 'createAdmin', 'deleteAdmin'];
  if (supers.indexOf(a) !== -1 && who.role !== 'super_admin') throw new Error('เฉพาะ Super Admin เท่านั้นที่ทำรายการนี้ได้');
  switch (a) {
    case 'upload': return brUpload_(req);
    case 'createAlbum': return brCreateAlbum_(req);
    case 'galleryRootUrl': return { url: brSub_('Gallery').getUrl() };
    case 'scanGallery': return brScanGallery_();
    case 'scanFolder': return brScanFolder_(req);
    case 'createAttachmentFolder': return brCreateAttachmentFolder_(req);
    case 'fixSharing': return brFixSharing_(req);
    case 'readSchedule': return brReadSchedule_(req);
    case 'uploadTimetable': return brUploadTimetable_(req);
    case 'trashFiles': return brTrashFiles_(req);
    case 'createAdmin': return brCreateAdmin_(req);
    case 'deleteAdmin': return brDeleteAdmin_(req, who);
    case 'changePassword': return brChangePassword_(req, who);
  }
  throw new Error('ไม่รู้จักคำสั่ง: ' + a);
}

// ------------------------------------------------------------------
// 2) เรียก Supabase
// ------------------------------------------------------------------
function brFetch_(path, method, body, key, extraHeaders) {
  var url = BR_.get('SUPABASE_URL');
  if (!url) throw new Error('ยังไม่ได้ตั้งค่า Bridge — รัน setupBridge() ก่อน');
  var headers = { apikey: key.apikey || key, Authorization: 'Bearer ' + (key.bearer || key.apikey || key), 'Content-Type': 'application/json' };
  Object.keys(extraHeaders || {}).forEach(function (h) { headers[h] = extraHeaders[h]; });
  var res = UrlFetchApp.fetch(url + path, { method: method, headers: headers, payload: body === undefined || body === null ? null : JSON.stringify(body), muteHttpExceptions: true });
  var text = res.getContentText(), json = null;
  try { json = text ? JSON.parse(text) : null; } catch (e) { json = null; }
  return { status: res.getResponseCode(), json: json, text: text };
}
function brAnon_() { return BR_.get('SUPABASE_ANON_KEY'); }
function brService_() { var k = BR_.get('SUPABASE_SERVICE_KEY'); if (!k) throw new Error('ยังไม่ได้ตั้งค่า SERVICE_KEY — รัน setupBridge()'); return k; }

// ยืนยันตัวตน: ต้องเป็นแอดมิน + อุปกรณ์/เซสชันนี้ยังไม่ถูกเพิกถอน (แคช 30 วินาที)
function brRequireAdmin_(token) {
  if (!token) throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  var ck = 'who_' + Utilities.base64EncodeWebSafe(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, token)).substring(0, 40);
  var cache = CacheService.getScriptCache(), hit = cache.get(ck);
  if (hit) return JSON.parse(hit);
  var r = brFetch_('/rest/v1/rpc/sci_whoami', 'post', {}, { apikey: brAnon_(), bearer: token });
  if (r.status !== 200 || !r.json || !r.json.device_ok) throw new Error('เซสชันหมดอายุ กรุณาเข้าสู่ระบบใหม่');
  cache.put(ck, JSON.stringify(r.json), 30);
  return r.json;
}

// ------------------------------------------------------------------
// 3) Drive
// ------------------------------------------------------------------
function brShare_(f) { f.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW); }

function brUpload_(req) {
  var folder = brSub_(BR_SUBFOLDERS_.indexOf(req.folderKey) !== -1 ? req.folderKey : 'Other');
  var b64 = String(req.base64 || ''); b64 = b64.indexOf(',') !== -1 ? b64.split(',')[1] : b64;
  if (b64.length > 40 * 1024 * 1024) throw new Error('ไฟล์ใหญ่เกินไป (สูงสุดประมาณ 30 MB)');
  var file = folder.createFile(Utilities.newBlob(Utilities.base64Decode(b64), req.mimeType, req.fileName));
  brShare_(file);
  var isImage = String(req.mimeType || '').indexOf('image/') === 0;
  return { success: true, fileId: file.getId(), fileName: req.fileName,
    url: isImage ? 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1000' : 'https://drive.google.com/uc?export=download&id=' + file.getId() };
}

function brCreateAlbum_(req) {
  var name = String(req.name || '').trim();
  if (!name) throw new Error('กรุณาระบุชื่ออัลบั้ม');
  var root = brSub_('Gallery');
  if (root.getFoldersByName(name).hasNext()) throw new Error('มีโฟลเดอร์ชื่อนี้อยู่แล้วใน Drive');
  var f = root.createFolder(name); brShare_(f);
  return { success: true, folderId: f.getId(), folderUrl: f.getUrl() };
}

// สร้างข้อมูลอัลบั้มจากโฟลเดอร์หนึ่งโฟลเดอร์ (ไฟล์ภาพเท่านั้น) — shareFiles=true จะเปิดสิทธิ์ดูให้ไฟล์ภาพทีละไฟล์
function brAlbumFromFolder_(folder, opt) {
  opt = opt || {};
  var tz = Session.getScriptTimeZone(), photos = [], files = folder.getFiles(), n = 0, LIMIT = 500;
  while (files.hasNext() && n < LIMIT) {
    var file = files.next(), mime = file.getMimeType();
    if (!mime || mime.indexOf('image/') !== 0) continue;
    n++;
    if (opt.shareFiles) {
      try {
        var acc = file.getSharingAccess();
        if (acc !== DriveApp.Access.ANYONE && acc !== DriveApp.Access.ANYONE_WITH_LINK) file.setSharing(DriveApp.Access.ANYONE_WITH_LINK, DriveApp.Permission.VIEW);
      } catch (e) {}
    }
    photos.push({ url: 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w1600',
      thumbUrl: 'https://drive.google.com/thumbnail?id=' + file.getId() + '&sz=w500', name: file.getName() });
  }
  if (!photos.length) return null;
  photos.sort(function (a, b) { return a.name.localeCompare(b.name, 'th'); });
  var folderName = folder.getName(), eventDate = Utilities.formatDate(folder.getDateCreated(), tz, 'yyyy-MM-dd'), display = folderName;
  var m = folderName.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (m) {
    var y = parseInt(m[1], 10); if (y > 2400) y -= 543;
    var d = new Date(y, parseInt(m[2], 10) - 1, parseInt(m[3], 10));
    if (!isNaN(d)) { eventDate = Utilities.formatDate(d, tz, 'yyyy-MM-dd'); display = folderName.replace(/^\d{4}-\d{2}-\d{2}\s*[-:]?\s*/, '') || folderName; }
  }
  return { folder_id: folder.getId(), album_name: display, event_date: eventDate, cover_url: photos[0].thumbUrl, photos: photos };
}

function brScanGallery_() {
  var out = [], folders = brSub_('Gallery').getFolders();
  while (folders.hasNext()) {
    var folder = folders.next();
    try { brShare_(folder); } catch (e) {}
    var a = brAlbumFromFolder_(folder, {});
    if (a) out.push(a);
  }
  return out;
}

// อ่านโฟลเดอร์ใดๆ ใน Drive ที่บัญชีนี้เข้าถึงได้ (ระบุด้วยลิงก์หรือรหัส) — ใช้เพิ่มอัลบั้มนอกโฟลเดอร์ Gallery
function brScanFolder_(req) {
  var raw = String(req.folder || '').trim(), m = raw.match(/[-\w]{25,}/);
  if (!m) throw new Error('ลิงก์หรือรหัสโฟลเดอร์ไม่ถูกต้อง');
  var folder;
  try { folder = DriveApp.getFolderById(m[0]); folder.getName(); }
  catch (e) { throw new Error('เปิดโฟลเดอร์ไม่ได้ — ตรวจสอบว่าบัญชีที่ติดตั้ง Bridge มีสิทธิ์เข้าถึงโฟลเดอร์นี้ (ขอแชร์ให้ดู/แก้ไข)'); }
  var a = brAlbumFromFolder_(folder, { shareFiles: true });
  if (!a) throw new Error('ไม่พบไฟล์ภาพในโฟลเดอร์นี้ (ไฟล์ต้องอยู่ชั้นแรกของโฟลเดอร์ ไม่นับโฟลเดอร์ย่อย)');
  return a;
}

var BR_ATTACH_SHEETS_ = { StudentWorks: 'sci_student_works', Staff: 'sci_staff' };

function brCreateAttachmentFolder_(req) {
  if (!BR_ATTACH_SHEETS_[req.sheet]) throw new Error('ไม่อนุญาตให้เข้าถึงตารางนี้');
  var f = brSub_(req.sheet).createFolder('work_' + String(req.workId).replace(/[^A-Za-z0-9_-]/g, ''));
  brShare_(f);
  return { success: true, folderId: f.getId(), folderUrl: f.getUrl() };
}

// สาธารณะ: อ่านรหัสโฟลเดอร์จากข้อมูลที่เปิดสาธารณะอยู่แล้ว (ด้วย anon key) — กันการสั่งอ่านโฟลเดอร์มั่ว ๆ
function brListAttachments_(req) {
  var table = BR_ATTACH_SHEETS_[req.sheet];
  if (!table) return [];
  var r = brFetch_('/rest/v1/' + table + '?select=attachment_folder_id&id=eq.' + encodeURIComponent(String(req.id)) + '&limit=1', 'get', null, brAnon_());
  var fid = r.status === 200 && r.json && r.json[0] ? r.json[0].attachment_folder_id : '';
  return fid ? brWorkAttachments_(fid) : [];
}

function brFixSharing_(req) {
  var okParents = {};
  ['StudentWorks', 'Staff'].forEach(function (n) { okParents[brSub_(n).getId()] = true; });
  var count = 0;
  (req.folderIds || []).forEach(function (id) {
    try {
      var f = DriveApp.getFolderById(id), ps = f.getParents(), ok = false;
      while (ps.hasNext()) if (okParents[ps.next().getId()]) ok = true;
      if (ok) { brShare_(f); count++; }
    } catch (e) {}
  });
  return { success: true, count: count };
}

function brUploadTimetable_(req) {
  var b64 = String(req.base64 || ''); b64 = b64.indexOf(',') !== -1 ? b64.split(',')[1] : b64;
  var file = brSub_('Timetables').createFile(Utilities.newBlob(Utilities.base64Decode(b64), 'image/jpeg', String(req.fileName || 'timetable.jpg')));
  brShare_(file);
  return { fileId: file.getId() };
}

// ย้ายไฟล์ภาพตารางสอนเก่าลงถังขยะ — จำกัดเฉพาะไฟล์ในโฟลเดอร์ Timetables เท่านั้น
function brTrashFiles_(req) {
  var tid = brSub_('Timetables').getId(), n = 0;
  (req.fileIds || []).forEach(function (id) {
    try {
      var f = DriveApp.getFileById(id), ps = f.getParents(), ok = false;
      while (ps.hasNext()) if (ps.next().getId() === tid) ok = true;
      if (ok) { f.setTrashed(true); n++; }
    } catch (e) {}
  });
  return { trashed: n };
}


// ------------------------------------------------------------------
// 3.5) ค้นหาเกียรติบัตร (อ่านจาก Google Sheet "ฐานข้อมูลเกียรติบัตร" ของระบบเดิมโดยตรง)
//   • ชีต Config: คอลัมน์ A = ชื่อกิจกรรม, B = ชื่อแผ่นงาน — อ่านได้เฉพาะแผ่นงานที่ระบุใน Config เท่านั้น (ชีต Admin ไม่มีทางถูกอ่าน)
//   • แต่ละแผ่นงาน: A ชื่อ-สกุล | B ประเภทการแข่งขัน | C รางวัล | D เลขที่เกียรติบัตร | E อีเมล (ไม่ส่งให้ผู้เข้าชม) | F ลิงก์ดาวน์โหลด | G จำนวนครั้ง
// ------------------------------------------------------------------
function brCertSs_() {
  var id = BR_.get('CERT_SHEET_ID');
  if (!id) throw new Error('ยังไม่ได้ตั้ง CERT_SHEET_ID — รัน setupBridge()');
  return SpreadsheetApp.openById(id);
}

function brCertActivities_() {
  var cache = CacheService.getScriptCache(), hit = cache.get('cert_acts');
  if (hit) return JSON.parse(hit);
  var ss = brCertSs_(), cfg = ss.getSheetByName('Config');
  if (!cfg) throw new Error('ไม่พบชีต Config ในไฟล์ฐานข้อมูลเกียรติบัตร');
  var vals = cfg.getDataRange().getDisplayValues(), out = [], seen = {};
  for (var i = 1; i < vals.length; i++) {
    var name = String(vals[i][0] || '').trim(), sheet = String(vals[i][1] || '').trim();
    if (!name || !sheet || seen[sheet] || sheet.toLowerCase() === 'admin' || sheet === 'Config') continue;
    if (ss.getSheetByName(sheet)) { out.push({ name: name, sheet: sheet }); seen[sheet] = true; }
  }
  cache.put('cert_acts', JSON.stringify(out), 600);
  return out;
}

function brCertNorm_(s) {
  var th = '๐๑๒๓๔๕๖๗๘๙', t = String(s || '');
  t = t.replace(/[๐-๙]/g, function (c) { return String(th.indexOf(c)); });
  return t.replace(/[\s\u200b-\u200d\ufeff]+/g, '').toLowerCase();
}

function brCertSearch_(req) {
  var q = brCertNorm_(req.q);
  if (q.length < 3) throw new Error('พิมพ์อย่างน้อย 3 ตัวอักษร');
  var acts = brCertActivities_(), want = String(req.sheet || '');
  if (want) acts = acts.filter(function (a) { return a.sheet === want; });
  var ss = brCertSs_(), out = [], MAX = 40, total = 0;
  for (var k = 0; k < acts.length; k++) {
    var sh = ss.getSheetByName(acts[k].sheet);
    if (!sh || sh.getLastRow() < 2) continue;
    var vals = sh.getRange(2, 1, sh.getLastRow() - 1, 7).getDisplayValues();
    for (var r = 0; r < vals.length; r++) {
      var row = vals[r];
      if (!row[0] && !row[3]) continue;
      if (brCertNorm_(row[0]).indexOf(q) === -1 && brCertNorm_(row[3]).indexOf(q) === -1) continue;
      total++;
      if (out.length >= MAX) continue;
      var link = String(row[5] || '').trim();
      if (!/^https:\/\/(drive|docs)\.google\.com\//.test(link)) link = '';
      out.push({ activity: acts[k].name, sheet: acts[k].sheet, row: r + 2, name: row[0], type: row[1], award: row[2], number: row[3], link: link, count: Number(row[6]) || 0 });
    }
  }
  return { results: out, total: total };
}

// นับจำนวนครั้งที่ดาวน์โหลด (ถ้าเขียนชีตไม่ได้ก็ข้ามเงียบ ๆ ไม่ให้กระทบการดาวน์โหลด)
function brCertCount_(req) {
  var row = Number(req.row), acts = brCertActivities_().filter(function (a) { return a.sheet === String(req.sheet); });
  if (!acts.length || !(row >= 2)) return { counted: false };
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(5000);
    var sh = brCertSs_().getSheetByName(acts[0].sheet);
    if (row > sh.getLastRow()) return { counted: false };
    var cell = sh.getRange(row, 7), v = Number(cell.getValue()) || 0;
    cell.setValue(v + 1);
    return { counted: true, count: v + 1 };
  } catch (e) { return { counted: false }; }
  finally { try { lock.releaseLock(); } catch (e2) {} }
}

// ------------------------------------------------------------------
// 4) Google Sheet ตารางสอน
// ------------------------------------------------------------------
function brReadSchedule_(req) {
  var id = String(req.spreadsheetId || '');
  if (!/^[a-zA-Z0-9_-]{20,}$/.test(id)) throw new Error('รหัสไฟล์ไม่ถูกต้อง');
  var opened = brOpenSpreadsheet_(id);   // จาก Code.gs (รองรับ .xlsx เมื่อเปิด Drive Advanced Service)
  try {
    var main = opened.ss.getSheetByName(req.mainSheet), sum = opened.ss.getSheetByName(req.summarySheet);
    if (!main) throw new Error('ไม่พบชีตชื่อ "' + req.mainSheet + '" ในไฟล์นี้');
    if (!sum) throw new Error('ไม่พบชีตชื่อ "' + req.summarySheet + '" ในไฟล์นี้');
    return { main: main.getDataRange().getDisplayValues(), summary: sum.getDataRange().getDisplayValues() };
  } finally {
    if (opened.tempId) { try { DriveApp.getFileById(opened.tempId).setTrashed(true); } catch (e) {} }
  }
}

// ------------------------------------------------------------------
// 5) บัญชีแอดมิน (ใช้ service_role)
// ------------------------------------------------------------------
function brEmail_(username) { return String(username).toLowerCase() + '@' + (BR_.get('LOGIN_EMAIL_DOMAIN') || 'cpss.ac.th'); }

function brCreateAdmin_(req) {
  var u = String(req.username || '').trim().toLowerCase();
  if (!/^[a-z0-9._-]{3,30}$/.test(u)) throw new Error('ชื่อผู้ใช้งานใช้ได้เฉพาะ a-z 0-9 . _ - ความยาว 3–30 ตัวอักษร');
  if (String(req.password || '').length < 8) throw new Error('รหัสผ่านต้องมีอย่างน้อย 8 ตัวอักษร');
  var role = req.role === 'super_admin' ? 'super_admin' : 'admin', svc = brService_();
  var dup = brFetch_('/rest/v1/sci_admins?select=id&username=eq.' + encodeURIComponent(u), 'get', null, svc);
  if (dup.json && dup.json.length) throw new Error('มีชื่อผู้ใช้งานนี้อยู่แล้ว');
  var c = brFetch_('/auth/v1/admin/users', 'post', { email: brEmail_(u), password: String(req.password), email_confirm: true }, svc);
  if (c.status >= 300 || !c.json || !c.json.id) {
    if (/already|registered|exists/i.test(c.text)) throw new Error('มีชื่อผู้ใช้งานนี้อยู่แล้ว');
    throw new Error('สร้างบัญชีไม่สำเร็จ: ' + (c.json && (c.json.msg || c.json.message) || c.status));
  }
  var ins = brFetch_('/rest/v1/sci_admins', 'post', { user_id: c.json.id, username: u, full_name: String(req.fullName || ''), role: role }, svc, { Prefer: 'return=minimal' });
  if (ins.status >= 300) {
    brFetch_('/auth/v1/admin/users/' + c.json.id, 'delete', null, svc);
    throw new Error('บันทึกบัญชีไม่สำเร็จ: ' + ins.text);
  }
  return { success: true };
}

function brDeleteAdmin_(req, who) {
  var svc = brService_();
  var all = brFetch_('/rest/v1/sci_admins?select=id,user_id,username,role', 'get', null, svc).json || [];
  var victim = all.filter(function (a) { return String(a.id) === String(req.id); })[0];
  if (!victim) throw new Error('ไม่พบบัญชีนี้');
  if (all.length <= 1) throw new Error('ต้องมีบัญชีแอดมินอย่างน้อย 1 บัญชี');
  if (victim.username === who.username) throw new Error('ลบบัญชีของตัวเองไม่ได้');
  if (victim.role === 'super_admin' && all.filter(function (a) { return a.role === 'super_admin'; }).length <= 1) throw new Error('ต้องมี Super Admin อย่างน้อย 1 บัญชี');
  var d = brFetch_('/auth/v1/admin/users/' + victim.user_id, 'delete', null, svc);   // ลบแล้ว sci_admins / sci_devices ถูกลบตามอัตโนมัติ
  if (d.status >= 300) throw new Error('ลบบัญชีไม่สำเร็จ: ' + d.text);
  return { success: true };
}

function brChangePassword_(req, who) {
  var np = String(req.newPassword || '');
  if (np.length < 8) throw new Error('รหัสผ่านใหม่ต้องมีอย่างน้อย 8 ตัวอักษร');
  var chk = brFetch_('/auth/v1/token?grant_type=password', 'post', { email: brEmail_(who.username), password: String(req.oldPassword || '') }, brAnon_());
  if (chk.status !== 200 || !chk.json || !chk.json.user) throw new Error('รหัสผ่านเดิมไม่ถูกต้อง');
  var up = brFetch_('/auth/v1/admin/users/' + chk.json.user.id, 'put', { password: np }, brService_());
  if (up.status >= 300) throw new Error('เปลี่ยนรหัสผ่านไม่สำเร็จ: ' + ((up.json && (up.json.msg || up.json.message)) || up.status));
  return { success: true };
}

// ------------------------------------------------------------------
// 6) ย้ายข้อมูลเดิม (Google Sheet) -> Supabase  — รันจาก Editor ครั้งเดียว (รันซ้ำได้ ข้อมูลเดิมถูกเขียนทับด้วย id เดียวกัน)
// ------------------------------------------------------------------
var BR_MIGRATE_ = [
  ['Staff', 'sci_staff'], ['News', 'sci_news'], ['Curriculum', 'sci_curriculum'], ['Gallery', 'sci_gallery'], ['CalendarEvents', 'sci_calendar_events'],
  ['StudentWorks', 'sci_student_works'], ['Documents', 'sci_documents'], ['ExamBank', 'sci_exam_bank'], ['TeachingSchedule', 'sci_teaching_schedule'],
  ['TeacherTimetables', 'sci_teacher_timetables'], ['TeachingSlots', 'sci_teaching_slots'], ['TimetableAliases', 'sci_timetable_aliases'],
  ['Leaves', 'sci_leaves'], ['Substitutions', 'sci_substitutions'], ['ContactMessages', 'sci_contact_messages']
];


// คอลัมน์ที่ตารางใน Supabase มี — คอลัมน์อื่นในชีตเดิม (เช่น caption) จะถูกข้ามตอนย้ายข้อมูล
var BR_COLS_ = {
  sci_news: 'id,title,content,image_url,category,published_date,author,status,created_at',
  sci_staff: 'id,prefix,full_name,position,role_in_group,photo_url,email,phone,order_no,status,education,edu_field,attachment_folder_id',
  sci_curriculum: 'id,level,subject_name,code,description,teacher,file_url,order_no,status',
  sci_gallery: 'id,album_name,event_date,cover_url,photo_count,photos_json,external_link,folder_id,status,synced_at',
  sci_calendar_events: 'id,event_name,event_date,start_time,end_time,location,description,created_at',
  sci_student_works: 'id,title,student_name,class_room,description,award,image_url,file_url,work_date,status,advisor_teacher_id,advisor_teacher_ids,attachment_folder_id',
  sci_documents: 'id,title,category,description,file_url,file_name,upload_date',
  sci_exam_bank: 'id,title,tags,year,description,file_url,answer_key_url,status,upload_date',
  sci_teaching_schedule: 'id,staff_id,teacher_name,term,subject_code,subject_name,credit,kind,class_room,periods,note,synced_at',
  sci_teacher_timetables: 'id,staff_id,term,file_id,page,uploaded_at',
  sci_teaching_slots: 'id,staff_id,term,day,period,label,place,subject_code,class_room',
  sci_timetable_aliases: 'id,staff_id,alias_name,created_at',
  sci_leaves: 'id,staff_id,date_from,date_to,leave_type,period_from,period_to,reason,created_by,created_at',
  sci_substitutions: 'id,leave_id,date,term,day,period,absent_staff_id,substitute_staff_id,label,place,status,note,created_by,created_at',
  sci_contact_messages: 'id,name,email,phone,subject,message,submitted_at,status'
};

function brStr_(v) {
  if (v === null || v === undefined) return '';
  if (v instanceof Date) return Utilities.formatDate(v, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  return String(v);
}

function migrateAllToSupabase() {
  var svc = brService_(), report = [];
  BR_MIGRATE_.forEach(function (pair) {
    var rows = brRows_(brSheet_(pair[0])).filter(function (r) { return r.id; }).map(function (r) {
      var o = {}; BR_COLS_[pair[1]].split(',').forEach(function (k) { if (r[k] !== undefined) o[k] = brStr_(r[k]); }); return o;
    });
    for (var i = 0; i < rows.length; i += 200) {
      var res = brFetch_('/rest/v1/' + pair[1] + '?on_conflict=id', 'post', rows.slice(i, i + 200), svc, { Prefer: 'resolution=merge-duplicates,return=minimal' });
      if (res.status >= 300) throw new Error(pair[0] + ' → ' + pair[1] + ' ล้มเหลว: ' + res.text.substring(0, 300));
    }
    report.push(pair[0] + ': ' + rows.length + ' แถว');
  });
  var cfg = brRows_(brSheet_('Config')).filter(function (r) { return r.key; }).map(function (r) { return { key: brStr_(r.key), value: brStr_(r.value) }; });
  if (cfg.length) {
    var rc = brFetch_('/rest/v1/sci_config?on_conflict=key', 'post', cfg, svc, { Prefer: 'resolution=merge-duplicates,return=minimal' });
    if (rc.status >= 300) throw new Error('Config ล้มเหลว: ' + rc.text.substring(0, 300));
    report.push('Config: ' + cfg.length + ' ค่า');
  }
  var link = BR_.props().getProperty('SCHEDULE_SOURCE_LINK'), last = BR_.props().getProperty('SCHEDULE_LAST_SYNC');
  var st = [];
  if (link) st.push({ key: 'schedule_source_link', value: link });
  if (last) st.push({ key: 'schedule_last_sync', value: last });
  if (st.length) brFetch_('/rest/v1/sci_settings?on_conflict=key', 'post', st, svc, { Prefer: 'resolution=merge-duplicates,return=minimal' });
  Logger.log('ย้ายข้อมูลเสร็จ\n' + report.join('\n'));
  Logger.log('หมายเหตุ: บัญชีแอดมินเดิมย้ายรหัสผ่านไม่ได้ (เก็บแบบแฮชคนละระบบ) — ให้ Super Admin สร้างบัญชีใหม่ในเมนู "บัญชีผู้ใช้งาน"');
  Logger.log('บัญชีเดิมที่ต้องสร้างใหม่: ' + brRows_(brSheet_('Admins')).map(function (a) { return a.username + ' (' + a.role + ')'; }).join(', '));
}

// ------------------------------------------------------------------
// 7) สำรองข้อมูล Supabase -> Google Sheet (ทุกคืน หรือรันเอง)
// ------------------------------------------------------------------
var BR_BACKUP_TABLES_ = ['sci_config', 'sci_news', 'sci_staff', 'sci_curriculum', 'sci_gallery', 'sci_calendar_events', 'sci_student_works', 'sci_documents', 'sci_exam_bank',
  'sci_teaching_schedule', 'sci_teacher_timetables', 'sci_teaching_slots', 'sci_timetable_aliases', 'sci_leaves', 'sci_substitutions', 'sci_contact_messages', 'sci_admins'];

function backupToSheets() {
  var svc = brService_(), props = BR_.props(), id = props.getProperty('BACKUP_SHEET_ID'), ss;
  if (id) ss = SpreadsheetApp.openById(id);
  else { ss = SpreadsheetApp.create('สำรองข้อมูลเว็บไซต์ (Supabase) - กลุ่มสาระวิทยาศาสตร์ฯ ชุมแพศึกษา'); props.setProperty('BACKUP_SHEET_ID', ss.getId()); }
  BR_BACKUP_TABLES_.forEach(function (t) {
    var all = [], off = 0;
    for (;;) {
      var r = brFetch_('/rest/v1/' + t + '?select=*&order=' + (t === 'sci_config' ? 'key' : 'seq') + '&limit=1000&offset=' + off, 'get', null, svc);
      if (r.status !== 200) { if (t === 'sci_admins') { r = brFetch_('/rest/v1/' + t + '?select=id,username,full_name,role,created_at,last_login&limit=1000&offset=' + off, 'get', null, svc); } if (r.status !== 200) throw new Error('อ่าน ' + t + ' ไม่สำเร็จ: ' + r.text.substring(0, 200)); }
      all = all.concat(r.json || []);
      if (!r.json || r.json.length < 1000) break;
      off += 1000;
    }
    var sh = ss.getSheetByName(t) || ss.insertSheet(t);
    sh.clear();
    var cols = all.length ? Object.keys(all[0]).filter(function (c) { return c !== 'seq' && c !== 'user_id'; }) : (t === 'sci_config' ? ['key', 'value'] : ['id']);
    sh.getRange(1, 1, 1, cols.length).setValues([cols]);
    sh.getRange(2, 1, Math.max(all.length, 1), cols.length).setNumberFormat('@');
    if (all.length) sh.getRange(2, 1, all.length, cols.length).setValues(all.map(function (o) { return cols.map(function (c) { return o[c] == null ? '' : String(o[c]); }); }));
    sh.setFrozenRows(1);
  });
  var d = ss.getSheetByName('Sheet1'); if (d && ss.getSheets().length > 1) ss.deleteSheet(d);
  props.setProperty('BACKUP_LAST', Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM-dd HH:mm'));
  Logger.log('สำรองข้อมูลแล้ว: ' + ss.getUrl());
}

// แผนฟรีของ Supabase จะ "พักโปรเจกต์" ถ้าไม่มีการใช้งานราว 1 สัปดาห์ — ฟังก์ชันนี้แตะฐานข้อมูลวันละครั้งเพื่อกันไม่ให้ถูกพัก
function keepAlive() {
  var r = brFetch_('/rest/v1/sci_config?select=key&limit=1', 'get', null, brAnon_());
  if (r.status !== 200) throw new Error('keepAlive ผิดพลาด: HTTP ' + r.status);
}

function installNightlyBackup() {
  ScriptApp.getProjectTriggers().forEach(function (t) { var h = t.getHandlerFunction(); if (h === 'backupToSheets' || h === 'keepAlive') ScriptApp.deleteTrigger(t); });
  ScriptApp.newTrigger('backupToSheets').timeBased().everyDays(1).atHour(2).create();
  ScriptApp.newTrigger('keepAlive').timeBased().everyDays(1).atHour(6).create();
  Logger.log('ตั้งสำรองข้อมูลทุกคืน (ประมาณตี 2) และกันโปรเจกต์ Supabase ถูกพัก (ประมาณ 6 โมงเช้า) แล้ว');
}
