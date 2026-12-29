// IndexedDB + LocalStorage Mirror + JSON Backup/Restore + Widget Summary Sync

import { currentMonthKey, todayISO } from './categories.js';

const DB_NAME = 'SlipBentoDB';
const DB_VERSION = 1;
const WIDGET_CACHE_NAME = 'slipbento-widget-v1';

const DEFAULT_SETTINGS = {
  profile: {
    thaiName: '',
    engName: '',
    aliases: ''
  },
  monthlyBudget: 15000,
  ocrEngine: 'tesseract', // 'tesseract' | 'gemini'
  geminiApiKey: '',
  theme: 'auto', // 'auto' | 'light' | 'dark'
  macrodroidWebhookUrl: '',
  autoSyncWebhook: false
};

let dbInstance = null;

export function openDB() {
  if (dbInstance) return Promise.resolve(dbInstance);
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = (event) => {
      const db = event.target.result;
      if (!db.objectStoreNames.contains('transactions')) {
        const txStore = db.createObjectStore('transactions', { keyPath: 'id' });
        txStore.createIndex('date', 'date', { unique: false });
        txStore.createIndex('refId', 'refId', { unique: false });
      }
      if (!db.objectStoreNames.contains('todos')) {
        db.createObjectStore('todos', { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('settings')) {
        db.createObjectStore('settings', { keyPath: 'key' });
      }
      if (!db.objectStoreNames.contains('shared_queue')) {
        db.createObjectStore('shared_queue', { keyPath: 'id', autoIncrement: true });
      }
    };
    req.onsuccess = () => {
      dbInstance = req.result;
      resolve(dbInstance);
    };
    req.onerror = () => reject(req.error);
  });
}

function runStore(storeName, mode, fn) {
  return openDB().then(
    (db) =>
      new Promise((resolve, reject) => {
        const tx = db.transaction(storeName, mode);
        const store = tx.objectStore(storeName);
        const result = fn(store);
        let reqValue;
        if (result && typeof result === 'object' && 'onsuccess' in result) {
          result.onsuccess = () => {
            reqValue = result.result;
          };
        }
        tx.oncomplete = () => resolve(reqValue !== undefined ? reqValue : result);
        tx.onerror = () => reject(tx.error);
      })
  );
}

// ============================================================================
// Settings
// ============================================================================

export async function getAllSettings() {
  const rows = await runStore('settings', 'readonly', (s) => s.getAll());
  const map = { ...DEFAULT_SETTINGS, profile: { ...DEFAULT_SETTINGS.profile } };
  for (const row of rows || []) {
    if (row.key === 'profile' && row.value) {
      map.profile = { ...DEFAULT_SETTINGS.profile, ...row.value };
    } else {
      map[row.key] = row.value;
    }
  }
  return map;
}

export async function setSetting(key, value) {
  await runStore('settings', 'readwrite', (s) => s.put({ key, value }));
  if (key === 'theme') {
    try {
      if (value === 'auto') localStorage.removeItem('slipbento_theme');
      else localStorage.setItem('slipbento_theme', value);
    } catch (_) {}
  }
}

// ============================================================================
// Transactions
// ============================================================================

export async function getAllTransactions() {
  const rows = await runStore('transactions', 'readonly', (s) => s.getAll());
  return (rows || []).sort((a, b) => {
    const keyA = `${a.date || '0000-00-00'} ${a.time || '00:00'} ${a.createdAt || 0}`;
    const keyB = `${b.date || '0000-00-00'} ${b.time || '00:00'} ${b.createdAt || 0}`;
    return keyB.localeCompare(keyA);
  });
}

export async function saveTransaction(txObj) {
  const now = Date.now();
  const record = {
    ...txObj,
    amount: Math.abs(Number(txObj.amount) || 0),
    createdAt: txObj.createdAt || now,
    updatedAt: now
  };
  await runStore('transactions', 'readwrite', (s) => s.put(record));
  return record;
}

export async function saveTransactionsBulk(list) {
  const db = await openDB();
  const now = Date.now();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('transactions', 'readwrite');
    const store = tx.objectStore('transactions');
    for (const item of list) {
      store.put({
        ...item,
        amount: Math.abs(Number(item.amount) || 0),
        createdAt: item.createdAt || now,
        updatedAt: now
      });
    }
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

export async function deleteTransaction(id) {
  await runStore('transactions', 'readwrite', (s) => s.delete(id));
}

export async function deleteTransactionsBulk(ids) {
  const db = await openDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('transactions', 'readwrite');
    const store = tx.objectStore('transactions');
    for (const id of ids) store.delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });
}

// ============================================================================
// To-Do (Recurring & Installments)
// ============================================================================

export async function getAllTodos() {
  const rows = await runStore('todos', 'readonly', (s) => s.getAll());
  return (rows || []).sort((a, b) => (a.dueDay || 31) - (b.dueDay || 31));
}

export async function saveTodo(todo) {
  const record = {
    ...todo,
    createdAt: todo.createdAt || Date.now(),
    updatedAt: Date.now()
  };
  await runStore('todos', 'readwrite', (s) => s.put(record));
  return record;
}

export async function deleteTodo(id) {
  await runStore('todos', 'readwrite', (s) => s.delete(id));
}

// ============================================================================
// Shared Queue (Web Share Target API)
// ============================================================================

export async function consumeSharedQueue() {
  const items = await runStore('shared_queue', 'readonly', (s) => s.getAll());
  if (!items || items.length === 0) return [];
  await runStore('shared_queue', 'readwrite', (s) => s.clear());
  return items.map((item) => {
    if (item.blob instanceof File) return item.blob;
    return new File([item.blob], item.name || `shared-${item.id}.jpg`, {
      type: item.type || 'image/jpeg'
    });
  });
}

// ============================================================================
// Export / Import JSON Backup
// ============================================================================

export async function exportFullBackup() {
  const [transactions, todos, settings] = await Promise.all([
    getAllTransactions(),
    getAllTodos(),
    getAllSettings()
  ]);
  return {
    app: 'SlipBento',
    version: 1,
    exportedAt: new Date().toISOString(),
    settings,
    transactions,
    todos
  };
}

export async function importFullBackup(payload, mode = 'merge') {
  if (!payload || typeof payload !== 'object') {
    throw new Error('ไฟล์สำรองข้อมูลไม่ถูกต้อง');
  }
  const txs = Array.isArray(payload.transactions) ? payload.transactions : [];
  const todos = Array.isArray(payload.todos) ? payload.todos : [];
  const db = await openDB();

  await new Promise((resolve, reject) => {
    const tx = db.transaction(['transactions', 'todos', 'settings'], 'readwrite');
    const txStore = tx.objectStore('transactions');
    const todoStore = tx.objectStore('todos');
    const setStore = tx.objectStore('settings');

    if (mode === 'replace') {
      txStore.clear();
      todoStore.clear();
    }

    for (const item of txs) {
      if (item && item.id) txStore.put(item);
    }
    for (const td of todos) {
      if (td && td.id) todoStore.put(td);
    }
    if (payload.settings && typeof payload.settings === 'object') {
      for (const [key, value] of Object.entries(payload.settings)) {
        // Don't accidentally wipe existing API key if backup has empty string in merge mode
        if (mode === 'merge' && key === 'geminiApiKey' && !value) continue;
        setStore.put({ key, value });
      }
    }

    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
  });

  return { transactionsCount: txs.length, todosCount: todos.length };
}

// ============================================================================
// Widget Summary (KWGT / MacroDroid) + CacheStorage & Optional Webhook Sync
// ============================================================================

export function computeWidgetSummary(transactions, todos, settings) {
  const monthPrefix = currentMonthKey(); // YYYY-MM
  const today = todayISO();

  let totalIncome = 0;
  let totalExpense = 0;
  let monthlyIncome = 0;
  let monthlyExpense = 0;
  let todayExpense = 0;

  for (const tx of transactions) {
    const amt = Number(tx.amount || 0);
    const isMonth = String(tx.date || '').startsWith(monthPrefix);
    const isToday = tx.date === today;

    if (tx.type === 'income') {
      totalIncome += amt;
      if (isMonth) monthlyIncome += amt;
    } else {
      totalExpense += amt;
      if (isMonth) monthlyExpense += amt;
      if (isToday) todayExpense += amt;
    }
  }

  const monthlyBudget = Number(settings.monthlyBudget || 15000);
  const remainingBudget = monthlyBudget - monthlyExpense;
  const budgetUsedPct = monthlyBudget > 0 ? Math.round((monthlyExpense / monthlyBudget) * 100) : 0;

  let upcomingTodosCount = 0;
  let upcomingTodosAmount = 0;
  for (const td of todos) {
    if (td.kind === 'installment') {
      const doneAll = Number(td.paidMonths || 0) >= Number(td.totalMonths || 1);
      const paidThisMonth = Boolean(td.paidMonthsMap && td.paidMonthsMap[monthPrefix]);
      if (!doneAll && !paidThisMonth) {
        upcomingTodosCount++;
        upcomingTodosAmount += Number(td.monthlyAmount || 0);
      }
    } else {
      const paidThisMonth = Boolean(td.paidMonthsMap && td.paidMonthsMap[monthPrefix]);
      if (!paidThisMonth) {
        upcomingTodosCount++;
        upcomingTodosAmount += Number(td.monthlyAmount || 0);
      }
    }
  }

  return {
    app: 'SlipBento',
    ownerThai: settings.profile?.thaiName || '',
    ownerEng: settings.profile?.engName || '',
    currency: 'THB',
    month: monthPrefix,
    netBalance: Number((totalIncome - totalExpense).toFixed(2)),
    totalIncome: Number(totalIncome.toFixed(2)),
    totalExpense: Number(totalExpense.toFixed(2)),
    monthlyIncome: Number(monthlyIncome.toFixed(2)),
    monthlyExpense: Number(monthlyExpense.toFixed(2)),
    monthlyBudget: Number(monthlyBudget.toFixed(2)),
    remainingBudget: Number(remainingBudget.toFixed(2)),
    budgetUsedPct,
    todayExpense: Number(todayExpense.toFixed(2)),
    upcomingTodosCount,
    upcomingTodosAmount: Number(upcomingTodosAmount.toFixed(2)),
    transactionCount: transactions.length,
    updatedAt: new Date().toISOString()
  };
}

export function formatWidgetSummaryText(s) {
  const fmt = (n) => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return [
    `ยอดคงเหลือสุทธิ: ฿${fmt(s.netBalance)}`,
    `รายรับรวม: +฿${fmt(s.totalIncome)}`,
    `รายจ่ายรวม: -฿${fmt(s.totalExpense)}`,
    `ใช้จ่ายเดือนนี้: ฿${fmt(s.monthlyExpense)} / งบ ฿${fmt(s.monthlyBudget)} (${s.budgetUsedPct}%)`,
    `งบคงเหลือ: ฿${fmt(s.remainingBudget)}`,
    `ใช้จ่ายวันนี้: ฿${fmt(s.todayExpense)}`,
    `รายการรอจ่ายเดือนนี้: ${s.upcomingTodosCount} รายการ (฿${fmt(s.upcomingTodosAmount)})`,
    `อัปเดต: ${s.updatedAt}`
  ].join('\n');
}

export async function syncWidgetSummary(transactions, todos, settings, { forceWebhook = false } = {}) {
  const summary = computeWidgetSummary(transactions, todos, settings);

  // 1. Save into LocalStorage mirror for quick reads
  try {
    localStorage.setItem('slipbento_widget_summary', JSON.stringify(summary));
  } catch (_) {}

  // 2. Write into CacheStorage so sw.js serves /widget-summary.json & /widget-summary.txt live
  if ('caches' in window) {
    try {
      const cache = await caches.open(WIDGET_CACHE_NAME);
      const res = new Response(JSON.stringify(summary, null, 2), {
        headers: { 'Content-Type': 'application/json; charset=utf-8' }
      });
      await cache.put('./widget-summary.json', res);
    } catch (_) {}
  }

  // 3. Optional MacroDroid Webhook push (if configured)
  const webhookUrl = (settings.macrodroidWebhookUrl || '').trim();
  if (webhookUrl && (forceWebhook || settings.autoSyncWebhook)) {
    try {
      const u = new URL(webhookUrl);
      u.searchParams.set('netBalance', String(summary.netBalance));
      u.searchParams.set('monthlyExpense', String(summary.monthlyExpense));
      u.searchParams.set('remainingBudget', String(summary.remainingBudget));
      u.searchParams.set('todayExpense', String(summary.todayExpense));
      u.searchParams.set('budgetUsedPct', String(summary.budgetUsedPct));
      await fetch(u.toString(), {
        method: 'POST',
        mode: 'no-cors',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(summary)
      });
    } catch (_) {
      if (forceWebhook) throw new Error('ส่งข้อมูลไปยัง Webhook ไม่สำเร็จ');
    }
  }

  return summary;
}
