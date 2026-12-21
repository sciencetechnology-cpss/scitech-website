// ตั้งค่าการเชื่อมต่อ — แก้เฉพาะไฟล์นี้ (ค่าทั้งหมดในไฟล์นี้เปิดเผยต่อสาธารณะได้ ไม่ใช่ความลับ)
window.CPS_CONFIG = {
  // Supabase > Project Settings > API
  SUPABASE_URL: 'https://YOUR-PROJECT-REF.supabase.co',
  SUPABASE_ANON_KEY: 'YOUR-ANON-PUBLIC-KEY',          // ใช้คีย์ "anon public" เท่านั้น ห้ามใส่ service_role

  // ลิงก์ Apps Script Web App ของ Bridge (ลงท้าย /exec) — ใช้กับอัปโหลดไฟล์ / Drive / นำเข้าจาก Google Sheet
  BRIDGE_URL: '',

  // อีเมลสมมติสำหรับล็อกอินด้วยชื่อผู้ใช้ (ผู้ใช้ไม่ต้องรู้) ต้องตรงกับค่าใน Bridge.gs
  LOGIN_EMAIL_DOMAIN: 'cpss-admin.app'
};
