// Interactive Bar Chart & Category Breakdown Data Builders for Insights

import { THAI_MONTHS_SHORT, getCategory } from './categories.js';

export function buildDailySeries(transactions, year, monthIndexZero, metric = 'expense') {
  const daysInMonth = new Date(year, monthIndexZero + 1, 0).getDate();
  const prefix = `${year}-${String(monthIndexZero + 1).padStart(2, '0')}`;
  const buckets = [];

  for (let d = 1; d <= daysInMonth; d++) {
    const key = `${prefix}-${String(d).padStart(2, '0')}`;
    buckets.push({
      key,
      label: String(d),
      fullLabel: `วันที่ ${d} ${THAI_MONTHS_SHORT[monthIndexZero]} ${year + 543}`,
      income: 0,
      expense: 0,
      count: 0,
      items: []
    });
  }

  for (const tx of transactions) {
    if (!String(tx.date || '').startsWith(prefix)) continue;
    const day = parseInt(tx.date.slice(8, 10), 10);
    if (day >= 1 && day <= daysInMonth) {
      const b = buckets[day - 1];
      const amt = Number(tx.amount || 0);
      if (tx.type === 'income') b.income += amt;
      else b.expense += amt;
      b.count++;
      b.items.push(tx);
    }
  }

  const maxVal = Math.max(
    1,
    ...buckets.map((b) => (metric === 'income' ? b.income : b.expense))
  );

  return { buckets, maxVal };
}

export function buildMonthlySeries(transactions, year, metric = 'expense') {
  const buckets = [];
  for (let m = 0; m < 12; m++) {
    const key = `${year}-${String(m + 1).padStart(2, '0')}`;
    buckets.push({
      key,
      label: THAI_MONTHS_SHORT[m],
      fullLabel: `${THAI_MONTHS_SHORT[m]} ${year + 543}`,
      income: 0,
      expense: 0,
      count: 0,
      items: []
    });
  }

  const yearPrefix = `${year}-`;
  for (const tx of transactions) {
    if (!String(tx.date || '').startsWith(yearPrefix)) continue;
    const m = parseInt(tx.date.slice(5, 7), 10);
    if (m >= 1 && m <= 12) {
      const b = buckets[m - 1];
      const amt = Number(tx.amount || 0);
      if (tx.type === 'income') b.income += amt;
      else b.expense += amt;
      b.count++;
      b.items.push(tx);
    }
  }

  const maxVal = Math.max(
    1,
    ...buckets.map((b) => (metric === 'income' ? b.income : b.expense))
  );

  return { buckets, maxVal };
}

export function buildCategoryBreakdown(transactions, periodPrefix, metric = 'expense') {
  const map = new Map();
  let total = 0;

  for (const tx of transactions) {
    if (periodPrefix && !String(tx.date || '').startsWith(periodPrefix)) continue;
    if (tx.type !== metric) continue;
    const amt = Number(tx.amount || 0);
    total += amt;
    const catId = tx.category || 'other';
    if (!map.has(catId)) {
      map.set(catId, { category: getCategory(catId), amount: 0, count: 0 });
    }
    const entry = map.get(catId);
    entry.amount += amt;
    entry.count++;
  }

  const rows = [...map.values()]
    .sort((a, b) => b.amount - a.amount)
    .map((r) => ({
      ...r,
      pct: total > 0 ? Math.round((r.amount / total) * 100) : 0
    }));

  return { rows, total };
}
