/**
 * הכנה נקייה ומודולרית ליצירת חבילות לפי נושא חופשי עם AI + ייבוא/ייצוא JSON מיידי.
 *
 * בעתיד ניתן לחבר ל-generatePackFromTopic() שרת API או מפתח מודל
 * בלי לשנות שום דבר בשאר האפליקציה.
 */
import { generateId } from './storage.js';

export function buildHebrewPackPrompt(topic) {
  const cleanTopic = (topic || '').trim() || 'החבר׳ה שלנו';
  return [
    `צור חבילת תוכן בעברית ישראלית טבעית ומצחיקה למשחק המסיבות "המתחזה" בנושא: "${cleanTopic}".`,
    `החזר אך ורק JSON תקני במבנה הבא, בלי טקסט נוסף:`,
    `{`,
    `  "pairs": [`,
    `    ["מילה דומה א", "מילה דומה ב"]`,
    `  ],`,
    `  "locations": [`,
    `    { "name": "שם המקום", "roles": ["תפקיד 1", "תפקיד 2", "תפקיד 3", "תפקיד 4", "תפקיד 5", "תפקיד 6"] }`,
    `  ]`,
    `}`,
    `כלול 12 זוגות מילים דומות ומבלבלות (pairs) ו-6 מיקומים עם 6 תפקידים לכל מיקום (locations).`,
  ].join('\n');
}

export function parseImportedPackJson(rawText) {
  const result = { pairs: [], locations: [], error: null };
  if (!rawText || !rawText.trim()) {
    result.error = 'יש להדביק JSON תקני לפני הייבוא.';
    return result;
  }

  // תמיכה בהדבקה עם בלוק קוד של Markdown (```json ... ```)
  let cleaned = rawText.trim();
  const fenceMatch = cleaned.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fenceMatch) {
    cleaned = fenceMatch[1].trim();
  }

  let parsed;
  try {
    parsed = JSON.parse(cleaned);
  } catch {
    result.error = 'הטקסט אינו JSON תקני. ודא שהעתקת את כל האובייקט מה-AI.';
    return result;
  }

  if (Array.isArray(parsed.pairs)) {
    for (const item of parsed.pairs) {
      let wordA = '';
      let wordB = '';
      if (Array.isArray(item) && item.length >= 2) {
        wordA = String(item[0] || '').trim();
        wordB = String(item[1] || '').trim();
      } else if (item && typeof item === 'object') {
        wordA = String(item.wordA || item.a || '').trim();
        wordB = String(item.wordB || item.b || '').trim();
      }
      if (wordA && wordB && wordA !== wordB) {
        result.pairs.push({
          id: generateId('cpair'),
          category: 'custom',
          wordA: wordA.slice(0, 36),
          wordB: wordB.slice(0, 36),
        });
      }
    }
  }

  if (Array.isArray(parsed.locations)) {
    for (const loc of parsed.locations) {
      if (!loc || typeof loc !== 'object') continue;
      const name = String(loc.name || '').trim();
      const roles = Array.isArray(loc.roles)
        ? loc.roles.map((r) => String(r || '').trim()).filter(Boolean)
        : [];
      if (name && roles.length >= 2) {
        result.locations.push({
          id: generateId('cloc'),
          category: 'custom',
          name: name.slice(0, 40),
          roles: roles.slice(0, 12),
        });
      }
    }
  }

  if (result.pairs.length === 0 && result.locations.length === 0) {
    result.error = 'לא נמצאו זוגות מילים (pairs) או מיקומים (locations) תקינים ב-JSON.';
  }

  return result;
}

export function exportCustomPackJson(customPack) {
  const payload = {
    pairs: (customPack.pairs || []).map((p) => [p.wordA, p.wordB]),
    locations: (customPack.locations || []).map((l) => ({ name: l.name, roles: l.roles })),
  };
  return JSON.stringify(payload, null, 2);
}

/**
 * נקודת חיבור עתידית ישירה ל-API של AI (Backend / Cloud Function).
 * כרגע מחזירה פרומפט מוכן אם אין endpoint מוגדר.
 */
export async function generatePackFromTopic(topic, { endpoint = null, signal = null } = {}) {
  if (!endpoint) {
    return {
      mode: 'prompt-fallback',
      prompt: buildHebrewPackPrompt(topic),
    };
  }

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ topic, lang: 'he' }),
    signal,
  });

  if (!res.ok) {
    throw new Error(`שגיאת שרת AI (${res.status})`);
  }

  const text = await res.text();
  return {
    mode: 'api',
    parsed: parseImportedPackJson(text),
  };
}
