# SlipBento — แอปรายรับ-รายจ่ายจากสลิปธนาคารไทย (PWA สำหรับ Samsung Android)

เว็บแอปแบบ Mobile-First Progressive Web App (PWA) โทนสี **Bento Pastel** รองรับทั้ง Light Mode และ Dark Mode สำหรับบันทึกรายรับ-รายจ่ายจากสลิปธนาคารไทยและใบเสร็จ เก็บข้อมูลทั้งหมดในเครื่องด้วย **IndexedDB** พร้อมสำรอง/กู้คืนไฟล์ JSON

## ฟีเจอร์หลัก
- **Bento Pastel Design System**: รองรับ Light Mode (`#f6f7f4`) และ Dark Mode (`#0c110e`) ฟอนต์ Google Sans / Plus Jakarta Sans + Sarabun ตัวเลขแบบ `tabular-nums`
  - **Hero Mint Card (`#c6ea9f` / `#1b3b24`)**: ยอดคงเหลือสุทธิ, รายรับรวม, รายจ่ายรวม, งบคงเหลือ
  - **Sky Blue Card (`#d8ebff`)**: Insights รายวัน/รายเดือน + กราฟแท่งแบบ Interactive
  - **Peach Card (`#fad6bb`)**: To-Do รายจ่ายประจำและผ่อนชำระ
  - **Floating Bottom Dock**: Home, Activity, ปุ่ม `+` ตรงกลาง, Insights, To-Do
- **บังคับตั้งค่าชื่อเจ้าของบัญชีครั้งแรก** (ไทย + อังกฤษ แก้ไขภายหลังได้) เพื่อนำไปเทียบผู้โอน/ผู้รับในสลิปและแยกรายรับ-รายจ่ายอัตโนมัติ
- **อ่านสลิปธนาคารไทย 2 โหมด**:
  1. **Tesseract.js (`tha+eng`)** สแกนฟรีในเครื่อง
  2. **Gemini AI Vision** ใส่ Gemini API Key ของผู้ใช้เองในหน้าตั้งค่าเพื่อแกะสลิปแม่นยำสูงสุด
  - รองรับ K PLUS, SCB, กรุงไทย, กรุงเทพ, กรุงศรี, ttb, ออมสิน, TrueMoney, เป๋าตัง ฯลฯ แปลงวันที่ พ.ศ. → ค.ศ. อัตโนมัติ และกันสลิปซ้ำด้วย Ref ID
- **Web Share Target API** (`manifest.json` + `sw.js`): กด **แชร์ (Share)** รูปสลิปจากแอปธนาคารหรือแกลเลอรีบนมือถือ Samsung ส่งตรงเข้าแอปได้เลย (เมื่อติดตั้งแอปเป็น PWA บน HTTPS)
- **KWGT / MacroDroid Widget Summary**:
  - Service Worker Live Endpoint: `/widget-summary.json` และ `/widget-summary.txt`
  - ปุ่มดาวน์โหลด `widget-summary.json` / `widget-summary.txt`
  - รองรับ **MacroDroid Webhook URL** ส่งอัปเดตอัตโนมัติทุกครั้งที่บันทึกรายการ

## วิธีรันทดสอบบนเครื่อง
```bash
npm test
npm run dev
```
เปิดเบราว์เซอร์ที่ `http://localhost:4173`

## วิธีติดตั้งบนมือถือ Samsung (Android) เพื่อใช้งาน Share Target
1. นำโฟลเดอร์นี้ไปโฮสต์บน HTTPS ฟรี (เช่น GitHub Pages, Cloudflare Pages, Netlify Drop หรือ Vercel)
2. เปิด URL ผ่าน **Chrome** หรือ **Samsung Internet** บนมือถือ Samsung
3. กด **ติดตั้งแอป (Install App / Add to Home Screen)**
4. หลังติดตั้งเป็น PWA แล้ว จะสามารถกด **Share (แชร์)** รูปสลิปจาก K PLUS / SCB / แกลเลอรี มาที่ **SlipBento** ได้ทันที
