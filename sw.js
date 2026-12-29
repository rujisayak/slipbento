const CACHE_NAME = 'slipbento-cache-v3';
const WIDGET_CACHE_NAME = 'slipbento-widget-v1';
const DB_NAME = 'SlipBentoDB';
const DB_VERSION = 1;

const APP_SHELL = [
  './',
  './index.html',
  './manifest.json',
  './manifest-samsung.json',
  './css/styles.css',
  './js/db.js',
  './js/categories.js',
  './js/slipParser.js',
  './js/ocr.js',
  './js/charts.js',
  './js/app.js',
  './icons/icon-192.png',
  './icons/icon-512.png',
  './icons/icon-maskable-512.png'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => cache.addAll(APP_SHELL)).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(
        keys
          .filter((key) => key !== CACHE_NAME && key !== WIDGET_CACHE_NAME)
          .map((key) => caches.delete(key))
      )
    ).then(() => self.clients.claim())
  );
});

function openSharedDB() {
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
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveSharedFilesToDB(files) {
  const db = await openSharedDB();
  return new Promise((resolve, reject) => {
    const tx = db.transaction('shared_queue', 'readwrite');
    const store = tx.objectStore('shared_queue');
    for (const file of files) {
      store.add({
        blob: file,
        name: file.name || `shared-slip-${Date.now()}.jpg`,
        type: file.type || 'image/jpeg',
        createdAt: Date.now()
      });
    }
    tx.oncomplete = () => {
      db.close();
      resolve();
    };
    tx.onerror = () => {
      db.close();
      reject(tx.error);
    };
  });
}

async function readWidgetSummaryFromCacheOrDB() {
  try {
    const cache = await caches.open(WIDGET_CACHE_NAME);
    const cached = await cache.match('./widget-summary.json');
    if (cached) {
      return await cached.json();
    }
  } catch (_) {}

  // Fallback empty summary
  return {
    app: 'SlipBento',
    currency: 'THB',
    netBalance: 0,
    totalIncome: 0,
    totalExpense: 0,
    monthlyIncome: 0,
    monthlyExpense: 0,
    monthlyBudget: 15000,
    remainingBudget: 15000,
    budgetUsedPct: 0,
    todayExpense: 0,
    upcomingTodosCount: 0,
    transactionCount: 0,
    updatedAt: new Date().toISOString()
  };
}

function formatWidgetText(s) {
  const fmt = (n) => Number(n || 0).toLocaleString('th-TH', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return [
    `ยอดคงเหลือสุทธิ: ฿${fmt(s.netBalance)}`,
    `รายรับรวม: +฿${fmt(s.totalIncome)}`,
    `รายจ่ายรวม: -฿${fmt(s.totalExpense)}`,
    `รายจ่ายเดือนนี้: ฿${fmt(s.monthlyExpense)} / งบ ฿${fmt(s.monthlyBudget)}`,
    `งบคงเหลือ: ฿${fmt(s.remainingBudget)} (${s.budgetUsedPct}%)`,
    `ใช้จ่ายวันนี้: ฿${fmt(s.todayExpense)}`,
    `รายการรอจ่าย: ${s.upcomingTodosCount} รายการ`,
    `อัปเดต: ${s.updatedAt}`
  ].join('\n');
}

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);

  // 1. Web Share Target POST handler (receiving slips shared from Thai banking apps / Samsung Gallery)
  if (event.request.method === 'POST' && url.pathname.endsWith('/share-target')) {
    event.respondWith((async () => {
      try {
        const formData = await event.request.formData();
        const files = formData.getAll('slips').filter((f) => f && typeof f === 'object' && f.size > 0);
        if (files.length > 0) {
          await saveSharedFilesToDB(files);
        }
        return Response.redirect(new URL('./index.html?shared=1', self.registration.scope).href, 303);
      } catch (err) {
        return Response.redirect(new URL('./index.html?shared=error', self.registration.scope).href, 303);
      }
    })());
    return;
  }

  // 2. Live Widget Summary JSON / TXT endpoints for KWGT / MacroDroid
  if (event.request.method === 'GET' && url.pathname.endsWith('/widget-summary.json')) {
    event.respondWith((async () => {
      const summary = await readWidgetSummaryFromCacheOrDB();
      return new Response(JSON.stringify(summary, null, 2), {
        headers: {
          'Content-Type': 'application/json; charset=utf-8',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*'
        }
      });
    })());
    return;
  }

  if (event.request.method === 'GET' && url.pathname.endsWith('/widget-summary.txt')) {
    event.respondWith((async () => {
      const summary = await readWidgetSummaryFromCacheOrDB();
      return new Response(formatWidgetText(summary), {
        headers: {
          'Content-Type': 'text/plain; charset=utf-8',
          'Cache-Control': 'no-store',
          'Access-Control-Allow-Origin': '*'
        }
      });
    })());
    return;
  }

  // 3. Skip non-GET or cross-origin API calls (like Gemini API / Tesseract CDN)
  if (event.request.method !== 'GET') return;
  if (url.origin !== self.location.origin) {
    // Allow caching Google Fonts & Tesseract worker/lang files opportunistically
    if (
      url.hostname.includes('fonts.googleapis.com') ||
      url.hostname.includes('fonts.gstatic.com') ||
      url.hostname.includes('cdn.jsdelivr.net')
    ) {
      event.respondWith(
        caches.match(event.request).then((cached) => {
          const fetchPromise = fetch(event.request)
            .then((networkRes) => {
              if (networkRes && networkRes.ok) {
                const clone = networkRes.clone();
                caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
              }
              return networkRes;
            })
            .catch(() => cached);
          return cached || fetchPromise;
        })
      );
    }
    return;
  }

  // 4. Same-origin app shell: network-first for HTML/JS/CSS when online, cache fallback offline
  event.respondWith(
    fetch(event.request)
      .then((networkRes) => {
        if (networkRes && networkRes.ok) {
          const clone = networkRes.clone();
          caches.open(CACHE_NAME).then((cache) => cache.put(event.request, clone));
        }
        return networkRes;
      })
      .catch(() => caches.match(event.request).then((cached) => cached || caches.match('./index.html')))
  );
});
