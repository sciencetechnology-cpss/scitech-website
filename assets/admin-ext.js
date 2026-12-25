/* ส่วนเสริมของหน้าแอดมิน: ธีมหน้าแรก / สัปดาห์วิทยาศาสตร์ / อัลบั้มจากลิงก์ Drive
   ใช้ฟังก์ชันส่วนกลางจาก admin.html: gsRun, esc, showToast, TOKEN, CURRENT_ROLE, closeModal */
function xBody(html) { document.getElementById('admin-body').innerHTML = html; }
function xModal(html) { document.getElementById('modal-box').innerHTML = html; document.getElementById('modal-overlay').classList.add('open'); }
function xV(id) { var e = document.getElementById(id); return e ? e.value : ''; }
function xCsv(name, rows) {
  var csv = '\ufeff' + rows.map(function (r) { return r.map(function (c) { c = String(c == null ? '' : c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; }).join(','); }).join('\r\n');
  var a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' })); a.download = name; document.body.appendChild(a); a.click(); a.remove();
}
function xOpts(map, sel) { return Object.keys(map).map(function (k) { var v = map[k]; v = typeof v === 'string' ? v : (v.emoji + ' ' + v.name); return '<option value="' + esc(k) + '"' + (k === sel ? ' selected' : '') + '>' + esc(v) + '</option>'; }).join(''); }

/* ================= ธีมหน้าแรก ================= */
var TH = { cfg: null };
var TH_PRESETS = [
  { name: 'สงกรานต์', theme: 'songkran', layout: 'center', from: '04-12', to: '04-16', banner: 'สุขสันต์วันสงกรานต์', emoji: '💦' },
  { name: 'วันแม่แห่งชาติ', theme: 'mother', layout: 'center', from: '08-09', to: '08-13', banner: 'สุขสันต์วันแม่แห่งชาติ', emoji: '💙' },
  { name: 'คริสต์มาส', theme: 'christmas', layout: 'center', from: '12-22', to: '12-26', banner: 'Merry Christmas', emoji: '❄️' },
  { name: 'ปีใหม่', theme: 'newyear', layout: 'center', from: '12-28', to: '01-03', banner: 'สวัสดีปีใหม่', emoji: '✨' },
  { name: 'ลอยกระทง (ตั้งวันเอง)', theme: 'loykrathong', layout: 'split', from: '', to: '', once: true, banner: 'สุขสันต์วันลอยกระทง', emoji: '🪷' },
  { name: 'ตรุษจีน (ตั้งวันเอง)', theme: 'cny', layout: 'center', from: '', to: '', once: true, banner: 'ซินเจิ้นหรูอี้ ซินนี้ฮวดไช้', emoji: '🧧' },
  { name: 'สัปดาห์วิทยาศาสตร์ (ตั้งวันเอง)', theme: 'sciweek', layout: 'split', from: '', to: '', once: true, banner: 'สัปดาห์วิทยาศาสตร์', emoji: '⚗️' },
  { name: 'โหมดกลางคืน 19:00–05:00', theme: 'night', layout: 'classic', from: '01-01', to: '12-31', time_from: '19:00', time_to: '05:00' }
];
function loadThemes() {
  if (CURRENT_ROLE !== 'super_admin') { xBody('<div class="empty-state" style="background:#fff;border-radius:10px;padding:24px;">เฉพาะ Super Admin เท่านั้น</div>'); return; }
  gsRun('api_getSiteConfig').then(function (cfg) { TH.cfg = SciTheme.parse(cfg.site_theme); thDraw(); }).catch(function (e) { showToast(e.message, true); });
}
function thYear() { return new Date().getFullYear(); }
function thDate(md, once) { if (!md) return ''; return once || md.length > 5 ? md : thYear() + '-' + md; }
function thCard(r, i) {
  var once = r.once || /^\d{4}-/.test(r.from || '');
  return '<div class="th-rule" data-i="' + i + '"><div class="th-rule-h"><b>#' + (i + 1) + '</b> <input class="form-control th-name" placeholder="ชื่อกฎ เช่น สงกรานต์" value="' + esc(r.name || '') + '">' +
    '<label class="th-on"><input type="checkbox" class="th-en"' + (r.enabled === false || r.enabled === 'false' ? '' : ' checked') + '> ใช้งาน</label>' +
    '<button class="btn btn-sm btn-outline" onclick="thMove(' + i + ',-1)">▲</button><button class="btn btn-sm btn-outline" onclick="thMove(' + i + ',1)">▼</button><button class="btn btn-sm btn-danger" onclick="thDel(' + i + ')">ลบ</button></div>' +
    '<div class="th-grid"><div><label>ธีม</label><select class="form-control th-theme">' + xOpts(SciTheme.THEMES, r.theme || 'default') + '</select></div>' +
    '<div><label>รูปแบบหน้าแรก</label><select class="form-control th-layout">' + xOpts(SciTheme.LAYOUTS, r.layout || 'classic') + '</select></div>' +
    '<div><label>ตั้งแต่วันที่</label><input type="date" class="form-control th-from" value="' + esc(thDate(r.from, once)) + '"></div>' +
    '<div><label>ถึงวันที่</label><input type="date" class="form-control th-to" value="' + esc(thDate(r.to || r.from, once)) + '"></div>' +
    '<div><label>เวลาเริ่ม (เว้นว่าง=ทั้งวัน)</label><input type="time" class="form-control th-tf" value="' + esc(r.time_from || '') + '"></div>' +
    '<div><label>เวลาสิ้นสุด</label><input type="time" class="form-control th-tt" value="' + esc(r.time_to || '') + '"></div>' +
    '<div><label>ข้อความป้าย</label><input class="form-control th-banner" value="' + esc(r.banner || '') + '"></div>' +
    '<div><label>อีโมจิตกแต่ง</label><input class="form-control th-emoji" maxlength="4" value="' + esc(r.emoji || '') + '"></div>' +
    '<div><label>หัวข้อแทนชื่อเว็บ (ถ้ามี)</label><input class="form-control th-title" value="' + esc(r.title || '') + '"></div>' +
    '<div><label>ข้อความรองแทน (ถ้ามี)</label><input class="form-control th-sub" value="' + esc(r.subtitle || '') + '"></div>' +
    '<div style="grid-column:1/-1"><label>ลิงก์รูปพื้นหลังหน้าแรก (ถ้ามี)</label><input class="form-control th-img" value="' + esc(r.hero_image || '') + '"></div>' +
    '<div style="grid-column:1/-1"><label class="th-on"><input type="checkbox" class="th-rep"' + (once ? '' : ' checked') + '> ทำซ้ำทุกปี (เทศกาลวันที่คงที่) — ถ้าไม่ติ๊ก จะใช้เฉพาะปีที่เลือก</label></div></div>' +
    '<div class="th-prev" style="background:linear-gradient(135deg,' + (SciTheme.THEMES[r.theme || 'default'].c[0]) + ',' + (SciTheme.THEMES[r.theme || 'default'].c[1]) + ')">' + esc((r.emoji || '') + ' ' + (r.banner || r.name || '')) + '</div></div>';
}
function thCollect() {
  var d = { theme: xV('th-d-theme'), layout: xV('th-d-layout') };
  var rules = [].slice.call(document.querySelectorAll('.th-rule')).map(function (el) {
    function q(c) { return el.querySelector(c); }
    var rep = q('.th-rep').checked, f = q('.th-from').value, t = q('.th-to').value || f;
    return { name: q('.th-name').value.trim(), enabled: q('.th-en').checked, theme: q('.th-theme').value, layout: q('.th-layout').value,
      from: f ? (rep ? f.slice(5) : f) : '', to: t ? (rep ? t.slice(5) : t) : '', time_from: q('.th-tf').value, time_to: q('.th-tt').value,
      banner: q('.th-banner').value.trim(), emoji: q('.th-emoji').value.trim(), title: q('.th-title').value.trim(), subtitle: q('.th-sub').value.trim(), hero_image: q('.th-img').value.trim() };
  });
  return { default: d, rules: rules };
}
function thDraw() {
  var c = TH.cfg, now = SciTheme.resolve(c, new Date()), nm = SciTheme.THEMES[now.theme].emoji + ' ' + SciTheme.THEMES[now.theme].name;
  xBody('<div class="toolbar-row"><h2 style="margin:0;color:var(--primary-dark);">🎨 ธีมหน้าแรก / เทศกาล / ตั้งเวลา</h2></div>' +
    '<div class="th-box"><p style="margin:0 0 8px;">ขณะนี้เว็บไซต์ใช้: <b>' + esc(nm) + '</b> · รูปแบบ <b>' + esc(SciTheme.LAYOUTS[now.layout]) + '</b>' + (now.rule ? ' (จากกฎ: ' + esc(now.rule.name || '-') + ')' : ' (ค่าเริ่มต้น)') + '</p>' +
    '<div class="th-grid"><div><label>ธีมเริ่มต้น (เมื่อไม่มีกฎใดตรงเงื่อนไข)</label><select class="form-control" id="th-d-theme">' + xOpts(SciTheme.THEMES, c.default.theme) + '</select></div>' +
    '<div><label>รูปแบบหน้าแรกเริ่มต้น</label><select class="form-control" id="th-d-layout">' + xOpts(SciTheme.LAYOUTS, c.default.layout) + '</select></div></div>' +
    '<p class="card-meta" style="margin:10px 0 0;">กฎที่อยู่ลำดับบนสุดและตรงเงื่อนไข (วันที่/เวลาไทย) จะถูกใช้ก่อน — ใช้ปุ่ม ▲▼ เรียงลำดับความสำคัญ ช่วงที่ข้ามปีได้ เช่น 28 ธ.ค. – 3 ม.ค.</p></div>' +
    '<div class="th-box"><b>เพิ่มจากเทศกาลสำเร็จรูป</b><div class="th-presets">' + TH_PRESETS.map(function (p, i) { return '<button class="btn btn-sm btn-outline" onclick="thAddPreset(' + i + ')">' + esc((SciTheme.THEMES[p.theme].emoji) + ' ' + p.name) + '</button>'; }).join('') +
    '<button class="btn btn-sm btn-outline" onclick="thAddPreset(-1)">＋ กฎว่าง</button></div></div>' +
    '<div id="th-rules">' + c.rules.map(thCard).join('') + (c.rules.length ? '' : '<div class="empty-state">ยังไม่มีกฎเทศกาล/ตั้งเวลา</div>') + '</div>' +
    '<div style="display:flex;gap:10px;flex-wrap:wrap;margin-top:14px;"><button class="btn btn-accent" onclick="thSave()">💾 บันทึก</button>' +
    '<span style="flex:1"></span><select class="form-control" id="th-pv-theme" style="width:auto;">' + xOpts(SciTheme.THEMES, 'default') + '</select><select class="form-control" id="th-pv-layout" style="width:auto;">' + xOpts(SciTheme.LAYOUTS, 'classic') + '</select>' +
    '<button class="btn btn-outline" onclick="window.open(\'index.html?theme=\'+xV(\'th-pv-theme\')+\'&layout=\'+xV(\'th-pv-layout\'),\'_blank\')">👁️ ดูตัวอย่างหน้าแรก</button></div>');
}
function thSnap() { TH.cfg = thCollect(); }
function thAddPreset(i) { thSnap(); var p = i < 0 ? { name: '', theme: 'default', layout: 'classic', from: '', to: '' } : JSON.parse(JSON.stringify(TH_PRESETS[i])); TH.cfg.rules.push(p); thDraw(); }
function thMove(i, d) { thSnap(); var r = TH.cfg.rules, j = i + d; if (j < 0 || j >= r.length) return; var t = r[i]; r[i] = r[j]; r[j] = t; thDraw(); }
function thDel(i) { thSnap(); TH.cfg.rules.splice(i, 1); thDraw(); }
function thSave() {
  var c = thCollect();
  for (var i = 0; i < c.rules.length; i++) { var r = c.rules[i]; if (r.enabled && !r.from && !r.time_from && !r.time_to) { showToast('กฎ #' + (i + 1) + ' ยังไม่ได้เลือกวันที่หรือเวลา', true); return; } }
  gsRun('api_adminUpdateConfig', TOKEN, { site_theme: JSON.stringify(c) }).then(function () { TH.cfg = c; showToast('บันทึกธีมแล้ว'); thDraw(); }).catch(function (e) { showToast(e.message, true); });
}

/* ================= สัปดาห์วิทยาศาสตร์ ================= */
var SWA = { events: [], eventId: '', tab: 'acts', actId: '', regs: null, filter: { act: '', st: '' } };
var SWA_TABS = [['acts', '📋 ปีและรายการแข่งขัน'], ['regs', '📝 ผู้สมัคร'], ['judge', '⚖️ ตัดสิน/ให้คะแนน'], ['res', '🏆 ประกาศผล']];
var SWA_ST = { pending: '⏳ รอตรวจ', approved: '✅ อนุมัติ', rejected: '❌ ไม่ผ่าน', withdrawn: '↩️ ถอน' };
function loadSciWeek(keep) {
  gsRun('api_swGetEvents').then(function (evs) {
    SWA.events = evs;
    if (!evs.some(function (e) { return e.id === SWA.eventId; })) SWA.eventId = evs.length ? evs[0].id : '';
    if (!keep) SWA.regs = null;
    swaDraw();
  }).catch(function (e) { showToast(e.message, true); });
}
function swaEv() { return SWA.events.filter(function (e) { return e.id === SWA.eventId; })[0]; }
function swaAct(id) { var ev = swaEv(); return ev && ev.activities.filter(function (a) { return a.id === id; })[0]; }
function swaDraw() {
  var ev = swaEv();
  var head = '<div class="toolbar-row"><h2 style="margin:0;color:var(--primary-dark);">🧪 สัปดาห์วิทยาศาสตร์</h2><div style="display:flex;gap:8px;flex-wrap:wrap;">' +
    (SWA.events.length ? '<select class="form-control" style="width:auto" onchange="SWA.eventId=this.value;SWA.regs=null;SWA.actId=\'\';swaDraw()">' + SWA.events.map(function (e) { return '<option value="' + e.id + '"' + (e.id === SWA.eventId ? ' selected' : '') + '>ปี ' + esc(e.year) + (e.status === 'published' ? '' : ' (ร่าง)') + ' — ' + esc(e.title) + '</option>'; }).join('') + '</select>' : '') +
    '<button class="btn btn-accent btn-sm" onclick="swaEventForm()">＋ เพิ่มปีใหม่</button>' +
    (ev ? '<button class="btn btn-outline btn-sm" onclick="swaEventForm(SWA.eventId)">✏️ แก้ไขปีนี้</button><button class="btn btn-outline btn-sm" onclick="swaCopy()">📑 คัดลอกไปปีใหม่</button>' : '') + '</div></div>';
  if (!ev) { xBody(head + '<div class="empty-state" style="background:#fff;border-radius:10px;padding:24px;">ยังไม่มีข้อมูล — กด "เพิ่มปีใหม่" เพื่อสร้างงานสัปดาห์วิทยาศาสตร์ของปีนั้น</div>'); return; }
  var tabs = '<div class="sub-tabs">' + SWA_TABS.map(function (t) { return '<button class="' + (SWA.tab === t[0] ? 'on' : '') + '" onclick="SWA.tab=\'' + t[0] + '\';swaDraw()">' + t[1] + '</button>'; }).join('') + '</div>';
  xBody(head + tabs + '<div id="swa-body"></div>');
  if (SWA.tab === 'acts') swaActs(); else if (SWA.tab === 'regs') swaRegs(); else if (SWA.tab === 'judge') swaJudge(); else swaRes();
}
function swaEventForm(id) {
  var e = id ? swaEv() : { year: String(new Date().getFullYear() + 543), title: '', description: '', start_date: '', end_date: '', reg_open: '', reg_close: '', status: 'draft' };
  xModal('<h3>' + (id ? 'แก้ไขข้อมูลปี' : 'เพิ่มปีใหม่') + '</h3>' +
    '<div class="form-group"><label>ปี พ.ศ.</label><input class="form-control" id="se-year" value="' + esc(e.year) + '" maxlength="4"></div>' +
    '<div class="form-group"><label>ชื่องาน</label><input class="form-control" id="se-title" value="' + esc(e.title || 'สัปดาห์วิทยาศาสตร์ ' + e.year) + '"></div>' +
    '<div class="form-group"><label>รายละเอียด</label><textarea class="form-control" id="se-desc" rows="3">' + esc(e.description) + '</textarea></div>' +
    '<div class="th-grid"><div><label>วันจัดงาน เริ่ม</label><input type="date" class="form-control" id="se-sd" value="' + esc(e.start_date) + '"></div><div><label>วันจัดงาน สิ้นสุด</label><input type="date" class="form-control" id="se-ed" value="' + esc(e.end_date) + '"></div>' +
    '<div><label>เปิดรับสมัคร</label><input type="date" class="form-control" id="se-ro" value="' + esc(e.reg_open) + '"></div><div><label>ปิดรับสมัคร (รวมวันนี้)</label><input type="date" class="form-control" id="se-rc" value="' + esc(e.reg_close) + '"></div></div>' +
    '<div class="form-group" style="margin-top:10px;"><label>สถานะ</label><select class="form-control" id="se-st"><option value="draft"' + (e.status === 'draft' ? ' selected' : '') + '>ฉบับร่าง (ไม่แสดงหน้าเว็บ)</option><option value="published"' + (e.status === 'published' ? ' selected' : '') + '>เผยแพร่ (เปิดให้สมัครตามช่วงวันที่)</option></select></div>' +
    '<div class="modal-actions">' + (id ? '<button class="btn btn-danger" onclick="swaDelEvent()">ลบปีนี้</button>' : '') + '<button class="btn btn-outline" onclick="closeModal()">ยกเลิก</button><button class="btn btn-accent" onclick="swaSaveEvent(\'' + (id || '') + '\')">บันทึก</button></div>');
}
function swaSaveEvent(id) {
  gsRun('api_swAdminSaveEvent', TOKEN, { id: id, year: xV('se-year'), title: xV('se-title'), description: xV('se-desc'), start_date: xV('se-sd'), end_date: xV('se-ed'), reg_open: xV('se-ro'), reg_close: xV('se-rc'), status: xV('se-st') })
    .then(function (r) { closeModal(); showToast('บันทึกแล้ว'); if (!id) SWA.eventId = r.id; loadSciWeek(); }).catch(function (e) { showToast(e.message, true); });
}
function swaDelEvent() {
  if (!confirm('ลบปีนี้พร้อมรายการแข่งขัน ใบสมัคร คะแนน และผลทั้งหมด? ย้อนกลับไม่ได้')) return;
  gsRun('api_swAdminDeleteEvent', TOKEN, SWA.eventId).then(function () { closeModal(); showToast('ลบแล้ว'); SWA.eventId = ''; loadSciWeek(); }).catch(function (e) { showToast(e.message, true); });
}
function swaCopy() {
  var y = prompt('คัดลอกรายการแข่งขันไปเป็นปี พ.ศ. ใด?', String((Number(swaEv().year) || 2569) + 1)); if (!y) return;
  gsRun('api_swAdminCopyEvent', TOKEN, SWA.eventId, y, '').then(function (r) { showToast('คัดลอก ' + r.copied + ' รายการ (เป็นฉบับร่าง)'); SWA.eventId = r.id; loadSciWeek(); }).catch(function (e) { showToast(e.message, true); });
}
function swaActs() {
  var ev = swaEv(), b = document.getElementById('swa-body');
  b.innerHTML = '<p class="card-meta">ปี ' + esc(ev.year) + ' · สถานะ ' + (ev.status === 'published' ? '🟢 เผยแพร่' : '⚪ ร่าง') + ' · รับสมัคร ' + esc(ev.reg_open || '-') + ' ถึง ' + esc(ev.reg_close || '-') + '</p>' +
    '<div style="margin-bottom:10px;"><button class="btn btn-accent btn-sm" onclick="swaActForm()">＋ เพิ่มรายการแข่งขัน/กิจกรรม</button></div>' +
    (ev.activities.length ? '<div class="table-wrap"><table class="admin-table"><thead><tr><th>ลำดับ</th><th>รายการ</th><th>หมวด</th><th>ระดับ</th><th>ทีม</th><th>โควตา</th><th>เกณฑ์ (เต็ม)</th><th>รับสมัคร</th><th></th></tr></thead><tbody>' +
      ev.activities.map(function (a) { var tot = a.criteria.reduce(function (s, c) { return s + c.max; }, 0);
        return '<tr><td>' + esc(a.order_no) + '</td><td><b>' + esc(a.name) + '</b></td><td>' + esc(a.category) + '</td><td>' + esc(a.level) + '</td><td>' + a.team_min + '–' + a.team_max + '</td><td>' + (a.max_teams || '∞') + '</td><td>' + (a.criteria.length ? a.criteria.length + ' ข้อ (' + tot + ')' : '<span style="color:#b45309">ยังไม่ตั้ง</span>') + '</td><td>' + (a.reg_open === 'yes' ? '🟢' : '🔴') + '</td>' +
          '<td><button class="btn btn-sm btn-outline" onclick="swaActForm(\'' + a.id + '\')">แก้ไข</button> <button class="btn btn-sm btn-danger" onclick="swaDelAct(\'' + a.id + '\')">ลบ</button></td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty-state" style="background:#fff;border-radius:10px;padding:20px;">ยังไม่มีรายการ</div>');
}
function swaActForm(id) {
  var a = id ? swaAct(id) : { name: '', category: '', level: '', description: '', venue: '', activity_date: '', team_min: 1, team_max: 1, max_teams: 0, reg_open: 'yes', criteria: [{ name: 'ความถูกต้อง', max: 40 }, { name: 'ความคิดสร้างสรรค์', max: 30 }, { name: 'การนำเสนอ', max: 30 }], award_rule: { mode: 'percent', gold: 80, silver: 70, bronze: 60 }, order_no: String((swaEv().activities.length + 1) * 10) };
  var ar = a.award_rule || {};
  xModal('<h3>' + (id ? 'แก้ไขรายการ' : 'เพิ่มรายการแข่งขัน') + '</h3><div class="th-grid">' +
    '<div style="grid-column:1/-1"><label>ชื่อรายการ *</label><input class="form-control" id="sa-name" value="' + esc(a.name) + '"></div>' +
    '<div><label>หมวด</label><input class="form-control" id="sa-cat" value="' + esc(a.category) + '" placeholder="เช่น แข่งขันทักษะ"></div><div><label>ระดับชั้น</label><input class="form-control" id="sa-lvl" value="' + esc(a.level) + '" placeholder="เช่น ม.ต้น"></div>' +
    '<div><label>วันที่แข่งขัน</label><input type="date" class="form-control" id="sa-date" value="' + esc(a.activity_date) + '"></div><div><label>สถานที่</label><input class="form-control" id="sa-venue" value="' + esc(a.venue) + '"></div>' +
    '<div><label>สมาชิกต่ำสุด/ทีม</label><input type="number" min="1" class="form-control" id="sa-tmin" value="' + a.team_min + '"></div><div><label>สมาชิกสูงสุด/ทีม</label><input type="number" min="1" class="form-control" id="sa-tmax" value="' + a.team_max + '"></div>' +
    '<div><label>รับสูงสุดกี่ทีม (ว่าง=ไม่จำกัด)</label><input type="number" min="0" class="form-control" id="sa-max" value="' + (a.max_teams || '') + '"></div><div><label>ลำดับแสดง</label><input type="number" class="form-control" id="sa-ord" value="' + esc(a.order_no) + '"></div>' +
    '<div style="grid-column:1/-1"><label>รายละเอียด/กติกา</label><textarea class="form-control" id="sa-desc" rows="2">' + esc(a.description) + '</textarea></div>' +
    '<div style="grid-column:1/-1"><label>เกณฑ์การให้คะแนน (บรรทัดละ 1 ข้อ รูปแบบ ชื่อเกณฑ์|คะแนนเต็ม)</label><textarea class="form-control" id="sa-crit" rows="5">' + esc(a.criteria.map(function (c) { return c.name + '|' + c.max; }).join('\n')) + '</textarea></div>' +
    '<div><label>เกณฑ์รางวัล</label><select class="form-control" id="sa-mode" onchange="swaMode()"><option value="percent"' + (ar.mode !== 'rank' ? ' selected' : '') + '>ตามร้อยละ (ทอง/เงิน/ทองแดง)</option><option value="rank"' + (ar.mode === 'rank' ? ' selected' : '') + '>ตามอันดับ (ชนะเลิศ/รองฯ/ชมเชย)</option></select></div>' +
    '<div id="sa-pct" style="grid-column:1/-1;display:' + (ar.mode === 'rank' ? 'none' : 'grid') + ';grid-template-columns:repeat(3,1fr);gap:8px;"><div><label>ทอง ≥ %</label><input type="number" class="form-control" id="sa-g" value="' + (ar.gold || 80) + '"></div><div><label>เงิน ≥ %</label><input type="number" class="form-control" id="sa-s" value="' + (ar.silver || 70) + '"></div><div><label>ทองแดง ≥ %</label><input type="number" class="form-control" id="sa-b" value="' + (ar.bronze || 60) + '"></div></div>' +
    '<div id="sa-honor" style="display:' + (ar.mode === 'rank' ? 'block' : 'none') + '"><label>จำนวนรางวัลชมเชย (ถัดจากอันดับ 3)</label><input type="number" min="0" class="form-control" id="sa-h" value="' + (ar.honor || 0) + '"></div>' +
    '<div><label>รับสมัคร</label><select class="form-control" id="sa-ro"><option value="yes"' + (a.reg_open === 'yes' ? ' selected' : '') + '>เปิด</option><option value="no"' + (a.reg_open === 'no' ? ' selected' : '') + '>ปิด</option></select></div></div>' +
    '<div class="modal-actions"><button class="btn btn-outline" onclick="closeModal()">ยกเลิก</button><button class="btn btn-accent" onclick="swaSaveAct(\'' + (id || '') + '\')">บันทึก</button></div>');
}
function swaMode() { var r = xV('sa-mode') === 'rank'; document.getElementById('sa-pct').style.display = r ? 'none' : 'grid'; document.getElementById('sa-honor').style.display = r ? 'block' : 'none'; }
function swaSaveAct(id) {
  var crit = xV('sa-crit').split('\n').map(function (l) { var p = l.split('|'); return { name: (p[0] || '').trim(), max: Number((p[1] || '').trim()) }; }).filter(function (c) { return c.name; });
  if (crit.some(function (c) { return !(c.max > 0); })) { showToast('เกณฑ์ทุกข้อต้องระบุคะแนนเต็มเป็นตัวเลข เช่น ความถูกต้อง|40', true); return; }
  var rule = xV('sa-mode') === 'rank' ? { mode: 'rank', honor: Number(xV('sa-h')) || 0 } : { mode: 'percent', gold: Number(xV('sa-g')), silver: Number(xV('sa-s')), bronze: Number(xV('sa-b')) };
  gsRun('api_swAdminSaveActivity', TOKEN, { id: id, event_id: SWA.eventId, name: xV('sa-name'), category: xV('sa-cat'), level: xV('sa-lvl'), activity_date: xV('sa-date'), venue: xV('sa-venue'),
    team_min: xV('sa-tmin'), team_max: xV('sa-tmax'), max_teams: xV('sa-max'), order_no: xV('sa-ord'), description: xV('sa-desc'), criteria: crit, award_rule: rule, reg_open: xV('sa-ro') })
    .then(function () { closeModal(); showToast('บันทึกแล้ว'); loadSciWeek(true); }).catch(function (e) { showToast(e.message, true); });
}
function swaDelAct(id) { if (!confirm('ลบรายการนี้พร้อมใบสมัครและคะแนนของรายการ?')) return; gsRun('api_swAdminDeleteActivity', TOKEN, id).then(function () { showToast('ลบแล้ว'); SWA.regs = null; loadSciWeek(); }).catch(function (e) { showToast(e.message, true); }); }

function swaNeedRegs(cb) {
  if (SWA.regs) return cb();
  document.getElementById('swa-body').innerHTML = '<div class="loading-box">กำลังโหลด...</div>';
  gsRun('api_swAdminRegs', TOKEN, SWA.eventId).then(function (r) { SWA.regs = r; cb(); }).catch(function (e) { showToast(e.message, true); });
}
function swaActSel(val, onch, all) {
  return '<select class="form-control" style="width:auto;max-width:100%" onchange="' + onch + '">' + (all ? '<option value="">ทุกรายการ</option>' : '<option value="">— เลือกรายการ —</option>') +
    swaEv().activities.map(function (a) { return '<option value="' + a.id + '"' + (a.id === val ? ' selected' : '') + '>' + esc(a.name + (a.level ? ' (' + a.level + ')' : '')) + '</option>'; }).join('') + '</select>';
}
function swaRegs() {
  swaNeedRegs(function () {
    var ev = swaEv(), f = SWA.filter, rows = SWA.regs.filter(function (r) { return (!f.act || r.activity_id === f.act) && (!f.st || r.status === f.st); });
    var cnt = { pending: 0, approved: 0, rejected: 0, withdrawn: 0 }; SWA.regs.forEach(function (r) { cnt[r.status]++; });
    document.getElementById('swa-body').innerHTML = '<div class="toolbar-row"><div style="display:flex;gap:8px;flex-wrap:wrap;">' + swaActSel(f.act, 'SWA.filter.act=this.value;swaRegs()', true) +
      '<select class="form-control" style="width:auto" onchange="SWA.filter.st=this.value;swaRegs()"><option value="">ทุกสถานะ</option>' + Object.keys(SWA_ST).map(function (k) { return '<option value="' + k + '"' + (f.st === k ? ' selected' : '') + '>' + SWA_ST[k] + ' (' + cnt[k] + ')</option>'; }).join('') + '</select></div>' +
      '<div><button class="btn btn-sm btn-outline" onclick="swaApproveAll()">✅ อนุมัติที่รอตรวจทั้งหมด (ตามตัวกรอง)</button> <button class="btn btn-sm btn-outline" onclick="swaRegCsv()">⬇️ CSV</button></div></div>' +
      '<p class="card-meta">ทั้งหมด ' + SWA.regs.length + ' ใบสมัคร · ที่แสดง ' + rows.length + '</p>' +
      (rows.length ? '<div class="table-wrap"><table class="admin-table"><thead><tr><th>รหัส</th><th>รายการ</th><th>ทีม</th><th>สมาชิก</th><th>โรงเรียน</th><th>โทร</th><th>สถานะ</th><th></th></tr></thead><tbody>' +
        rows.map(function (r) { var a = swaAct(r.activity_id) || {};
          return '<tr><td><b>' + esc(r.code) + '</b><div style="font-size:11px;color:#888;">' + esc(r.created_at) + '</div></td><td>' + esc(a.name || '') + '</td><td>' + esc(r.team_name) + '</td><td style="white-space:normal;min-width:160px">' + r.members.map(function (m) { return esc(m.name) + (m.class ? ' (' + esc(m.class) + ')' : ''); }).join('<br>') + '</td><td style="white-space:normal">' + esc(r.school) + '<div style="font-size:11.5px;color:#888">ครู: ' + esc(r.advisor || '-') + '</div></td><td>' + esc(r.phone) + '</td>' +
            '<td><select class="form-control" style="min-width:110px" onchange="swaSetSt(\'' + r.id + '\',this.value)">' + Object.keys(SWA_ST).map(function (k) { return '<option value="' + k + '"' + (r.status === k ? ' selected' : '') + '>' + SWA_ST[k] + '</option>'; }).join('') + '</select>' + (r.admin_note ? '<div style="font-size:11.5px;color:#666;white-space:normal">📝 ' + esc(r.admin_note) + '</div>' : '') + '</td>' +
            '<td><button class="btn btn-sm btn-outline" onclick="swaRegForm(\'' + r.id + '\')">แก้ไข</button></td></tr>'; }).join('') + '</tbody></table></div>' : '<div class="empty-state" style="background:#fff;border-radius:10px;padding:20px;">ไม่มีใบสมัคร</div>');
  });
}
function swaFiltered() { var f = SWA.filter; return SWA.regs.filter(function (r) { return (!f.act || r.activity_id === f.act) && (!f.st || r.status === f.st); }); }
function swaSetSt(id, st, note) { return gsRun('api_swAdminSetRegStatus', TOKEN, id, st, note == null ? null : note).then(function () { var r = SWA.regs.filter(function (x) { return x.id === id; })[0]; r.status = st; if (note != null) r.admin_note = note; showToast('อัปเดตสถานะแล้ว'); }).catch(function (e) { showToast(e.message, true); swaRegs(); }); }
function swaApproveAll() {
  var rows = swaFiltered().filter(function (r) { return r.status === 'pending'; });
  if (!rows.length) { showToast('ไม่มีใบสมัครที่รอตรวจในตัวกรองนี้', true); return; }
  if (!confirm('อนุมัติ ' + rows.length + ' ใบสมัคร?')) return;
  Promise.all(rows.map(function (r) { return gsRun('api_swAdminSetRegStatus', TOKEN, r.id, 'approved', null).then(function () { r.status = 'approved'; }); })).then(function () { showToast('อนุมัติ ' + rows.length + ' รายการแล้ว'); swaRegs(); }).catch(function (e) { showToast(e.message, true); swaRegs(); });
}
function swaRegCsv() {
  var rows = [['รหัส', 'รายการ', 'ระดับ', 'ชื่อทีม', 'สมาชิก', 'โรงเรียน', 'ครูผู้ควบคุม', 'โทร', 'อีเมล', 'สถานะ', 'หมายเหตุผู้สมัคร', 'หมายเหตุแอดมิน', 'วันที่สมัคร']];
  swaFiltered().forEach(function (r) { var a = swaAct(r.activity_id) || {}; rows.push([r.code, a.name, a.level, r.team_name, r.members.map(function (m) { return m.name + (m.class ? ' (' + m.class + ')' : ''); }).join(' / '), r.school, r.advisor, r.phone, r.email, SWA_ST[r.status], r.note, r.admin_note, r.created_at]); });
  xCsv('ผู้สมัครสัปดาห์วิทยาศาสตร์_' + swaEv().year + '.csv', rows);
}
function swaRegForm(id) {
  var r = SWA.regs.filter(function (x) { return x.id === id; })[0];
  xModal('<h3>แก้ไขใบสมัคร ' + esc(r.code) + '</h3><div class="form-group"><label>ชื่อทีม</label><input class="form-control" id="sr-team" value="' + esc(r.team_name) + '"></div>' +
    '<div class="form-group"><label>สมาชิก (บรรทัดละคน: ชื่อ|ชั้น)</label><textarea class="form-control" id="sr-mem" rows="4">' + esc(r.members.map(function (m) { return m.name + '|' + (m.class || ''); }).join('\n')) + '</textarea></div>' +
    '<div class="form-group"><label>โรงเรียน</label><input class="form-control" id="sr-sch" value="' + esc(r.school) + '"></div><div class="form-group"><label>ครูผู้ควบคุม</label><input class="form-control" id="sr-adv" value="' + esc(r.advisor) + '"></div>' +
    '<div class="th-grid"><div><label>โทร</label><input class="form-control" id="sr-ph" value="' + esc(r.phone) + '"></div><div><label>อีเมล</label><input class="form-control" id="sr-em" value="' + esc(r.email) + '"></div></div>' +
    '<div class="form-group" style="margin-top:10px;"><label>หมายเหตุถึงผู้สมัคร (แสดงเมื่อตรวจสถานะ)</label><input class="form-control" id="sr-note" value="' + esc(r.admin_note) + '"></div>' +
    '<div class="modal-actions"><button class="btn btn-danger" onclick="swaDelReg(\'' + id + '\')">ลบ</button><button class="btn btn-outline" onclick="closeModal()">ยกเลิก</button><button class="btn btn-accent" onclick="swaSaveReg(\'' + id + '\')">บันทึก</button></div>');
}
function swaSaveReg(id) {
  var mem = xV('sr-mem').split('\n').map(function (l) { var p = l.split('|'); return { name: (p[0] || '').trim(), class: (p[1] || '').trim() }; }).filter(function (m) { return m.name; });
  var r = SWA.regs.filter(function (x) { return x.id === id; })[0];
  gsRun('api_swAdminUpdateReg', TOKEN, { id: id, team_name: xV('sr-team'), members: mem, school: xV('sr-sch'), advisor: xV('sr-adv'), phone: xV('sr-ph'), email: xV('sr-em') })
    .then(function () { return gsRun('api_swAdminSetRegStatus', TOKEN, id, r.status, xV('sr-note')); }).then(function () { closeModal(); showToast('บันทึกแล้ว'); SWA.regs = null; swaRegs(); }).catch(function (e) { showToast(e.message, true); });
}
function swaDelReg(id) { if (!confirm('ลบใบสมัครนี้?')) return; gsRun('api_swAdminDeleteReg', TOKEN, id).then(function () { closeModal(); showToast('ลบแล้ว'); SWA.regs = null; swaRegs(); }).catch(function (e) { showToast(e.message, true); }); }

/* ---- ตัดสิน ---- */
var SWJ = { sheet: null };
function swaJudge() {
  var b = document.getElementById('swa-body');
  b.innerHTML = '<div class="toolbar-row"><div>' + swaActSel(SWA.actId, 'SWA.actId=this.value;swaJudge()') + '</div></div><div id="swj"></div>';
  if (!SWA.actId) { document.getElementById('swj').innerHTML = '<div class="empty-state" style="background:#fff;border-radius:10px;padding:20px;">เลือกรายการที่จะให้คะแนน (แสดงเฉพาะทีมที่ "อนุมัติ" แล้ว)</div>'; return; }
  var a = swaAct(SWA.actId);
  if (!a.criteria.length) { document.getElementById('swj').innerHTML = '<div class="empty-state" style="background:#fff;border-radius:10px;padding:20px;">รายการนี้ยังไม่ได้ตั้งเกณฑ์คะแนน — ไปที่แท็บ "ปีและรายการแข่งขัน" เพื่อกำหนด</div>'; return; }
  gsRun('api_swAdminScoreSheet', TOKEN, SWA.actId).then(function (sh) {
    SWJ.sheet = sh; var tot = a.criteria.reduce(function (s, c) { return s + c.max; }, 0);
    document.getElementById('swj').innerHTML = '<p class="card-meta">กรรมการ: <b>' + esc(sh.judge) + '</b> · คะแนนรวมเต็ม ' + tot + ' · กรรมการแต่ละท่านให้คะแนนด้วยบัญชีของตนเอง ระบบจะใช้ค่าเฉลี่ยของทุกท่าน</p>' +
      (sh.regs.length ? '<div class="table-wrap"><table class="admin-table"><thead><tr><th>ทีม</th>' + a.criteria.map(function (c) { return '<th>' + esc(c.name) + '<br>(' + c.max + ')</th>'; }).join('') + '<th>รวม</th><th>กรรมการอื่น</th><th></th></tr></thead><tbody>' +
        sh.regs.map(function (r) {
          var mine = sh.scores.filter(function (x) { return x.registration_id === r.id && x.judge === sh.judge; })[0], others = sh.scores.filter(function (x) { return x.registration_id === r.id && x.judge !== sh.judge; });
          return '<tr data-r="' + r.id + '"><td style="white-space:normal;min-width:150px"><b>' + esc(r.team_name || r.members.map(function (m) { return m.name; }).join(', ')) + '</b><div style="font-size:11.5px;color:#888">' + esc(r.code) + ' · ' + esc(r.school) + '</div></td>' +
            a.criteria.map(function (c, i) { return '<td><input type="number" step="0.5" min="0" max="' + c.max + '" class="form-control swj-in" style="width:76px" data-max="' + c.max + '" value="' + (mine ? mine.scores[i] : '') + '" oninput="swjSum(this)"></td>'; }).join('') +
            '<td class="swj-tot"><b>' + (mine ? mine.total : '') + '</b></td><td style="font-size:12px">' + (others.length ? others.map(function (o) { return esc(o.judge) + ': ' + o.total; }).join('<br>') : '-') + '</td><td><button class="btn btn-sm btn-accent" onclick="swjSave(\'' + r.id + '\',this)">บันทึก</button></td></tr>'; }).join('') + '</tbody></table></div>'
        : '<div class="empty-state" style="background:#fff;border-radius:10px;padding:20px;">ยังไม่มีทีมที่อนุมัติในรายการนี้</div>');
  }).catch(function (e) { showToast(e.message, true); });
}
function swjSum(inp) { var tr = inp.closest('tr'), s = 0; tr.querySelectorAll('.swj-in').forEach(function (i) { var v = Number(i.value) || 0; i.style.borderColor = (v > Number(i.dataset.max) || v < 0) ? '#dc2626' : ''; s += v; }); tr.querySelector('.swj-tot').innerHTML = '<b>' + Math.round(s * 100) / 100 + '</b>'; }
function swjSave(rid, btn) {
  var tr = btn.closest('tr'), vals = [].slice.call(tr.querySelectorAll('.swj-in')).map(function (i) { return i.value === '' ? NaN : Number(i.value); });
  if (vals.some(function (v) { return isNaN(v); })) { showToast('กรุณากรอกคะแนนให้ครบทุกข้อ', true); return; }
  btn.disabled = true;
  gsRun('api_swAdminSaveScore', TOKEN, rid, vals, '').then(function (r) { btn.disabled = false; btn.textContent = '✔ บันทึกแล้ว'; setTimeout(function () { btn.textContent = 'บันทึก'; }, 1500); showToast('บันทึกคะแนนแล้ว (รวม ' + r.total + ')'); }).catch(function (e) { btn.disabled = false; showToast(e.message, true); });
}

/* ---- ประกาศผล ---- */
var SWR = { rows: [], act: null, saved: [] };
function swaRes() {
  var b = document.getElementById('swa-body');
  b.innerHTML = '<div class="toolbar-row"><div>' + swaActSel(SWA.actId, 'SWA.actId=this.value;swaRes()') + '</div></div><div id="swr"></div>';
  if (!SWA.actId) { document.getElementById('swr').innerHTML = '<div class="empty-state" style="background:#fff;border-radius:10px;padding:20px;">เลือกรายการเพื่อคำนวณอันดับ/รางวัล และประกาศผล</div>'; return; }
  var a = SWR.act = swaAct(SWA.actId);
  Promise.all([gsRun('api_swAdminScoreSheet', TOKEN, SWA.actId), gsRun('api_swAdminResults', TOKEN, SWA.actId)]).then(function (x) {
    var sh = x[0]; SWR.saved = x[1];
    SWR.rows = swComputeResults(a, sh.regs, sh.scores);
    var pub = a.results_public === 'yes', n = SWR.rows.filter(function (r) { return r.avg != null; }).length;
    document.getElementById('swr').innerHTML = '<p class="card-meta">สถานะผล: ' + (pub ? '🟢 เผยแพร่ต่อสาธารณะแล้ว' : (SWR.saved.length ? '🟡 บันทึกแล้ว ยังไม่เผยแพร่' : '⚪ ยังไม่บันทึก')) + ' · ทีมที่มีคะแนน ' + n + '/' + SWR.rows.length + ' · ปรับรางวัล/อันดับเองได้ก่อนบันทึก</p>' +
      (SWR.rows.length ? '<div class="table-wrap"><table class="admin-table"><thead><tr><th>อันดับ</th><th>ทีม</th><th>โรงเรียน</th><th>กรรมการ</th><th>คะแนนเฉลี่ย</th><th>ร้อยละ</th><th>รางวัล</th></tr></thead><tbody>' +
        SWR.rows.map(function (r, i) { return '<tr><td><input type="number" class="form-control swr-rank" style="width:64px" value="' + (r.rank || '') + '"></td><td style="white-space:normal"><b>' + esc(r.reg.team_name || r.reg.members.map(function (m) { return m.name; }).join(', ')) + '</b></td><td style="white-space:normal">' + esc(r.reg.school) + '</td><td>' + r.judges + '</td><td>' + (r.avg == null ? '<span style="color:#b45309">ยังไม่มีคะแนน</span>' : r.avg.toFixed(2)) + '</td><td>' + (r.pct == null ? '-' : r.pct.toFixed(1) + '%') + '</td><td><input class="form-control swr-award" style="min-width:150px" value="' + esc(r.award || '') + '"></td></tr>'; }).join('') + '</tbody></table></div>' +
        '<div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:12px;"><button class="btn btn-outline" onclick="swrSave(false)">💾 บันทึกเป็นร่าง (ยังไม่เผยแพร่)</button><button class="btn btn-accent" onclick="swrSave(true)">📢 บันทึกและประกาศผล</button>' + (pub ? '<button class="btn btn-danger" onclick="swrSave(false)">ยกเลิกการเผยแพร่</button>' : '') + '<button class="btn btn-outline" onclick="swrCsv()">⬇️ CSV</button></div>'
        : '<div class="empty-state" style="background:#fff;border-radius:10px;padding:20px;">ยังไม่มีทีมที่อนุมัติ</div>');
  }).catch(function (e) { showToast(e.message, true); });
}
function swrCollect() {
  var trs = document.querySelectorAll('#swr tbody tr'), out = [];
  SWR.rows.forEach(function (r, i) {
    if (r.avg == null) return;
    var tr = trs[i], rk = Number(tr.querySelector('.swr-rank').value) || 0;
    out.push({ registration_id: r.reg.id, rank: rk, team_name: r.reg.team_name || '', members_text: r.reg.members.map(function (m) { return m.name; }).join(', '), school: r.reg.school, score: r.avg.toFixed(2), award: tr.querySelector('.swr-award').value.trim() });
  });
  return out;
}
function swrSave(pub) {
  var rows = swrCollect(); if (!rows.length) { showToast('ยังไม่มีทีมที่มีคะแนน', true); return; }
  if (pub && !confirm('ประกาศผลของ "' + SWR.act.name + '" ต่อสาธารณะ ' + rows.length + ' ทีม?')) return;
  gsRun('api_swAdminSaveResults', TOKEN, SWA.actId, rows, pub).then(function () { showToast(pub ? 'ประกาศผลแล้ว' : 'บันทึกแล้ว (ไม่เผยแพร่)'); loadSciWeek(true); }).catch(function (e) { showToast(e.message, true); });
}
function swrCsv() {
  var rows = [['อันดับ', 'ทีม', 'สมาชิก', 'โรงเรียน', 'คะแนนเฉลี่ย', 'รางวัล']]; swrCollect().forEach(function (r) { rows.push([r.rank, r.team_name, r.members_text, r.school, r.score, r.award]); });
  xCsv('ผล_' + SWR.act.name + '.csv', rows);
}

/* ================= อัลบั้มจากลิงก์โฟลเดอร์ Drive ================= */
function showAddAlbumByLink() {
  xModal('<h3>เพิ่มอัลบั้มจากโฟลเดอร์ Drive (ระบุตำแหน่งเอง)</h3>' +
    '<p class="card-meta">วางลิงก์โฟลเดอร์ใน Google Drive จากที่ใดก็ได้ (บัญชีที่ติดตั้ง Bridge ต้องเข้าถึงโฟลเดอร์นั้นได้) ระบบจะแชร์เฉพาะไฟล์ภาพให้แสดงบนเว็บ</p>' +
    '<div class="form-group"><label>ลิงก์หรือรหัสโฟลเดอร์ *</label><input class="form-control" id="ab-link" placeholder="https://drive.google.com/drive/folders/..."></div>' +
    '<div class="form-group"><label>ชื่ออัลบั้ม (ว่าง = ใช้ชื่อโฟลเดอร์)</label><input class="form-control" id="ab-name"></div>' +
    '<div class="form-group"><label>วันที่จัดกิจกรรม</label><input type="date" class="form-control" id="ab-date" value="' + todayStr() + '"></div>' +
    '<div id="ab-msg" style="color:#b91c1c;margin-bottom:6px;"></div>' +
    '<div class="modal-actions"><button class="btn btn-outline" onclick="closeModal()">ยกเลิก</button><button class="btn btn-accent" id="ab-go" onclick="submitAlbumByLink()">เพิ่มอัลบั้ม</button></div>');
}
function submitAlbumByLink() {
  var btn = document.getElementById('ab-go'); btn.disabled = true; btn.textContent = 'กำลังอ่านรูปจาก Drive...';
  gsRun('api_adminAddAlbumByFolder', TOKEN, xV('ab-link'), xV('ab-name'), xV('ab-date'))
    .then(function (r) { closeModal(); showToast('เพิ่มอัลบั้ม "' + r.name + '" แล้ว (' + r.photos + ' รูป)'); openSection('Gallery'); })
    .catch(function (e) { document.getElementById('ab-msg').textContent = e.message; btn.disabled = false; btn.textContent = 'เพิ่มอัลบั้ม'; });
}
