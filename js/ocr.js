// Dual-Engine Slip OCR: Offline Tesseract.js (tha+eng) OR Gemini Vision API

import { classifyTransactionByOwner, parseThaiSlipText } from './slipParser.js';
import { guessCategory, nowTimeHHMM, todayISO } from './categories.js';

let tesseractLoadPromise = null;
let tesseractWorkerPromise = null;

function loadTesseractScript() {
  if (window.Tesseract) return Promise.resolve(window.Tesseract);
  if (tesseractLoadPromise) return tesseractLoadPromise;
  tesseractLoadPromise = new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.src = 'https://cdn.jsdelivr.net/npm/tesseract.js@5/dist/tesseract.min.js';
    script.async = true;
    script.onload = () => resolve(window.Tesseract);
    script.onerror = () => reject(new Error('โหลด Tesseract.js ไม่สำเร็จ (กรุณาเชื่อมต่ออินเทอร์เน็ตในครั้งแรก)'));
    document.head.appendChild(script);
  });
  return tesseractLoadPromise;
}

async function getTesseractWorker(onProgress) {
  const Tesseract = await loadTesseractScript();
  if (!tesseractWorkerPromise) {
    onProgress?.('กำลังโหลดโมเดลภาษาไทย + อังกฤษ (ครั้งแรกอาจใช้เวลา ~10 วินาที)...', 18);
    tesseractWorkerPromise = Tesseract.createWorker('tha+eng', 1, {
      logger: (m) => {
        if (m.status === 'recognizing text' && typeof m.progress === 'number') {
          onProgress?.(`กำลังสแกนข้อความในสลิป (${Math.round(m.progress * 100)}%)...`, 35 + Math.round(m.progress * 55));
        }
      }
    });
  }
  return tesseractWorkerPromise;
}

export async function createThumbnailDataUrl(file, maxWidth = 360) {
  const img = await fileToImage(file);
  const scale = Math.min(1, maxWidth / img.width);
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  return canvas.toDataURL('image/jpeg', 0.72);
}

// Enhance contrast & upscale small slips for much better Tesseract Thai OCR accuracy
async function preprocessImageForTesseract(file) {
  const img = await fileToImage(file);
  const targetWidth = Math.min(1800, Math.max(img.width, 1100));
  const scale = targetWidth / img.width;
  const canvas = document.createElement('canvas');
  canvas.width = Math.round(img.width * scale);
  canvas.height = Math.round(img.height * scale);
  const ctx = canvas.getContext('2d');

  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const data = imgData.data;
  const contrast = 1.28;
  const intercept = 128 * (1 - contrast);

  for (let i = 0; i < data.length; i += 4) {
    // Luminance grayscale + mild contrast boost
    const gray = 0.299 * data[i] + 0.587 * data[i + 1] + 0.114 * data[i + 2];
    const adj = Math.max(0, Math.min(255, gray * contrast + intercept));
    data[i] = data[i + 1] = data[i + 2] = adj;
  }
  ctx.putImageData(imgData, 0, 0);
  return canvas;
}

function fileToImage(file) {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = (err) => {
      URL.revokeObjectURL(url);
      reject(err);
    };
    img.src = url;
  });
}

async function fileToBase64Resized(file, maxDim = 1280) {
  const img = await fileToImage(file);
  const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(1, Math.round(img.width * scale));
  canvas.height = Math.max(1, Math.round(img.height * scale));
  const ctx = canvas.getContext('2d');
  ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
  const dataUrl = canvas.toDataURL('image/jpeg', 0.85);
  return {
    mimeType: 'image/jpeg',
    base64: dataUrl.split(',')[1]
  };
}

async function scanWithGemini(file, apiKey, ownerProfile, onProgress) {
  onProgress?.('กำลังส่งสลิปให้ Gemini AI วิเคราะห์...', 45);
  const { mimeType, base64 } = await fileToBase64Resized(file, 1280);

  const ownerDesc = `เจ้าของบัญชีชื่อภาษาไทย: "${ownerProfile.thaiName || '-'}" ภาษาอังกฤษ: "${ownerProfile.engName || '-'}" ชื่อย่อ/อื่นๆ: "${ownerProfile.aliases || '-'}"`;

  const prompt = [
    'คุณคือผู้เชี่ยวชาญอ่านสลิปธนาคารไทยและใบเสร็จ (K PLUS, SCB, Krungthai NEXT, กรุงเทพ, กรุงศรี, ttb, ออมสิน, TrueMoney, เป๋าตัง, ใบเสร็จร้านค้า)',
    ownerDesc,
    'จงดึงข้อมูลจากรูปภาพนี้และตอบเป็น JSON เท่านั้น ตามโครงสร้างนี้:',
    '{',
    '  "bank": "ชื่อธนาคารหรือใบเสร็จ เช่น K PLUS, SCB, กรุงไทย, TrueMoney, เป๋าตัง, ใบเสร็จ",',
    '  "date": "YYYY-MM-DD (แปลง พ.ศ. เป็น ค.ศ. เสมอ เช่น 2569 -> 2026)",',
    '  "time": "HH:MM (24 ชม.)",',
    '  "amount": 0.00,',
    '  "sender": "ชื่อผู้โอน (ถ้ามี)",',
    '  "receiver": "ชื่อผู้รับหรือชื่อร้านค้า",',
    '  "refId": "รหัสอ้างอิงหรือเลขที่รายการ (ตัวอักษร/ตัวเลขติดกัน ไม่มีช่องว่าง)",',
    '  "type": "income ถ้าเจ้าของบัญชีเป็นผู้รับเงิน, expense ถ้าเจ้าของบัญชีเป็นผู้โอน/จ่ายเงินหรือเป็นใบเสร็จซื้อของ",',
    '  "note": "บันทึกช่วยจำในสลิป (ถ้ามี)"',
    '}'
  ].join('\n');

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(apiKey.trim())}`;
  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [
        {
          parts: [
            { text: prompt },
            { inline_data: { mime_type: mimeType, data: base64 } }
          ]
        }
      ],
      generationConfig: {
        temperature: 0.1,
        responseMimeType: 'application/json'
      }
    })
  });

  if (!res.ok) {
    const errText = await res.text().catch(() => '');
    throw new Error(`Gemini API Error (${res.status}): ${errText.slice(0, 140)}`);
  }

  const data = await res.json();
  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || '{}';
  const cleaned = rawText.replace(/^```json\s*/i, '').replace(/```\s*$/i, '').trim();
  const parsed = JSON.parse(cleaned);

  const ownerCheck = classifyTransactionByOwner({
    sender: parsed.sender || '',
    receiver: parsed.receiver || '',
    rawText: `${parsed.bank || ''} ${parsed.note || ''}`,
    ownerProfile,
    hintType: parsed.type === 'income' ? 'income' : 'expense'
  });

  const finalType = ownerCheck.isReceiverOwner && !ownerCheck.isSenderOwner
    ? 'income'
    : ownerCheck.isSenderOwner && !ownerCheck.isReceiverOwner
      ? 'expense'
      : parsed.type === 'income'
        ? 'income'
        : 'expense';

  const merchant =
    finalType === 'income'
      ? parsed.sender || ownerCheck.merchant
      : parsed.receiver || ownerCheck.merchant;

  return {
    type: finalType,
    amount: Math.abs(Number(parsed.amount) || 0),
    merchant: merchant || 'ไม่ระบุชื่อร้าน/ผู้รับ',
    sender: parsed.sender || '',
    receiver: parsed.receiver || '',
    category: guessCategory(merchant, parsed.note || '', finalType),
    date: /^\d{4}-\d{2}-\d{2}$/.test(parsed.date || '') ? parsed.date : todayISO(),
    time: /^\d{2}:\d{2}$/.test(parsed.time || '') ? parsed.time : nowTimeHHMM(),
    bank: parsed.bank || 'สลิปธนาคาร',
    refId: String(parsed.refId || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase(),
    note: parsed.note || ownerCheck.note || '',
    engine: 'gemini'
  };
}

async function scanWithTesseract(file, ownerProfile, onProgress) {
  onProgress?.('กำลังปรับความคมชัดรูปสลิป...', 15);
  const canvas = await preprocessImageForTesseract(file);
  const worker = await getTesseractWorker(onProgress);
  const { data } = await worker.recognize(canvas);
  onProgress?.('กำลังแยกข้อมูลธนาคาร ยอดเงิน และวันที่...', 95);
  const parsed = parseThaiSlipText(data?.text || '', ownerProfile);
  return { ...parsed, engine: 'tesseract' };
}

export async function scanSlipImage(file, settings, onProgress) {
  const thumbnail = await createThumbnailDataUrl(file, 320).catch(() => '');
  const useGemini = settings.ocrEngine === 'gemini' && Boolean((settings.geminiApiKey || '').trim());

  let result;
  if (useGemini) {
    try {
      result = await scanWithGemini(file, settings.geminiApiKey, settings.profile, onProgress);
    } catch (err) {
      // Graceful fallback to offline Tesseract if Gemini fails
      onProgress?.(`Gemini ขัดข้อง (${err.message.slice(0, 45)}) สลับไปใช้ OCR ในเครื่อง...`, 20);
      result = await scanWithTesseract(file, settings.profile, onProgress);
      result.note = result.note ? `${result.note} (Fallback OCR)` : 'สแกนด้วย OCR ในเครื่อง';
    }
  } else {
    result = await scanWithTesseract(file, settings.profile, onProgress);
  }

  return {
    ...result,
    fileName: file.name || 'slip.jpg',
    thumbnail
  };
}
