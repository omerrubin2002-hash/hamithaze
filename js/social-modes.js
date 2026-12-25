/**
 * בקרים ל-4 המשחקים הוויראליים (100% אופליין, בהשראת התאומים סבן ואור טולדנו):
 * 1. 🧠 טלפתיה! (3-2-1 תגידו אותו דבר + מצב "המילה האחת / חיבור מילים")
 * 2. ⚡ 5 שניות! (תן 3 תשובות לפני שהשעון נגמר)
 * 3. 🏆 דירוג עיוור (Blind Ranking 1–5 / 1–10)
 * 4. 💰 כמה זה עולה בישראל? (ניחוש מחירים ב-₪ עם תמונות HD + סנכרון מחירון חי)
 */
import {
  TELEPATHY_PROMPTS,
  FIVE_SEC_PROMPTS,
  BLIND_RANK_CATEGORIES,
  PRICE_GUESS_ITEMS,
  PRICE_GUESS_UPDATED_LABEL,
} from './data/social-games.js';
import { shuffle } from './engine.js';
import { drawStarterIndex } from './fairness.js';
import { drawUnseen, recordScore } from './storage.js';
import { feedback } from './feedback.js';

const $ = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);

const PRICE_SYNC_KEY = 'hamithaze_price_sync_v1';
const PRICE_USER_OVERRIDES_KEY = 'hamithaze_price_user_overrides_v1';

/**
 * פונקציה טהורה לחישוב ניקוד בסיבוב "כמה זה עולה?" (נבדקת אוטומטית).
 */
export function scorePriceGuesses(realPrice, guesses) {
  const valid = (guesses || [])
    .filter((g) => Number.isFinite(g.guess) && g.guess >= 0)
    .map((g) => {
      const diff = Math.abs(g.guess - realPrice);
      const signedDiff = g.guess - realPrice;
      const pctDiff = realPrice > 0 ? diff / realPrice : diff === 0 ? 0 : 1;
      return { ...g, diff, signedDiff, pctDiff, points: 0, badge: '' };
    });

  if (valid.length === 0) return [];

  const minDiff = Math.min(...valid.map((v) => v.diff));

  valid.forEach((v) => {
    const isClosest = v.diff === minDiff;
    const isBullseye = v.diff === 0 || v.pctDiff <= 0.05;
    if (isClosest && isBullseye) {
      v.points = 3;
      v.badge = v.diff === 0 ? '🎯 בול על השקל! +3' : '🎯 בול! +3';
      v.isWinner = true;
      v.isBullseye = true;
    } else if (isClosest) {
      v.points = 2;
      v.badge = '🏆 הכי קרוב! +2';
      v.isWinner = true;
      v.isBullseye = false;
    } else if (v.pctDiff <= 0.1) {
      v.points = 1;
      v.badge = '🔥 קרוב מאוד! +1';
      v.isWinner = false;
      v.isBullseye = false;
    } else {
      v.isWinner = false;
      v.isBullseye = false;
    }
  });

  return valid.sort((a, b) => a.diff - b.diff);
}

// ============================================================
// 1. 🧠 טלפתיה! (TELEPATHY — SAY THE SAME WORD)
// ============================================================
export function createTelepathyController({
  state,
  persist,
  switchScreen,
  showToast,
  launchConfetti,
  onExit,
}) {
  const dom = {
    modeTabs: $('telModeTabs'),
    streakBadge: $('telStreakBadge'),
    playerA: $('telPlayerA'),
    playerB: $('telPlayerB'),
    btnNextPair: $('telBtnNextPair'),
    promptKicker: $('telPromptKicker'),
    promptText: $('telPromptText'),
    btnSwapPrompt: $('telBtnSwapPrompt'),
    convergeStepsBox: $('telConvergeStepsBox'),
    convergeStepCount: $('telConvergeStepCount'),
    countdownCircle: $('telCountdownCircle'),
    countdownNum: $('telCountdownNum'),
    btnGo321: $('telBtnGo321'),
    resultRow: $('telResultRow'),
    btnMatch: $('telBtnMatch'),
    btnMiss: $('telBtnMiss'),
    btnExit: $('telBtnExit'),
  };

  let subMode = 'prompt'; // 'prompt' | 'converge'
  let currentPrompt = null;
  let pairIdx = 0;
  let streak = 0;
  let convergeAttempts = 1;
  let countdownTimerId = null;
  let counting = false;

  function clearCountdown() {
    if (countdownTimerId) {
      clearInterval(countdownTimerId);
      countdownTimerId = null;
    }
    counting = false;
    dom.countdownCircle?.classList.remove('is-counting', 'is-go');
  }

  function getActivePair() {
    const players = state.players || [];
    if (players.length < 2) {
      return { a: { name: 'שחקן 1' }, b: { name: 'שחקן 2' } };
    }
    const a = players[pairIdx % players.length];
    const b = players[(pairIdx + 1) % players.length];
    return { a, b };
  }

  function drawPrompt() {
    const cat = state.settings.telepathyCategory || 'all';
    const pool = cat === 'all' ? TELEPATHY_PROMPTS : TELEPATHY_PROMPTS.filter((p) => p.cat === cat);
    [currentPrompt] = drawUnseen(state, 'telepathy', pool.length > 0 ? pool : TELEPATHY_PROMPTS, (p) => p.id);
    persist();
  }

  function render() {
    const { a, b } = getActivePair();
    dom.playerA.textContent = a.name;
    dom.playerB.textContent = b.name;
    dom.streakBadge.textContent = streak > 0 ? `🔥 רצף טלפתיה: ${streak}` : '🧠 מוכנים לטלפתיה';

    Array.from(dom.modeTabs?.querySelectorAll('.tab-btn') || []).forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.telMode === subMode);
    });

    if (subMode === 'prompt') {
      dom.promptKicker.textContent = 'ב-3-2-1 תגידו ביחד את אותה התשובה:';
      dom.promptText.textContent = currentPrompt ? currentPrompt.text : '';
      dom.btnSwapPrompt.classList.remove('hidden');
      dom.convergeStepsBox.classList.add('hidden');
      dom.btnMatch.textContent = '🤯 בול אותו דבר! (+2 נק׳)';
      dom.btnMiss.textContent = '😂 לא תואם — לאתגר הבא';
    } else {
      dom.promptKicker.textContent =
        convergeAttempts === 1
          ? 'שלב 1: תגידו כל מילה אקראית שעולה לכם לראש!'
          : `ניסיון #${convergeAttempts}: מצאו מילה אחת שמחברת בין 2 המילים שאמרתם הרגע!`;
      dom.promptText.textContent =
        convergeAttempts === 1 ? '🔗 3-2-1 — מילה אקראית!' : '🔗 3-2-1 — המילה המחברת!';
      dom.btnSwapPrompt.classList.add('hidden');
      dom.convergeStepsBox.classList.remove('hidden');
      dom.convergeStepCount.textContent = `ניסיון #${convergeAttempts}`;
      dom.btnMatch.textContent = `🤯 אמרנו אותה מילה! (${convergeAttempts} ניסיונות)`;
      dom.btnMiss.textContent = '➡️ עוד ניסיון לחיבור!';
    }

    if (!counting) {
      dom.countdownNum.textContent = '3-2-1';
      dom.btnGo321.disabled = false;
      dom.btnGo321.textContent = '⚡ התחל ספירה 3-2-1!';
    }
  }

  function runCountdown() {
    if (counting) return;
    clearCountdown();
    counting = true;
    let step = 3;
    dom.btnGo321.disabled = true;
    dom.btnGo321.textContent = 'התכוננו... 🤫';
    dom.countdownCircle.classList.add('is-counting');
    dom.countdownCircle.classList.remove('is-go');
    dom.countdownNum.textContent = String(step);
    feedback.tick();

    countdownTimerId = setInterval(() => {
      step -= 1;
      if (step > 0) {
        dom.countdownNum.textContent = String(step);
        feedback.tick();
      } else {
        clearInterval(countdownTimerId);
        countdownTimerId = null;
        counting = false;
        dom.countdownCircle.classList.remove('is-counting');
        dom.countdownCircle.classList.add('is-go');
        dom.countdownNum.textContent = '🗣️ תגידו!';
        dom.btnGo321.disabled = false;
        dom.btnGo321.textContent = '🔄 ספירה נוספת';
        feedback.gavelSold();
      }
    }, 780);
  }

  dom.modeTabs?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-tel-mode]');
    if (!btn) return;
    const next = btn.dataset.telMode;
    if (next === subMode) return;
    clearCountdown();
    subMode = next;
    convergeAttempts = 1;
    state.settings.telepathyMode = next;
    persist();
    feedback.tap();
    render();
  });

  dom.btnNextPair?.addEventListener('click', () => {
    clearCountdown();
    pairIdx += 1;
    convergeAttempts = 1;
    feedback.tap();
    render();
  });

  dom.btnSwapPrompt?.addEventListener('click', () => {
    clearCountdown();
    drawPrompt();
    feedback.tap();
    render();
  });

  dom.btnGo321?.addEventListener('click', runCountdown);

  dom.btnMatch?.addEventListener('click', () => {
    clearCountdown();
    const { a, b } = getActivePair();
    const pts = subMode === 'converge' ? (convergeAttempts <= 3 ? 3 : 2) : 2;
    recordScore(state, a.name, pts);
    recordScore(state, b.name, pts);
    persist();
    streak += 1;
    feedback.winCivilians();
    if (launchConfetti) launchConfetti();
    showToast(`🤯 טלפתיה מטורפת! +${pts} נק׳ ל${a.name} ו${b.name}!`, 2400);
    if (subMode === 'prompt') {
      drawPrompt();
    } else {
      convergeAttempts = 1;
    }
    pairIdx += 1;
    render();
  });

  dom.btnMiss?.addEventListener('click', () => {
    clearCountdown();
    if (subMode === 'converge') {
      convergeAttempts += 1;
      feedback.tap();
      render();
      runCountdown();
    } else {
      const { a, b } = getActivePair();
      recordScore(state, a.name, 0);
      recordScore(state, b.name, 0);
      persist();
      streak = 0;
      feedback.dramatic(false);
      drawPrompt();
      pairIdx += 1;
      render();
    }
  });

  dom.btnExit?.addEventListener('click', () => {
    clearCountdown();
    feedback.tap();
    onExit();
  });

  function start() {
    clearCountdown();
    subMode = state.settings.telepathyMode === 'converge' ? 'converge' : 'prompt';
    pairIdx = drawStarterIndex(state.players, state.fairness);
    streak = 0;
    convergeAttempts = 1;
    drawPrompt();
    render();
    switchScreen('telepathy');
  }

  function stop() {
    clearCountdown();
  }

  function snapshot() {
    return { subMode, currentPrompt, pairIdx, streak, convergeAttempts };
  }

  function restore(d) {
    clearCountdown();
    ({ subMode, currentPrompt, pairIdx, streak, convergeAttempts } = d);
    render();
    switchScreen('telepathy');
  }

  return { start, stop, snapshot, restore };
}

// ============================================================
// 2. ⚡ 5 שניות! (FIVE SECOND RULE — 3 ANSWERS BEFORE BUZZER)
// ============================================================
export function createFiveSecController({
  state,
  persist,
  switchScreen,
  showToast,
  launchConfetti,
  onExit,
}) {
  const RING_CIRC = 2 * Math.PI * 66; // ~414.69
  const dom = {
    durationBadge: $('f5DurationBadge'),
    streakBadge: $('f5StreakBadge'),
    playerName: $('f5PlayerName'),
    promptText: $('f5PromptText'),
    btnSwap: $('f5BtnSwap'),
    ringProgress: $('f5RingProgress'),
    timerText: $('f5TimerText'),
    timerSub: $('f5TimerSub'),
    btnStartTimer: $('f5BtnStartTimer'),
    judgeRow: $('f5JudgeRow'),
    btnPass: $('f5BtnPass'),
    btnFail: $('f5BtnFail'),
    btnExit: $('f5BtnExit'),
  };

  let currentPrompt = null;
  let playerIdx = 0;
  let streak = 0;
  let durationSec = 5;
  let timerIntervalId = null;
  let endTimestamp = 0;
  let lastWholeSec = 0;
  let phase = 'ready'; // 'ready' | 'running' | 'judge'

  function stopTimer() {
    if (timerIntervalId) {
      clearInterval(timerIntervalId);
      timerIntervalId = null;
    }
  }

  function drawPrompt() {
    const cat = state.settings.fiveSecCategory || 'all';
    const pool = cat === 'all' ? FIVE_SEC_PROMPTS : FIVE_SEC_PROMPTS.filter((p) => p.cat === cat);
    [currentPrompt] = drawUnseen(state, 'fivesec', pool.length > 0 ? pool : FIVE_SEC_PROMPTS, (p) => p.id);
    persist();
  }

  function getActivePlayer() {
    const list = state.players || [];
    if (list.length === 0) return { name: 'השחקן' };
    return list[playerIdx % list.length];
  }

  function setRing(fraction, danger = false) {
    if (!dom.ringProgress) return;
    dom.ringProgress.style.strokeDasharray = String(RING_CIRC);
    dom.ringProgress.style.strokeDashoffset = String(RING_CIRC * (1 - Math.max(0, Math.min(1, fraction))));
    dom.ringProgress.classList.toggle('is-danger', danger);
  }

  function render() {
    const player = getActivePlayer();
    dom.durationBadge.textContent = `⏱️ ${durationSec} שניות`;
    dom.streakBadge.textContent = streak > 0 ? `🔥 רצף: ${streak}` : '⚡ 3 תשובות מהירות';
    dom.playerName.textContent = player.name;
    dom.promptText.textContent = currentPrompt ? currentPrompt.text : '';

    dom.btnSwap.classList.toggle('hidden', phase !== 'ready');
    dom.btnStartTimer.classList.toggle('hidden', phase !== 'ready');
    dom.judgeRow.classList.toggle('hidden', phase === 'ready');

    if (phase === 'ready') {
      dom.timerText.textContent = `${durationSec}.0`;
      dom.timerSub.textContent = 'קראו את האתגר בקול והפעילו את השעון!';
      setRing(1, false);
    } else if (phase === 'judge') {
      dom.timerText.textContent = '⏰ נגמר!';
      dom.timerSub.textContent = 'היו 3 תשובות לפני הבאזר?';
      setRing(0, true);
    }
  }

  function startCountdown() {
    if (phase === 'running') return;
    stopTimer();
    phase = 'running';
    render();
    dom.timerSub.textContent = 'זרקו 3 תשובות מהר! 🔥';

    const totalMs = durationSec * 1000;
    endTimestamp = Date.now() + totalMs;
    lastWholeSec = durationSec;
    feedback.bombPass();

    timerIntervalId = setInterval(() => {
      const leftMs = Math.max(0, endTimestamp - Date.now());
      const leftSec = leftMs / 1000;
      const frac = leftMs / totalMs;
      dom.timerText.textContent = leftSec.toFixed(1);
      setRing(frac, frac <= 0.35);

      const whole = Math.ceil(leftSec);
      if (whole < lastWholeSec && whole > 0) {
        lastWholeSec = whole;
        feedback.bombTick(1 - frac);
      }

      if (leftMs <= 0) {
        stopTimer();
        phase = 'judge';
        feedback.bombExplode();
        render();
      }
    }, 50);
  }

  function advanceTurn(passed) {
    stopTimer();
    const player = getActivePlayer();
    if (passed) {
      streak += 1;
      recordScore(state, player.name, 1);
      persist();
      feedback.winCivilians();
      if (streak >= 3 && launchConfetti) launchConfetti();
      showToast(`⚡ כל הכבוד ${player.name}! +1 נק׳`, 1800);
    } else {
      streak = 0;
      feedback.dramatic(false);
      showToast(`💥 נגמר הזמן של ${player.name}!`, 1700);
      recordScore(state, player.name, 0);
      persist();
    }
    playerIdx += 1;
    phase = 'ready';
    drawPrompt();
    render();
  }

  dom.btnStartTimer?.addEventListener('click', startCountdown);
  dom.btnSwap?.addEventListener('click', () => {
    drawPrompt();
    feedback.tap();
    render();
  });
  dom.btnPass?.addEventListener('click', () => advanceTurn(true));
  dom.btnFail?.addEventListener('click', () => advanceTurn(false));
  dom.btnExit?.addEventListener('click', () => {
    stopTimer();
    feedback.tap();
    onExit();
  });

  function start() {
    stopTimer();
    const cfg = Number(state.settings.fiveSecDuration);
    durationSec = cfg === 7 || cfg === 10 ? cfg : 5;
    playerIdx = drawStarterIndex(state.players, state.fairness);
    streak = 0;
    phase = 'ready';
    drawPrompt();
    render();
    switchScreen('fivesec');
  }

  function stop() {
    stopTimer();
    if (phase === 'running') phase = 'ready';
  }

  function snapshot() {
    // שעון של כמה שניות לא ממשיכים מהאמצע: אותו שחקן ואותו אתגר מתחילים את השעון מחדש
    return { currentPrompt, playerIdx, streak, durationSec, phase: phase === 'running' ? 'ready' : phase };
  }

  function restore(d) {
    stopTimer();
    ({ currentPrompt, playerIdx, streak, durationSec, phase } = d);
    render();
    switchScreen('fivesec');
  }

  return { start, stop, snapshot, restore };
}

// ============================================================
// 3. 🏆 דירוג עיוור (BLIND RANKING 1–5 / 1–10)
// ============================================================
export function createBlindRankController({
  state,
  persist,
  switchScreen,
  showToast,
  escapeHtml,
  launchConfetti,
  onExit,
}) {
  const dom = {
    catBadge: $('brCatBadge'),
    progressBadge: $('brProgressBadge'),
    playerBanner: $('brPlayerBanner'),
    playerName: $('brPlayerName'),
    currentCard: $('brCurrentCard'),
    currentItemText: $('brCurrentItemText'),
    slotsList: $('brSlotsList'),
    doneBox: $('brDoneBox'),
    doneTitle: $('brDoneTitle'),
    btnShare: $('brBtnShare'),
    btnSameCat: $('brBtnSameCat'),
    btnRandomCat: $('brBtnRandomCat'),
    btnExit: $('brBtnExit'),
  };

  let activeCat = null;
  let totalSlots = 5;
  let queue = [];
  let currentIndex = 0;
  let placed = [];
  let turnPlayerIdx = 0;
  let finished = false;

  function pickCategory(forceRandom = false) {
    const chosen = forceRandom ? 'random' : state.settings.blindRankCategory || 'israeli_food';
    if (chosen === 'random') {
      const candidates = BLIND_RANK_CATEGORIES.filter((c) => !activeCat || c.id !== activeCat.id);
      const pool = candidates.length > 0 ? candidates : BLIND_RANK_CATEGORIES;
      return pool[Math.floor(Math.random() * pool.length)];
    }
    return BLIND_RANK_CATEGORIES.find((c) => c.id === chosen) || BLIND_RANK_CATEGORIES[0];
  }

  function drawFreshItemsForCat(cat, count) {
    const picked = shuffle(drawUnseen(state, `blindrank_${cat.id}`, cat.items, (x) => x, count));
    persist();
    return picked;
  }

  function getActiveRankerName() {
    if (!state.players || state.players.length === 0) return 'שחקן 1';
    return state.players[turnPlayerIdx % state.players.length].name;
  }

  function rankMedal(rankNum, maxSlots) {
    if (rankNum === 1) return '🥇';
    if (rankNum === 2) return '🥈';
    if (rankNum === 3) return '🥉';
    if (rankNum === maxSlots) return '💀';
    return `#${rankNum}`;
  }

  function render() {
    const ranker = getActiveRankerName();
    dom.catBadge.textContent = `${activeCat.emoji} ${activeCat.name}`;
    dom.progressBadge.textContent = finished
      ? `הושלם! ${totalSlots}/${totalSlots}`
      : `פריט ${currentIndex + 1} מתוך ${totalSlots}`;
    dom.playerName.textContent = ranker;

    dom.currentCard.classList.toggle('hidden', finished);
    dom.doneBox.classList.toggle('hidden', !finished);

    if (!finished) {
      dom.currentItemText.textContent = queue[currentIndex] || '';
    } else {
      dom.doneTitle.textContent = `הדירוג העיוור של ${ranker} מוכן! 🔥`;
    }

    dom.slotsList.innerHTML = placed
      .map((val, idx) => {
        const rankNum = idx + 1;
        const isFilled = val !== null;
        const isLast = rankNum === totalSlots;
        const isFirst = rankNum === 1;
        return `
          <button
            type="button"
            class="br-slot ${isFilled ? 'is-filled' : 'is-empty'} ${isFirst ? 'is-gold' : ''} ${isLast ? 'is-skull' : ''}"
            data-br-slot="${idx}"
            ${isFilled || finished ? 'disabled' : ''}
          >
            <span class="br-slot-num">${rankMedal(rankNum, totalSlots)}</span>
            <span class="br-slot-label">${
              isFilled
                ? escapeHtml(val)
                : isFirst
                ? 'מקום 1 — הכי טוב! (לחצו לנעילה)'
                : isLast
                ? `מקום ${rankNum} — הכי גרוע (לחצו לנעילה)`
                : `מקום ${rankNum} — פנוי`
            }</span>
            <span class="br-slot-state">${isFilled ? '🔒' : '👆'}</span>
          </button>`;
      })
      .join('');
  }

  function startRound(forceRandomCat = false) {
    activeCat = pickCategory(forceRandomCat);
    totalSlots = Math.min(Number(state.settings.blindRankSize) === 10 ? 10 : 5, activeCat.items.length);
    queue = drawFreshItemsForCat(activeCat, totalSlots);
    placed = Array(totalSlots).fill(null);
    currentIndex = 0;
    finished = false;
    render();
  }

  dom.slotsList?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-br-slot]');
    if (!btn || finished) return;
    const idx = Number(btn.dataset.brSlot);
    if (placed[idx] !== null) return;

    placed[idx] = queue[currentIndex];
    currentIndex += 1;

    if (currentIndex >= totalSlots) {
      finished = true;
      feedback.winCivilians();
      if (launchConfetti) launchConfetti();
    } else {
      feedback.nextPlayer();
    }
    render();
  });

  dom.btnShare?.addEventListener('click', async () => {
    const ranker = getActiveRankerName();
    const lines = [
      `🏆 הדירוג העיוור של ${ranker} — ${activeCat.emoji} ${activeCat.name} (1–${totalSlots}):`,
      '',
      ...placed.map((item, i) => `${rankMedal(i + 1, totalSlots)} ${i + 1}. ${item}`),
      '',
      'שיחקנו באפליקציית "המתחזה" 🎭',
    ];
    const text = lines.join('\n');
    feedback.tap();
    if (navigator.share) {
      try {
        await navigator.share({ title: `דירוג עיוור — ${activeCat.name}`, text });
        return;
      } catch {
        // fallback
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('הדירוג הועתק! הדביקו בוואטסאפ 📋', 2400);
    } catch {
      showToast('לא ניתן להעתיק בדפדפן זה');
    }
  });

  dom.btnSameCat?.addEventListener('click', () => {
    turnPlayerIdx += 1;
    feedback.nextPlayer();
    startRound(false);
  });

  dom.btnRandomCat?.addEventListener('click', () => {
    turnPlayerIdx += 1;
    feedback.nextPlayer();
    startRound(true);
  });

  dom.btnExit?.addEventListener('click', () => {
    feedback.tap();
    onExit();
  });

  function start() {
    turnPlayerIdx = drawStarterIndex(state.players, state.fairness);
    startRound(false);
    switchScreen('blindrank');
  }

  function stop() {}

  function snapshot() {
    return { catId: activeCat.id, totalSlots, queue, currentIndex, placed, turnPlayerIdx, finished };
  }

  function restore(d) {
    const found = BLIND_RANK_CATEGORIES.find((c) => c.id === d.catId);
    if (!found) throw new Error('הקטגוריה כבר לא קיימת');
    activeCat = found;
    ({ totalSlots, queue, currentIndex, placed, turnPlayerIdx, finished } = d);
    render();
    switchScreen('blindrank');
  }

  return { start, stop, snapshot, restore, isFinished: () => finished };
}

// ============================================================
// 4. 💰 כמה זה עולה בישראל? (REAL HD PHOTOS + LIVE PRICE SYNC)
// ============================================================
function readJsonLS(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeJsonLS(key, val) {
  try {
    localStorage.setItem(key, JSON.stringify(val));
  } catch {
    // ignore
  }
}

export function createPriceGuessController({
  state,
  persist,
  switchScreen,
  showToast,
  escapeHtml,
  launchConfetti,
  onExit,
}) {
  const dom = {
    progressBadge: $('pgProgressBadge'),
    catBadge: $('pgCatBadge'),
    playStage: $('pgPlayStage'),
    itemPhoto: $('pgItemPhoto'),
    itemEmoji: $('pgItemEmoji'),
    itemName: $('pgItemName'),
    updatedBadge: $('pgUpdatedBadge'),
    inputsList: $('pgInputsList'),
    btnReveal: $('pgBtnReveal'),
    resultCard: $('pgResultCard'),
    realPriceVal: $('pgRealPriceVal'),
    realPriceNote: $('pgRealPriceNote'),
    btnEditLocalPrice: $('pgBtnEditLocalPrice'),
    roundRankList: $('pgRoundRankList'),
    btnNextItem: $('pgBtnNextItem'),
    finalStage: $('pgFinalStage'),
    finalPodium: $('pgFinalPodium'),
    btnShareFinal: $('pgBtnShareFinal'),
    btnPlayAgain: $('pgBtnPlayAgain'),
    btnExit: $('pgBtnExit'),
  };

  let itemsQueue = [];
  let roundIdx = 0;
  let totalRounds = 5;
  let revealed = false;
  let sessionPoints = {};
  let order = []; // סדר המנחשים בפריט הנוכחי
  let guesses = {}; // playerId -> מספר | null (דילוג). לא מוצג לאף אחד עד החשיפה.
  let lastScored = null;
  let finished = false;
  let syncedFeed = readJsonLS(PRICE_SYNC_KEY, null);
  let userOverrides = readJsonLS(PRICE_USER_OVERRIDES_KEY, {});

  // סנכרון שקט של קובץ המחירון העדכני מהשרת כשיש אינטרנט (נשמר ל-localStorage לאופליין)
  async function syncLivePricesInBackground() {
    try {
      const res = await fetch('./data/prices-live.json', { cache: 'no-cache' });
      if (!res.ok) return;
      const data = await res.json();
      if (data && data.prices && typeof data.prices === 'object') {
        syncedFeed = data;
        writeJsonLS(PRICE_SYNC_KEY, data);
      }
    } catch {
      // עובד 100% אופליין מהמחירון המובנה / השמור
    }
  }
  if (typeof window !== 'undefined') {
    syncLivePricesInBackground();
  }

  function getResolvedItem(baseItem) {
    const feedEntry = syncedFeed?.prices?.[baseItem.id];
    const userEntry = userOverrides?.[baseItem.id];
    return {
      ...baseItem,
      price:
        userEntry && Number.isFinite(userEntry.price)
          ? userEntry.price
          : feedEntry && Number.isFinite(feedEntry.price)
          ? feedEntry.price
          : baseItem.price,
      note:
        userEntry?.note ||
        feedEntry?.note ||
        baseItem.note,
      isUserEdited: Boolean(userEntry),
    };
  }

  function formatNis(n) {
    return `${Number(n).toLocaleString('he-IL')} ₪`;
  }

  function renderPlayItem() {
    const item = getResolvedItem(itemsQueue[roundIdx]);
    const catNames = { food: '🥙 אוכל וסופר', tech: '📱 טכנולוגיה וקניות', life: '🇮🇱 חיים בישראל' };

    dom.playStage.classList.remove('hidden');
    dom.finalStage.classList.add('hidden');
    dom.progressBadge.textContent = `פריט ${roundIdx + 1} מתוך ${totalRounds}`;
    dom.catBadge.textContent = catNames[item.cat] || '💰 בישראל';
    dom.itemEmoji.textContent = item.emoji;
    dom.itemName.textContent = item.name;
    dom.updatedBadge.textContent = item.isUserEdited
      ? '✏️ מחיר מותאם אישית'
      : syncedFeed?.label || PRICE_GUESS_UPDATED_LABEL;

    if (dom.itemPhoto) {
      dom.itemPhoto.removeAttribute('src');
      if (item.img) {
        dom.itemPhoto.classList.remove('hidden');
        dom.itemPhoto.alt = item.name;
        dom.itemPhoto.onerror = () => dom.itemPhoto.classList.add('hidden');
        dom.itemPhoto.src = item.img;
      } else {
        dom.itemPhoto.classList.add('hidden');
      }
    }

    dom.resultCard.classList.add('hidden');
    dom.inputsList.classList.remove('hidden');
    renderGuessStep();
  }

  function isLocked(id) {
    return Object.prototype.hasOwnProperty.call(guesses, id);
  }

  function getGuessers() {
    return order.map((id) => state.players.find((p) => p.id === id)).filter(Boolean);
  }

  /** שחקן אחד בכל פעם, שדה ריק בכל תור. ניחוש שננעל לא מוצג שוב עד שכולם סיימו. */
  function renderGuessStep(draft = '') {
    const guessers = getGuessers();
    const current = guessers.find((p) => !isLocked(p.id));
    dom.btnReveal.classList.toggle('hidden', Boolean(current));

    const chips = guessers
      .map((p) => {
        const mark = !isLocked(p.id) ? (p === current ? '👉' : '⏳') : guesses[p.id] === null ? '⏭️' : '✅';
        return `<button type="button" class="pg-chip ${p === current ? 'is-current' : ''}" data-pg-redo="${escapeHtml(p.id)}" ${
          isLocked(p.id) ? '' : 'disabled'
        }>${mark} ${escapeHtml(p.name)}</button>`;
      })
      .join('');

    dom.inputsList.innerHTML = current
      ? `
        <div class="pg-turn">
          <div class="pg-turn-kicker">מעבירים את הטלפון אל</div>
          <div class="pg-turn-name">${escapeHtml(current.name)}</div>
          <form class="pg-turn-form" data-pg-form="${escapeHtml(current.id)}" autocomplete="off">
            <div class="pg-input-wrap">
              <input type="text" inputmode="decimal" class="pg-price-input" id="pgGuessInput"
                maxlength="9" autocomplete="off" placeholder="כמה?" aria-label="הניחוש שלך בשקלים" aria-label="הניחוש של ${escapeHtml(current.name)} בשקלים" />
              <span class="pg-nis-unit">₪</span>
            </div>
            <button type="submit" class="btn btn-primary btn-lg">🔒 נעילה והעברה הלאה</button>
          </form>
          <button type="button" class="link-btn muted" data-pg-skip="${escapeHtml(current.id)}">דילוג על התור</button>
        </div>
        <div class="pg-chips">${chips}</div>`
      : `
        <div class="pg-turn">
          <div class="pg-turn-name">כולם ניחשו! 🤐</div>
          <div class="pg-turn-kicker">הניחושים ייחשפו יחד עם המחיר. טעיתם? לחיצה על השם מאפשרת לנחש מחדש.</div>
        </div>
        <div class="pg-chips">${chips}</div>`;
    const input = $('pgGuessInput');
    if (input) input.value = draft;
  }

  function parsePrice(raw) {
    const text = String(raw || '').replace(/[₪\s]/g, '').replace(/,(?=\d{3}(\D|$))/g, '').replace(',', '.');
    if (text === '') return NaN;
    const val = Number(text);
    return Number.isFinite(val) && val >= 0 ? val : NaN;
  }

  dom.inputsList?.addEventListener('submit', (e) => {
    e.preventDefault();
    const form = e.target.closest('[data-pg-form]');
    if (!form || revealed) return;
    const val = parsePrice($('pgGuessInput').value);
    if (Number.isNaN(val)) {
      feedback.error();
      showToast('צריך להזין מחיר בשקלים (או לדלג על התור)');
      return;
    }
    guesses[form.dataset.pgForm] = val;
    document.activeElement?.blur();
    feedback.nextPlayer();
    renderGuessStep();
  });

  dom.inputsList?.addEventListener('click', (e) => {
    const skip = e.target.closest('[data-pg-skip]');
    const redo = e.target.closest('[data-pg-redo]');
    if (revealed || (!skip && !redo)) return;
    if (skip) guesses[skip.dataset.pgSkip] = null;
    else delete guesses[redo.dataset.pgRedo];
    feedback.tap();
    renderGuessStep();
  });

  function beginItem() {
    revealed = false;
    lastScored = null;
    guesses = {};
    // בכל פריט מתחיל השחקן הבא, כדי שלא תמיד אותו אחד ינחש ראשון
    if (order.length) order = [...order.slice(1), order[0]];
    renderPlayItem();
  }

  function revealCurrentPrice() {
    if (revealed) return;
    const item = getResolvedItem(itemsQueue[roundIdx]);
    const entered = getGuessers()
      .filter((p) => Number.isFinite(guesses[p.id]))
      .map((p) => ({ playerId: p.id, playerName: p.name, guess: guesses[p.id] }));

    if (entered.length === 0) {
      feedback.error();
      showToast('צריך לפחות ניחוש אחד כדי לחשוף את המחיר! 💰');
      return;
    }

    revealed = true;
    const scored = scorePriceGuesses(item.price, entered);
    let anyBullseye = false;

    scored.forEach((entry) => {
      recordScore(state, entry.playerName, entry.points, entry.isWinner);
      if (entry.points > 0) {
        sessionPoints[entry.playerName] = (sessionPoints[entry.playerName] || 0) + entry.points;
      }
      if (entry.isBullseye) anyBullseye = true;
    });
    persist();
    lastScored = scored;
    renderResult(item, scored);

    if (anyBullseye) {
      feedback.winCivilians();
      if (launchConfetti) launchConfetti();
    } else {
      feedback.gavelSold();
    }
  }

  function renderResult(item, scored) {
    dom.inputsList.classList.add('hidden');
    dom.btnReveal.classList.add('hidden');
    dom.resultCard.classList.remove('hidden');

    dom.realPriceVal.textContent = formatNis(item.price);
    dom.realPriceNote.textContent = item.note || '';

    dom.roundRankList.innerHTML = scored
      .map((entry) => {
        const diffLabel =
          entry.diff === 0
            ? 'מדויק בול! 🎯'
            : entry.signedDiff > 0
            ? `גבוה ב-${formatNis(Math.round(entry.diff))}`
            : `נמוך ב-${formatNis(Math.round(entry.diff))}`;
        return `
          <div class="pg-rank-row ${entry.isWinner ? 'is-winner' : ''}">
            <div class="pg-rank-main">
              <div class="pg-rank-name">${escapeHtml(entry.playerName)}</div>
              <div class="pg-rank-sub">ניחוש: ${formatNis(entry.guess)} · ${diffLabel}</div>
            </div>
            ${entry.badge ? `<span class="badge badge-warning">${entry.badge}</span>` : ''}
          </div>`;
      })
      .join('');

    dom.btnNextItem.textContent =
      roundIdx + 1 >= totalRounds ? '🏆 לתוצאות המשחק!' : 'לפריט הבא ←';
  }

  function showFinalPodium() {
    finished = true;
    renderPodium();
    feedback.winCivilians();
    if (launchConfetti) launchConfetti();
  }

  function renderPodium() {
    dom.playStage.classList.add('hidden');
    dom.finalStage.classList.remove('hidden');

    const sorted = state.players
      .map((p) => ({ name: p.name, pts: sessionPoints[p.name] || 0 }))
      .sort((a, b) => b.pts - a.pts);

    const medals = ['🥇', '🥈', '🥉'];
    dom.finalPodium.innerHTML = sorted
      .map(
        (row, idx) => `
        <div class="pg-rank-row ${idx === 0 && row.pts > 0 ? 'is-winner' : ''}">
          <div class="pg-rank-main">
            <div class="pg-rank-name">${medals[idx] || `#${idx + 1}`} ${escapeHtml(row.name)}</div>
            <div class="pg-rank-sub">סה״כ בטבלה הכוללת: ${state.scores[row.name]?.points || 0} נק׳</div>
          </div>
          <span class="badge badge-accent">${row.pts} נק׳ במשחק</span>
        </div>`
      )
      .join('');
  }

  dom.btnEditLocalPrice?.addEventListener('click', () => {
    const baseItem = itemsQueue[roundIdx];
    if (!baseItem) return;
    const current = getResolvedItem(baseItem);
    const input = prompt(`עדכון מחיר עדכני ל-"${baseItem.name}" (בשקלים ₪):`, String(current.price));
    if (input === null) return;
    const nextPrice = Number(input.trim());
    if (!Number.isFinite(nextPrice) || nextPrice <= 0) {
      feedback.error();
      showToast('נא להזין מספר חיובי בשקלים');
      return;
    }
    userOverrides[baseItem.id] = { price: nextPrice, note: `עודכן ידנית בטלפון (${formatNis(nextPrice)})` };
    writeJsonLS(PRICE_USER_OVERRIDES_KEY, userOverrides);
    dom.realPriceVal.textContent = formatNis(nextPrice);
    dom.realPriceNote.textContent = userOverrides[baseItem.id].note;
    dom.updatedBadge.textContent = '✏️ מחיר מותאם אישית';
    feedback.tap();
    showToast(`המחיר עודכן ל-${formatNis(nextPrice)} ונשמר למשחקים הבאים ✅`, 2400);
  });

  dom.btnReveal?.addEventListener('click', revealCurrentPrice);

  dom.btnNextItem?.addEventListener('click', () => {
    feedback.nextPlayer();
    if (roundIdx + 1 >= totalRounds) {
      showFinalPodium();
    } else {
      roundIdx += 1;
      beginItem();
    }
  });

  dom.btnShareFinal?.addEventListener('click', async () => {
    const sorted = state.players
      .map((p) => ({ name: p.name, pts: sessionPoints[p.name] || 0 }))
      .sort((a, b) => b.pts - a.pts);
    const medals = ['🥇', '🥈', '🥉'];
    const text = [
      '💰 תוצאות "כמה זה עולה בישראל?" (₪):',
      '',
      ...sorted.map((r, i) => `${medals[i] || `${i + 1}.`} ${r.name} — ${r.pts} נק׳`),
      '',
      'שיחקנו באפליקציית "המתחזה" 🎭',
    ].join('\n');
    feedback.tap();
    if (navigator.share) {
      try {
        await navigator.share({ title: 'כמה זה עולה בישראל?', text });
        return;
      } catch {
        // fallback
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('התוצאות הועתקו! הדביקו בוואטסאפ 📋', 2400);
    } catch {
      showToast('לא ניתן להעתיק בדפדפן זה');
    }
  });

  dom.btnPlayAgain?.addEventListener('click', () => {
    feedback.nextPlayer();
    start();
  });

  dom.btnExit?.addEventListener('click', () => {
    feedback.tap();
    onExit();
  });

  function start() {
    syncLivePricesInBackground();
    const cat = state.settings.priceGuessCategory || 'all';
    const pool = cat === 'all' ? PRICE_GUESS_ITEMS : PRICE_GUESS_ITEMS.filter((x) => x.cat === cat);
    const source = pool.length > 0 ? pool : PRICE_GUESS_ITEMS;
    totalRounds = Math.min(Number(state.settings.priceGuessRounds) === 8 ? 8 : 5, source.length);
    itemsQueue = shuffle(drawUnseen(state, 'priceguess', source, (x) => x.id, totalRounds));
    const first = drawStarterIndex(state.players, state.fairness);
    persist();
    const ids = state.players.map((p) => p.id);
    // beginItem מסובב את הסדר בצעד אחד, לכן מתחילים צעד אחד לפני הפותח שהוגרל
    const from = (first - 1 + ids.length) % Math.max(1, ids.length);
    order = [...ids.slice(from), ...ids.slice(0, from)];
    roundIdx = 0;
    finished = false;
    sessionPoints = {};
    beginItem();
    switchScreen('priceguess');
  }

  function stop() {}

  function snapshot() {
    return {
      itemIds: itemsQueue.map((x) => x.id),
      roundIdx, revealed, sessionPoints, order, guesses, lastScored, finished,
      draft: $('pgGuessInput')?.value || '',
    };
  }

  function restore(d) {
    itemsQueue = d.itemIds.map((id) => PRICE_GUESS_ITEMS.find((x) => x.id === id)).filter(Boolean);
    if (itemsQueue.length !== d.itemIds.length) throw new Error('הפריטים השתנו');
    totalRounds = itemsQueue.length;
    ({ roundIdx, revealed, sessionPoints, order, guesses, lastScored, finished } = d);
    renderPlayItem();
    if (finished) renderPodium();
    else if (revealed) renderResult(getResolvedItem(itemsQueue[roundIdx]), lastScored || []);
    else renderGuessStep(d.draft);
    switchScreen('priceguess');
  }

  return { start, stop, snapshot, restore, isFinished: () => finished };
}
