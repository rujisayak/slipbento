import assert from 'node:assert/strict';
import {
  parseThaiSlipText,
  findDuplicateTransaction,
  normalizeYearToCE
} from '../js/slipParser.js';

const owner = {
  thaiName: 'รุจิษยา เกื้อกูล',
  engName: 'RUJISAYA KUEKOOL',
  aliases: 'รุจิษยา ก., RUJISAYA K.'
};

// 1. K PLUS Expense Slip (2-digit Buddhist year, masked Thai name, fee line ignored)
{
  const slip = `
    K PLUS
    โอนเงินสำเร็จ
    29 ธ.ค. 69 09:15 น.
    นาย รุจิษยา ก.
    ธ.กสิกรไทย xxx-x-x1234-x
    Café Amazon สาขาเซ็นทรัล
    พร้อมเพย์ 081-xxx-9999
    เลขที่รายการ: 01691229091522BOR01234
    จำนวน: 125.00 บาท
    ค่าธรรมเนียม: 0.00 บาท
  `;
  const r = parseThaiSlipText(slip, owner);
  assert.equal(r.bank, 'K PLUS');
  assert.equal(r.date, '2026-12-29');
  assert.equal(r.time, '09:15');
  assert.equal(r.amount, 125);
  assert.equal(r.type, 'expense');
  assert.equal(r.category, 'food');
  assert.equal(r.refId, '01691229091522BOR01234');
  assert.match(r.merchant, /Amazon/i);
}

// 2. SCB Income Slip (English owner name as receiver -> auto income)
{
  const slip = `
    SCB EASY
    โอนเงินสำเร็จ
    28 ธ.ค. 2569 - 14:32
    รหัสอ้างอิง: 202612281432SCB998811
    จาก
    บริษัท เทคไทย จำกัด
    ไปยัง
    MS. RUJISAYA KUEKOOL
    จำนวนเงิน 42,500.00 บาท
    ค่าธรรมเนียม 0.00 บาท
  `;
  const r = parseThaiSlipText(slip, owner);
  assert.equal(r.bank, 'SCB');
  assert.equal(r.date, '2026-12-28');
  assert.equal(r.time, '14:32');
  assert.equal(r.amount, 42500);
  assert.equal(r.type, 'income');
  assert.equal(r.refId, '202612281432SCB998811');
  assert.match(r.merchant, /เทคไทย/);
}

// 3. Krungthai NEXT + PromptPay + Thai full month
{
  const slip = `
    Krungthai NEXT
    โอนเงินสำเร็จ
    15 พฤศจิกายน 2569 18:45 น.
    จาก: นางสาว รุจิษยา เกื้อกูล
    ไปยัง: PTT Station บางนา
    จำนวนเงิน 1,200.50 บาท
    เลขที่อ้างอิง A202611151845KTB776
  `;
  const r = parseThaiSlipText(slip, owner);
  assert.equal(r.bank, 'กรุงไทย');
  assert.equal(r.date, '2026-11-15');
  assert.equal(r.time, '18:45');
  assert.equal(r.amount, 1200.5);
  assert.equal(r.type, 'expense');
  assert.equal(r.category, 'transport');
  assert.equal(r.refId, 'A202611151845KTB776');
}

// 4. TrueMoney Wallet Slip
{
  const slip = `
    TrueMoney
    จ่ายเงินสำเร็จ
    29/12/2569 20:10
    จาก รุจิษยา เกื้อกูล
    ร้านค้า 7-Eleven CP ALL
    จำนวนเงิน 89.00 บาท
    เลขที่รายการ 500028492018471
  `;
  const r = parseThaiSlipText(slip, owner);
  assert.equal(r.bank, 'TrueMoney');
  assert.equal(r.date, '2026-12-29');
  assert.equal(r.time, '20:10');
  assert.equal(r.amount, 89);
  assert.equal(r.type, 'expense');
  assert.equal(r.category, 'food');
  assert.equal(r.refId, '500028492018471');
}

// 5. Duplicate Detection via Ref ID
{
  const existing = [
    { id: 'tx_1', refId: '01691229091522BOR01234', date: '2026-12-29', time: '09:15', amount: 125, type: 'expense' }
  ];
  const dup = findDuplicateTransaction({ refId: '01691229091522bor01234', amount: 125 }, existing);
  assert.equal(dup.isDuplicate, true);

  const unique = findDuplicateTransaction({ refId: 'NEWREF99999999', amount: 125 }, existing);
  assert.equal(unique.isDuplicate, false);
}

// 6. Year normalization checks
assert.equal(normalizeYearToCE('2569'), 2026);
assert.equal(normalizeYearToCE('69'), 2026);
assert.equal(normalizeYearToCE('2026'), 2026);
assert.equal(normalizeYearToCE('26'), 2026);

console.log('✅ All Thai slip parser & duplicate detection tests passed!');
