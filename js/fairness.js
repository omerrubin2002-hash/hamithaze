/**
 * הגרלות הוגנות: מי שהיה לא מזמן מתחזה (או פתח סיבוב) מקבל פחות סיכוי — אבל אף פעם לא אפס,
 * כדי שאי אפשר יהיה להסיק בוודאות מי המתחזה. ההיסטוריה נשמרת לפי שם שחקן ומשותפת לכל המצבים.
 */
const HISTORY_LIMIT = 12;

// האינדקס = לפני כמה סיבובים זה קרה (0 = בסיבוב הקודם)
export const IMPOSTOR_WEIGHTS = [0.3, 0.6, 0.8];
export const STARTER_WEIGHTS = [0.1, 0.4, 0.7];

export function normalizeFairness(raw) {
  const clean = (list) =>
    (Array.isArray(list) ? list : [])
      .filter((entry) => Array.isArray(entry))
      .map((entry) => entry.filter((n) => typeof n === 'string'))
      .slice(-HISTORY_LIMIT);
  return { impostor: clean(raw?.impostor), starter: clean(raw?.starter) };
}

/** המשקל של שחקן לפי ההיסטוריה. מתחשב רק בסיבובים שבהם מישהו מהנוכחים היה מעורב. */
export function weightFor(name, history, weights) {
  let w = 1;
  for (let ago = 0; ago < weights.length; ago += 1) {
    const entry = history[history.length - 1 - ago];
    if (entry && entry.includes(name)) w *= weights[ago];
  }
  return w;
}

/** הגרלה משוקללת בלי החזרה. */
export function weightedDraw(players, count, history, weights, rand = Math.random) {
  const pool = players.map((p) => ({ p, w: weightFor(p.name, history, weights) }));
  const picked = [];
  while (picked.length < count && pool.length > 0) {
    const total = pool.reduce((sum, x) => sum + x.w, 0);
    let r = rand() * total;
    let idx = pool.length - 1;
    for (let i = 0; i < pool.length; i += 1) {
      r -= pool[i].w;
      if (r < 0) {
        idx = i;
        break;
      }
    }
    picked.push(pool[idx].p);
    pool.splice(idx, 1);
  }
  return picked;
}

function push(history, names) {
  history.push(names);
  if (history.length > HISTORY_LIMIT) history.splice(0, history.length - HISTORY_LIMIT);
}

export function drawImpostors(players, count, fairness) {
  const picked = weightedDraw(players, count, fairness.impostor, IMPOSTOR_WEIGHTS);
  push(fairness.impostor, picked.map((p) => p.name));
  return picked;
}

/** מגריל פותח. אין שום קשר בין הפותח לזהות המתחזה — שתי הגרלות נפרדות. */
export function drawStarter(players, fairness) {
  const [picked] = weightedDraw(players, 1, fairness.starter, STARTER_WEIGHTS);
  if (picked) push(fairness.starter, [picked.name]);
  return picked || null;
}

/** "הגרל שוב": מחליף את הרישום האחרון כדי שהפותח שהוחלף לא ייחשב. */
export function redrawStarter(players, currentName, fairness) {
  const others = players.filter((p) => p.name !== currentName);
  if (others.length === 0) return null;
  const last = fairness.starter[fairness.starter.length - 1];
  if (last && last.includes(currentName)) fairness.starter.pop();
  return drawStarter(others, fairness);
}

export function drawStarterIndex(players, fairness) {
  if (!players.length) return 0;
  const picked = drawStarter(players, fairness);
  return Math.max(0, players.indexOf(picked));
}

export function renameInFairness(fairness, from, to) {
  for (const key of ['impostor', 'starter']) {
    fairness[key] = fairness[key].map((names) => names.map((n) => (n === from ? to : n)));
  }
}
