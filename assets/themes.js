/* ระบบธีม/เทศกาลของหน้าแรก — ใช้ร่วมกันระหว่างหน้าเว็บและหน้าแอดมิน (พรีวิว)
   ค่าตั้งเก็บใน sci_config คีย์ site_theme เป็น JSON:
   { "default": {"theme":"default","layout":"classic"},
     "rules": [ {"id","name","enabled":true,"theme","layout","from":"04-10","to":"04-16","repeat":"yearly"|"once",
                 "time_from":"","time_to":"","banner":"","emoji":"💦","hero_image":"","title":"","subtitle":""} ] }
   from/to: "MM-DD" (ทุกปี) หรือ "YYYY-MM-DD" (ครั้งเดียว, ค.ศ.); time_from/time_to: "HH:MM" (เวลาไทย) เว้นว่าง = ทั้งวัน */
(function (root) {
  var THEMES = {
    'default': { name: 'มาตรฐาน (น้ำเงิน)', emoji: '🔬', c: ['#0d5c8c', '#08415f'] },
    green: { name: 'ธรรมชาติ (เขียว)', emoji: '🌿', c: ['#1b7a4b', '#6cc08b'] },
    sunset: { name: 'พระอาทิตย์ตก', emoji: '🌇', c: ['#e11d48', '#fb923c'] },
    night: { name: 'โหมดกลางคืน', emoji: '🌙', c: ['#1e1b4b', '#4338ca'] },
    songkran: { name: 'สงกรานต์', emoji: '💦', c: ['#0284c7', '#67e8f9'] },
    loykrathong: { name: 'ลอยกระทง', emoji: '🪷', c: ['#1e1b4b', '#c2410c'] },
    newyear: { name: 'ปีใหม่', emoji: '🎆', c: ['#0f172a', '#7c3aed'] },
    christmas: { name: 'คริสต์มาส', emoji: '🎄', c: ['#991b1b', '#15803d'] },
    cny: { name: 'ตรุษจีน', emoji: '🧧', c: ['#b91c1c', '#f59e0b'] },
    sciweek: { name: 'สัปดาห์วิทยาศาสตร์', emoji: '🧪', c: ['#4c1d95', '#06b6d4'] },
    mother: { name: 'วันแม่', emoji: '💙', c: ['#0ea5e9', '#f9a8d4'] }
  };
  var LAYOUTS = { classic: 'คลาสสิก (แถบสี)', center: 'กึ่งกลาง ตัวใหญ่', split: 'ซ้ายข้อความ ขวารูป', compact: 'แถบกะทัดรัด' };
  var DEFAULT_EMOJI = { songkran: '💦', loykrathong: '🪷', newyear: '✨', christmas: '❄️', cny: '🧧', sciweek: '⚗️', mother: '💙', green: '🍃' };

  function pad(n) { return (n < 10 ? '0' : '') + n; }
  // เวลาไทย (UTC+7) จาก Date ใดๆ
  function bkk(d) {
    var t = new Date((d || new Date()).getTime() + 7 * 3600e3);
    return { y: t.getUTCFullYear(), md: pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()), ymd: t.getUTCFullYear() + '-' + pad(t.getUTCMonth() + 1) + '-' + pad(t.getUTCDate()), hm: pad(t.getUTCHours()) + ':' + pad(t.getUTCMinutes()) };
  }
  function inRange(x, a, b) { return a <= b ? (x >= a && x <= b) : (x >= a || x <= b); } // ช่วงข้ามปี เช่น 12-20 ถึง 01-05
  function ruleActive(r, now) {
    if (!r || r.enabled === false || r.enabled === 'false') return false;
    var n = bkk(now), from = String(r.from || ''), to = String(r.to || from);
    if (from) {
      var full = /^\d{4}-/.test(from);
      var ok = full ? (n.ymd >= from && n.ymd <= (to || from)) : inRange(n.md, from.slice(-5), (to || from).slice(-5));
      if (!ok) return false;
    }
    var tf = r.time_from || '', tt = r.time_to || '';
    if (tf || tt) { if (!inRange(n.hm, tf || '00:00', tt || '23:59')) return false; }
    return !!(from || tf || tt);
  }
  function parse(v) {
    if (!v) return { default: { theme: 'default', layout: 'classic' }, rules: [] };
    try { var o = typeof v === 'string' ? JSON.parse(v) : v; o.default = o.default || { theme: 'default', layout: 'classic' }; o.rules = Array.isArray(o.rules) ? o.rules : []; return o; }
    catch (e) { return { default: { theme: 'default', layout: 'classic' }, rules: [] }; }
  }
  // เลือกธีมที่ใช้งานตอนนี้ — กฎที่อยู่ลำดับบนสุดและตรงเงื่อนไขชนะ
  function resolve(cfg, now, override) {
    cfg = parse(cfg);
    var pick = null, base = cfg.default;
    if (override && (override.theme || override.layout)) {
      return { theme: THEMES[override.theme] ? override.theme : base.theme, layout: LAYOUTS[override.layout] ? override.layout : base.layout, rule: null, preview: true };
    }
    for (var i = 0; i < cfg.rules.length; i++) { if (ruleActive(cfg.rules[i], now)) { pick = cfg.rules[i]; break; } }
    var r = pick || {};
    return { theme: THEMES[r.theme || base.theme] ? (r.theme || base.theme) : 'default', layout: LAYOUTS[r.layout || base.layout] ? (r.layout || base.layout) : 'classic', rule: pick };
  }
  root.SciTheme = { THEMES: THEMES, LAYOUTS: LAYOUTS, DEFAULT_EMOJI: DEFAULT_EMOJI, parse: parse, resolve: resolve, ruleActive: ruleActive, bkk: bkk };
  if (typeof module !== 'undefined') module.exports = root.SciTheme;
})(typeof window !== 'undefined' ? window : globalThis);
