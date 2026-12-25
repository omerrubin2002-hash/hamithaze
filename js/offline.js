/**
 * הורדה לאופליין לפי בקשה, עם התקדמות.
 * הקוד עצמו תמיד נשמר ע"י ה-Service Worker; כאן מורידים רק את התמונות.
 * תמונה שכבר שמורה בטלפון לא יורדת שוב ולא נמחקת.
 */
import { DRAFT20_THEMES } from './data/party-games.js';
import { PRICE_GUESS_ITEMS } from './data/social-games.js';

// השם חייב להישאר זהה: כך טלפונים מגרסאות קודמות שומרים את התמונות שכבר ירדו
const MEDIA_CACHE = 'hamithaze-media-v5';
const PREF_KEY = 'hamithaze_offline_v1';
const AVG_IMAGE_MB = 0.07;
const PARALLEL = 6;
// טלפון עם כמות כזו של תמונות קיבל את ההורדה האוטומטית של הגרסאות הקודמות
const LEGACY_FULL_DOWNLOAD = 300;

export function getMediaList() {
  const urls = new Set();
  DRAFT20_THEMES.forEach((t) => t.items.forEach((it) => it.img && urls.add(it.img)));
  PRICE_GUESS_ITEMS.forEach((it) => it.img && urls.add(it.img));
  return [...urls].map((u) => new URL(u, window.location.href).href);
}

function readPref() {
  try {
    return localStorage.getItem(PREF_KEY);
  } catch {
    return null;
  }
}

function writePref(value) {
  try {
    localStorage.setItem(PREF_KEY, value);
  } catch {
    // ignore
  }
}

export function createOfflineManager(onChange) {
  const supported = 'caches' in window && 'serviceWorker' in navigator && window.isSecureContext;
  const list = getMediaList();
  const s = { status: supported ? 'checking' : 'unsupported', done: 0, total: list.length, missingMb: 0, failed: 0 };
  let abort = null;

  const emit = () => onChange({ ...s });

  async function findMissing(cache) {
    const have = new Set((await cache.keys()).map((r) => r.url));
    return { missing: list.filter((u) => !have.has(u)), cachedCount: have.size };
  }

  async function refresh() {
    if (!supported) return emit();
    if (s.status === 'downloading') return undefined;
    try {
      const { missing } = await findMissing(await caches.open(MEDIA_CACHE));
      s.done = s.total - missing.length;
      s.missingMb = Math.max(1, Math.round(missing.length * AVG_IMAGE_MB));
      s.status = missing.length === 0 ? 'ready' : 'idle';
      if (missing.length === 0) writePref('full');
    } catch {
      s.status = 'unsupported';
    }
    emit();
    return undefined;
  }

  async function download() {
    if (!supported || s.status === 'downloading') return;
    writePref('full'); // מעכשיו תמונות חדשות בעדכונים עתידיים יושלמו לבד
    s.status = 'downloading';
    s.failed = 0;
    emit();
    navigator.storage?.persist?.().catch(() => {});
    abort = new AbortController();
    const { signal } = abort;
    try {
      const cache = await caches.open(MEDIA_CACHE);
      const { missing } = await findMissing(cache);
      s.done = s.total - missing.length;
      const queue = [...missing];
      let streak = 0;
      const worker = async () => {
        while (queue.length && !signal.aborted) {
          const url = queue.shift();
          try {
            const res = await fetch(url, { signal });
            if (!res.ok) throw new Error(String(res.status));
            await cache.put(url, res);
            s.done += 1;
            streak = 0;
          } catch (err) {
            if (signal.aborted) return;
            s.failed += 1;
            streak += 1;
            if (err?.name === 'QuotaExceededError' || streak >= 12) abort.abort('failed');
          }
          emit();
        }
      };
      await Promise.all(Array.from({ length: PARALLEL }, worker));
    } catch {
      s.failed += 1;
    }
    if (signal.aborted && signal.reason === 'user') {
      writePref('partial');
      s.failed = 0;
    }
    s.status = 'idle';
    await refresh();
  }

  function cancel() {
    abort?.abort('user');
  }

  async function init() {
    if (!supported) return emit();
    try {
      if (!readPref()) {
        const { cachedCount } = await findMissing(await caches.open(MEDIA_CACHE));
        if (cachedCount >= LEGACY_FULL_DOWNLOAD) writePref('full');
      }
    } catch {
      // ignore
    }
    await refresh();
    // רק מי שכבר בחר (או כבר הוריד בעבר) מקבל השלמה אוטומטית — ורק של תמונות חסרות
    if (s.status === 'idle' && readPref() === 'full' && navigator.onLine) download();
    return undefined;
  }

  return { init, download, cancel, refresh, getState: () => ({ ...s }) };
}
