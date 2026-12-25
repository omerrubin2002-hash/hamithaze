/**
 * מודול יצירת תמונות AI אמיתיות עם Nano Banana 3 (Google Gemini Image Generation API)
 * לשימוש במסך הסיום של משחק ה-20 דולר ($20 Draft):
 * לוקח את כל הפריטים ששחקן קנה ומייצר תמונה אחת משולבת ומצחיקה של התוצאה הסופית!
 *
 * המפתח נשמר אך ורק מקומית ב-localStorage של הטלפון שלך (לעולם לא עולה ל-GitHub).
 */

const KEY_STORAGE = 'hamithaze_gemini_api_key';
const MODEL_STORAGE = 'hamithaze_nb_model';

export const NANO_BANANA_MODELS = [
  { id: 'gemini-nano-banana-3', label: 'Nano Banana 3 (מומלץ 🍌)' },
  { id: 'gemini-3.1-flash-image', label: 'Nano Banana 2 (Flash מהיר)' },
  { id: 'gemini-3-pro-image', label: 'Nano Banana Pro' },
  { id: 'gemini-2.5-flash-image', label: 'Gemini 2.5 Flash Image' },
];

const FALLBACK_ORDER = [
  'gemini-nano-banana-3',
  'gemini-3.1-flash-image',
  'gemini-3-pro-image',
  'gemini-2.5-flash-image',
];

export function getSavedGeminiKey() {
  try {
    return (localStorage.getItem(KEY_STORAGE) || '').trim();
  } catch {
    return '';
  }
}

export function saveGeminiKey(key) {
  try {
    const clean = String(key || '').trim();
    if (!clean) localStorage.removeItem(KEY_STORAGE);
    else localStorage.setItem(KEY_STORAGE, clean);
  } catch {
    // ignore
  }
}

export function getSavedNbModel() {
  try {
    return localStorage.getItem(MODEL_STORAGE) || NANO_BANANA_MODELS[0].id;
  } catch {
    return NANO_BANANA_MODELS[0].id;
  }
}

export function saveNbModel(modelId) {
  try {
    localStorage.setItem(MODEL_STORAGE, modelId);
  } catch {
    // ignore
  }
}

/**
 * בונה פרומפט ויזואלי קולנועי ומצחיק המשלב את כל הפריטים שהשחקן קנה במשחק ה-20 דולר.
 */
export function buildDraft20CompositePrompt(theme, player) {
  const itemNames = player.items.length
    ? player.items.map((it) => `${it.name} ($${it.price})`).join(', ')
    : 'completely empty room with nothing in it, humorous sad minimalist vibe';

  const sceneHints = {
    backyard: 'A wide-angle photorealistic architectural photograph of a single residential backyard containing ALL of these exact drafted items together in one cohesive hilarious scene',
    dinner: 'A vibrant, photorealistic overhead banquet table food photograph showing ONE complete dinner spread containing ALL of these exact drafted dishes together on a single table',
    dream_home: 'A wide-angle photorealistic luxury interior/rooftop architectural photograph combining ALL of these exact drafted dream-home features together into one wild cohesive space',
    zombies: 'A cinematic, funny photorealistic movie still of a zombie apocalypse survivor camp showcasing ALL of these exact drafted gear and companions ready for battle',
    cars_garage: 'A photorealistic wide-angle shot inside a dramatic lit dream garage displaying ALL of these exact drafted vehicles parked side by side',
    vacation: 'A vibrant photorealistic travel collage-in-one-scene photograph showing a dream vacation moment combining ALL of these exact drafted destinations and perks',
    gaming_setup: 'A photorealistic wide-angle shot of one epic neon-lit gaming bedroom desk setup containing ALL of these exact drafted gadgets and gear together',
    party: 'A vibrant photorealistic night party photograph capturing ONE unforgettable house party that combines ALL of these exact drafted party elements happening at once',
    mangal: 'A warm sunny photorealistic Israeli park BBQ photograph showing ONE festive Independence Day mangal setup containing ALL of these exact drafted items together',
    desert_island: 'A sunny tropical photorealistic wide-angle photograph of a castaway living on a desert island surrounded by ALL of these exact drafted items together on the beach',
    football: 'A dramatic stadium floodlights photorealistic team photo of a 5-a-side dream football squad featuring ALL of these exact drafted legends standing together on the pitch',
    superpowers: 'A cinematic photorealistic superhero movie poster shot of ONE hero simultaneously showing off ALL of these exact drafted superpowers in action',
    heist: 'A dramatic cinematic heist movie still (Money Heist style) showing ONE crew with ALL of these exact drafted members and gear planning a bank vault heist',
  };

  const base =
    sceneHints[theme.id] ||
    `A vivid, funny photorealistic wide-angle photograph representing "${theme.name}" combining ALL of these exact drafted items into one cohesive scene`;

  return `${base}: ${itemNames}. Highly detailed, vibrant cinematic lighting, natural composition, funny contrast if cheap/absurd items are included alongside luxury items. No text, no price tags, no watermarks.`;
}

async function callGeminiImageEndpoint(apiKey, modelId, prompt) {
  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
    modelId
  )}:generateContent?key=${encodeURIComponent(apiKey)}`;

  const res = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      contents: [{ parts: [{ text: prompt }] }],
      generationConfig: {
        responseModalities: ['IMAGE', 'TEXT'],
      },
    }),
  });

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = data?.error?.message || `HTTP ${res.status}`;
    const err = new Error(msg);
    err.status = res.status;
    throw err;
  }

  const parts = data?.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    const inline = part.inlineData || part.inline_data;
    if (inline && inline.data) {
      const mime = inline.mimeType || inline.mime_type || 'image/png';
      return {
        dataUrl: `data:${mime};base64,${inline.data}`,
        modelUsed: modelId,
      };
    }
  }

  throw new Error('המודל לא החזיר תמונה (נסו שוב או בחרו מודל אחר).');
}

/**
 * מייצר תמונת AI משולבת דרך Nano Banana 3 (עם נפילה אוטומטית למודלים נוספים אם המודל לא זמין במפתח).
 */
export async function generateNanoBananaImage({ apiKey, preferredModel, prompt }) {
  const key = String(apiKey || '').trim();
  if (!key) {
    throw new Error('MISSING_KEY');
  }

  const orderedModels = [
    preferredModel || FALLBACK_ORDER[0],
    ...FALLBACK_ORDER.filter((m) => m !== preferredModel),
  ];

  let lastError = null;
  for (const modelId of orderedModels) {
    try {
      return await callGeminiImageEndpoint(key, modelId, prompt);
    } catch (err) {
      lastError = err;
      // אם שגיאת מפתח לא תקין (400/401/403 API key invalid) — עוצרים מיד
      if (err.status === 401 || err.status === 403) {
        throw err;
      }
      // אם 404 (מודל לא זמין עדיין בחשבון) — מנסים את המודל הבא בשרשרת
    }
  }

  throw lastError || new Error('יצירת התמונה נכשלה.');
}

// ============================================================
// שמירת תמונות AI של המשחק הנוכחי, כדי שרענון לא ימחק אותן
// ============================================================
const AI_IMAGE_CACHE = 'hamithaze-ai-images';
const aiImageUrl = (gameId, playerId) =>
  new URL(`./__ai/${encodeURIComponent(gameId)}/${encodeURIComponent(playerId)}`, window.location.href).href;

export async function saveAiImage(gameId, playerId, dataUrl) {
  try {
    const blob = await (await fetch(dataUrl)).blob();
    const cache = await caches.open(AI_IMAGE_CACHE);
    await cache.put(aiImageUrl(gameId, playerId), new Response(blob));
  } catch {
    // אין מקום או אין תמיכה — התמונה נשארת עד רענון
  }
}

export async function loadAiImages(gameId, playerIds) {
  const found = {};
  try {
    const cache = await caches.open(AI_IMAGE_CACHE);
    for (const id of playerIds) {
      const hit = await cache.match(aiImageUrl(gameId, id));
      if (hit) found[id] = URL.createObjectURL(await hit.blob());
    }
  } catch {
    // ignore
  }
  return found;
}

export function clearAiImages() {
  if ('caches' in window) caches.delete(AI_IMAGE_CACHE).catch(() => {});
}
