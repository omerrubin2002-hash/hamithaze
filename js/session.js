/**
 * שמירת המשחק הפעיל (בכל המצבים) כדי שרענון, כפתור חזור או סגירת האפליקציה לא ימחקו אותו.
 */
const SESSION_KEY = 'hamithaze_session_v1';
const VERSION = 1;

export function loadSession() {
  try {
    const parsed = JSON.parse(localStorage.getItem(SESSION_KEY) || 'null');
    if (!parsed || parsed.v !== VERSION || !parsed.kind || !parsed.data) return null;
    return parsed;
  } catch {
    return null;
  }
}

export function saveSession(session) {
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify({ ...session, v: VERSION, savedAt: Date.now() }));
  } catch {
    // אחסון חסום או מלא — המשחק ממשיך בלי שמירה
  }
}

export function clearSession() {
  try {
    localStorage.removeItem(SESSION_KEY);
  } catch {
    // ignore
  }
}
