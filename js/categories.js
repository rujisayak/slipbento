// Categories, Thai Date/Currency Formatters & Smart Category Classifier

export const CATEGORIES = [
  { id: 'food', label: 'อาหาร & เครื่องดื่ม', icon: '🍜', color: '#f59e0b', type: 'expense' },
  { id: 'shopping', label: 'ช้อปปิ้ง & ของใช้', icon: '🛍️', color: '#ec4899', type: 'expense' },
  { id: 'transport', label: 'เดินทาง & น้ำมัน', icon: '🚗', color: '#3b82f6', type: 'expense' },
  { id: 'bills', label: 'บิล & ค่าบ้าน/ไฟ/เน็ต', icon: '🧾', color: '#8b5cf6', type: 'expense' },
  { id: 'health', label: 'สุขภาพ & ยา', icon: '💊', color: '#10b981', type: 'expense' },
  { id: 'entertainment', label: 'บันเทิง & สมาชิก', icon: '🎬', color: '#ef4444', type: 'expense' },
  { id: 'installment', label: 'ผ่อนชำระ / บัตรเครดิต', icon: '💳', color: '#f97316', type: 'expense' },
  { id: 'transfer', label: 'โอนเงิน / ครอบครัว', icon: '💸', color: '#06b6d4', type: 'both' },
  { id: 'salary', label: 'เงินเดือน / รายรับ', icon: '💰', color: '#22c55e', type: 'income' },
  { id: 'other', label: 'อื่นๆ', icon: '📦', color: '#64748b', type: 'both' }
];

export const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export const THAI_MONTHS = [
  'มกราคม', 'กุมภาพันธ์', 'มีนาคม', 'เมษายน', 'พฤษภาคม', 'มิถุนายน',
  'กรกฎาคม', 'สิงหาคม', 'กันยายน', 'ตุลาคม', 'พฤศจิกายน', 'ธันวาคม'
];

export const THAI_MONTHS_SHORT = [
  'ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.',
  'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'
];

export function getCategory(id) {
  return CATEGORY_MAP[id] || CATEGORY_MAP.other;
}

export function formatCurrency(amount, { showSign = false, decimals = 2 } = {}) {
  const num = Number(amount || 0);
  const abs = Math.abs(num);
  const formatted = abs.toLocaleString('th-TH', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals
  });
  if (showSign) {
    if (num > 0) return `+฿${formatted}`;
    if (num < 0) return `-฿${formatted}`;
  } else if (num < 0) {
    return `-฿${formatted}`;
  }
  return `฿${formatted}`;
}

export function formatCompactCurrency(amount) {
  const num = Number(amount || 0);
  const abs = Math.abs(num);
  const sign = num < 0 ? '-' : '';
  if (abs >= 1_000_000) return `${sign}฿${(abs / 1_000_000).toFixed(2)}M`;
  if (abs >= 100_000) return `${sign}฿${(abs / 1_000).toFixed(1)}k`;
  return `${sign}฿${abs.toLocaleString('th-TH', { minimumFractionDigits: 0, maximumFractionDigits: 0 })}`;
}

export function todayISO() {
  const d = new Date();
  const yyyy = d.getFullYear();
  const mm = String(d.getMonth() + 1).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}`;
}

export function nowTimeHHMM() {
  const d = new Date();
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export function currentMonthKey() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
}

export function formatThaiDate(isoDate) {
  if (!isoDate) return '-';
  const parts = String(isoDate).split('-');
  if (parts.length !== 3) return isoDate;
  const y = parseInt(parts[0], 10);
  const m = parseInt(parts[1], 10);
  const d = parseInt(parts[2], 10);
  if (!y || !m || !d) return isoDate;
  return `${d} ${THAI_MONTHS_SHORT[m - 1] || ''} ${y + 543}`;
}

export function formatThaiMonthYear(year, monthIndexZeroBased) {
  return `${THAI_MONTHS[monthIndexZeroBased] || ''} ${year + 543}`;
}

const KEYWORD_RULES = [
  {
    id: 'food',
    re: /(7-?eleven|เซเว่น|cp\s*all|amazon|อเมซอน|starbucks|สตาร์บัค|cafe|คาเฟ่|กาแฟ|coffee|lineman|grab\s*food|grabfood|foodpanda|robinhood|mk\s|kfc|mcdonald|pizza|shabu|ชาบู|หมูกระทะ|ก๋วยเตี๋ยว|ข้าว|อาหาร|เบเกอรี่|bakery|ชาไข่มุก|s&p|swensen|after\s*you|bar\s*b\s*q|suki|สุกี้|sizzler|bonchon|punthai|พันธุ์ไทย|inthanin|อินทนิล|mixue)/i
  },
  {
    id: 'transport',
    re: /(ptt|ปตท|bangchak|บางจาก|shell|เชลล์|caltex|esso|susco|bts|mrt|bem|ทางด่วน|easy\s*pass|m-?flow|grab\s*car|bolt|taxi|แท็กซี่|วิน|น้ำมัน|เติมน้ำมัน|จอดรถ|parking|airasia|nok\s*air|thai\s*airways|vietjet)/i
  },
  {
    id: 'shopping',
    re: /(shopee|lazada|tiktok\s*shop|lotus|โลตัส|big\s*c|บิ๊กซี|makro|แม็คโคร|tops|ท็อปส์|central|เซ็นทรัล|robinson|the\s*mall|เดอะมอลล์|ikea|uniqlo|homepro|โฮมโปร|watson|วัตสัน|boots|eveandboy|mr\.?\s*diy|miniso|decathlon|apple\s*store|advice|jib|banana)/i
  },
  {
    id: 'bills',
    re: /(การไฟฟ้า|mea|pea|การประปา|mwa|pwa|ais|true\s*corp|dtac|nt\s|3bb|ค่าไฟ|ค่าน้ำ|ค่าเน็ต|ค่าโทรศัพท์|ค่าเช่า|คอนโด|หอพัก|ส่วนกลาง|ประกัน|insurance|fwd|aia|เมืองไทยประกัน|ไทยประกันชีวิต)/i
  },
  {
    id: 'health',
    re: /(โรงพยาบาล|hospital|คลินิก|clinic|ร้านยา|pharmacy|fascino|ทันตกรรม|dental|หมอ|แพทย์|lab|แล็บ)/i
  },
  {
    id: 'entertainment',
    re: /(netflix|spotify|youtube|disney|icloud|google\s*one|apple\.com\/bill|major\s*cineplex|sf\s*cinema|steam|playstation|nintendo|game|เกม|คอนเสิร์ต|ticketmelon|thaiticket)/i
  },
  {
    id: 'installment',
    re: /(บัตรเครดิต|credit\s*card|ktc|first\s*choice|aeon|อิออน|uob|ttb\s*so|scb\s*cardx|cardx|ผ่อน|สินเชื่อ|spaylater|paynext|ค่างวด)/i
  },
  {
    id: 'salary',
    re: /(เงินเดือน|salary|payroll|โบนัส|bonus|ค่าจ้าง|ปันผล|dividend|คืนเงิน|refund|cashback)/i
  }
];

export function guessCategory(merchant = '', note = '', type = 'expense') {
  const haystack = `${merchant} ${note}`;
  if (type === 'income') {
    if (/(เงินเดือน|salary|payroll|โบนัส|bonus|ค่าจ้าง|ปันผล|dividend)/i.test(haystack)) {
      return 'salary';
    }
    return 'transfer';
  }
  for (const rule of KEYWORD_RULES) {
    if (rule.re.test(haystack)) return rule.id;
  }
  return 'transfer';
}

export function uid(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

export function escapeHTML(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}
