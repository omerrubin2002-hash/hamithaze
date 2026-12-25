/**
 * מנוע המשחק הטהור (Pure Game Logic) — בלתי תלוי ב-DOM כדי שיתאים גם למצב אונליין עתידי.
 */
import { BUILTIN_PAIRS } from './data/pairs.js';
import { BUILTIN_LOCATIONS } from './data/locations.js';
import { LOCATION_GROUP_ORDER, locationGroupOf } from './data/location-groups.js';
import { BUILTIN_QUESTIONS } from './data/questions.js';
import { drawImpostors, drawStarter, normalizeFairness } from './fairness.js';

export const SCORE_RULES = {
  CIVILIAN_WIN: 2,
  IMPOSTOR_WIN: 3,
  IMPOSTOR_GUESS_WIN: 4,
};

export function shuffle(list) {
  if (!Array.isArray(list)) return [];
  const arr = [...list];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export function getMaxImpostors(playerCount) {
  if (playerCount <= 4) return 1;
  if (playerCount <= 6) return 2;
  return 3;
}

/**
 * אוסף את כל הפריטים הזמינים בהתאם למצב המשחק והקטגוריות שנבחרו.
 */
export function getAvailablePool(mode, selectedCategories, customPack) {
  const cats = new Set(selectedCategories && selectedCategories.length ? selectedCategories : ['all']);
  const includeAll = cats.has('all');

  if (mode === 'questions') {
    if (includeAll) return [...BUILTIN_QUESTIONS];
    return BUILTIN_QUESTIONS.filter((q) => cats.has(q.category));
  }

  const includeCustom = includeAll || cats.has('custom');

  const builtinSource = mode === 'spyfall' ? BUILTIN_LOCATIONS : BUILTIN_PAIRS;
  const customSource = mode === 'spyfall' ? customPack.locations || [] : customPack.pairs || [];

  const items = [];
  for (const item of builtinSource) {
    if (includeAll || cats.has(item.category)) {
      items.push(item);
    }
  }
  if (includeCustom) {
    for (const item of customSource) {
      items.push({ ...item, category: 'custom' });
    }
  }
  return items;
}

const GUESS_BLOCKS = 6; // כמה קבוצות דמיון ברשימת הניחוש
const GUESS_PER_BLOCK = 4; // כמה מקומות מכל קבוצה
const SHOW_ALL_UP_TO = 30; // עד הגודל הזה מציגים את כל המקומות
const MIN_BLOCK = 6;

const pickRandom = (list) => list[Math.floor(Math.random() * list.length)];

/** משחרר את המקומות ששוחקו מזמן כשנשארו פחות מ-minUnused, ומשאיר את האחרונים חסומים. */
function freeOldLocations(pool, usedSet, minUnused) {
  const poolIds = new Set(pool.map((item) => item.id));
  const used = [...usedSet].filter((id) => poolIds.has(id)); // מהישן לחדש
  if (pool.length - used.length >= minUnused) return;
  const keep = Math.max(0, Math.min(Math.floor(pool.length / 2), pool.length - minUnused));
  used.slice(0, used.length - keep).forEach((id) => usedSet.delete(id));
}

/** מחלק את המקומות לקבוצות דמיון; קבוצה קטנה מדי מתאחדת עם השכנה. */
function locationBlocks(pool) {
  const blocks = [];
  let current = [];
  for (const group of LOCATION_GROUP_ORDER) {
    current.push(...pool.filter((item) => locationGroupOf(item.id) === group));
    if (current.length >= MIN_BLOCK) {
      blocks.push(current);
      current = [];
    }
  }
  if (current.length && blocks.length) blocks[blocks.length - 1].push(...current);
  else if (current.length) blocks.push(current);
  return blocks;
}

/**
 * מיקום סודי: קודם נבנית רשימת הניחוש, ואז המקום האמיתי מוגרל מתוכה בסיכוי שווה.
 * כך הרשימה עצמה לא יכולה להסגיר אותו: כל קבוצת דמיון בה באותו גודל, וכל המקומות בה
 * לא שוחקו לאחרונה. במאגר קטן מציגים את כולו.
 */
export function drawLocation(selectedCategories, customPack, usedIds = []) {
  const names = new Set();
  const pool = getAvailablePool('spyfall', selectedCategories, customPack).filter(
    (item) => !names.has(item.name) && names.add(item.name)
  );
  if (pool.length === 0) return { item: null, nextUsedIds: usedIds, guessList: [] };

  const usedSet = new Set(usedIds);
  const isFresh = (item) => !usedSet.has(item.id);
  let shown = pool;
  let candidates;

  if (pool.length <= SHOW_ALL_UP_TO) {
    freeOldLocations(pool, usedSet, Math.ceil(pool.length / 2));
    candidates = pool.filter(isFresh);
  } else {
    const left = locationBlocks(pool).map((block) => {
      freeOldLocations(block, usedSet, GUESS_PER_BLOCK);
      return block.filter(isFresh);
    });
    shown = [];
    for (let i = 0; i < GUESS_BLOCKS && left.length > 0; i += 1) {
      // קבוצה גדולה נבחרת יותר, כדי שלכל המקומות יהיה סיכוי דומה
      const block = pickRandom(left.flatMap((items) => items.map(() => items)));
      left.splice(left.indexOf(block), 1);
      shown.push(...shuffle(block).slice(0, GUESS_PER_BLOCK));
    }
    candidates = shown;
  }

  const item = pickRandom(candidates);
  usedSet.add(item.id);
  return {
    item,
    nextUsedIds: [...usedSet],
    poolWrapped: false,
    guessList: shown.map((l) => l.name).sort((a, b) => a.localeCompare(b, 'he')),
  };
}

/**
 * מגריל פריט שעדיין לא שוחק; אם כל הפריטים בבריכה הנבחרת שוחקו — מאפס רק אותם וממשיך חלק.
 */
export function drawNextItem(mode, selectedCategories, customPack, usedIdsMap) {
  const pool = getAvailablePool(mode, selectedCategories, customPack);
  if (pool.length === 0) {
    return { item: null, nextUsedIds: usedIdsMap[mode] || [], poolWrapped: false, poolSize: 0 };
  }

  const usedSet = new Set(usedIdsMap[mode] || []);
  let unused = pool.filter((item) => !usedSet.has(item.id));
  let poolWrapped = false;

  if (unused.length === 0) {
    // מאפס רק את הפריטים השייכים לבריכה הנוכחית כדי לא לפגוע בקטגוריות אחרות
    const poolIds = new Set(pool.map((item) => item.id));
    for (const id of poolIds) {
      usedSet.delete(id);
    }
    unused = pool;
    poolWrapped = true;
  }

  const chosen = unused[Math.floor(Math.random() * unused.length)];
  usedSet.add(chosen.id);

  return {
    item: chosen,
    nextUsedIds: Array.from(usedSet),
    poolWrapped,
    poolSize: pool.length,
    remainingAfterDraw: unused.length - 1,
  };
}

/**
 * בונה סיבוב חדש מלא עם תפקידים, מילים/מיקומים ופותח דיון אקראי.
 */
export function createRound({ players, settings, customPack, usedIds, fairness = normalizeFairness() }) {
  const mode = settings.mode;
  const activeCats =
    mode === 'questions' ? [settings.questionCategory || 'all'] : settings.categories;
  const draw =
    mode === 'spyfall'
      ? drawLocation(activeCats, customPack, usedIds.spyfall)
      : drawNextItem(mode, activeCats, customPack, usedIds);
  if (!draw.item) {
    throw new Error('אין תוכן זמין בקטגוריות שנבחרו. בחרו קטגוריה נוספת או הוסיפו פריטים לחבילה האישית.');
  }

  const maxImp = getMaxImpostors(players.length);
  const impostorCount = Math.max(1, Math.min(settings.impostorCount || 1, maxImp));
  // fairness מתעדכן במקום: מי שהיה מתחזה לאחרונה מקבל פחות סיכוי, אך לעולם לא אפס
  const impostorIds = new Set(drawImpostors(players, impostorCount, fairness).map((p) => p.id));

  let secretSummary;
  let assignments;

  if (mode === 'undercover') {
    const swap = Math.random() < 0.5;
    const civilianWord = swap ? draw.item.wordB : draw.item.wordA;
    const impostorWord = swap ? draw.item.wordA : draw.item.wordB;
    const isBlind = Boolean(settings.blindImpostor);

    secretSummary = {
      civilianWord,
      impostorWord: isBlind ? null : impostorWord,
      blindImpostor: isBlind,
    };

    assignments = players.map((player) => {
      const isImpostor = impostorIds.has(player.id);
      return {
        playerId: player.id,
        playerName: player.name,
        isImpostor,
        isBlind: isImpostor && isBlind,
        word: isImpostor ? (isBlind ? null : impostorWord) : civilianWord,
        question: null,
        answer: '',
        location: null,
        role: null,
        eliminated: false,
      };
    });
  } else if (mode === 'questions') {
    const swap = Math.random() < 0.5;
    const civilianQuestion = swap ? draw.item.questionB : draw.item.questionA;
    const impostorQuestion = swap ? draw.item.questionA : draw.item.questionB;

    secretSummary = {
      civilianQuestion,
      impostorQuestion,
    };

    assignments = players.map((player) => {
      const isImpostor = impostorIds.has(player.id);
      return {
        playerId: player.id,
        playerName: player.name,
        isImpostor,
        isBlind: false,
        word: null,
        question: isImpostor ? impostorQuestion : civilianQuestion,
        answer: '',
        location: null,
        role: null,
        eliminated: false,
      };
    });
  } else {
    // Spyfall (מיקום סודי)
    const shuffledRoles = shuffle(draw.item.roles);
    let roleCursor = 0;

    secretSummary = {
      locationName: draw.item.name,
      roles: draw.item.roles,
    };

    assignments = players.map((player) => {
      const isImpostor = impostorIds.has(player.id);
      const assignedRole = isImpostor
        ? null
        : shuffledRoles[roleCursor++ % shuffledRoles.length];
      return {
        playerId: player.id,
        playerName: player.name,
        isImpostor,
        isBlind: isImpostor,
        word: null,
        question: null,
        answer: '',
        location: isImpostor ? null : draw.item.name,
        role: assignedRole,
        eliminated: false,
      };
    });
  }

  const starterPlayerId = drawStarter(players, fairness).id;
  const speakingOrder = [
    starterPlayerId,
    ...shuffle(players.filter((p) => p.id !== starterPlayerId)).map((p) => p.id),
  ];
  const poolLocations = draw.guessList || [];

  return {
    round: {
      id: `round_${Date.now()}`,
      mode,
      item: draw.item,
      secret: secretSummary,
      options: {
        blindCategoryHint: Boolean(settings.blindCategoryHint),
        impostorsKnowEachOther: Boolean(settings.impostorsKnowEachOther),
      },
      assignments,
      revealIndex: 0,
      starterPlayerId,
      speakingOrder,
      timerSecondsTotal: (settings.timerMinutes || 0) * 60,
      timerSecondsLeft: (settings.timerMinutes || 0) * 60,
      timerRunning: false,
      poolLocations,
      status: 'revealing', // 'revealing' | 'discussing' | 'voting' | 'last_guess' | 'finished'
      lastEliminatedId: null,
      winner: null, // 'civilians' | 'impostors'
      winReason: null,
      lastGuessText: '',
      pointDeltas: {},
    },
    nextUsedIds: draw.nextUsedIds,
    poolWrapped: draw.poolWrapped,
  };
}

export function getAlivePlayers(round) {
  return round.assignments.filter((a) => !a.eliminated);
}

export function getAliveImpostors(round) {
  return round.assignments.filter((a) => !a.eliminated && a.isImpostor);
}

export function getAliveCivilians(round) {
  return round.assignments.filter((a) => !a.eliminated && !a.isImpostor);
}

/** אם הפותח הודח — הפתיחה עוברת לשחקן הבא בסדר הדוברים שעדיין במשחק. */
export function passStarterIfOut(round) {
  const out = new Set(round.assignments.filter((a) => a.eliminated).map((a) => a.playerId));
  if (!out.has(round.starterPlayerId)) return;
  const order = round.speakingOrder;
  const at = order.indexOf(round.starterPlayerId);
  const next = [...order.slice(at + 1), ...order.slice(0, at)].find((id) => !out.has(id));
  if (!next) return;
  round.starterPlayerId = next;
  const start = order.indexOf(next);
  round.speakingOrder = [...order.slice(start), ...order.slice(0, start)];
}

/** סופר קולות: רק מצביעים חיים, על מי שחי, ולא על עצמם. */
export function tallyVotes(round, votes) {
  const alive = getAlivePlayers(round).map((a) => a.playerId);
  const aliveSet = new Set(alive);
  const counts = Object.fromEntries(alive.map((id) => [id, 0]));
  let cast = 0;
  for (const [voter, target] of Object.entries(votes || {})) {
    if (!aliveSet.has(voter) || !aliveSet.has(target) || voter === target) continue;
    counts[target] += 1;
    cast += 1;
  }
  const sorted = [...alive].sort((a, b) => counts[b] - counts[a]);
  const top = sorted.length ? counts[sorted[0]] : 0;
  const leaders = top > 0 ? sorted.filter((id) => counts[id] === top) : [];
  return { counts, cast, total: alive.length, sorted, leaders, isTie: leaders.length !== 1 };
}

/**
 * מעבד הדחת שחקן בהצבעה ומחזיר את מצב ההמשך.
 */
export function eliminatePlayer(round, playerId) {
  const target = round.assignments.find((a) => a.playerId === playerId);
  if (!target || target.eliminated) {
    throw new Error('שחקן לא תקין להדחה');
  }

  target.eliminated = true;
  round.lastEliminatedId = playerId;
  passStarterIfOut(round);

  const remainingImpostors = getAliveImpostors(round);
  const remainingCivilians = getAliveCivilians(round);

  if (target.isImpostor) {
    if (remainingImpostors.length === 0) {
      // כל המתחזים נתפסו! בודקים אם מגיע למתחזה האחרון "ניחוש אחרון"
      const canLastGuess = round.mode === 'spyfall' || Boolean(round.secret.blindImpostor);
      if (canLastGuess) {
        round.status = 'last_guess';
        return {
          eliminated: target,
          outcome: 'last_guess',
          remainingImpostors: 0,
        };
      }
      finalizeRound(round, 'civilians', 'caught_all');
      return {
        eliminated: target,
        outcome: 'civilians_win',
        remainingImpostors: 0,
      };
    }

    // עדיין נשארו מתחזים נוספים
    return {
      eliminated: target,
      outcome: 'continue',
      remainingImpostors: remainingImpostors.length,
    };
  }

  // הודח אזרח! בודקים אם המתחזים כבר שווים או עולים על האזרחים
  if (remainingImpostors.length >= remainingCivilians.length) {
    finalizeRound(round, 'impostors', 'outnumbered');
    return {
      eliminated: target,
      outcome: 'impostors_win',
      remainingImpostors: remainingImpostors.length,
    };
  }

  return {
    eliminated: target,
    outcome: 'continue',
    remainingImpostors: remainingImpostors.length,
  };
}

/**
 * מסיים ניחוש אחרון (או ניחוש מוקדם ב-Spyfall).
 */
export function resolveImpostorGuess(round, guessedCorrectly, guessText = '', isEarly = false) {
  round.lastGuessText = (guessText || '').trim();
  if (guessedCorrectly) {
    finalizeRound(round, 'impostors', isEarly ? 'early_guess_win' : 'last_guess_win');
  } else {
    finalizeRound(round, 'civilians', isEarly ? 'early_guess_fail' : 'last_guess_fail');
  }
  return round;
}

export function finalizeRound(round, winner, winReason) {
  round.status = 'finished';
  round.winner = winner;
  round.winReason = winReason;
  round.timerRunning = false;

  const isGuessWin = winReason === 'last_guess_win' || winReason === 'early_guess_win';
  const deltas = {};

  for (const a of round.assignments) {
    if (winner === 'civilians') {
      deltas[a.playerName] = a.isImpostor ? 0 : SCORE_RULES.CIVILIAN_WIN;
    } else {
      deltas[a.playerName] = a.isImpostor
        ? isGuessWin
          ? SCORE_RULES.IMPOSTOR_GUESS_WIN
          : SCORE_RULES.IMPOSTOR_WIN
        : 0;
    }
  }
  round.pointDeltas = deltas;
}

/**
 * מעדכן את טבלת הניקוד המצטברת לפי תוצאות הסיבוב.
 */
export function applyRoundToScores(scores, round) {
  const next = { ...scores };
  for (const a of round.assignments) {
    const name = a.playerName;
    const prev = next[name] || {
      points: 0,
      wins: 0,
      rounds: 0,
      impostorWins: 0,
      civilianWins: 0,
    };
    const delta = round.pointDeltas[name] || 0;
    const wonAsCiv = round.winner === 'civilians' && !a.isImpostor;
    const wonAsImp = round.winner === 'impostors' && a.isImpostor;
    const won = wonAsCiv || wonAsImp;

    next[name] = {
      points: prev.points + delta,
      wins: prev.wins + (won ? 1 : 0),
      rounds: prev.rounds + 1,
      impostorWins: (prev.impostorWins || 0) + (wonAsImp ? 1 : 0),
      civilianWins: (prev.civilianWins || 0) + (wonAsCiv ? 1 : 0),
    };
  }
  return next;
}

/**
 * עוזר השוואה חכם לניחוש המתחזה (מסיר גרשיים, רווחים כפולים וכו').
 */
export function isExactSecretMatch(round, guessText) {
  const normalize = (s) =>
    String(s || '')
      .trim()
      .replace(/["״׳'()\-]/g, '')
      .replace(/\s+/g, ' ')
      .toLowerCase();

  const target = round.mode === 'spyfall' ? round.secret.locationName : round.secret.civilianWord;
  const g = normalize(guessText);
  const t = normalize(target);
  if (!g || !t) return false;
  return g === t || (g.length >= 3 && t.includes(g));
}

/**
 * מייצר טקסט סיכום מוכן לשיתוף בקבוצת הוואטסאפ של החבר׳ה.
 */
export function buildShareableSummaryText(round, scores) {
  const winnerLine =
    round.winner === 'civilians' ? '🎉 האזרחים ניצחו בסיבוב!' : '🕵️🔥 המתחזים ניצחו בסיבוב!';
  const impostors = round.assignments
    .filter((a) => a.isImpostor)
    .map((a) => a.playerName)
    .join(', ');

  const secretLine =
    round.mode === 'spyfall'
      ? `📍 המיקום הסודי: ${round.secret.locationName}`
      : round.mode === 'questions'
      ? `❓ שאלת האזרחים: "${round.secret.civilianQuestion}"\n🕵️ שאלת המתחזה: "${round.secret.impostorQuestion}"`
      : round.secret.blindImpostor
      ? `🔐 המילה: ${round.secret.civilianWord} (מתחזה עיוור)`
      : `🔐 מילת האזרחים: ${round.secret.civilianWord} | מילת המתחזה: ${round.secret.impostorWord}`;

  const top3 = Object.entries(scores || {})
    .map(([name, s]) => ({ name, points: s.points || 0 }))
    .sort((a, b) => b.points - a.points)
    .slice(0, 3)
    .map((e, i) => `${i + 1}. ${e.name} — ${e.points} נק׳`)
    .join('\n');

  return [
    `🕵️ המתחזה — סיכום סיבוב`,
    winnerLine,
    `🎭 המתחזים היו: ${impostors}`,
    secretLine,
    top3 ? `\n🏆 מובילי הניקוד:\n${top3}` : '',
  ]
    .filter(Boolean)
    .join('\n');
}
