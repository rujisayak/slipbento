// Thai Bank Slip & Receipt Parser
// Supports K PLUS, SCB, Krungthai NEXT, Bangkok Bank, Krungsri (KMA), ttb, GSB MyMo,
// TrueMoney Wallet, Paotang, PromptPay, and general Thai retail receipts.

import { guessCategory, nowTimeHHMM, todayISO } from './categories.js';

const BANK_RULES = [
  { name: 'K PLUS', re: /(k\s*plus|กสิกรไทย|kasikorn|kbank|make\s+by\s+kbank)/i },
  { name: 'SCB', re: /(scb\s*easy|\bscb\b|ไทยพาณิชย์|แม่มณี|mae\s*manee)/i },
  { name: 'กรุงไทย', re: /(krungthai|กรุงไทย|\bktb\b|krungthai\s*next)/i },
  { name: 'กรุงเทพ', re: /(bangkok\s*bank|ธนาคารกรุงเทพ|bualuang|\bbbl\b)/i },
  { name: 'กรุงศรี', re: /(krungsri|กรุงศรี|\bkma\b|kept)/i },
  { name: 'ttb', re: /(\bttb\b|ttb\s*touch|ทหารไทยธนชาต|ทีทีบี)/i },
  { name: 'ออมสิน', re: /(mymo|ออมสิน|government\s*savings|\bgsb\b)/i },
  { name: 'TrueMoney', re: /(truemoney|true\s*money|ทรูมันนี่|ทรูมันนี)/i },
  { name: 'เป๋าตัง', re: /(เป๋าตัง|paotang|g-?wallet)/i },
  { name: 'LINE BK', re: /(line\s*bk)/i },
  { name: 'ShopeePay', re: /(shopeepay|shopee\s*pay)/i },
  { name: 'UOB', re: /(\buob\b|ยูโอบี|tmrw)/i },
  { name: 'PromptPay', re: /(promptpay|พร้อมเพย์)/i }
];

const THAI_MONTH_MAP = [
  { num: 1, re: /(?:มกราคม|ม\.?\s*ค\.?)/ },
  { num: 2, re: /(?:กุมภาพันธ์|ก\.?\s*พ\.?)/ },
  { num: 3, re: /(?:มีนาคม|มี\.?\s*ค\.?)/ },
  { num: 4, re: /(?:เมษายน|เม\.?\s*ย\.?)/ },
  { num: 5, re: /(?:พฤษภาคม|พ\.?\s*ค\.?)/ },
  { num: 6, re: /(?:มิถุนายน|มิ\.?\s*ย\.?)/ },
  { num: 7, re: /(?:กรกฎาคม|ก\.?\s*ค\.?)/ },
  { num: 8, re: /(?:สิงหาคม|ส\.?\s*ค\.?)/ },
  { num: 9, re: /(?:กันยายน|ก\.?\s*ย\.?)/ },
  { num: 10, re: /(?:ตุลาคม|ต\.?\s*ค\.?)/ },
  { num: 11, re: /(?:พฤศจิกายน|พ\.?\s*ย\.?)/ },
  { num: 12, re: /(?:ธันวาคม|ธ\.?\s*ค\.?)/ }
];

const ENG_MONTH_MAP = {
  jan: 1, january: 1,
  feb: 2, february: 2,
  mar: 3, march: 3,
  apr: 4, april: 4,
  may: 5,
  jun: 6, june: 6,
  jul: 7, july: 7,
  aug: 8, august: 8,
  sep: 9, sept: 9, september: 9,
  oct: 10, october: 10,
  nov: 11, november: 11,
  dec: 12, december: 12
};

export function detectBank(text) {
  for (const rule of BANK_RULES) {
    if (rule.re.test(text)) return rule.name;
  }
  if (/(ใบเสร็จ|receipt|tax\s*invoice|ใบกำกับภาษี)/i.test(text)) {
    return 'ใบเสร็จ';
  }
  return 'สลิปธนาคาร';
}

export function normalizeYearToCE(rawYear) {
  let y = parseInt(String(rawYear), 10);
  if (Number.isNaN(y)) return new Date().getFullYear();
  if (y >= 2400) return y - 543; // 2569 -> 2026
  if (y >= 1900 && y <= 2100) return y; // 2026 -> 2026
  if (y >= 50 && y < 100) return 2500 + y - 543; // 69 -> 2569 -> 2026
  if (y >= 0 && y < 50) return 2000 + y; // 26 -> 2026
  return new Date().getFullYear();
}

export function extractDate(text) {
  // Normalize Thai numerals to Arabic numerals
  const clean = normalizeThaiDigits(text);

  // 1. Thai text month: e.g., 29 ธ.ค. 69, 29 ธ.ค. 2569, 29 ธันวาคม 2569
  for (const m of THAI_MONTH_MAP) {
    const pattern = new RegExp(`(\\d{1,2})\\s*${m.re.source}\\s*(?:พ\\.ศ\\.\\s*)?(\\d{2,4})`, 'i');
    const match = clean.match(pattern);
    if (match) {
      const day = parseInt(match[1], 10);
      const year = normalizeYearToCE(match[2]);
      if (day >= 1 && day <= 31) {
        return `${year}-${String(m.num).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
      }
    }
  }

  // 2. English text month: e.g., 29 Dec 2026, 29 DEC 69
  const engMatch = clean.match(/\b(\d{1,2})\s+(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*,?\s*(\d{2,4})\b/i);
  if (engMatch) {
    const day = parseInt(engMatch[1], 10);
    const month = ENG_MONTH_MAP[engMatch[2].toLowerCase()];
    const year = normalizeYearToCE(engMatch[3]);
    if (day >= 1 && day <= 31 && month) {
      return `${year}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 3. Numeric DD/MM/YYYY or DD-MM-YYYY
  const numMatch = clean.match(/\b(\d{1,2})[\/\-](\d{1,2})[\/\-](\d{2,4})\b/);
  if (numMatch) {
    const d = parseInt(numMatch[1], 10);
    const m = parseInt(numMatch[2], 10);
    const y = normalizeYearToCE(numMatch[3]);
    if (d >= 1 && d <= 31 && m >= 1 && m <= 12) {
      return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
    }
  }

  // 4. ISO YYYY-MM-DD
  const isoMatch = clean.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    return `${isoMatch[1]}-${isoMatch[2]}-${isoMatch[3]}`;
  }

  return todayISO();
}

export function extractTime(text) {
  const clean = normalizeThaiDigits(text);
  // Look for HH:MM(:SS)? with optional น. or AM/PM
  const matches = [...clean.matchAll(/\b([01]?\d|2[0-3])[:\.]([0-5]\d)(?::[0-5]\d)?\s*(น\.?|AM|PM)?/gi)];
  for (const m of matches) {
    // Avoid matching amounts like 12.50 บาท (if dot separator & no น. & followed by บาท)
    const full = m[0];
    const after = clean.slice(m.index + full.length, m.index + full.length + 10);
    if (full.includes('.') && !m[3] && /^\s*(บาท|thb)/i.test(after)) continue;

    let hh = parseInt(m[1], 10);
    const mm = m[2];
    const suffix = (m[3] || '').toUpperCase();
    if (suffix === 'PM' && hh < 12) hh += 12;
    if (suffix === 'AM' && hh === 12) hh = 0;
    return `${String(hh).padStart(2, '0')}:${mm}`;
  }
  return nowTimeHHMM();
}

export function extractAmount(text) {
  const clean = normalizeThaiDigits(text);
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const amountRegex = /([\d,]+(?:\.\d{2}))/g;
  const isFeeLine = (line) => /(ค่าธรรมเนียม|fee|ส่วนลด|discount|เงินทอน|change|รับเงิน|cash\s*tendered)/i.test(line);
  const isAccountLine = (line) => /(xxx|x-\d|\d{3}-\d-\d{5}|พร้อมเพย์\s*\d{3}|บัญชีเลขที่)/i.test(line);

  // Priority 1: Explicit labeled amount line (จำนวนเงิน, จำนวน, ยอดเงิน, ยอดชำระ, รวมทั้งสิ้น, Amount, Total)
  const labelRe = /(จำนวนเงิน|จำนวน|ยอดเงิน|ยอดโอน|ยอดชำระ|รวมทั้งสิ้น|ยอดสุทธิ|สุทธิ|amount|total|net\s*total)/i;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (isFeeLine(line)) continue;
    if (labelRe.test(line)) {
      const sameLineNums = [...line.matchAll(amountRegex)].map((m) => parseFloat(m[1].replace(/,/g, '')));
      const valid = sameLineNums.filter((n) => n > 0 && n < 100_000_000);
      if (valid.length > 0) return valid[valid.length - 1];

      // Sometimes the amount is on the immediately following line
      if (i + 1 < lines.length && !isFeeLine(lines[i + 1])) {
        const nextNums = [...lines[i + 1].matchAll(amountRegex)].map((m) => parseFloat(m[1].replace(/,/g, '')));
        const validNext = nextNums.filter((n) => n > 0 && n < 100_000_000);
        if (validNext.length > 0) return validNext[0];
      }
    }
  }

  // Priority 2: Currency marker (บาท, THB, ฿) on non-fee lines
  for (const line of lines) {
    if (isFeeLine(line) || isAccountLine(line)) continue;
    const currMatch = line.match(/(?:฿|THB\s*)?([\d,]+(?:\.\d{2})?)\s*(?:บาท|THB)\b/i) ||
                      line.match(/(?:฿|THB)\s*([\d,]+(?:\.\d{2}))/i);
    if (currMatch) {
      const val = parseFloat(currMatch[1].replace(/,/g, ''));
      if (val > 0 && val < 100_000_000) return val;
    }
  }

  // Priority 3: Largest plausible decimal amount (X.XX) on non-fee, non-account lines
  let best = 0;
  for (const line of lines) {
    if (isFeeLine(line) || isAccountLine(line)) continue;
    const nums = [...line.matchAll(amountRegex)].map((m) => parseFloat(m[1].replace(/,/g, '')));
    for (const n of nums) {
      if (n > best && n < 100_000_000) best = n;
    }
  }
  return best;
}

export function extractRefId(text) {
  const clean = normalizeThaiDigits(text);
  const lines = clean.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);

  const refLabelRe = /(?:รหัสอ้างอิง|เลขที่อ้างอิง|เลขที่รายการ|รหัสธุรกรรม|หมายเลขอ้างอิง|อ้างอิง|transaction\s*id|ref\.?\s*(?:no\.?|id)?)\s*[:：#]?\s*([A-Za-z0-9\-_]{8,40})/i;
  const direct = clean.match(refLabelRe);
  if (direct && direct[1]) {
    return direct[1].replace(/[^A-Za-z0-9]/g, '').toUpperCase();
  }

  // Label on one line, code on next line
  const labelOnlyRe = /^(?:รหัสอ้างอิง|เลขที่อ้างอิง|เลขที่รายการ|รหัสธุรกรรม|หมายเลขอ้างอิง|transaction\s*id|ref\.?\s*(?:no\.?|id)?)\s*[:：]?$/i;
  for (let i = 0; i < lines.length - 1; i++) {
    if (labelOnlyRe.test(lines[i])) {
      const candidate = lines[i + 1].replace(/\s+/g, '');
      if (/^[A-Za-z0-9\-_]{8,40}$/.test(candidate)) {
        return candidate.replace(/[^A-Za-z0-9]/g, '').toUpperCase();
      }
    }
  }

  // Fallback: standalone long Thai bank transaction reference (15-30 alphanumeric chars, must contain digits)
  for (const line of lines) {
    const m = line.match(/\b(?=[A-Z0-9]*\d{6,})([A-Z0-9]{15,30})\b/);
    if (m) return m[1];
  }

  return '';
}

export function normalizeThaiDigits(str) {
  const map = { '๐': '0', '๑': '1', '๒': '2', '๓': '3', '๔': '4', '๕': '5', '๖': '6', '๗': '7', '๘': '8', '๙': '9' };
  return String(str || '').replace(/[๐-๙]/g, (ch) => map[ch] || ch);
}

export function normalizeName(name) {
  return String(name || '')
    .toLowerCase()
    .replace(/\b(mr|mrs|ms|miss|dr|khun)\.?/gi, ' ')
    .replace(/(นาย|นางสาว|นาง|น\.ส\.|ด\.ช\.|ด\.ญ\.|คุณ|ว่าที่\s*ร\.ต\.)/g, ' ')
    .replace(/[^a-z\u0E00-\u0E7F\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function matchesOwnerName(candidateText, ownerProfile) {
  if (!candidateText || !ownerProfile) return false;
  const candNorm = normalizeName(candidateText);
  if (!candNorm || candNorm.length < 2) return false;

  const targets = [
    ownerProfile.thaiName,
    ownerProfile.engName,
    ...(ownerProfile.aliases ? ownerProfile.aliases.split(/[,;\n]+/) : [])
  ]
    .map((s) => normalizeName(s))
    .filter((s) => s.length >= 2);

  for (const target of targets) {
    if (!target) continue;
    // Exact or substring match
    if (candNorm.includes(target) || target.includes(candNorm)) {
      if (candNorm.length >= 3) return true;
    }

    // Token match: handles Thai bank masking like "รุจิษยา ก." or "RUJISAYA K."
    const tTokens = target.split(' ').filter((w) => w.length >= 2);
    const cTokens = candNorm.split(' ').filter(Boolean);
    if (tTokens.length >= 1 && cTokens.length >= 1) {
      const firstName = tTokens[0];
      const lastName = tTokens[tTokens.length - 1];
      // First name matches (exact or prefix >= 4 chars)
      const firstMatches = cTokens.some(
        (ct) => ct === firstName || (firstName.length >= 4 && ct.startsWith(firstName.slice(0, 4)))
      );
      if (firstMatches) {
        if (tTokens.length === 1) return true;
        // Either surname matches full/prefix OR masked initial matches (e.g. "ก" for "เกื้อกูล")
        const lastMatches = cTokens.some(
          (ct) =>
            ct === lastName ||
            (ct.length === 1 && lastName.startsWith(ct)) ||
            (ct.length >= 2 && lastName.startsWith(ct))
        );
        if (lastMatches || cTokens.length === 1) return true;
      }
    }
  }
  return false;
}

function isNoiseLine(line) {
  return (
    !line ||
    line.length < 2 ||
    /^[\d\s\-\.\,\/:xX\*]+$/.test(line) ||
    /(โอนเงินสำเร็จ|ชำระเงินสำเร็จ|จ่ายบิลสำเร็จ|รายการสำเร็จ|completed|successful|จำนวนเงิน|ค่าธรรมเนียม|รหัสอ้างอิง|เลขที่รายการ|บันทึกช่วยจำ|สแกนตรวจสอบ|verified|ธนาคารกสิกร|ธนาคารไทยพาณิชย์|ธนาคารกรุงไทย|ธนาคารกรุงเทพ|ธนาคารกรุงศรี|ธนาคารออมสิน|ธนาคารทหารไทย|พร้อมเพย์|promptpay|บาท|thb|xxx-x)/i.test(
      line
    )
  );
}

function extractParties(text) {
  const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  let sender = '';
  let receiver = '';

  const senderRe = /^(?:จาก|ผู้โอน|บัญชีผู้โอน|from)\s*[:：]?\s*(.*)$/i;
  const receiverRe = /^(?:ไปยัง|ถึง|ผู้รับเงิน|ผู้รับโอน|ผู้รับ|ร้านค้า|ชื่อร้านค้า|บัญชีผู้รับ|ไปยังบัญชี|to|merchant|biller)\s*[:：]?\s*(.*)$/i;

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];

    const sMatch = line.match(senderRe);
    if (sMatch && !sender) {
      const inline = sMatch[1].trim();
      if (inline && !isNoiseLine(inline)) {
        sender = inline;
      } else if (i + 1 < lines.length && !isNoiseLine(lines[i + 1])) {
        sender = lines[i + 1];
      }
      continue;
    }

    const rMatch = line.match(receiverRe);
    if (rMatch && !receiver) {
      const inline = rMatch[1].trim();
      if (inline && !isNoiseLine(inline)) {
        receiver = inline;
      } else if (i + 1 < lines.length && !isNoiseLine(lines[i + 1])) {
        receiver = lines[i + 1];
      }
    }
  }

  // Fallback for slips without explicit จาก/ไปยัง labels (e.g. K PLUS layout where names appear sequentially)
  if (!sender || !receiver) {
    const nameLike = lines.filter((l) => {
      if (isNoiseLine(l)) return false;
      if (/\d{1,2}\s*(ม\.ค|ก\.พ|มี\.ค|เม\.ย|พ\.ค|มิ\.ย|ก\.ค|ส\.ค|ก\.ย|ต\.ค|พ\.ย|ธ\.ค)/i.test(l)) return false;
      if (/^(k\s*plus|scb|krungthai|ttb|mymo|truemoney|เป๋าตัง|bangkok\s*bank|krungsri)/i.test(l)) return false;
      return /[a-z\u0E00-\u0E7F]{2,}/i.test(l);
    });

    if (!sender && nameLike.length >= 1) sender = nameLike[0];
    if (!receiver && nameLike.length >= 2) receiver = nameLike[1];
  }

  // Clean trailing bank/account junk if OCR merged lines
  const cleanParty = (p) =>
    String(p || '')
      .replace(/\s*(xxx-[x\d-]+|\d{3}-\d-\d{5}-\d)\s*/gi, ' ')
      .replace(/\s+/g, ' ')
      .trim();

  return { sender: cleanParty(sender), receiver: cleanParty(receiver) };
}

export function classifyTransactionByOwner({ sender, receiver, rawText, ownerProfile, hintType }) {
  const isSenderOwner = matchesOwnerName(sender, ownerProfile);
  const isReceiverOwner = matchesOwnerName(receiver, ownerProfile);
  const isReceiptOrBill = /(ชำระบิล|จ่ายบิล|ชำระเงิน|ค่าสินค้า|ใบเสร็จ|receipt|tax\s*invoice|biller|รหัสร้านค้า|merchant)/i.test(
    rawText || ''
  );

  let type = hintType || 'expense';
  let merchant = receiver || sender || 'ไม่ระบุชื่อร้าน/ผู้รับ';
  let note = '';

  if (isReceiverOwner && !isSenderOwner) {
    type = 'income';
    merchant = sender || 'รับโอนเงิน';
  } else if (isSenderOwner && !isReceiverOwner) {
    type = 'expense';
    merchant = receiver || 'โอนเงินออก';
  } else if (isSenderOwner && isReceiverOwner) {
    type = 'expense';
    merchant = receiver || 'โอนเข้าบัญชีตนเอง';
    note = 'โอนระหว่างบัญชีตนเอง';
  } else if (isReceiptOrBill) {
    type = 'expense';
    merchant = receiver || sender || 'ชำระสินค้า/บริการ';
  } else if (hintType === 'income') {
    type = 'income';
    merchant = sender || receiver || 'รายรับ';
  }

  return { type, merchant, note, isSenderOwner, isReceiverOwner };
}

export function parseThaiSlipText(rawText, ownerProfile = {}) {
  const text = String(rawText || '').trim();
  const bank = detectBank(text);
  const date = extractDate(text);
  const time = extractTime(text);
  const amount = extractAmount(text);
  const refId = extractRefId(text);
  const { sender, receiver } = extractParties(text);

  const { type, merchant, note } = classifyTransactionByOwner({
    sender,
    receiver,
    rawText: text,
    ownerProfile
  });

  const category = guessCategory(merchant, `${note} ${text.slice(0, 200)}`, type);

  return {
    type,
    amount,
    merchant,
    sender,
    receiver,
    category,
    date,
    time,
    bank,
    refId,
    note,
    rawText: text
  };
}

export function findDuplicateTransaction(candidate, existingTransactions = []) {
  const candRef = String(candidate.refId || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();

  for (const tx of existingTransactions) {
    const txRef = String(tx.refId || '').replace(/[^A-Za-z0-9]/g, '').toUpperCase();
    if (candRef && txRef && candRef === txRef) {
      return { isDuplicate: true, reason: `Ref ID ซ้ำ (${candRef})`, matchedId: tx.id };
    }
    // Soft duplicate check when Ref ID is missing
    if (
      !candRef &&
      tx.date === candidate.date &&
      tx.time === candidate.time &&
      Math.abs(Number(tx.amount) - Number(candidate.amount)) < 0.01 &&
      tx.type === candidate.type &&
      Number(candidate.amount) > 0
    ) {
      return { isDuplicate: true, reason: 'วันที่ เวลา และยอดเงินตรงกับรายการเดิม', matchedId: tx.id };
    }
  }
  return { isDuplicate: false, reason: '', matchedId: null };
}
