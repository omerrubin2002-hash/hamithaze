/**
 * שכבת אחסון מקומית ב-localStorage לשמות שחקנים, הגדרות, מניעת חזרות, חבילה מותאמת אישית וניקוד.
 */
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
    bombSpeed: 'normal', // 'fast' | 'normal' | 'long'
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
};

function clone(obj) {
  return JSON.parse(JSON.stringify(obj));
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
        ...(parsed.settings || {}),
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
      scores: parsed.scores && typeof parsed.scores === 'object' ? parsed.scores : {},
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
