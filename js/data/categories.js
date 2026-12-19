/**
 * הגדרות קטגוריות התוכן של המשחק (22 קטגוריות ישראליות עשירות + מעורבב + אישית)
 */
export const CATEGORIES = [
  { id: 'all', name: 'מעורבב (הכול)', emoji: '🎲', special: true },
  { id: 'food', name: 'אוכל ישראלי', emoji: '🥙' },
  { id: 'desserts_street', name: 'קינוחים ואוכל רחוב', emoji: '🍪' },
  { id: 'places', name: 'מקומות בארץ', emoji: '🗺️' },
  { id: 'army', name: 'צבא ומילואים', emoji: '🪖' },
  { id: 'study', name: 'לימודים ואוניברסיטה', emoji: '🎓' },
  { id: 'tech', name: 'טכנולוגיה ואפליקציות', emoji: '📱' },
  { id: 'sports', name: 'ספורט', emoji: '⚽' },
  { id: 'media', name: 'טלוויזיה וקולנוע', emoji: '🎬' },
  { id: 'music', name: 'מוזיקה וזמרים', emoji: '🎵' },
  { id: 'celebs', name: 'מפורסמים ודמויות', emoji: '👑' },
  { id: 'holidays', name: 'חגים ואירועים', emoji: '🎉' },
  { id: 'work', name: 'עבודה והייטק', emoji: '💼' },
  { id: 'cars', name: 'רכב וכבישים', emoji: '🚗' },
  { id: 'world', name: 'עולם וחו״ל', emoji: '🌍' },
  { id: 'fashion', name: 'אופנה וטיפוח', emoji: '👗' },
  { id: 'gaming', name: 'גיימינג ואינטרנט', emoji: '🎮' },
  { id: 'family', name: 'בית ומשפחה', emoji: '🏠' },
  { id: 'dating', name: 'זוגיות ודייטים', emoji: '💘' },
  { id: 'objects', name: 'חפצים יומיומיים', emoji: '🔑' },
  { id: 'leisure', name: 'בילויים וחופשות', emoji: '✈️' },
  { id: 'nature', name: 'בעלי חיים וטבע', emoji: '🦁' },
  { id: 'awkward', name: 'מצבים מביכים', emoji: '😅' },
  { id: 'spicy', name: 'חריף לחבר׳ה', emoji: '🌶️' },
  { id: 'custom', name: 'חבילה אישית', emoji: '✨', special: true },
];

export const CATEGORY_MAP = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));

export function getCategoryName(categoryId) {
  return CATEGORY_MAP[categoryId]?.name || 'כללי';
}

export function getCategoryEmoji(categoryId) {
  return CATEGORY_MAP[categoryId]?.emoji || '🎭';
}
