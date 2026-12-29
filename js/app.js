// SlipBento Main Application Controller

import {
  CATEGORIES,
  THAI_MONTHS,
  currentMonthKey,
  escapeHTML,
  formatCompactCurrency,
  formatCurrency,
  formatThaiDate,
  formatThaiMonthYear,
  getCategory,
  nowTimeHHMM,
  todayISO,
  uid
} from './categories.js';
import {
  computeWidgetSummary,
  consumeSharedQueue,
  deleteTodo,
  deleteTransaction,
  deleteTransactionsBulk,
  exportFullBackup,
  formatWidgetSummaryText,
  getAllSettings,
  getAllTodos,
  getAllTransactions,
  importFullBackup,
  saveTodo,
  saveTransaction,
  saveTransactionsBulk,
  setSetting,
  syncWidgetSummary
} from './db.js';
import { findDuplicateTransaction } from './slipParser.js';
import { scanSlipImage } from './ocr.js';
import { buildCategoryBreakdown, buildDailySeries, buildMonthlySeries } from './charts.js';

// ============================================================================
// App State
// ============================================================================

const state = {
  tab: 'home',
  settings: null,
  transactions: [],
  todos: [],
  summary: null,
  deferredInstallPrompt: null,

  // Activity state
  activitySearch: '',
  activityFilterType: 'all', // 'all' | 'income' | 'expense'
  activityFilterCat: 'all',
  openYears: new Set(),
  openMonths: new Set(),
  selectionMode: false,
  selectedIds: new Set(),

  // Insights state
  insightsMode: 'daily', // 'daily' | 'monthly'
  insightsMetric: 'expense', // 'expense' | 'income'
  insightsYear: new Date().getFullYear(),
  insightsMonth: new Date().getMonth(), // 0..11
  selectedBarKey: null
};

// DOM References
const $ = (sel, root = document) => root.querySelector(sel);
const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// ============================================================================
// Boot & Service Worker
// ============================================================================

async function boot() {
  registerServiceWorker();
  bindGlobalEvents();

  await reloadData();
  applyTheme(state.settings.theme || 'auto');
  updateHeaderProfile();

  // Default expand current year & month in Activity
  const now = new Date();
  state.openYears.add(String(now.getFullYear()));
  state.openMonths.add(`${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`);

  renderAll();

  // Mandatory first-run owner profile setup
  if (!isOwnerProfileComplete(state.settings.profile)) {
    openProfileModal({ mandatory: true });
  } else {
    await handleLaunchParams();
  }
}

function isOwnerProfileComplete(profile) {
  return Boolean(profile && profile.thaiName?.trim() && profile.engName?.trim());
}

async function reloadData({ syncWidget = true } = {}) {
  const [settings, transactions, todos] = await Promise.all([
    getAllSettings(),
    getAllTransactions(),
    getAllTodos()
  ]);
  state.settings = settings;
  state.transactions = transactions;
  state.todos = todos;
  state.summary = computeWidgetSummary(transactions, todos, settings);

  if (syncWidget) {
    syncWidgetSummary(transactions, todos, settings).catch(() => {});
  }
}

function isStandaloneMode() {
  return (
    window.matchMedia('(display-mode: standalone)').matches ||
    window.navigator.standalone === true
  );
}

function updateInstallButtonVisibility() {
  const btn = $('#btn-install-pwa');
  if (!btn) return;
  if (isStandaloneMode()) {
    btn.classList.add('hidden');
  } else {
    btn.classList.remove('hidden');
  }
}

function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('./sw.js', { scope: './' }).catch(() => {});
  }

  if (window.__deferredInstallPrompt) {
    state.deferredInstallPrompt = window.__deferredInstallPrompt;
  }

  window.addEventListener('slipbento:install-ready', () => {
    state.deferredInstallPrompt = window.__deferredInstallPrompt;
    updateInstallButtonVisibility();
  });

  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    window.__deferredInstallPrompt = e;
    state.deferredInstallPrompt = e;
    updateInstallButtonVisibility();
  });

  window.addEventListener('appinstalled', () => {
    window.__deferredInstallPrompt = null;
    state.deferredInstallPrompt = null;
    $('#btn-install-pwa')?.classList.add('hidden');
    showToast('ติดตั้ง SlipBento ลงหน้าจอหลักแล้ว');
  });

  updateInstallButtonVisibility();
}

async function handleInstallButtonClick() {
  const promptEvent = state.deferredInstallPrompt || window.__deferredInstallPrompt;
  if (promptEvent) {
    try {
      await promptEvent.prompt();
      const choice = await promptEvent.userChoice;
      if (choice?.outcome === 'accepted') {
        window.__deferredInstallPrompt = null;
        state.deferredInstallPrompt = null;
        $('#btn-install-pwa')?.classList.add('hidden');
      }
      return;
    } catch (_) {
      // Fall through to manual guide modal
    }
  }
  await openInstallGuideModal();
}

async function openInstallGuideModal() {
  const ua = navigator.userAgent || '';
  const isInApp = /(Line\/|FBAN|FBAV|Instagram|MicroMessenger)/i.test(ua);
  const isSamsungBrowser = /SamsungBrowser/i.test(ua);
  const isSecure = window.isSecureContext;

  let swStatus = 'ไม่รองรับ';
  if ('serviceWorker' in navigator) {
    try {
      const reg = await navigator.serviceWorker.getRegistration('./');
      if (reg?.active) swStatus = 'พร้อมใช้งาน (Active)';
      else if (reg?.installing || reg?.waiting) swStatus = 'กำลังเตรียมพร้อม (ลองรีเฟรช 1 ครั้ง)';
      else swStatus = 'กำลังลงทะเบียน...';
    } catch (_) {
      swStatus = 'ตรวจสอบไม่สำเร็จ';
    }
  }

  const chromeIntentUrl = `intent://${window.location.host}${window.location.pathname}${window.location.search}#Intent;scheme=https;package=com.android.chrome;end`;

  const { root } = openModal(`
    <div class="sheet-head">
      <h3 class="sheet-title">ติดตั้งแอป SlipBento ลงเครื่อง</h3>
      <button class="sheet-close" data-close-modal type="button">×</button>
    </div>

    <div class="sheet-body">
      ${
        isInApp
          ? `<div class="review-card is-dup" style="margin-bottom:12px;">
              <strong>⚠️ คุณเปิดผ่านเบราว์เซอร์ในแอป (LINE / Facebook)</strong>
              <div style="font-size:12.5px; margin-top:4px;">เบราว์เซอร์ในแอปไม่สามารถติดตั้ง PWA ได้ กรุณากดเมนู <b>⋮</b> แล้วเลือก <b>เปิดด้วยเบราว์เซอร์อื่น (Chrome)</b></div>
            </div>`
          : ''
      }

      ${
        isSamsungBrowser
          ? `<div class="review-card is-dup" style="margin-bottom:12px;">
              <strong>💡 แนะนำสำหรับมือถือ Samsung</strong>
              <div style="font-size:12.5px; margin-top:4px;">หากต้องการฟีเจอร์ <b>กดแชร์ (Share) รูปสลิปจากแอปธนาคารเข้า SlipBento โดยตรง</b> แนะนำให้กดปุ่มด้านล่างเพื่อเปิดและติดตั้งผ่าน <b>Google Chrome</b> (Samsung Internet ไม่รองรับ Share ไฟล์รูปเข้า PWA)</div>
              <a href="${escapeHTML(chromeIntentUrl)}" class="btn btn-primary btn-sm btn-block" style="margin-top:8px; text-decoration:none;">🚀 เปิดใน Google Chrome เพื่อติดตั้งเต็มระบบ</a>
            </div>`
          : ''
      }

      <div class="card-surface" style="padding:12px 14px; margin-bottom:12px;">
        <div style="font-size:12.5px; font-weight:700; margin-bottom:6px;">สถานะความพร้อมของ PWA</div>
        <div style="font-size:12.5px; color:var(--text-secondary); display:flex; flex-direction:column; gap:4px;">
          <div>${isSecure ? '✅' : '❌'} HTTPS Secure Context: <b>${isSecure ? 'พร้อม' : 'ต้องเปิดผ่าน HTTPS'}</b></div>
          <div>${swStatus.includes('Active') ? '✅' : '⏳'} Service Worker: <b>${escapeHTML(swStatus)}</b></div>
          <div>${state.deferredInstallPrompt ? '✅' : 'ℹ️'} ตัวติดตั้งอัตโนมัติ: <b>${state.deferredInstallPrompt ? 'พร้อมกดติดตั้ง' : 'ใช้เมนูของเบราว์เซอร์ด้านล่าง'}</b></div>
        </div>
      </div>

      <div style="font-size:13px; display:flex; flex-direction:column; gap:10px;">
        <div class="card-surface" style="padding:12px 14px; margin:0; ${!isSamsungBrowser ? 'border-color:var(--primary);' : ''}">
          <div style="font-weight:800; margin-bottom:4px;">📱 Google Chrome (Android / Samsung)</div>
          <ol style="margin:0; padding-left:18px; color:var(--text-secondary);">
            <li>กดปุ่มจุด 3 จุด <b>⋮</b> มุมขวาบนของ Chrome</li>
            <li>เลือก <b>เพิ่มลงในหน้าจอหลัก (Add to Home screen)</b></li>
            <li>กด <b>ติดตั้ง (Install)</b> — หากขึ้นแค่ "สร้างทางลัด" ให้กดปุ่มรีเฟรชด้านล่าง 1 ครั้งแล้วลองใหม่</li>
          </ol>
        </div>

        <div class="card-surface" style="padding:12px 14px; margin:0; ${isSamsungBrowser ? 'border-color:var(--primary);' : ''}">
          <div style="font-weight:800; margin-bottom:4px;">🌐 Samsung Internet</div>
          <ol style="margin:0; padding-left:18px; color:var(--text-secondary);">
            <li>แตะไอคอนลูกศรลง <b>↓</b> ที่แถบ URL ด้านบน หรือกดเมนู <b>☰</b> มุมขวาล่าง</li>
            <li>เลือก <b>เพิ่มหน้าไปที่ (Add page to) → หน้าจอหลัก (Home screen)</b></li>
            <li>กด <b>ติดตั้ง (Install)</b></li>
          </ol>
        </div>

        <div class="card-surface" style="padding:12px 14px; margin:0;">
          <div style="font-weight:800; margin-bottom:4px;">💻 บนคอมพิวเตอร์ (Chrome / Edge)</div>
          <div style="color:var(--text-secondary);">คลิกไอคอนติดตั้ง <b>⊕ / ⬇</b> ที่ด้านขวาสุดของแถบ URL ด้านบน หรือเมนู ⋮ → บันทึกและแชร์ → ติดตั้ง SlipBento</div>
        </div>
      </div>

      <div class="sheet-footer">
        <button id="btn-copy-pwa-url" class="btn btn-soft" type="button" style="flex:1;">คัดลอกลิงก์</button>
        <button id="btn-reload-pwa" class="btn btn-primary" type="button" style="flex:1;">🔄 รีเฟรชหน้า</button>
      </div>
    </div>
  `);

  $('#btn-copy-pwa-url', root).addEventListener('click', async () => {
    await navigator.clipboard.writeText(window.location.href).catch(() => {});
    showToast('คัดลอกลิงก์แล้ว นำไปเปิดใน Chrome ได้เลย');
  });

  $('#btn-reload-pwa', root).addEventListener('click', () => {
    window.location.reload();
  });
}

async function handleLaunchParams() {
  const params = new URLSearchParams(window.location.search);
  const shared = params.get('shared');
  const action = params.get('action');

  if (shared || action) {
    // Clean URL without reload
    const cleanUrl = window.location.pathname;
    window.history.replaceState({}, '', cleanUrl);
  }

  if (shared === '1') {
    const files = await consumeSharedQueue();
    if (files.length > 0) {
      showToast(`ได้รับสลิปที่แชร์เข้ามา ${files.length} รูป`);
      await processSlipFiles(files);
    }
  } else if (shared === 'error') {
    showToast('ไม่สามารถรับไฟล์ที่แชร์เข้ามาได้', 'error');
  } else if (action === 'scan') {
    $('#input-slip-files').click();
  } else if (action === 'add') {
    openManualTxModal();
  } else {
    // Also check if anything is waiting in shared_queue silently
    const queued = await consumeSharedQueue();
    if (queued.length > 0) {
      showToast(`พบสลิปที่แชร์ค้างไว้ ${queued.length} รูป`);
      await processSlipFiles(queued);
    }
  }
}

// ============================================================================
// Global Events & Navigation
// ============================================================================

function bindGlobalEvents() {
  // Bottom Dock tab switching
  $$('.dock-item[data-tab]').forEach((btn) => {
    btn.addEventListener('click', () => switchTab(btn.dataset.tab));
  });

  // Center + FAB
  $('#btn-fab-plus').addEventListener('click', openPlusActionSheet);

  // Header controls
  $('#btn-profile-pill').addEventListener('click', () => openProfileModal({ mandatory: false }));
  $('#btn-settings').addEventListener('click', openSettingsModal);
  $('#btn-theme-toggle').addEventListener('click', cycleTheme);
  $('#btn-install-pwa').addEventListener('click', handleInstallButtonClick);

  // Hidden file inputs
  $('#input-slip-files').addEventListener('change', async (e) => {
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (files.length > 0) await processSlipFiles(files);
  });

  $('#input-import-json').addEventListener('change', async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    await handleImportJsonFile(file);
  });

  // Bulk selection bar buttons
  $('#btn-bulk-cancel').addEventListener('click', exitSelectionMode);
  $('#btn-bulk-select-all').addEventListener('click', selectAllFilteredActivity);
  $('#btn-bulk-delete').addEventListener('click', deleteSelectedActivity);
}

function switchTab(tab) {
  state.tab = tab;
  if (tab !== 'activity' && state.selectionMode) {
    exitSelectionMode();
  }
  $$('.dock-item[data-tab]').forEach((b) => b.classList.toggle('active', b.dataset.tab === tab));
  $$('.view').forEach((v) => v.classList.toggle('active', v.id === `view-${tab}`));
  renderActiveView();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

function renderAll() {
  updateHeaderProfile();
  renderHome();
  renderActivity();
  renderInsights();
  renderTodo();
}

function renderActiveView() {
  if (state.tab === 'home') renderHome();
  else if (state.tab === 'activity') renderActivity();
  else if (state.tab === 'insights') renderInsights();
  else if (state.tab === 'todo') renderTodo();
}

function updateHeaderProfile() {
  const thai = state.settings?.profile?.thaiName?.trim();
  const eng = state.settings?.profile?.engName?.trim();
  const hour = new Date().getHours();
  const greeting = hour < 12 ? 'สวัสดีตอนเช้า' : hour < 17 ? 'สวัสดีตอนบ่าย' : 'สวัสดีตอนเย็น';
  $('#profile-greeting').textContent = greeting;
  $('#profile-name').textContent = thai || eng || 'ตั้งค่าชื่อเจ้าของบัญชี';

  const initials = eng
    ? eng.split(/\s+/).slice(0, 2).map((w) => w[0]).join('').toUpperCase()
    : thai
      ? thai.slice(0, 2)
      : 'SB';
  $('#profile-avatar').textContent = initials || 'SB';
}

// Theme Handling
function applyTheme(theme) {
  const root = document.documentElement;
  if (theme === 'dark' || theme === 'light') {
    root.setAttribute('data-theme', theme);
  } else {
    root.removeAttribute('data-theme');
  }

  const isDarkNow =
    theme === 'dark' ||
    (theme === 'auto' && window.matchMedia('(prefers-color-scheme: dark)').matches);

  $('#icon-theme').innerHTML = isDarkNow
    ? '<path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"/>'
    : '<circle cx="12" cy="12" r="5"/><line x1="12" y1="1" x2="12" y2="3"/><line x1="12" y1="21" x2="12" y2="23"/><line x1="4.22" y1="4.22" x2="5.64" y2="5.64"/><line x1="18.36" y1="18.36" x2="19.78" y2="19.78"/><line x1="1" y1="12" x2="3" y2="12"/><line x1="21" y1="12" x2="23" y2="12"/><line x1="4.22" y1="19.78" x2="5.64" y2="18.36"/><line x1="18.36" y1="5.64" x2="19.78" y2="4.22"/>';
}

async function cycleTheme() {
  const current = state.settings.theme || 'auto';
  const next = current === 'auto' ? 'dark' : current === 'dark' ? 'light' : 'auto';
  state.settings.theme = next;
  await setSetting('theme', next);
  applyTheme(next);
  const label = next === 'dark' ? 'Dark Mode' : next === 'light' ? 'Light Mode' : 'ตามระบบมือถือ (Auto)';
  showToast(`เปลี่ยนธีมเป็น ${label}`);
}

// ============================================================================
// Toast & OCR Loader
// ============================================================================

function showToast(message, variant = 'default', duration = 3000) {
  const host = $('#toast-container');
  const el = document.createElement('div');
  el.className = `toast ${variant !== 'default' ? variant : ''}`;
  const icon = variant === 'error' ? '⚠️' : variant === 'warn' ? '⚡' : '✅';
  el.innerHTML = `<span>${icon}</span><span>${escapeHTML(message)}</span>`;
  host.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(-8px)';
    el.style.transition = 'all 0.2s ease';
    setTimeout(() => el.remove(), 220);
  }, duration);
}

function setOcrLoader(visible, { title, status, pct } = {}) {
  const el = $('#ocr-loader');
  if (!visible) {
    el.classList.add('hidden');
    return;
  }
  el.classList.remove('hidden');
  if (title) $('#ocr-loader-title').textContent = title;
  if (status) $('#ocr-loader-status').textContent = status;
  if (typeof pct === 'number') $('#ocr-loader-bar').style.width = `${Math.max(5, Math.min(100, pct))}%`;
}

// ============================================================================
// View 1: HOME
// ============================================================================

function renderHome() {
  const s = state.summary;
  const now = new Date();
  const monthTitle = formatThaiMonthYear(now.getFullYear(), now.getMonth());
  const budgetPct = Math.min(100, Math.max(0, s.budgetUsedPct));
  const budgetStateClass = s.budgetUsedPct >= 100 ? 'over' : s.budgetUsedPct >= 80 ? 'warn' : '';

  // Mini 7-day sparkline for Sky Blue Insights card
  const daily = buildDailySeries(state.transactions, now.getFullYear(), now.getMonth(), 'expense');
  const todayDay = now.getDate();
  const last7 = daily.buckets.slice(Math.max(0, todayDay - 7), todayDay);
  const max7 = Math.max(1, ...last7.map((b) => b.expense));
  const topCat = buildCategoryBreakdown(state.transactions, currentMonthKey(), 'expense').rows[0];

  const recent = state.transactions.slice(0, 6);

  const html = `
    <!-- Hero Mint Card -->
    <section class="hero-card">
      <div class="hero-top-row">
        <span class="hero-label">ยอดคงเหลือสุทธิ</span>
        <button id="btn-hero-scan" class="hero-pill" type="button">📷 สแกนสลิป</button>
      </div>
      <div class="hero-balance tabular">${formatCurrency(s.netBalance)}</div>
      <div class="hero-metrics">
        <div class="hero-metric">
          <div class="hero-metric-label">รายรับรวม</div>
          <div class="hero-metric-val tabular">+${formatCompactCurrency(s.totalIncome)}</div>
        </div>
        <div class="hero-metric">
          <div class="hero-metric-label">รายจ่ายรวม</div>
          <div class="hero-metric-val tabular">-${formatCompactCurrency(s.totalExpense)}</div>
        </div>
        <div class="hero-metric">
          <div class="hero-metric-label">งบคงเหลือ</div>
          <div class="hero-metric-val tabular ${s.remainingBudget < 0 ? 'danger' : ''}">${formatCompactCurrency(s.remainingBudget)}</div>
        </div>
      </div>
    </section>

    <!-- Budget Slider Card -->
    <section class="budget-card">
      <div class="budget-header">
        <span class="budget-title">🎯 งบประมาณเดือน${THAI_MONTHS[now.getMonth()]}</span>
        <span id="budget-slider-display" class="budget-amount-chip tabular">${formatCurrency(s.monthlyBudget, { decimals: 0 })}</span>
      </div>
      <div class="budget-bar-track">
        <div id="budget-bar-fill" class="budget-bar-fill ${budgetStateClass}" style="width: ${budgetPct}%"></div>
      </div>
      <div class="budget-slider-row">
        <input id="input-budget-slider" class="budget-slider" type="range" min="1000" max="150000" step="500" value="${Math.min(150000, Math.max(1000, s.monthlyBudget))}" aria-label="ปรับงบประมาณรายเดือน" />
      </div>
      <div class="budget-sub tabular">
        <span id="budget-used-text">ใช้ไปแล้ว ${formatCurrency(s.monthlyExpense, { decimals: 0 })} (${s.budgetUsedPct}%)</span>
        <span id="budget-rem-text">${s.remainingBudget >= 0 ? `เหลือ ${formatCurrency(s.remainingBudget, { decimals: 0 })}` : `เกินงบ ${formatCurrency(Math.abs(s.remainingBudget), { decimals: 0 })}`}</span>
      </div>
    </section>

    <!-- 2-Column Bento: Sky Blue (Insights) & Peach (To-Do) -->
    <section class="bento-grid">
      <button id="bento-go-insights" class="bento-card bento-sky" type="button">
        <div>
          <div class="bento-head">
            <span class="bento-badge">Insights</span>
            <span class="bento-icon">📊</span>
          </div>
          <div class="bento-title">รายจ่ายเดือนนี้</div>
          <div class="bento-value tabular">${formatCompactCurrency(s.monthlyExpense)}</div>
        </div>
        <div>
          <div class="mini-bars">
            ${last7.map((b, i) => {
              const h = Math.max(14, Math.round((b.expense / max7) * 100));
              return `<span class="mini-bar ${i === last7.length - 1 ? 'active' : ''}" style="height:${h}%"></span>`;
            }).join('')}
          </div>
          <div class="bento-foot" style="margin-top:6px;">${topCat ? `สูงสุด: ${topCat.category.icon} ${topCat.category.label}` : monthTitle}</div>
        </div>
      </button>

      <button id="bento-go-todo" class="bento-card bento-peach" type="button">
        <div>
          <div class="bento-head">
            <span class="bento-badge">To-Do</span>
            <span class="bento-icon">📌</span>
          </div>
          <div class="bento-title">รอจ่ายเดือนนี้</div>
          <div class="bento-value tabular">${s.upcomingTodosCount} รายการ</div>
        </div>
        <div>
          <div class="bento-foot tabular" style="font-weight:700; opacity:1;">รวม ${formatCompactCurrency(s.upcomingTodosAmount)}</div>
          <div class="bento-foot">รายจ่ายประจำ & ผ่อนชำระ</div>
        </div>
      </button>
    </section>

    <!-- Recent Activity -->
    <div class="section-header">
      <h2 class="section-title">รายการล่าสุด</h2>
      <button id="btn-home-see-all" class="section-link" type="button">ดูทั้งหมด →</button>
    </div>

    ${
      recent.length === 0
        ? `
      <div class="empty-state">
        <div class="empty-state-emoji">🧾</div>
        <h4>ยังไม่มีรายการรายรับ-รายจ่าย</h4>
        <p>กดปุ่ม + เพื่อสแกนสลิปธนาคารไทยหลายรูปพร้อมกัน หรือแชร์สลิปจากแอปธนาคารเข้ามาที่ SlipBento ได้เลย</p>
        <div style="display:flex; gap:8px; justify-content:center; flex-wrap:wrap;">
          <button id="btn-empty-scan" class="btn btn-primary btn-sm" type="button">📷 เลือกรูปสลิป</button>
          <button id="btn-empty-demo" class="btn btn-soft btn-sm" type="button">✨ ลองข้อมูลตัวอย่าง</button>
        </div>
      </div>`
        : `<div class="tx-list" id="home-recent-list">${recent.map((tx) => renderTxCardHTML(tx, { swipeable: false })).join('')}</div>`
    }
  `;

  const view = $('#view-home');
  view.innerHTML = html;

  $('#btn-hero-scan', view)?.addEventListener('click', () => $('#input-slip-files').click());
  $('#bento-go-insights', view)?.addEventListener('click', () => switchTab('insights'));
  $('#bento-go-todo', view)?.addEventListener('click', () => switchTab('todo'));
  $('#btn-home-see-all', view)?.addEventListener('click', () => switchTab('activity'));
  $('#btn-empty-scan', view)?.addEventListener('click', () => $('#input-slip-files').click());
  $('#btn-empty-demo', view)?.addEventListener('click', loadDemoData);

  // Live Budget Slider
  const slider = $('#input-budget-slider', view);
  let budgetSaveTimer = null;
  slider?.addEventListener('input', (e) => {
    const val = Number(e.target.value);
    state.settings.monthlyBudget = val;
    state.summary = computeWidgetSummary(state.transactions, state.todos, state.settings);
    const s2 = state.summary;

    $('#budget-slider-display', view).textContent = formatCurrency(val, { decimals: 0 });
    const fill = $('#budget-bar-fill', view);
    fill.style.width = `${Math.min(100, Math.max(0, s2.budgetUsedPct))}%`;
    fill.className = `budget-bar-fill ${s2.budgetUsedPct >= 100 ? 'over' : s2.budgetUsedPct >= 80 ? 'warn' : ''}`;
    $('#budget-used-text', view).textContent = `ใช้ไปแล้ว ${formatCurrency(s2.monthlyExpense, { decimals: 0 })} (${s2.budgetUsedPct}%)`;
    $('#budget-rem-text', view).textContent =
      s2.remainingBudget >= 0
        ? `เหลือ ${formatCurrency(s2.remainingBudget, { decimals: 0 })}`
        : `เกินงบ ${formatCurrency(Math.abs(s2.remainingBudget), { decimals: 0 })}`;

    // Update Hero remaining budget too
    const heroRem = view.querySelectorAll('.hero-metric-val')[2];
    if (heroRem) {
      heroRem.textContent = formatCompactCurrency(s2.remainingBudget);
      heroRem.classList.toggle('danger', s2.remainingBudget < 0);
    }

    clearTimeout(budgetSaveTimer);
    budgetSaveTimer = setTimeout(async () => {
      await setSetting('monthlyBudget', val);
      syncWidgetSummary(state.transactions, state.todos, state.settings).catch(() => {});
    }, 350);
  });

  // Tap recent item to edit
  $$('#home-recent-list .tx-item', view).forEach((el) => {
    el.addEventListener('click', () => {
      const tx = state.transactions.find((t) => t.id === el.dataset.id);
      if (tx) openManualTxModal(tx);
    });
  });
}

// ============================================================================
// View 2: ACTIVITY (Collapsible Year -> Month -> Items, Search, Filter, Swipe & Long-Press)
// ============================================================================

function getFilteredTransactions() {
  const q = state.activitySearch.trim().toLowerCase();
  return state.transactions.filter((tx) => {
    if (state.activityFilterType !== 'all' && tx.type !== state.activityFilterType) return false;
    if (state.activityFilterCat !== 'all' && tx.category !== state.activityFilterCat) return false;
    if (q) {
      const cat = getCategory(tx.category);
      const hay = `${tx.merchant || ''} ${tx.note || ''} ${tx.bank || ''} ${tx.refId || ''} ${cat.label} ${tx.amount}`.toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  });
}

function buildActivityFoldersHTML() {
  const filtered = getFilteredTransactions();

  // Group into Year -> Month -> List
  const yearMap = new Map();
  for (const tx of filtered) {
    const dateStr = tx.date || todayISO();
    const year = dateStr.slice(0, 4);
    const monthKey = dateStr.slice(0, 7); // YYYY-MM

    if (!yearMap.has(year)) {
      yearMap.set(year, { year, income: 0, expense: 0, months: new Map() });
    }
    const yObj = yearMap.get(year);
    const amt = Number(tx.amount || 0);
    if (tx.type === 'income') yObj.income += amt;
    else yObj.expense += amt;

    if (!yObj.months.has(monthKey)) {
      yObj.months.set(monthKey, { monthKey, income: 0, expense: 0, items: [] });
    }
    const mObj = yObj.months.get(monthKey);
    if (tx.type === 'income') mObj.income += amt;
    else mObj.expense += amt;
    mObj.items.push(tx);
  }

  const years = [...yearMap.values()].sort((a, b) => b.year.localeCompare(a.year));
  const isSearching = Boolean(state.activitySearch.trim());

  if (years.length === 0) {
    return `
      <div class="empty-state">
        <div class="empty-state-emoji">🔍</div>
        <h4>ไม่พบรายการที่ค้นหา</h4>
        <p>ลองเปลี่ยนคำค้นหาหรือตัวกรองรายรับ/รายจ่าย</p>
      </div>`;
  }

  return years
    .map((yObj) => {
      const yNum = parseInt(yObj.year, 10) || new Date().getFullYear();
      const isYearOpen = isSearching || state.openYears.has(yObj.year);
      const months = [...yObj.months.values()].sort((a, b) => b.monthKey.localeCompare(a.monthKey));

      return `
      <div class="folder-year ${isYearOpen ? 'open' : ''}" data-year="${yObj.year}">
        <button class="folder-year-head" type="button" data-toggle-year="${yObj.year}">
          <div class="folder-left">
            <svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
            <span class="folder-year-title">📁 ปี ${yNum + 543} (${yNum})</span>
          </div>
          <div class="folder-subtotals tabular">
            <span class="inc">+${formatCompactCurrency(yObj.income)}</span>
            <span class="exp">-${formatCompactCurrency(yObj.expense)}</span>
          </div>
        </button>
        <div class="folder-year-body">
          ${months
            .map((mObj) => {
              const mIdx = Math.max(0, Math.min(11, parseInt(mObj.monthKey.slice(5, 7), 10) - 1));
              const isMonthOpen = isSearching || state.openMonths.has(mObj.monthKey);
              return `
              <div class="folder-month ${isMonthOpen ? 'open' : ''}" data-month="${mObj.monthKey}">
                <button class="folder-month-head" type="button" data-toggle-month="${mObj.monthKey}">
                  <div class="folder-left">
                    <svg class="folder-chevron" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><polyline points="9 18 15 12 9 6"/></svg>
                    <span class="folder-month-title">${THAI_MONTHS[mIdx]}</span>
                    <span class="folder-count-badge tabular">${mObj.items.length}</span>
                  </div>
                  <div class="folder-subtotals tabular">
                    ${mObj.income > 0 ? `<span class="inc">+${formatCompactCurrency(mObj.income)}</span>` : ''}
                    ${mObj.expense > 0 ? `<span class="exp">-${formatCompactCurrency(mObj.expense)}</span>` : ''}
                  </div>
                </button>
                <div class="folder-month-body">
                  ${mObj.items.map((tx) => renderTxCardHTML(tx, { swipeable: true })).join('')}
                </div>
              </div>`;
            })
            .join('')}
        </div>
      </div>`;
    })
    .join('');
}

function bindActivityFolderEvents(foldersEl) {
  $$('[data-toggle-year]', foldersEl).forEach((btn) => {
    btn.addEventListener('click', () => {
      const y = btn.dataset.toggleYear;
      if (state.openYears.has(y)) state.openYears.delete(y);
      else state.openYears.add(y);
      btn.closest('.folder-year').classList.toggle('open');
    });
  });

  $$('[data-toggle-month]', foldersEl).forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.toggleMonth;
      if (state.openMonths.has(m)) state.openMonths.delete(m);
      else state.openMonths.add(m);
      btn.closest('.folder-month').classList.toggle('open');
    });
  });

  attachTxGestures(foldersEl);
}

function renderActivity() {
  const foldersHTML = buildActivityFoldersHTML();

  const view = $('#view-activity');
  view.innerHTML = `
    <div class="search-bar">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
      <input id="input-activity-search" type="search" placeholder="ค้นหาร้านค้า, ธนาคาร, Ref ID, โน้ต..." value="${escapeHTML(state.activitySearch)}" />
    </div>

    <div class="filter-row">
      <button class="chip ${state.activityFilterType === 'all' ? 'active' : ''}" data-filter-type="all" type="button">ทั้งหมด</button>
      <button class="chip ${state.activityFilterType === 'expense' ? 'active' : ''}" data-filter-type="expense" type="button">รายจ่าย</button>
      <button class="chip ${state.activityFilterType === 'income' ? 'active' : ''}" data-filter-type="income" type="button">รายรับ</button>
      ${CATEGORIES.map(
        (c) =>
          `<button class="chip ${state.activityFilterCat === c.id ? 'active' : ''}" data-filter-cat="${c.id}" type="button">${c.icon} ${c.label.split(' ')[0]}</button>`
      ).join('')}
    </div>

    <div class="activity-hint">
      <span>ปัดซ้ายเพื่อลบ หรือกดค้างเพื่อเลือกหลายรายการ</span>
      <button id="btn-toggle-select-mode" class="section-link" type="button" style="padding:2px 8px;">${state.selectionMode ? 'เสร็จสิ้น' : 'เลือกหลายรายการ'}</button>
    </div>

    <div id="activity-folders">${foldersHTML}</div>
  `;

  const foldersEl = $('#activity-folders', view);

  // Bind Search (updates only folder list so Thai IME typing on Android stays seamless)
  const searchInput = $('#input-activity-search', view);
  searchInput.addEventListener('input', (e) => {
    state.activitySearch = e.target.value;
    foldersEl.innerHTML = buildActivityFoldersHTML();
    bindActivityFolderEvents(foldersEl);
  });

  // Bind Filters
  $$('[data-filter-type]', view).forEach((btn) => {
    btn.addEventListener('click', () => {
      state.activityFilterType = btn.dataset.filterType;
      renderActivity();
    });
  });

  $$('[data-filter-cat]', view).forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.filterCat;
      state.activityFilterCat = state.activityFilterCat === id ? 'all' : id;
      renderActivity();
    });
  });

  // Toggle selection mode button
  $('#btn-toggle-select-mode', view).addEventListener('click', () => {
    if (state.selectionMode) exitSelectionMode();
    else {
      state.selectionMode = true;
      updateBulkBar();
      renderActivity();
    }
  });

  bindActivityFolderEvents(foldersEl);
  updateBulkBar();
}

function renderTxCardHTML(tx, { swipeable = true } = {}) {
  const cat = getCategory(tx.category);
  const isSelected = state.selectedIds.has(tx.id);
  const sign = tx.type === 'income' ? '+' : '-';

  const inner = `
    <div class="tx-item ${isSelected ? 'selected' : ''}" data-id="${tx.id}">
      ${state.selectionMode && swipeable ? `<div class="tx-check">${isSelected ? '✓' : ''}</div>` : ''}
      <div class="tx-icon" style="background:${cat.color}22;">${cat.icon}</div>
      <div class="tx-body">
        <div class="tx-merchant">${escapeHTML(tx.merchant || 'ไม่ระบุชื่อ')}</div>
        <div class="tx-sub">
          <span>${formatThaiDate(tx.date)}</span>
          ${tx.bank ? `<span class="tx-bank-pill">${escapeHTML(tx.bank)}</span>` : ''}
        </div>
      </div>
      <div class="tx-right">
        <div class="tx-amount tabular ${tx.type}">${sign}${formatCurrency(tx.amount)}</div>
        <div class="tx-time tabular">${escapeHTML(tx.time || '')}</div>
      </div>
    </div>
  `;

  if (!swipeable) return inner;

  return `
    <div class="tx-swipe-wrap" data-wrap-id="${tx.id}">
      <div class="tx-swipe-bg">
        <button class="tx-swipe-action" data-swipe-select="${tx.id}" type="button">เลือก</button>
        <button class="tx-swipe-action" data-swipe-delete="${tx.id}" type="button" style="background:rgba(0,0,0,0.28);">ลบ</button>
      </div>
      ${inner}
    </div>
  `;
}

function attachTxGestures(container) {
  $$('[data-swipe-delete]', container).forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = btn.dataset.swipeDelete;
      await deleteTransaction(id);
      await reloadData();
      renderAll();
      showToast('ลบรายการเรียบร้อยแล้ว');
    });
  });

  $$('[data-swipe-select]', container).forEach((btn) => {
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      const id = btn.dataset.swipeSelect;
      state.selectionMode = true;
      state.selectedIds.add(id);
      updateBulkBar();
      renderActivity();
    });
  });

  $$('.tx-swipe-wrap .tx-item', container).forEach((card) => {
    const id = card.dataset.id;
    let startX = 0;
    let startY = 0;
    let currentDx = 0;
    let isSwiping = false;
    let longPressTimer = null;
    let longPressed = false;

    const resetOpenSwipes = () => {
      $$('.tx-swipe-wrap .tx-item', container).forEach((other) => {
        if (other !== card) other.style.transform = '';
      });
    };

    card.addEventListener('pointerdown', (e) => {
      if (e.button !== 0 && e.pointerType === 'mouse') return;
      startX = e.clientX;
      startY = e.clientY;
      currentDx = 0;
      isSwiping = false;
      longPressed = false;

      if (!state.selectionMode) {
        longPressTimer = setTimeout(() => {
          longPressed = true;
          state.selectionMode = true;
          state.selectedIds.add(id);
          if (navigator.vibrate) navigator.vibrate(25);
          updateBulkBar();
          renderActivity();
        }, 420);
      }
    });

    card.addEventListener('pointermove', (e) => {
      const dx = e.clientX - startX;
      const dy = e.clientY - startY;
      if (Math.abs(dx) > 10 || Math.abs(dy) > 10) {
        clearTimeout(longPressTimer);
      }
      if (state.selectionMode) return;
      if (Math.abs(dx) > 14 && Math.abs(dx) > Math.abs(dy) * 1.2) {
        isSwiping = true;
        resetOpenSwipes();
        card.classList.add('swiping');
        currentDx = Math.max(-132, Math.min(0, dx));
        card.style.transform = `translateX(${currentDx}px)`;
      }
    });

    const endGesture = () => {
      clearTimeout(longPressTimer);
      card.classList.remove('swiping');
      if (isSwiping) {
        card.style.transform = currentDx < -58 ? 'translateX(-122px)' : '';
      }
    };

    card.addEventListener('pointerup', endGesture);
    card.addEventListener('pointercancel', endGesture);

    card.addEventListener('click', () => {
      if (longPressed || isSwiping) return;
      if (card.style.transform && card.style.transform !== 'translateX(0px)') {
        card.style.transform = '';
        return;
      }
      if (state.selectionMode) {
        if (state.selectedIds.has(id)) state.selectedIds.delete(id);
        else state.selectedIds.add(id);
        updateBulkBar();
        renderActivity();
      } else {
        const tx = state.transactions.find((t) => t.id === id);
        if (tx) openManualTxModal(tx);
      }
    });
  });
}

function updateBulkBar() {
  const bar = $('#bulk-bar');
  if (state.selectionMode && state.tab === 'activity') {
    bar.classList.remove('hidden');
    $('#bulk-count').textContent = `เลือก ${state.selectedIds.size} รายการ`;
  } else {
    bar.classList.add('hidden');
  }
}

function exitSelectionMode() {
  state.selectionMode = false;
  state.selectedIds.clear();
  updateBulkBar();
  renderActivity();
}

function selectAllFilteredActivity() {
  const filtered = getFilteredTransactions();
  if (state.selectedIds.size === filtered.length) {
    state.selectedIds.clear();
  } else {
    for (const tx of filtered) state.selectedIds.add(tx.id);
  }
  updateBulkBar();
  renderActivity();
}

async function deleteSelectedActivity() {
  const ids = [...state.selectedIds];
  if (ids.length === 0) {
    showToast('กรุณาเลือกรายการที่ต้องการลบ', 'warn');
    return;
  }
  if (!confirm(`ยืนยันลบรายการที่เลือกทั้งหมด ${ids.length} รายการ?`)) return;
  await deleteTransactionsBulk(ids);
  state.selectionMode = false;
  state.selectedIds.clear();
  await reloadData();
  renderAll();
  showToast(`ลบ ${ids.length} รายการเรียบร้อยแล้ว`);
}

// ============================================================================
// View 3: INSIGHTS (Interactive Daily | Monthly Bar Chart + Category Breakdown)
// ============================================================================

function renderInsights() {
  const mode = state.insightsMode;
  const metric = state.insightsMetric;
  const y = state.insightsYear;
  const m = state.insightsMonth;

  const series =
    mode === 'daily'
      ? buildDailySeries(state.transactions, y, m, metric)
      : buildMonthlySeries(state.transactions, y, metric);

  // Pick selected bucket (default to highest bar or today/current month)
  let selectedBucket = series.buckets.find((b) => b.key === state.selectedBarKey);
  if (!selectedBucket) {
    const nonZero = [...series.buckets].reverse().find((b) => (metric === 'income' ? b.income : b.expense) > 0);
    selectedBucket = nonZero || series.buckets[mode === 'daily' ? Math.min(new Date().getDate() - 1, series.buckets.length - 1) : new Date().getMonth()];
    state.selectedBarKey = selectedBucket?.key || null;
  }

  const periodPrefix = mode === 'daily' ? `${y}-${String(m + 1).padStart(2, '0')}` : `${y}-`;
  const catData = buildCategoryBreakdown(state.transactions, periodPrefix, metric);
  const periodTitle = mode === 'daily' ? formatThaiMonthYear(y, m) : `ปี ${y + 543}`;
  const selectedVal = selectedBucket ? (metric === 'income' ? selectedBucket.income : selectedBucket.expense) : 0;

  const view = $('#view-insights');
  view.innerHTML = `
    <div class="segmented">
      <button type="button" class="${mode === 'daily' ? 'active' : ''}" data-ins-mode="daily">รายวัน</button>
      <button type="button" class="${mode === 'monthly' ? 'active' : ''}" data-ins-mode="monthly">รายเดือน</button>
    </div>

    <div class="card-surface">
      <div class="chart-controls">
        <div class="period-nav">
          <button id="btn-ins-prev" type="button" aria-label="ก่อนหน้า">‹</button>
          <span class="period-label">${periodTitle}</span>
          <button id="btn-ins-next" type="button" aria-label="ถัดไป">›</button>
        </div>

        <div style="display:flex; gap:6px;">
          <button class="chip ${metric === 'expense' ? 'active' : ''}" data-ins-metric="expense" type="button" style="padding:5px 11px; font-size:12px;">รายจ่าย</button>
          <button class="chip ${metric === 'income' ? 'active' : ''}" data-ins-metric="income" type="button" style="padding:5px 11px; font-size:12px;">รายรับ</button>
        </div>
      </div>

      ${
        selectedBucket
          ? `
        <div class="chart-callout">
          <div>
            <div class="chart-callout-title">${escapeHTML(selectedBucket.fullLabel)} (${metric === 'income' ? 'รายรับ' : 'รายจ่าย'})</div>
            <div class="chart-callout-val tabular">${formatCurrency(selectedVal)}</div>
          </div>
          <div class="chart-callout-meta tabular">
            <div>${selectedBucket.count} รายการ</div>
            <div style="opacity:0.8; font-weight:600;">สุทธิ ${formatCompactCurrency(selectedBucket.income - selectedBucket.expense)}</div>
          </div>
        </div>`
          : ''
      }

      <div class="bar-chart-scroll">
        <div class="bar-chart-grid">
          ${series.buckets
            .map((b) => {
              const v = metric === 'income' ? b.income : b.expense;
              const pct = v > 0 ? Math.max(8, Math.round((v / series.maxVal) * 100)) : 3;
              const isSel = selectedBucket && b.key === selectedBucket.key;
              return `
              <button class="bar-col ${isSel ? 'selected' : ''}" type="button" data-bar-key="${b.key}" title="${b.fullLabel}: ${formatCurrency(v)}">
                <div class="bar-track">
                  <div class="bar-fill ${metric === 'income' ? 'income-mode' : ''}" style="height:${pct}%"></div>
                </div>
                <span class="bar-label tabular">${b.label}</span>
              </button>`;
            })
            .join('')}
        </div>
      </div>
      <div style="font-size:11.5px; color:var(--text-muted); text-align:center; margin-top:4px;">แตะที่แท่งกราฟเพื่อดูยอดรวมและรายการของวัน/เดือนนั้น</div>
    </div>

    ${
      selectedBucket && selectedBucket.items.length > 0
        ? `
      <div class="section-header">
        <h3 class="section-title">รายการใน ${escapeHTML(selectedBucket.fullLabel)}</h3>
      </div>
      <div class="tx-list" id="insights-bar-items" style="margin-bottom:16px;">
        ${selectedBucket.items.slice(0, 5).map((tx) => renderTxCardHTML(tx, { swipeable: false })).join('')}
      </div>`
        : ''
    }

    <div class="card-surface">
      <div class="section-header" style="margin-top:0;">
        <h3 class="section-title">สรุปหมวดหมู่ (${periodTitle})</h3>
        <span class="tabular" style="font-size:13.5px; font-weight:800;">${formatCurrency(catData.total)}</span>
      </div>

      ${
        catData.rows.length === 0
          ? `<div style="text-align:center; color:var(--text-muted); padding:16px 0; font-size:13.5px;">ยังไม่มีข้อมูล${metric === 'income' ? 'รายรับ' : 'รายจ่าย'}ในช่วงเวลานี้</div>`
          : catData.rows
              .map(
                (r) => `
              <div class="cat-row">
                <div class="cat-dot" style="background:${r.category.color}24;">${r.category.icon}</div>
                <div class="cat-info">
                  <div class="cat-top">
                    <span>${r.category.label}</span>
                    <span class="tabular">${formatCurrency(r.amount)} (${r.pct}%)</span>
                  </div>
                  <div class="cat-bar-bg">
                    <div class="cat-bar-fg" style="width:${r.pct}%; background:${r.category.color};"></div>
                  </div>
                  <div class="cat-meta tabular">${r.count} รายการ</div>
                </div>
              </div>`
              )
              .join('')
      }
    </div>
  `;

  $$('[data-ins-mode]', view).forEach((btn) => {
    btn.addEventListener('click', () => {
      state.insightsMode = btn.dataset.insMode;
      state.selectedBarKey = null;
      renderInsights();
    });
  });

  $$('[data-ins-metric]', view).forEach((btn) => {
    btn.addEventListener('click', () => {
      state.insightsMetric = btn.dataset.insMetric;
      state.selectedBarKey = null;
      renderInsights();
    });
  });

  $('#btn-ins-prev', view).addEventListener('click', () => {
    if (state.insightsMode === 'daily') {
      if (state.insightsMonth === 0) {
        state.insightsMonth = 11;
        state.insightsYear--;
      } else state.insightsMonth--;
    } else {
      state.insightsYear--;
    }
    state.selectedBarKey = null;
    renderInsights();
  });

  $('#btn-ins-next', view).addEventListener('click', () => {
    if (state.insightsMode === 'daily') {
      if (state.insightsMonth === 11) {
        state.insightsMonth = 0;
        state.insightsYear++;
      } else state.insightsMonth++;
    } else {
      state.insightsYear++;
    }
    state.selectedBarKey = null;
    renderInsights();
  });

  $$('[data-bar-key]', view).forEach((btn) => {
    btn.addEventListener('click', () => {
      state.selectedBarKey = btn.dataset.barKey;
      renderInsights();
    });
  });

  $$('#insights-bar-items .tx-item', view).forEach((el) => {
    el.addEventListener('click', () => {
      const tx = state.transactions.find((t) => t.id === el.dataset.id);
      if (tx) openManualTxModal(tx);
    });
  });
}

// ============================================================================
// View 4: TO-DO (Recurring Bills & Installments)
// ============================================================================

function renderTodo() {
  const mKey = currentMonthKey();
  const totalMonthly = state.todos.reduce((acc, td) => {
    if (td.kind === 'installment' && Number(td.paidMonths || 0) >= Number(td.totalMonths || 1)) return acc;
    return acc + Number(td.monthlyAmount || 0);
  }, 0);

  const view = $('#view-todo');
  view.innerHTML = `
    <section class="todo-hero">
      <div>
        <div style="font-size:12.5px; font-weight:700; opacity:0.8;">ภาระรายจ่ายประจำ & ผ่อนชำระ/เดือน</div>
        <div class="tabular" style="font-size:26px; font-weight:800; margin:2px 0;">${formatCurrency(totalMonthly, { decimals: 0 })}</div>
        <div style="font-size:12px; opacity:0.82;">ค้างจ่ายเดือนนี้ ${state.summary.upcomingTodosCount} รายการ (${formatCurrency(state.summary.upcomingTodosAmount, { decimals: 0 })})</div>
      </div>
      <button id="btn-add-todo" class="btn btn-primary btn-sm" type="button">+ เพิ่มรายการ</button>
    </section>

    ${
      state.todos.length === 0
        ? `
      <div class="empty-state">
        <div class="empty-state-emoji">🗓️</div>
        <h4>ยังไม่มีรายการรายจ่ายประจำหรือผ่อนชำระ</h4>
        <p>บันทึกรายการผ่อนมือถือ บัตรเครดิต ค่าห้อง ค่าเน็ต หรือสมาชิกต่างๆ เพื่อเตือนและติ๊กจ่ายในแต่ละเดือน</p>
        <button id="btn-empty-todo" class="btn btn-primary btn-sm" type="button">+ เพิ่มรายการแรก</button>
      </div>`
        : state.todos
            .map((td) => {
              const cat = getCategory(td.category);
              const isInst = td.kind === 'installment';
              const paidThisMonth = Boolean(td.paidMonthsMap && td.paidMonthsMap[mKey]);
              const paidMonths = Number(td.paidMonths || 0);
              const totalMonths = Math.max(1, Number(td.totalMonths || 1));
              const instPct = Math.min(100, Math.round((paidMonths / totalMonths) * 100));
              const isCompletedAll = isInst && paidMonths >= totalMonths;
              const remainingAmt = Math.max(0, Number(td.totalAmount || 0) - paidMonths * Number(td.monthlyAmount || 0));

              return `
              <article class="todo-card ${paidThisMonth || isCompletedAll ? 'done-month' : ''}">
                <div class="todo-top">
                  <div>
                    <div class="todo-title">
                      <span>${cat.icon}</span>
                      <span>${escapeHTML(td.title)}</span>
                      <span class="todo-tag ${isInst ? '' : 'recurring'}">${isInst ? 'ผ่อนชำระ' : 'รายจ่ายประจำ'}</span>
                    </div>
                    <div style="font-size:12px; color:var(--text-muted); margin-top:2px;">
                      ครบกำหนดทุกวันที่ ${td.dueDay || 1} ของเดือน ${paidThisMonth ? '• ✅ จ่ายเดือนนี้แล้ว' : ''}
                    </div>
                  </div>
                  <div class="todo-monthly tabular">${formatCurrency(td.monthlyAmount, { decimals: 0 })}<span style="font-size:11px; font-weight:600; color:var(--text-muted);">/ด.</span></div>
                </div>

                ${
                  isInst
                    ? `
                  <div class="todo-progress-meta tabular">
                    <span>จ่ายแล้ว ${paidMonths} / ${totalMonths} เดือน (${instPct}%)</span>
                    <span>ยอดเต็ม ${formatCurrency(td.totalAmount, { decimals: 0 })} • เหลือ ${formatCurrency(remainingAmt, { decimals: 0 })}</span>
                  </div>
                  <div class="budget-bar-track" style="margin-bottom:4px;">
                    <div class="budget-bar-fill" style="width:${instPct}%"></div>
                  </div>`
                    : ''
                }

                <div class="todo-actions">
                  <div style="display:flex; gap:6px;">
                    <button class="btn btn-soft btn-sm" data-todo-edit="${td.id}" type="button">แก้ไข</button>
                    <button class="btn btn-danger btn-sm" data-todo-del="${td.id}" type="button">ลบ</button>
                  </div>
                  ${
                    isCompletedAll
                      ? `<span style="font-size:12.5px; font-weight:800; color:var(--income);">🎉 ผ่อนครบแล้ว!</span>`
                      : `<button class="btn ${paidThisMonth ? 'btn-soft' : 'btn-mint'} btn-sm" data-todo-pay="${td.id}" type="button">
                          ${isInst ? (paidThisMonth ? 'จ่ายงวดนี้แล้ว (+1 อีกงวด)' : '✓ จ่ายงวดนี้ (+1 เดือน)') : (paidThisMonth ? 'ยกเลิกสถานะจ่าย' : '✓ ติ๊กจ่ายเดือนนี้')}
                        </button>`
                  }
                </div>
              </article>`;
            })
            .join('')
    }
  `;

  $('#btn-add-todo', view)?.addEventListener('click', () => openTodoModal());
  $('#btn-empty-todo', view)?.addEventListener('click', () => openTodoModal());

  $$('[data-todo-edit]', view).forEach((btn) => {
    btn.addEventListener('click', () => {
      const td = state.todos.find((x) => x.id === btn.dataset.todoEdit);
      if (td) openTodoModal(td);
    });
  });

  $$('[data-todo-del]', view).forEach((btn) => {
    btn.addEventListener('click', async () => {
      if (!confirm('ลบรายการ To-Do นี้?')) return;
      await deleteTodo(btn.dataset.todoDel);
      await reloadData();
      renderAll();
      showToast('ลบรายการ To-Do แล้ว');
    });
  });

  $$('[data-todo-pay]', view).forEach((btn) => {
    btn.addEventListener('click', async () => {
      const td = state.todos.find((x) => x.id === btn.dataset.todoPay);
      if (!td) return;
      await handlePayTodo(td);
    });
  });
}

async function handlePayTodo(td) {
  const mKey = currentMonthKey();
  const map = { ...(td.paidMonthsMap || {}) };

  if (td.kind === 'installment') {
    const nextPaid = Math.min(Number(td.totalMonths || 1), Number(td.paidMonths || 0) + 1);
    map[mKey] = true;
    await saveTodo({ ...td, paidMonths: nextPaid, paidMonthsMap: map });

    if (confirm(`บันทึกจ่ายงวดที่ ${nextPaid}/${td.totalMonths} ของ "${td.title}" แล้ว\n\nต้องการบันทึกรายจ่าย ฿${Number(td.monthlyAmount).toLocaleString('th-TH')} ลงใน Activity ด้วยหรือไม่?`)) {
      await saveTransaction({
        id: uid('tx'),
        type: 'expense',
        amount: Number(td.monthlyAmount || 0),
        merchant: `${td.title} (งวด ${nextPaid}/${td.totalMonths})`,
        category: td.category || 'installment',
        date: todayISO(),
        time: nowTimeHHMM(),
        bank: 'To-Do ผ่อนชำระ',
        refId: '',
        note: td.note || ''
      });
    }
    await reloadData();
    renderAll();
    showToast(`อัปเดตผ่อนชำระ ${td.title} (${nextPaid}/${td.totalMonths})`);
  } else {
    const nextState = !map[mKey];
    if (nextState) map[mKey] = true;
    else delete map[mKey];
    await saveTodo({ ...td, paidMonthsMap: map });

    if (nextState && confirm(`ติ๊กจ่าย "${td.title}" ประจำเดือนนี้แล้ว\n\nต้องการบันทึกรายจ่าย ฿${Number(td.monthlyAmount).toLocaleString('th-TH')} ลงใน Activity ด้วยหรือไม่?`)) {
      await saveTransaction({
        id: uid('tx'),
        type: 'expense',
        amount: Number(td.monthlyAmount || 0),
        merchant: td.title,
        category: td.category || 'bills',
        date: todayISO(),
        time: nowTimeHHMM(),
        bank: 'To-Do รายจ่ายประจำ',
        refId: '',
        note: td.note || ''
      });
    }
    await reloadData();
    renderAll();
    showToast(nextState ? `จ่าย ${td.title} เดือนนี้แล้ว` : `ยกเลิกสถานะจ่าย ${td.title}`);
  }
}

// ============================================================================
// Modal Helper
// ============================================================================

function openModal(html, { dismissible = true, center = false } = {}) {
  const root = $('#modal-root');
  root.classList.toggle('center-modal', center);
  root.innerHTML = `<div class="sheet">${dismissible ? '<div class="sheet-handle"></div>' : ''}${html}</div>`;
  root.classList.remove('hidden');

  const close = () => {
    root.classList.add('hidden');
    root.innerHTML = '';
  };

  if (dismissible) {
    root.onclick = (e) => {
      if (e.target === root) close();
    };
    $('[data-close-modal]', root)?.addEventListener('click', close);
  } else {
    root.onclick = null;
  }

  return { root, close };
}

// ============================================================================
// + Center FAB Action Sheet
// ============================================================================

function openPlusActionSheet() {
  const isGemini = state.settings.ocrEngine === 'gemini' && Boolean(state.settings.geminiApiKey);
  const engineLabel = isGemini ? 'Gemini AI Vision' : 'Tesseract OCR (ฟรีในเครื่อง)';

  const { root, close } = openModal(`
    <div class="sheet-head">
      <h3 class="sheet-title">เพิ่มรายการ / จัดการข้อมูล</h3>
      <button class="sheet-close" data-close-modal type="button">×</button>
    </div>
    <div class="sheet-body">
      <button id="act-pick-slips" class="action-tile" type="button">
        <div class="action-tile-icon" style="background:var(--mint-bg); color:var(--mint-text);">📷</div>
        <div>
          <div class="action-tile-title">เลือกรูปสลิปจากแกลเลอรี</div>
          <div class="action-tile-desc">รองรับหลายรูปพร้อมกัน • โหมด: ${engineLabel}</div>
        </div>
      </button>

      <button id="act-manual-add" class="action-tile" type="button">
        <div class="action-tile-icon" style="background:var(--sky-bg); color:var(--sky-text);">✏️</div>
        <div>
          <div class="action-tile-title">เพิ่มรายการด้วยตัวเอง</div>
          <div class="action-tile-desc">บันทึกรายรับหรือรายจ่าย พร้อมเลือกหมวดหมู่และวันที่</div>
        </div>
      </button>

      <button id="act-backup-widget" class="action-tile" type="button">
        <div class="action-tile-icon" style="background:var(--peach-bg); color:var(--peach-text);">💾</div>
        <div>
          <div class="action-tile-title">สำรอง / กู้คืนข้อมูล (JSON) & Widget</div>
          <div class="action-tile-desc">Export/Import JSON และเชื่อมต่อ KWGT / MacroDroid</div>
        </div>
      </button>
    </div>
  `);

  $('#act-pick-slips', root).addEventListener('click', () => {
    close();
    $('#input-slip-files').click();
  });

  $('#act-manual-add', root).addEventListener('click', () => {
    close();
    openManualTxModal();
  });

  $('#act-backup-widget', root).addEventListener('click', () => {
    close();
    openBackupAndWidgetModal();
  });
}

// ============================================================================
// Slip OCR Pipeline & Scrollable Confirmation Popup
// ============================================================================

async function processSlipFiles(files) {
  const results = [];
  const total = files.length;

  setOcrLoader(true, {
    title: `กำลังสแกนสลิป (${total} รูป)`,
    status: 'เตรียมระบบอ่านข้อความ...',
    pct: 8
  });

  try {
    for (let i = 0; i < total; i++) {
      const file = files[i];
      setOcrLoader(true, {
        title: `กำลังสแกนรูปที่ ${i + 1} จาก ${total}`,
        status: file.name || 'กำลังอ่านรูปภาพ...',
        pct: Math.round(((i) / total) * 100) + 5
      });

      const parsed = await scanSlipImage(file, state.settings, (statusText, pctStep) => {
        const overall = Math.round(((i + (pctStep || 50) / 100) / total) * 100);
        setOcrLoader(true, {
          title: `กำลังสแกนรูปที่ ${i + 1} จาก ${total}`,
          status: statusText,
          pct: overall
        });
      });

      // Check duplicate against existing DB + earlier items in this batch
      const dupCheck = findDuplicateTransaction(parsed, [...state.transactions, ...results]);
      results.push({
        ...parsed,
        tempId: uid('scan'),
        isDuplicate: dupCheck.isDuplicate,
        dupReason: dupCheck.reason,
        include: !dupCheck.isDuplicate
      });
    }
  } catch (err) {
    showToast(`เกิดข้อผิดพลาดขณะสแกน: ${err.message}`, 'error', 4500);
  } finally {
    setOcrLoader(false);
  }

  if (results.length > 0) {
    openSlipReviewModal(results);
  }
}

function openSlipReviewModal(items) {
  const dupCount = items.filter((i) => i.isDuplicate).length;

  const { root, close } = openModal(`
    <div class="sheet-head">
      <div>
        <h3 class="sheet-title">ยืนยันข้อมูลสลิป (${items.length} รายการ)</h3>
        ${dupCount > 0 ? `<div style="font-size:12px; color:var(--warning); font-weight:700;">⚠️ พบสลิปที่อาจซ้ำ ${dupCount} รายการ (เอาติ๊กออกให้อัตโนมัติ)</div>` : ''}
      </div>
      <button class="sheet-close" data-close-modal type="button">×</button>
    </div>

    <div class="review-scroll-list" id="review-list">
      ${items
        .map(
          (item, idx) => `
        <div class="review-card ${item.isDuplicate ? 'is-dup' : ''} ${!item.include ? 'unchecked' : ''}" data-idx="${idx}">
          <div class="review-top">
            <input type="checkbox" data-rev-field="include" ${item.include ? 'checked' : ''} style="width:20px; height:20px; accent-color:var(--primary);" />
            ${item.thumbnail ? `<img class="review-thumb" src="${item.thumbnail}" alt="สลิป" data-zoom-thumb="${idx}" />` : ''}
            <div style="flex:1; min-width:0;">
              <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:4px;">
                <span class="badge-bank">${escapeHTML(item.bank || 'สลิป')}</span>
                <span class="tx-bank-pill">${item.engine === 'gemini' ? '✨ Gemini AI' : '🔍 Offline OCR'}</span>
                ${item.isDuplicate ? `<span class="badge-dup">ซ้ำ: ${escapeHTML(item.dupReason)}</span>` : ''}
              </div>
              <div style="font-size:11.5px; color:var(--text-muted); white-space:nowrap; overflow:hidden; text-overflow:ellipsis;">${escapeHTML(item.fileName || '')}</div>
            </div>
          </div>

          <div class="form-grid-2" style="margin-bottom:8px;">
            <div>
              <label style="font-size:11px; color:var(--text-secondary); font-weight:700;">ประเภท</label>
              <select class="select" data-rev-field="type" style="padding:8px 10px; font-size:13.5px;">
                <option value="expense" ${item.type === 'expense' ? 'selected' : ''}>รายจ่าย (-)</option>
                <option value="income" ${item.type === 'income' ? 'selected' : ''}>รายรับ (+)</option>
              </select>
            </div>
            <div>
              <label style="font-size:11px; color:var(--text-secondary); font-weight:700;">ยอดเงิน (บาท)</label>
              <input class="input tabular" type="number" step="0.01" data-rev-field="amount" value="${item.amount || ''}" placeholder="0.00" style="padding:8px 10px; font-size:14px; font-weight:800;" />
            </div>
          </div>

          <div class="form-grid-2" style="margin-bottom:8px;">
            <div>
              <label style="font-size:11px; color:var(--text-secondary); font-weight:700;">ร้านค้า / คู่โอน</label>
              <input class="input" type="text" data-rev-field="merchant" value="${escapeHTML(item.merchant)}" style="padding:8px 10px; font-size:13.5px;" />
            </div>
            <div>
              <label style="font-size:11px; color:var(--text-secondary); font-weight:700;">หมวดหมู่</label>
              <select class="select" data-rev-field="category" style="padding:8px 10px; font-size:13.5px;">
                ${CATEGORIES.map((c) => `<option value="${c.id}" ${item.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}
              </select>
            </div>
          </div>

          <div class="form-grid-2" style="margin-bottom:8px;">
            <div>
              <label style="font-size:11px; color:var(--text-secondary); font-weight:700;">วันที่ (ค.ศ.)</label>
              <input class="input tabular" type="date" data-rev-field="date" value="${escapeHTML(item.date)}" style="padding:7px 10px; font-size:13px;" />
            </div>
            <div>
              <label style="font-size:11px; color:var(--text-secondary); font-weight:700;">เวลา</label>
              <input class="input tabular" type="time" data-rev-field="time" value="${escapeHTML(item.time)}" style="padding:7px 10px; font-size:13px;" />
            </div>
          </div>

          <div class="form-grid-2">
            <div>
              <label style="font-size:11px; color:var(--text-secondary); font-weight:700;">Ref ID (กันซ้ำ)</label>
              <input class="input tabular" type="text" data-rev-field="refId" value="${escapeHTML(item.refId)}" placeholder="รหัสอ้างอิง" style="padding:7px 10px; font-size:12px;" />
            </div>
            <div>
              <label style="font-size:11px; color:var(--text-secondary); font-weight:700;">โน้ต / ธนาคาร</label>
              <input class="input" type="text" data-rev-field="note" value="${escapeHTML(item.note)}" placeholder="บันทึกเพิ่มเติม" style="padding:7px 10px; font-size:12.5px;" />
            </div>
          </div>
        </div>`
        )
        .join('')}
    </div>

    <div class="sheet-footer">
      <button class="btn btn-soft" data-close-modal type="button" style="flex:0 0 auto;">ยกเลิก</button>
      <button id="btn-save-reviewed" class="btn btn-primary" type="button" style="flex:1;">บันทึก (${items.filter((i) => i.include).length} รายการ)</button>
    </div>
  `);

  const updateSaveLabel = () => {
    const count = items.filter((i) => i.include).length;
    $('#btn-save-reviewed', root).textContent = `บันทึก (${count} รายการ)`;
  };

  $$('.review-card', root).forEach((card) => {
    const idx = Number(card.dataset.idx);
    $$('[data-rev-field]', card).forEach((input) => {
      const field = input.dataset.revField;
      input.addEventListener('change', () => {
        if (field === 'include') {
          items[idx].include = input.checked;
          card.classList.toggle('unchecked', !input.checked);
          updateSaveLabel();
        } else if (field === 'amount') {
          items[idx].amount = Math.abs(parseFloat(input.value) || 0);
        } else {
          items[idx][field] = input.value;
        }
      });
    });

    const thumb = $('[data-zoom-thumb]', card);
    thumb?.addEventListener('click', () => {
      const win = window.open();
      if (win) win.document.write(`<img src="${items[idx].thumbnail}" style="max-width:100%;height:auto;" />`);
    });
  });

  $('#btn-save-reviewed', root).addEventListener('click', async () => {
    const toSave = items
      .filter((i) => i.include)
      .map((i) => ({
        id: uid('tx'),
        type: i.type === 'income' ? 'income' : 'expense',
        amount: Math.abs(Number(i.amount) || 0),
        merchant: (i.merchant || '').trim() || 'ไม่ระบุชื่อ',
        category: i.category || 'other',
        date: i.date || todayISO(),
        time: i.time || nowTimeHHMM(),
        bank: i.bank || 'สลิปธนาคาร',
        refId: (i.refId || '').trim().toUpperCase(),
        note: (i.note || '').trim(),
        thumbnail: i.thumbnail || ''
      }));

    if (toSave.length === 0) {
      showToast('ไม่ได้เลือกรายการใดเพื่อบันทึก', 'warn');
      return;
    }

    await saveTransactionsBulk(toSave);
    await reloadData();
    close();
    renderAll();

    const skipped = items.length - toSave.length;
    showToast(
      skipped > 0
        ? `บันทึก ${toSave.length} รายการเรียบร้อย (ข้าม ${skipped} รายการ)`
        : `บันทึก ${toSave.length} รายการเรียบร้อยแล้ว`
    );
  });
}

// ============================================================================
// Manual Transaction Add / Edit Modal
// ============================================================================

function openManualTxModal(existing = null) {
  const isEdit = Boolean(existing);
  const tx = existing || {
    type: 'expense',
    amount: '',
    merchant: '',
    category: 'food',
    date: todayISO(),
    time: nowTimeHHMM(),
    bank: 'เงินสด / กรอกเอง',
    refId: '',
    note: ''
  };

  const { root, close } = openModal(`
    <div class="sheet-head">
      <h3 class="sheet-title">${isEdit ? 'รายละเอียด / แก้ไขรายการ' : 'เพิ่มรายการด้วยตัวเอง'}</h3>
      <button class="sheet-close" data-close-modal type="button">×</button>
    </div>

    <form id="form-manual-tx" class="sheet-body">
      ${
        tx.thumbnail
          ? `<div style="text-align:center; margin-bottom:12px;"><img src="${tx.thumbnail}" alt="สลิปที่แนบ" style="max-height:140px; border-radius:14px; border:1px solid var(--border);" /></div>`
          : ''
      }

      <div class="segmented" style="margin-bottom:14px;">
        <button type="button" data-tx-type="expense" class="${tx.type === 'expense' ? 'active' : ''}">รายจ่าย (-)</button>
        <button type="button" data-tx-type="income" class="${tx.type === 'income' ? 'active' : ''}">รายรับ (+)</button>
      </div>
      <input type="hidden" name="type" value="${tx.type}" />

      <div class="field">
        <label>ยอดเงิน (บาท) *</label>
        <input class="input tabular" name="amount" type="number" step="0.01" min="0.01" required value="${tx.amount || ''}" placeholder="0.00" style="font-size:22px; font-weight:800;" />
      </div>

      <div class="field">
        <label>ชื่อร้านค้า / ผู้รับ-ผู้โอน *</label>
        <input class="input" name="merchant" type="text" required value="${escapeHTML(tx.merchant)}" placeholder="เช่น Café Amazon, 7-Eleven, เงินเดือน" />
      </div>

      <div class="form-grid-2">
        <div class="field">
          <label>หมวดหมู่</label>
          <select class="select" name="category">
            ${CATEGORIES.map((c) => `<option value="${c.id}" ${tx.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}
          </select>
        </div>
        <div class="field">
          <label>ธนาคาร / ช่องทาง</label>
          <input class="input" name="bank" type="text" value="${escapeHTML(tx.bank || '')}" placeholder="K PLUS / เงินสด" />
        </div>
      </div>

      <div class="form-grid-2">
        <div class="field">
          <label>วันที่</label>
          <input class="input tabular" name="date" type="date" required value="${escapeHTML(tx.date || todayISO())}" />
        </div>
        <div class="field">
          <label>เวลา</label>
          <input class="input tabular" name="time" type="time" value="${escapeHTML(tx.time || nowTimeHHMM())}" />
        </div>
      </div>

      <div class="form-grid-2">
        <div class="field">
          <label>รหัสอ้างอิง (Ref ID)</label>
          <input class="input tabular" name="refId" type="text" value="${escapeHTML(tx.refId || '')}" placeholder="ถ้ามี" />
        </div>
        <div class="field">
          <label>บันทึกเพิ่มเติม</label>
          <input class="input" name="note" type="text" value="${escapeHTML(tx.note || '')}" placeholder="รายละเอียดเพิ่มเติม" />
        </div>
      </div>

      <div class="sheet-footer">
        ${isEdit ? `<button id="btn-del-tx" class="btn btn-danger" type="button">ลบ</button>` : ''}
        <button class="btn btn-primary" type="submit" style="flex:1;">${isEdit ? 'บันทึกการแก้ไข' : 'บันทึกรายการ'}</button>
      </div>
    </form>
  `);

  const form = $('#form-manual-tx', root);
  $$('[data-tx-type]', form).forEach((btn) => {
    btn.addEventListener('click', () => {
      form.elements.type.value = btn.dataset.txType;
      $$('[data-tx-type]', form).forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  $('#btn-del-tx', root)?.addEventListener('click', async () => {
    if (!confirm('ยืนยันลบรายการนี้?')) return;
    await deleteTransaction(existing.id);
    await reloadData();
    close();
    renderAll();
    showToast('ลบรายการแล้ว');
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const amount = parseFloat(fd.get('amount'));
    if (!amount || amount <= 0) {
      showToast('กรุณากรอกยอดเงินที่มากกว่า 0', 'warn');
      return;
    }

    await saveTransaction({
      ...existing,
      id: existing?.id || uid('tx'),
      type: fd.get('type'),
      amount,
      merchant: String(fd.get('merchant') || '').trim(),
      category: fd.get('category'),
      bank: String(fd.get('bank') || '').trim(),
      date: fd.get('date') || todayISO(),
      time: fd.get('time') || nowTimeHHMM(),
      refId: String(fd.get('refId') || '').trim().toUpperCase(),
      note: String(fd.get('note') || '').trim()
    });

    await reloadData();
    close();
    renderAll();
    showToast(isEdit ? 'แก้ไขรายการเรียบร้อย' : 'บันทึกรายการเรียบร้อย');
  });
}

// ============================================================================
// To-Do Add / Edit Modal
// ============================================================================

function openTodoModal(existing = null) {
  const isEdit = Boolean(existing);
  const td = existing || {
    title: '',
    kind: 'installment',
    category: 'installment',
    totalAmount: '',
    totalMonths: 10,
    monthlyAmount: '',
    paidMonths: 0,
    dueDay: 1,
    note: ''
  };

  const { root, close } = openModal(`
    <div class="sheet-head">
      <h3 class="sheet-title">${isEdit ? 'แก้ไขรายจ่ายประจำ / ผ่อนชำระ' : 'เพิ่มรายจ่ายประจำ / ผ่อนชำระ'}</h3>
      <button class="sheet-close" data-close-modal type="button">×</button>
    </div>

    <form id="form-todo" class="sheet-body">
      <div class="segmented" style="margin-bottom:14px;">
        <button type="button" data-todo-kind="installment" class="${td.kind === 'installment' ? 'active' : ''}">ผ่อนชำระ</button>
        <button type="button" data-todo-kind="recurring" class="${td.kind === 'recurring' ? 'active' : ''}">รายจ่ายประจำ</button>
      </div>
      <input type="hidden" name="kind" value="${td.kind}" />

      <div class="field">
        <label>ชื่อรายการ *</label>
        <input class="input" name="title" type="text" required value="${escapeHTML(td.title)}" placeholder="เช่น ผ่อน Galaxy S25 Ultra, ค่าห้อง, ค่าเน็ตบ้าน" />
      </div>

      <div id="inst-fields" class="${td.kind === 'installment' ? '' : 'hidden'}">
        <div class="form-grid-2">
          <div class="field">
            <label>ยอดเต็ม (บาท)</label>
            <input class="input tabular" name="totalAmount" type="number" step="0.01" value="${td.totalAmount || ''}" placeholder="เช่น 35000" />
          </div>
          <div class="field">
            <label>จำนวนเดือนทั้งหมด</label>
            <input class="input tabular" name="totalMonths" type="number" min="1" max="120" value="${td.totalMonths || 10}" />
          </div>
        </div>
        <div class="field">
          <label>จ่ายไปแล้วกี่เดือน</label>
          <input class="input tabular" name="paidMonths" type="number" min="0" value="${td.paidMonths || 0}" />
        </div>
      </div>

      <div class="form-grid-2">
        <div class="field">
          <label>ยอดต่อเดือน (บาท) *</label>
          <input class="input tabular" name="monthlyAmount" type="number" step="0.01" required value="${td.monthlyAmount || ''}" placeholder="คำนวณอัตโนมัติหรือกรอกเอง" />
        </div>
        <div class="field">
          <label>ครบกำหนดทุกวันที่</label>
          <input class="input tabular" name="dueDay" type="number" min="1" max="31" value="${td.dueDay || 1}" />
        </div>
      </div>

      <div class="field">
        <label>หมวดหมู่</label>
        <select class="select" name="category">
          ${CATEGORIES.map((c) => `<option value="${c.id}" ${td.category === c.id ? 'selected' : ''}>${c.icon} ${c.label}</option>`).join('')}
        </select>
      </div>

      <div class="field">
        <label>หมายเหตุ</label>
        <input class="input" name="note" type="text" value="${escapeHTML(td.note || '')}" placeholder="เช่น บัตรเครดิต KTC 0% 10 เดือน" />
      </div>

      <div class="sheet-footer">
        <button class="btn btn-primary btn-block" type="submit">${isEdit ? 'บันทึกการแก้ไข' : 'เพิ่มรายการ To-Do'}</button>
      </div>
    </form>
  `);

  const form = $('#form-todo', root);
  const instBox = $('#inst-fields', form);

  const recalcMonthly = () => {
    if (form.elements.kind.value !== 'installment') return;
    const total = parseFloat(form.elements.totalAmount.value);
    const months = parseInt(form.elements.totalMonths.value, 10);
    if (total > 0 && months > 0) {
      form.elements.monthlyAmount.value = (total / months).toFixed(2);
    }
  };

  form.elements.totalAmount.addEventListener('input', recalcMonthly);
  form.elements.totalMonths.addEventListener('input', recalcMonthly);

  $$('[data-todo-kind]', form).forEach((btn) => {
    btn.addEventListener('click', () => {
      const k = btn.dataset.todoKind;
      form.elements.kind.value = k;
      instBox.classList.toggle('hidden', k !== 'installment');
      $$('[data-todo-kind]', form).forEach((b) => b.classList.toggle('active', b === btn));
    });
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const kind = fd.get('kind');
    const monthlyAmount = parseFloat(fd.get('monthlyAmount')) || 0;
    const totalMonths = Math.max(1, parseInt(fd.get('totalMonths'), 10) || 1);
    const totalAmount = kind === 'installment' ? parseFloat(fd.get('totalAmount')) || monthlyAmount * totalMonths : monthlyAmount;
    const paidMonths = kind === 'installment' ? Math.max(0, Math.min(totalMonths, parseInt(fd.get('paidMonths'), 10) || 0)) : 0;

    await saveTodo({
      ...existing,
      id: existing?.id || uid('todo'),
      title: String(fd.get('title') || '').trim(),
      kind,
      category: fd.get('category') || (kind === 'installment' ? 'installment' : 'bills'),
      totalAmount,
      totalMonths,
      monthlyAmount,
      paidMonths,
      dueDay: Math.max(1, Math.min(31, parseInt(fd.get('dueDay'), 10) || 1)),
      paidMonthsMap: existing?.paidMonthsMap || {},
      note: String(fd.get('note') || '').trim()
    });

    await reloadData();
    close();
    renderAll();
    showToast(isEdit ? 'อัปเดต To-Do แล้ว' : 'เพิ่มรายการ To-Do เรียบร้อย');
  });
}

// ============================================================================
// First-Run Onboarding & Owner Profile Modal (Mandatory Thai + English Name)
// ============================================================================

function openProfileModal({ mandatory = false } = {}) {
  const p = state.settings.profile || {};
  const { root, close } = openModal(
    `
    <div class="sheet-head">
      <div>
        <h3 class="sheet-title">${mandatory ? 'ยินดีต้อนรับสู่ SlipBento 🎉' : 'ข้อมูลเจ้าของบัญชี'}</h3>
        <div style="font-size:12.5px; color:var(--text-secondary); margin-top:2px;">ใช้เทียบชื่อในสลิปเพื่อแยกรายรับ-รายจ่ายอัตโนมัติ</div>
      </div>
      ${mandatory ? '' : '<button class="sheet-close" data-close-modal type="button">×</button>'}
    </div>

    <form id="form-profile" class="sheet-body">
      <div class="field">
        <label>ชื่อ-นามสกุล ภาษาไทย *</label>
        <input class="input" name="thaiName" type="text" required value="${escapeHTML(p.thaiName || '')}" placeholder="เช่น รุจิษยา เกื้อกูล" />
        <div class="field-hint">ไม่ต้องใส่คำนำหน้า (นาย/นาง/น.ส.) ระบบจะตัดให้อัตโนมัติ</div>
      </div>

      <div class="field">
        <label>ชื่อ-นามสกุล ภาษาอังกฤษ (Full Name in English) *</label>
        <input class="input" name="engName" type="text" required value="${escapeHTML(p.engName || '')}" placeholder="เช่น RUJISAYA KUEKOOL" />
      </div>

      <div class="field">
        <label>ชื่อย่อ / ชื่อเล่นบนสลิป (ไม่บังคับ)</label>
        <input class="input" name="aliases" type="text" value="${escapeHTML(p.aliases || '')}" placeholder="คั่นด้วยเครื่องหมายจุลภาค เช่น รุจิษยา ก., RUJISAYA K." />
        <div class="field-hint">ช่วยให้จับคู่สลิปที่ย่อนามสกุลได้แม่นยำขึ้น</div>
      </div>

      <div class="sheet-footer">
        <button class="btn btn-primary btn-block" type="submit">${mandatory ? 'เริ่มใช้งาน SlipBento' : 'บันทึกข้อมูลเจ้าของบัญชี'}</button>
      </div>
    </form>
  `,
    { dismissible: !mandatory, center: mandatory }
  );

  $('#form-profile', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const thaiName = String(fd.get('thaiName') || '').trim();
    const engName = String(fd.get('engName') || '').trim();
    const aliases = String(fd.get('aliases') || '').trim();

    if (!thaiName || !engName) {
      showToast('กรุณากรอกชื่อ-นามสกุลทั้งภาษาไทยและภาษาอังกฤษให้ครบถ้วน', 'warn');
      return;
    }

    const profile = { thaiName, engName, aliases };
    state.settings.profile = profile;
    await setSetting('profile', profile);
    updateHeaderProfile();
    syncWidgetSummary(state.transactions, state.todos, state.settings).catch(() => {});
    close();
    showToast('บันทึกข้อมูลเจ้าของบัญชีเรียบร้อย');
    if (mandatory) {
      await handleLaunchParams();
    }
  });
}

// ============================================================================
// Settings Modal (OCR Engine, Gemini API Key, Theme, Profile)
// ============================================================================

function openSettingsModal() {
  const s = state.settings;
  const { root, close } = openModal(`
    <div class="sheet-head">
      <h3 class="sheet-title">ตั้งค่าระบบและ OCR สแกนสลิป</h3>
      <button class="sheet-close" data-close-modal type="button">×</button>
    </div>

    <form id="form-settings" class="sheet-body">
      <div class="field">
        <label>ระบบอ่านสลิปธนาคารไทย (OCR Engine)</label>
        <select class="select" name="ocrEngine">
          <option value="tesseract" ${s.ocrEngine === 'tesseract' ? 'selected' : ''}>🔍 Tesseract.js (ฟรี ทำงานในเครื่อง tha+eng)</option>
          <option value="gemini" ${s.ocrEngine === 'gemini' ? 'selected' : ''}>✨ Gemini AI Vision (แม่นยำสูงสุด ใช้ API Key ของคุณ)</option>
        </select>
        <div class="field-hint">หากเลือก Gemini แต่ยังไม่ได้ใส่คีย์ ระบบจะสลับไปใช้ Tesseract อัตโนมัติ</div>
      </div>

      <div class="field">
        <label>Gemini API Key (เก็บไว้ในเครื่องคุณเท่านั้น)</label>
        <input class="input" name="geminiApiKey" type="password" value="${escapeHTML(s.geminiApiKey || '')}" placeholder="AIzaSy..." autocomplete="off" />
        <div class="field-hint">ขอคีย์ฟรีได้ที่ Google AI Studio — ข้อมูลส่งตรงจากมือถือคุณไปที่ Google API โดยไม่ผ่านเซิร์ฟเวอร์กลาง</div>
      </div>

      <div class="field">
        <label>ธีมสีหน้าจอ</label>
        <select class="select" name="theme">
          <option value="auto" ${s.theme === 'auto' ? 'selected' : ''}>ตามระบบมือถือ (Auto Light/Dark)</option>
          <option value="light" ${s.theme === 'light' ? 'selected' : ''}>Light Mode (Bento Pastel)</option>
          <option value="dark" ${s.theme === 'dark' ? 'selected' : ''}>Dark Mode (AMOLED Green-Black)</option>
        </select>
      </div>

      <div style="display:flex; gap:8px; margin-top:12px;">
        <button id="btn-set-profile" class="btn btn-soft btn-sm" type="button" style="flex:1;">👤 แก้ไขชื่อเจ้าของบัญชี</button>
        <button id="btn-set-backup" class="btn btn-soft btn-sm" type="button" style="flex:1;">💾 Backup & KWGT</button>
      </div>

      <div class="sheet-footer">
        <button class="btn btn-primary btn-block" type="submit">บันทึกการตั้งค่า</button>
      </div>
    </form>
  `);

  $('#btn-set-profile', root).addEventListener('click', () => {
    close();
    openProfileModal({ mandatory: false });
  });

  $('#btn-set-backup', root).addEventListener('click', () => {
    close();
    openBackupAndWidgetModal();
  });

  $('#form-settings', root).addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.target);
    const ocrEngine = fd.get('ocrEngine');
    const geminiApiKey = String(fd.get('geminiApiKey') || '').trim();
    const theme = fd.get('theme');

    state.settings.ocrEngine = ocrEngine;
    state.settings.geminiApiKey = geminiApiKey;
    state.settings.theme = theme;

    await Promise.all([
      setSetting('ocrEngine', ocrEngine),
      setSetting('geminiApiKey', geminiApiKey),
      setSetting('theme', theme)
    ]);

    applyTheme(theme);
    close();
    showToast('บันทึกการตั้งค่าเรียบร้อยแล้ว');
  });
}

// ============================================================================
// Backup / Restore JSON & KWGT / MacroDroid Widget Modal
// ============================================================================

function openBackupAndWidgetModal() {
  const s = state.summary;
  const widgetJsonStr = JSON.stringify(s, null, 2);
  const widgetTxtStr = formatWidgetSummaryText(s);
  const baseUrl = new URL('./', window.location.href).href;
  const jsonEndpoint = `${baseUrl}widget-summary.json`;
  const txtEndpoint = `${baseUrl}widget-summary.txt`;

  const { root, close } = openModal(`
    <div class="sheet-head">
      <h3 class="sheet-title">สำรองข้อมูล & เชื่อมต่อ Widget</h3>
      <button class="sheet-close" data-close-modal type="button">×</button>
    </div>

    <div class="sheet-body">
      <h4 style="margin:0 0 8px; font-size:14px;">1. สำรอง / กู้คืนข้อมูลทั้งหมด (JSON)</h4>
      <div style="display:flex; gap:8px; margin-bottom:16px;">
        <button id="btn-export-json" class="btn btn-mint btn-sm" type="button" style="flex:1;">⬇️ Export JSON</button>
        <button id="btn-import-json" class="btn btn-soft btn-sm" type="button" style="flex:1;">⬆️ Import JSON</button>
      </div>

      <h4 style="margin:0 0 6px; font-size:14px;">2. ข้อมูลสรุปสำหรับ KWGT / MacroDroid</h4>
      <p style="margin:0 0 10px; font-size:12px; color:var(--text-secondary);">
        ดึงยอดคงเหลือไปแสดงเป็น Home Screen Widget บนมือถือ Samsung ได้ 3 วิธี: ดาวน์โหลดไฟล์, เรียกผ่าน Service Worker Endpoint, หรือส่งเข้า MacroDroid Webhook อัตโนมัติ
      </p>

      <div style="display:flex; gap:6px; flex-wrap:wrap; margin-bottom:10px;">
        <button id="btn-dl-widget-json" class="btn btn-soft btn-sm" type="button">โหลด .json</button>
        <button id="btn-dl-widget-txt" class="btn btn-soft btn-sm" type="button">โหลด .txt</button>
        <button id="btn-copy-widget-json" class="btn btn-soft btn-sm" type="button">คัดลอก JSON</button>
        <button id="btn-copy-widget-url" class="btn btn-soft btn-sm" type="button">คัดลอก Endpoint URL</button>
      </div>

      <div class="field">
        <label>Service Worker Live Endpoints</label>
        <div class="code-box" style="max-height:74px;">JSON: ${escapeHTML(jsonEndpoint)}
TEXT: ${escapeHTML(txtEndpoint)}</div>
      </div>

      <div class="field">
        <label>ตัวอย่างข้อความสรุป (Plain Text / JSON)</label>
        <div class="code-box">${escapeHTML(widgetTxtStr)}</div>
      </div>

      <div class="field">
        <label>MacroDroid Webhook URL (อัปเดต KWGT แบบเรียลไทม์)</label>
        <input id="input-webhook-url" class="input" type="url" value="${escapeHTML(state.settings.macrodroidWebhookUrl || '')}" placeholder="https://trigger.macrodroid.com/xxxx/slipbento" />
        <label style="display:flex; align-items:center; gap:8px; margin-top:8px; font-weight:600; cursor:pointer;">
          <input id="chk-auto-webhook" type="checkbox" ${state.settings.autoSyncWebhook ? 'checked' : ''} />
          <span>ส่งยอดอัปเดตเข้า MacroDroid อัตโนมัติทุกครั้งที่บันทึกรายการ</span>
        </label>
      </div>

      <div style="display:flex; gap:8px; margin-bottom:10px;">
        <button id="btn-save-webhook" class="btn btn-primary btn-sm" type="button" style="flex:1;">บันทึก & ทดสอบส่ง Webhook</button>
      </div>

      <details style="font-size:12px; color:var(--text-secondary); margin-top:6px;">
        <summary style="cursor:pointer; font-weight:700; color:var(--text);">สูตรเชื่อมต่อ KWGT (กดดูตัวอย่าง)</summary>
        <div class="code-box" style="margin-top:6px;">// วิธีที่ 1: MacroDroid Webhook -> ส่งเข้า KWGT Global Variable
// ใน MacroDroid สร้าง Trigger: Webhook (Url) -> Action: Send Intent / KWGT Set Variable
// ชื่อตัวแปร: netBalance, monthlyExpense, remainingBudget, todayExpense

// วิธีที่ 2: อ่านไฟล์ widget-summary.json จากโฟลเดอร์ Download ใน KWGT
$wg("file:///sdcard/Download/widget-summary.json", json, .netBalance)$
$wg("file:///sdcard/Download/widget-summary.json", json, .remainingBudget)$</div>
      </details>
    </div>
  `);

  $('#btn-export-json', root).addEventListener('click', async () => {
    const data = await exportFullBackup();
    downloadFile(JSON.stringify(data, null, 2), `slipbento-backup-${todayISO()}.json`, 'application/json');
    showToast('ส่งออกไฟล์สำรองข้อมูล JSON แล้ว');
  });

  $('#btn-import-json', root).addEventListener('click', () => {
    close();
    $('#input-import-json').click();
  });

  $('#btn-dl-widget-json', root).addEventListener('click', () => {
    downloadFile(widgetJsonStr, 'widget-summary.json', 'application/json');
    showToast('ดาวน์โหลด widget-summary.json แล้ว');
  });

  $('#btn-dl-widget-txt', root).addEventListener('click', () => {
    downloadFile(widgetTxtStr, 'widget-summary.txt', 'text/plain;charset=utf-8');
    showToast('ดาวน์โหลด widget-summary.txt แล้ว');
  });

  $('#btn-copy-widget-json', root).addEventListener('click', async () => {
    await navigator.clipboard.writeText(widgetJsonStr).catch(() => {});
    showToast('คัดลอก JSON สรุปยอดแล้ว');
  });

  $('#btn-copy-widget-url', root).addEventListener('click', async () => {
    await navigator.clipboard.writeText(jsonEndpoint).catch(() => {});
    showToast('คัดลอก Endpoint URL แล้ว');
  });

  $('#btn-save-webhook', root).addEventListener('click', async () => {
    const url = $('#input-webhook-url', root).value.trim();
    const auto = $('#chk-auto-webhook', root).checked;
    state.settings.macrodroidWebhookUrl = url;
    state.settings.autoSyncWebhook = auto;
    await Promise.all([
      setSetting('macrodroidWebhookUrl', url),
      setSetting('autoSyncWebhook', auto)
    ]);
    if (url) {
      try {
        await syncWidgetSummary(state.transactions, state.todos, state.settings, { forceWebhook: true });
        showToast('บันทึกและส่งข้อมูลไปยัง MacroDroid Webhook แล้ว');
      } catch (err) {
        showToast(err.message, 'error');
      }
    } else {
      showToast('บันทึกการตั้งค่า Webhook แล้ว');
    }
  });
}

async function handleImportJsonFile(file) {
  try {
    const text = await file.text();
    const parsed = JSON.parse(text);
    const txCount = Array.isArray(parsed.transactions) ? parsed.transactions.length : 0;
    const todoCount = Array.isArray(parsed.todos) ? parsed.todos.length : 0;

    const replace = confirm(
      `พบข้อมูลในไฟล์สำรอง: ${txCount} รายการธุรกรรม และ ${todoCount} รายการ To-Do\n\nกด OK เพื่อ "รวมข้อมูล (Merge)" หรือกด Cancel เพื่อยกเลิก`
    );
    if (!replace) return;

    await importFullBackup(parsed, 'merge');
    await reloadData();
    applyTheme(state.settings.theme || 'auto');
    renderAll();
    showToast(`กู้คืนข้อมูล ${txCount} รายการเรียบร้อยแล้ว`);
  } catch (err) {
    showToast(`นำเข้าไฟล์ JSON ไม่สำเร็จ: ${err.message}`, 'error', 4000);
  }
}

function downloadFile(content, filename, mimeType) {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// ============================================================================
// Optional Demo Sample Data (Triggered only if user clicks "ลองข้อมูลตัวอย่าง")
// ============================================================================

async function loadDemoData() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = (day) => `${y}-${m}-${String(Math.min(day, now.getDate())).padStart(2, '0')}`;

  const sampleTxs = [
    {
      id: uid('tx'),
      type: 'income',
      amount: 42000,
      merchant: 'บริษัท เทคไทย จำกัด (เงินเดือน)',
      category: 'salary',
      date: d(1),
      time: '08:30',
      bank: 'K PLUS',
      refId: '016912010830001122',
      note: 'เงินเดือนประจำเดือน'
    },
    {
      id: uid('tx'),
      type: 'expense',
      amount: 145,
      merchant: 'Café Amazon',
      category: 'food',
      date: d(Math.max(2, now.getDate() - 3)),
      time: '09:15',
      bank: 'SCB',
      refId: '202612260915SCB8841',
      note: 'กาแฟเย็น + ขนม'
    },
    {
      id: uid('tx'),
      type: 'expense',
      amount: 890,
      merchant: 'PTT Station บางนา',
      category: 'transport',
      date: d(Math.max(2, now.getDate() - 2)),
      time: '18:20',
      bank: 'กรุงไทย',
      refId: 'KTB202612271820991',
      note: 'เติมน้ำมัน E20'
    },
    {
      id: uid('tx'),
      type: 'expense',
      amount: 468.5,
      merchant: '7-Eleven & Lotus Go Fresh',
      category: 'shopping',
      date: d(Math.max(2, now.getDate() - 1)),
      time: '20:05',
      bank: 'TrueMoney',
      refId: 'TMN5000284920184',
      note: 'ของใช้เข้าบ้าน'
    },
    {
      id: uid('tx'),
      type: 'expense',
      amount: 320,
      merchant: 'ชาบูบ้านเพื่อน',
      category: 'food',
      date: todayISO(),
      time: '12:40',
      bank: 'เป๋าตัง',
      refId: 'PTG202612291240772',
      note: 'มื้อกลางวัน'
    }
  ];

  await saveTransactionsBulk(sampleTxs);
  await saveTodo({
    id: uid('todo'),
    title: 'ผ่อน Samsung Galaxy S25 Ultra',
    kind: 'installment',
    category: 'installment',
    totalAmount: 42900,
    totalMonths: 10,
    monthlyAmount: 4290,
    paidMonths: 4,
    dueDay: 25,
    paidMonthsMap: {},
    note: 'บัตรเครดิต 0% 10 เดือน'
  });
  await saveTodo({
    id: uid('todo'),
    title: 'ค่าอินเทอร์เน็ตบ้าน + มือถือ AIS',
    kind: 'recurring',
    category: 'bills',
    totalAmount: 1099,
    totalMonths: 1,
    monthlyAmount: 1099,
    paidMonths: 0,
    dueDay: 15,
    paidMonthsMap: {},
    note: 'หักรายเดือน'
  });

  await reloadData();
  renderAll();
  showToast('โหลดข้อมูลตัวอย่างเรียบร้อยแล้ว');
}

// Start App
boot();
