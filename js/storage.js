/**
 * שכבת אחסון מקומית ב-localStorage לשמות שחקנים, הגדרות, מניעת חזרות, חבילה מותאמת אישית וניקוד.
 */
import { normalizeFairness } from './fairness.js';

const STORAGE_KEY = 'hamithaze_state_v1';

const DEFAULT_PLAYERS = [
  { id: 'p_1', name: 'עומר' },
  { id: 'p_2', name: 'נועה' },
  { id: 'p_3', name: 'יובל' },
  { id: 'p_4', name: 'מאיה' },
];

const DEFAULT_STATE = {
  players: DEFAULT_PLAYERS,
  settings: {
    mode: 'undercover', // 'undercover' | 'spyfall' | 'questions' | 'wavelength' | 'bomb' | 'draft20' | 'telepathy' | 'fivesec' | 'blindrank' | 'priceguess'
    categories: ['all'],
    questionCategory: 'all',
    wavelengthCategory: 'all',
    draft20Theme: 'random',
    draft20MaxItems: 5,
    telepathyCategory: 'all',
    telepathyMode: 'prompt',
    fiveSecCategory: 'all',
    fiveSecDuration: 5,
    blindRankCategory: 'israeli_food',
    blindRankSize: 5,
    priceGuessCategory: 'all',
    priceGuessRounds: 5,
    impostorCount: 1,
    blindImpostor: false,
    blindCategoryHint: true,
    impostorsKnowEachOther: false,
    timerMinutes: 4,
    bombSeconds: 30, // 5–600, בדיוק כמה שניות עד הפיצוץ
    bombFilter: 'all',
    muted: false,
  },
  usedIds: {
    undercover: [],
    spyfall: [],
    questions: [],
  },
  customPack: {
    pairs: [],
    locations: [],
  },
  playerGroups: [],
  scores: {},
  // מי היה מתחזה / פתח בסיבובים האחרונים (לפי שם) — להגרלה הוגנת בין מצבים ואחרי רענון
  fairness: { impostor: [], starter: [] },
  // מה כבר הופיע במשחקי המסיבה, כדי שלא יחזור גם במשחק הבא
  seen: {},
};

const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

/** משלים שדות חסרים ברשומות ניקוד ישנות (גרסאות קודמות שמרו games במקום rounds). */
export function normalizeScores(raw) {
  const out = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const [name, s] of Object.entries(raw)) {
    if (!s || typeof s !== 'object') continue;
    const wins = num(s.wins);
    out[name] = {
      points: num(s.points),
      wins,
      rounds: Math.max(wins, num(s.rounds) || num(s.games)),
      impostorWins: num(s.impostorWins),
      civilianWins: num(s.civilianWins),
    };
  }
  return out;
}

/** מוסיף סיבוב אחד לטבלת הניקוד של שחקן. */
export function recordScore(state, name, points, won = points > 0) {
  if (!name) return;
  const prev = state.scores[name] || { points: 0, wins: 0, rounds: 0, impostorWins: 0, civilianWins: 0 };
  state.scores[name] = {
    ...prev,
    points: prev.points + points,
    wins: prev.wins + (won ? 1 : 0),
    rounds: prev.rounds + 1,
  };
}

/**
 * שולף פריט אקראי שעוד לא הופיע (נשמר בין משחקים). כשהכול הופיע — מתחילים מחדש.
 */
export function drawUnseen(state, key, pool, idOf, count = 1) {
  if (!state.seen || typeof state.seen !== 'object') state.seen = {};
  const seen = new Set(Array.isArray(state.seen[key]) ? state.seen[key] : []);
  let fresh = pool.filter((x) => !seen.has(idOf(x)));
  const picked = [];
  if (fresh.length < count) {
    picked.push(...fresh);
    pool.forEach((x) => seen.delete(idOf(x)));
    fresh = pool.filter((x) => !picked.includes(x));
  }
  while (picked.length < count && fresh.length > 0) {
    picked.push(fresh.splice(Math.floor(Math.random() * fresh.length), 1)[0]);
  }
  picked.forEach((x) => seen.add(idOf(x)));
  state.seen[key] = [...seen];
  return picked;
}

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
}

export const BOMB_MIN_SECONDS = 5;
export const BOMB_MAX_SECONDS = 600;

/** מספר שניות תקין לפצצה, או null אם זה לא מספר. */
export function clampBombSeconds(value) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || String(value ?? '').trim() === '') return null;
  return Math.min(BOMB_MAX_SECONDS, Math.max(BOMB_MIN_SECONDS, n));
}

/** גרסאות קודמות שמרו טווח (קצר / רגיל / ארוך) — עובר למספר הקרוב לאמצע הטווח. */
function migrateBombSetting(settings) {
  const { bombSpeed, ...rest } = settings;
  const fromOld = { fast: 15, normal: 30, long: 45 }[bombSpeed];
  return { ...rest, bombSeconds: clampBombSeconds(rest.bombSeconds) ?? fromOld ?? 30 };
}

export function loadAppState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return clone(DEFAULT_STATE);
    const parsed = JSON.parse(raw);

    return {
      players: Array.isArray(parsed.players) ? parsed.players : clone(DEFAULT_PLAYERS),
      settings: {
        ...DEFAULT_STATE.settings,
        ...migrateBombSetting(parsed.settings || {}),
        categories:
          Array.isArray(parsed.settings?.categories) && parsed.settings.categories.length > 0
            ? parsed.settings.categories
            : ['all'],
      },
      usedIds: {
        undercover: Array.isArray(parsed.usedIds?.undercover) ? parsed.usedIds.undercover : [],
        spyfall: Array.isArray(parsed.usedIds?.spyfall) ? parsed.usedIds.spyfall : [],
        questions: Array.isArray(parsed.usedIds?.questions) ? parsed.usedIds.questions : [],
      },
      customPack: {
        pairs: Array.isArray(parsed.customPack?.pairs) ? parsed.customPack.pairs : [],
        locations: Array.isArray(parsed.customPack?.locations) ? parsed.customPack.locations : [],
      },
      playerGroups: Array.isArray(parsed.playerGroups) ? parsed.playerGroups : [],
      scores: normalizeScores(parsed.scores),
      fairness: normalizeFairness(parsed.fairness),
      seen: parsed.seen && typeof parsed.seen === 'object' ? parsed.seen : {},
    };
  } catch {
    return clone(DEFAULT_STATE);
  }
}

export function saveAppState(state) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    // התעלם אם localStorage חסום במצב גלישה פרטי
  }
}

export function generateId(prefix = 'id') {
  return `${prefix}_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}
