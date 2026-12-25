/**
 * בקרים למשחקי המסיבה המהירים:
 * 1. 🎯 על הסקאלה (Wavelength)
 * 2. 💣 הפצצה (Pass the Bomb)
 * 3. 💵 משחק ה-20 דולר ($20 Draft)
 *
 * לכל בקר: start() משחק חדש, stop() עצירת טיימרים, snapshot() מצב לשמירה, restore(data) המשך מאותה נקודה.
 */
import { WAVELENGTH_SPECTRUMS, BOMB_PROMPTS, DRAFT20_THEMES } from './data/party-games.js';
import { shuffle } from './engine.js';
import { drawStarterIndex } from './fairness.js';
import { drawUnseen, recordScore } from './storage.js';
import { feedback } from './feedback.js';
import {
  NANO_BANANA_MODELS,
  getSavedGeminiKey,
  saveGeminiKey,
  getSavedNbModel,
  saveNbModel,
  buildDraft20CompositePrompt,
  generateNanoBananaImage,
  saveAiImage,
  loadAiImages,
  clearAiImages,
} from './nano-banana.js';

const CX = 160;
const CY = 164;
const ARC_R = 134;
const NEEDLE_R = 128;

function polar(val, radius) {
  const clamped = Math.max(0, Math.min(100, val));
  const rad = (clamped / 100) * Math.PI;
  return {
    x: CX + radius * Math.cos(rad),
    y: CY - radius * Math.sin(rad),
  };
}

/**
 * מחזיר SVG Path לקשת בין vLow (ימין) ל-vHigh (שמאל) על חצי המעגל העליון.
 */
export function buildArcPath(vLow, vHigh, radius = ARC_R) {
  const a = Math.max(0, Math.min(100, vLow));
  const b = Math.max(0, Math.min(100, vHigh));
  const start = polar(b, radius); // צד שמאל יותר
  const end = polar(a, radius); // צד ימין יותר
  return `M ${start.x.toFixed(1)} ${start.y.toFixed(1)} A ${radius} ${radius} 0 0 1 ${end.x.toFixed(1)} ${end.y.toFixed(1)}`;
}

export function evaluateWavelengthScore(target, guess) {
  const diff = Math.abs(target - guess);
  if (diff <= 4) {
    return { points: 4, tier: 'hit-bull', emoji: '🎯🔥', title: 'בול בפוני! +4 נק׳', sub: 'פגעתם בדיוק במרכז המטרה!' };
  }
  if (diff <= 9.5) {
    return { points: 3, tier: 'hit-mid', emoji: '⚡', title: 'קרוב אש! +3 נק׳', sub: `סטייה של ${Math.round(diff)} אחוזים בלבד.` };
  }
  if (diff <= 16) {
    return { points: 2, tier: 'hit-outer', emoji: '👍', title: 'באזור! +2 נק׳', sub: `סטייה של ${Math.round(diff)} אחוזים — יפה מאוד!` };
  }
  return { points: 0, tier: 'hit-miss', emoji: '😬', title: 'פספוס! 0 נק׳', sub: `המטרה הייתה ב-${Math.round(target)}% (ניחשתם ${Math.round(guess)}%).` };
}

// ============================================================
// CONTROLLER 1: WAVELENGTH (על הסקאלה)
// ============================================================
export function createWavelengthController({
  state,
  persist,
  switchScreen,
  showToast,
  launchConfetti,
  onExit,
}) {
  const $ = (id) => document.getElementById(id);
  const dom = {
    psychicName: $('wlPsychicName'),
    teamScore: $('wlTeamScore'),
    streak: $('wlStreak'),
    phaseHint: $('wlPhaseHint'),
    clueInputWrap: $('wlClueInputWrap'),
    clueInput: $('wlClueInput'),
    clueBanner: $('wlClueBanner'),
    poleRight: $('wlPoleRight'),
    poleLeft: $('wlPoleLeft'),
    btnSwapAxis: $('wlBtnSwapAxis'),
    dialWrap: $('wlDialWrap'),
    targetGroup: $('wlTargetGroup'),
    arcOuter: $('wlArcOuter'),
    arcMid: $('wlArcMid'),
    arcBull: $('wlArcBull'),
    needleLine: $('wlNeedleLine'),
    coverBadge: $('wlCoverBadge'),
    sliderWrap: $('wlSliderWrap'),
    slider: $('wlSlider'),
    sliderRightLabel: $('wlSliderRightLabel'),
    sliderLeftLabel: $('wlSliderLeftLabel'),
    sliderValue: $('wlSliderValue'),
    resultBox: $('wlResultBox'),
    resultEmoji: $('wlResultEmoji'),
    resultTitle: $('wlResultTitle'),
    resultSub: $('wlResultSub'),
    btnHoldPeek: $('wlBtnHoldPeek'),
    btnReadyForGuess: $('wlBtnReadyForGuess'),
    btnLockGuess: $('wlBtnLockGuess'),
    btnNextTurn: $('wlBtnNextTurn'),
    btnExit: $('wlBtnExit'),
  };

  let psychicIdx = 0;
  let teamScore = 0;
  let streak = 0;
  let lastTickBucket = 10;
  let phase = 'peek'; // 'peek' | 'guess' | 'reveal'
  let currentAxis = WAVELENGTH_SPECTRUMS[0];
  let targetValue = 50;
  let guessValue = 50;
  let hasPeeked = false;

  function getWlPool() {
    const cat = state.settings.wavelengthCategory || 'all';
    if (cat === 'all') return WAVELENGTH_SPECTRUMS;
    const filtered = WAVELENGTH_SPECTRUMS.filter((item) => item.cat === cat);
    return filtered.length ? filtered : WAVELENGTH_SPECTRUMS;
  }

  function drawAxis() {
    const [item] = drawUnseen(state, 'wavelength', getWlPool(), (x) => x.id);
    persist();
    return Math.random() < 0.5 ? [item.right, item.left] : [item.left, item.right];
  }

  function updateNeedle(val, withFeedback = false) {
    guessValue = Math.max(0, Math.min(100, Math.round(val)));
    const tip = polar(guessValue, NEEDLE_R);
    dom.needleLine.setAttribute('x2', tip.x.toFixed(1));
    dom.needleLine.setAttribute('y2', tip.y.toFixed(1));
    dom.slider.value = String(guessValue);
    dom.sliderValue.textContent = `${guessValue}%`;
    if (withFeedback) {
      const bucket = Math.floor(guessValue / 5);
      if (bucket !== lastTickBucket) {
        lastTickBucket = bucket;
        feedback.tick();
      }
    }
  }

  function renderTargetArcs() {
    dom.arcOuter.setAttribute('d', buildArcPath(targetValue - 16, targetValue + 16));
    dom.arcMid.setAttribute('d', buildArcPath(targetValue - 9.5, targetValue + 9.5));
    dom.arcBull.setAttribute('d', buildArcPath(targetValue - 4, targetValue + 4));
  }

  function getPsychicName() {
    return state.players.length ? state.players[psychicIdx % state.players.length].name : 'מנחה';
  }

  function setupTurn(keepAxis = false) {
    if (!keepAxis) {
      currentAxis = drawAxis();
    }
    targetValue = 14 + Math.floor(Math.random() * 73); // 14..86
    phase = 'peek';
    hasPeeked = false;
    dom.clueInput.value = '';
    renderPeek();
  }

  function renderPeek() {
    const psychic = { name: getPsychicName() };
    dom.psychicName.textContent = psychic.name;
    dom.teamScore.textContent = String(teamScore);
    dom.streak.textContent = String(streak);
    dom.clueInputWrap.classList.toggle('hidden', !hasPeeked);
    dom.clueBanner.classList.add('hidden');
    dom.poleRight.textContent = currentAxis[0];
    dom.poleLeft.textContent = currentAxis[1];
    dom.sliderRightLabel.textContent = currentAxis[0];
    dom.sliderLeftLabel.textContent = currentAxis[1];

    renderTargetArcs();
    updateNeedle(50);

    dom.targetGroup.classList.add('hidden');
    dom.coverBadge.classList.remove('hidden');
    dom.coverBadge.textContent = '🔒 המטרה מוסתרת';
    dom.sliderWrap.classList.add('hidden');
    dom.resultBox.classList.add('hidden');
    dom.btnSwapAxis.classList.remove('hidden');

    dom.phaseHint.textContent =
      `העבירו את הטלפון ל${psychic.name}: לוחצים ומחזיקים כדי לראות איפה המטרה, וחושבים על רמז אחד חד!`;

    dom.btnHoldPeek.classList.remove('hidden');
    dom.btnReadyForGuess.classList.remove('hidden');
    dom.btnReadyForGuess.disabled = !hasPeeked;
    dom.btnLockGuess.classList.add('hidden');
    dom.btnNextTurn.classList.add('hidden');
  }

  function enterGuessPhase() {
    phase = 'guess';
    renderGuess();
    feedback.nextPlayer();
  }

  function renderGuess() {
    const clue = dom.clueInput.value.trim();
    dom.clueInputWrap.classList.add('hidden');
    if (clue) {
      dom.clueBanner.textContent = `💡 רמז המנחה: ״${clue}״`;
      dom.clueBanner.classList.remove('hidden');
    } else {
      dom.clueBanner.classList.add('hidden');
    }
    dom.targetGroup.classList.add('hidden');
    dom.coverBadge.classList.add('hidden');
    dom.sliderWrap.classList.remove('hidden');
    dom.btnSwapAxis.classList.add('hidden');
    dom.btnHoldPeek.classList.add('hidden');
    dom.btnReadyForGuess.classList.add('hidden');
    dom.btnLockGuess.classList.remove('hidden');
    dom.phaseHint.textContent =
      'המנחה נותן רמז אחד בקול. עכשיו שאר הקבוצה מזיזה את המחוג ונועלת ניחוש 🎯';
  }

  function lockAndReveal() {
    phase = 'reveal';
    const res = evaluateWavelengthScore(targetValue, guessValue);
    teamScore += res.points;
    streak = res.points > 0 ? streak + 1 : 0;
    if (state.players.length > 0) {
      recordScore(state, getPsychicName(), res.points, res.points >= 3);
      persist();
    }
    renderReveal(res);

    if (res.points >= 3) {
      feedback.winCivilians();
      launchConfetti(true);
    } else if (res.points > 0) {
      feedback.reveal();
    } else {
      feedback.dramatic(false);
    }
  }

  function renderReveal(res) {
    dom.teamScore.textContent = String(teamScore);
    dom.streak.textContent = String(streak);
    dom.coverBadge.classList.add('hidden');
    dom.targetGroup.classList.remove('hidden');
    dom.sliderWrap.classList.add('hidden');
    dom.btnLockGuess.classList.add('hidden');
    dom.btnNextTurn.classList.remove('hidden');

    dom.resultBox.className = `wl-result-box ${res.tier}`;
    dom.resultEmoji.textContent = res.emoji;
    dom.resultTitle.textContent = res.title;
    dom.resultSub.textContent = res.sub;
    dom.phaseHint.textContent =
      res.points >= 3 ? 'איזה תיאום מוחות מטורף!! 🔥' : 'יאללה, לתור המנחה הבא!';
  }

  // Event bindings
  const startPeek = (e) => {
    if (phase !== 'peek') return;
    if (e && e.cancelable) e.preventDefault();
    dom.targetGroup.classList.remove('hidden');
    dom.coverBadge.classList.add('hidden');
    feedback.reveal();
    if (!hasPeeked) {
      hasPeeked = true;
      dom.btnReadyForGuess.disabled = false;
      dom.clueInputWrap.classList.remove('hidden');
    }
  };

  const endPeek = () => {
    if (phase !== 'peek') return;
    dom.targetGroup.classList.add('hidden');
    dom.coverBadge.classList.remove('hidden');
  };

  dom.btnHoldPeek.addEventListener('pointerdown', startPeek);
  dom.btnHoldPeek.addEventListener('pointerup', endPeek);
  dom.btnHoldPeek.addEventListener('pointercancel', endPeek);
  dom.btnHoldPeek.addEventListener('pointerleave', endPeek);
  dom.btnHoldPeek.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('blur', endPeek);

  dom.btnSwapAxis.addEventListener('click', () => {
    if (phase !== 'peek') return;
    feedback.tap();
    currentAxis = drawAxis();
    setupTurn(true);
    showToast('הציר הוחלף 🔀', 1200);
  });

  dom.btnReadyForGuess.addEventListener('click', enterGuessPhase);

  dom.slider.addEventListener('input', () => {
    if (phase !== 'guess') return;
    updateNeedle(Number(dom.slider.value), true);
  });

  // Allow direct tap/drag on SVG dial too
  const handleDialPointer = (e) => {
    if (phase !== 'guess') return;
    const rect = dom.dialWrap.getBoundingClientRect();
    const relX = ((e.clientX - rect.left) / rect.width) * 320;
    const relY = ((e.clientY - rect.top) / rect.height) * 184;
    const dx = relX - CX;
    const dy = Math.max(0, CY - relY);
    const angle = Math.atan2(dy, dx);
    const val = (angle / Math.PI) * 100;
    updateNeedle(val, true);
  };

  let draggingDial = false;
  dom.dialWrap.addEventListener('pointerdown', (e) => {
    if (phase !== 'guess') return;
    draggingDial = true;
    handleDialPointer(e);
  });
  window.addEventListener('pointermove', (e) => {
    if (draggingDial) handleDialPointer(e);
  });
  window.addEventListener('pointerup', () => {
    draggingDial = false;
  });

  dom.btnLockGuess.addEventListener('click', lockAndReveal);

  dom.btnNextTurn.addEventListener('click', () => {
    psychicIdx += 1;
    feedback.nextPlayer();
    setupTurn(false);
  });

  dom.btnExit.addEventListener('click', () => {
    feedback.tap();
    onExit();
  });

  return {
    start() {
      teamScore = 0;
      streak = 0;
      psychicIdx = drawStarterIndex(state.players, state.fairness);
      setupTurn(false);
      switchScreen('wavelength');
    },
    stop() {
      draggingDial = false;
      endPeek();
    },
    snapshot() {
      return {
        psychicIdx, teamScore, streak, phase, currentAxis, targetValue, guessValue, hasPeeked,
        clue: dom.clueInput.value,
      };
    },
    restore(d) {
      ({ psychicIdx, teamScore, streak, phase, currentAxis, targetValue, hasPeeked } = d);
      const guess = d.guessValue;
      dom.clueInput.value = d.clue || '';
      renderPeek();
      if (phase !== 'peek') {
        renderGuess();
        updateNeedle(guess);
      }
      if (phase === 'reveal') renderReveal(evaluateWavelengthScore(targetValue, guess));
      switchScreen('wavelength');
    },
  };
}

// ============================================================
// CONTROLLER 2: PASS THE BOMB (הפצצה!)
// ============================================================
export function createBombController({
  state,
  persist,
  switchScreen,
  showToast,
  escapeHtml,
  onExit,
}) {
  const $ = (id) => document.getElementById(id);
  const dom = {
    stageCard: $('bombStageCard'),
    speedBadge: $('bombSpeedBadge'),
    comboBadge: $('bombComboBadge'),
    emoji: $('bombEmoji'),
    holderBanner: $('bombHolderBanner'),
    holderName: $('bombHolderName'),
    promptLabel: $('bombPromptLabel'),
    promptText: $('bombPromptText'),
    readyTools: $('bombReadyTools'),
    btnSkipPrompt: $('bombBtnSkipPrompt'),
    boomBoard: $('bombBoomBoard'),
    loserBox: $('bombLoserBox'),
    loserGrid: $('bombLoserGrid'),
    btnIgnite: $('bombBtnIgnite'),
    btnPass: $('bombBtnPass'),
    btnNextRound: $('bombBtnNextRound'),
    btnExit: $('bombBtnExit'),
  };

  let currentPrompt = null;
  let phase = 'ready'; // 'ready' | 'running' | 'paused' | 'boom'
  let pausedLeftMs = 0;
  let lastPassAt = 0;
  let running = false;
  let passes = 0;
  let holderIdx = 0;
  let boomCounts = {};
  let fuseEndAt = 0;
  let fuseTotalMs = 30000;
  let tickTimerId = null;
  let explosionTimerId = null;
  let loserRecorded = false;

  const SPEED_RANGES = {
    fast: { min: 12000, max: 24000, label: '⚡ פתיל קצר' },
    normal: { min: 20000, max: 42000, label: '💣 פתיל רגיל' },
    long: { min: 30000, max: 55000, label: '⏳ פתיל ארוך' },
  };

  function clearTimers() {
    running = false;
    if (tickTimerId) {
      clearTimeout(tickTimerId);
      tickTimerId = null;
    }
    if (explosionTimerId) {
      clearTimeout(explosionTimerId);
      explosionTimerId = null;
    }
  }

  function getFilteredPool() {
    const f = state.settings.bombFilter || 'all';
    if (f === 'all') return BOMB_PROMPTS;
    const filtered = BOMB_PROMPTS.filter((p) => p.cat === f);
    return filtered.length ? filtered : BOMB_PROMPTS;
  }

  function renderBoomBoard() {
    const entries = Object.entries(boomCounts).sort((a, b) => b[1] - a[1]);
    if (entries.length === 0) {
      dom.boomBoard.classList.add('hidden');
      dom.boomBoard.innerHTML = '';
      return;
    }
    dom.boomBoard.classList.remove('hidden');
    dom.boomBoard.innerHTML = entries
      .map(([name, count]) => `<span class="bomb-boom-chip">💥 ${escapeHtml(name)}: ${count}</span>`)
      .join('');
  }

  function updateHolderUI() {
    if (!state.players.length) {
      dom.holderBanner.classList.add('hidden');
      return;
    }
    const current = state.players[holderIdx % state.players.length];
    dom.holderName.textContent = current.name;
    dom.holderBanner.classList.remove('hidden');
  }

  function drawPrompt() {
    const [prompt] = drawUnseen(state, 'bomb', getFilteredPool(), (x) => x.text);
    persist();
    return prompt;
  }

  function prepareRound() {
    clearTimers();
    passes = 0;
    loserRecorded = false;
    currentPrompt = drawPrompt();
    phase = 'ready';
    renderReady();
  }

  function renderReady() {
    const speedKey = state.settings.bombSpeed || 'normal';
    const cfg = SPEED_RANGES[speedKey] || SPEED_RANGES.normal;

    dom.stageCard.className = 'card bomb-stage-card';
    dom.speedBadge.textContent = cfg.label;
    dom.comboBadge.textContent = '🔥 העברות: 0';
    dom.emoji.textContent = '💣';
    dom.promptLabel.textContent = 'האתגר לסיבוב הזה:';
    dom.promptText.textContent = currentPrompt.text;

    dom.readyTools.classList.remove('hidden');
    dom.holderBanner.classList.add('hidden');
    dom.loserBox.classList.add('hidden');
    dom.btnIgnite.classList.remove('hidden');
    dom.btnIgnite.textContent = '🔥 הדליקו את הפתיל!';
    dom.btnPass.classList.add('hidden');
    dom.btnNextRound.classList.add('hidden');
    renderBoomBoard();
  }

  function scheduleNextTick() {
    if (!running) return;
    const leftMs = fuseEndAt - Date.now();
    if (leftMs <= 0) return;

    const progress = Math.max(0, Math.min(1, 1 - leftMs / fuseTotalMs));
    dom.stageCard.classList.toggle('is-urgent', progress > 0.68);
    feedback.bombTick(progress);

    // קצב התקתוק מואץ בהדרגה מ-850ms ל-190ms
    const nextDelay = Math.round(850 - progress * 660);
    tickTimerId = setTimeout(scheduleNextTick, nextDelay);
  }

  function igniteBomb() {
    clearTimers();
    if (phase === 'paused') {
      burnFuse(pausedLeftMs);
      return;
    }
    const speedKey = state.settings.bombSpeed || 'normal';
    const cfg = SPEED_RANGES[speedKey] || SPEED_RANGES.normal;
    fuseTotalMs = cfg.min + Math.floor(Math.random() * (cfg.max - cfg.min));
    passes = 0;
    burnFuse(fuseTotalMs);
  }

  function burnFuse(leftMs) {
    fuseEndAt = Date.now() + leftMs;
    phase = 'running';
    running = true;
    lastPassAt = 0;

    dom.stageCard.className = 'card bomb-stage-card is-ticking';
    dom.emoji.textContent = '🧨';
    dom.promptLabel.textContent = 'זרקו תשובה והעבירו מהר!!';
    dom.readyTools.classList.add('hidden');
    dom.btnIgnite.classList.add('hidden');
    dom.btnPass.classList.remove('hidden');
    updateHolderUI();

    scheduleNextTick();
    explosionTimerId = setTimeout(explodeBomb, leftMs);
  }

  /** אחרי רענון או חזרה מהלובי: הפתיל מחכה באותה נקודה עד שלוחצים "המשך". */
  function renderPaused() {
    renderReady();
    dom.readyTools.classList.add('hidden');
    dom.comboBadge.textContent = `🔥 העברות: ${passes}`;
    dom.promptLabel.textContent = 'הפצצה מושהית — ממשיכים מאותה נקודה:';
    dom.btnIgnite.textContent = '▶ המשיכו מאיפה שעצרתם';
    updateHolderUI();
  }

  function explodeBomb() {
    clearTimers();
    phase = 'boom';
    feedback.bombExplode();
    renderBoom();
  }

  function renderBoom() {
    dom.readyTools.classList.add('hidden');
    dom.btnIgnite.classList.add('hidden');
    dom.promptText.textContent = currentPrompt.text;
    updateHolderUI();
    renderBoomBoard();

    dom.stageCard.className = 'card bomb-stage-card is-exploded';
    dom.emoji.textContent = '💥';
    dom.promptLabel.textContent = `הפצצה התפוצצה אחרי ${passes} העברות!`;
    dom.btnPass.classList.add('hidden');
    dom.btnNextRound.classList.remove('hidden');

    dom.loserBox.classList.add('hidden');
    if (state.players.length >= 2 && !loserRecorded) {
      const currentHolder = state.players[holderIdx % state.players.length]?.name;
      dom.loserBox.classList.remove('hidden');
      dom.loserGrid.innerHTML = state.players
        .map((p) => {
          const isCurrent = p.name === currentHolder;
          return `<button type="button" class="peek-player-btn ${isCurrent ? 'is-highlighted' : ''}" data-bomb-loser="${escapeHtml(p.name)}">💥 ${escapeHtml(p.name)}</button>`;
        })
        .join('');
    }
  }

  // Event bindings
  dom.btnSkipPrompt.addEventListener('click', () => {
    if (running) return;
    feedback.tap();
    currentPrompt = drawPrompt();
    dom.promptText.textContent = currentPrompt.text;
  });

  dom.btnIgnite.addEventListener('click', igniteBomb);

  dom.btnPass.addEventListener('click', () => {
    // לחיצה כפולה בטעות לא תדלג על שחקן
    if (!running || Date.now() - lastPassAt < 350) return;
    lastPassAt = Date.now();
    passes += 1;
    holderIdx += 1;
    dom.comboBadge.textContent = `🔥 העברות: ${passes}`;
    updateHolderUI();
    feedback.bombPass();
  });

  dom.loserGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bomb-loser]');
    if (!btn || loserRecorded) return;
    loserRecorded = true;
    const loserName = btn.dataset.bombLoser;
    boomCounts[loserName] = (boomCounts[loserName] || 0) + 1;
    renderBoomBoard();

    for (const p of state.players) {
      recordScore(state, p.name, p.name === loserName ? 0 : 1);
    }
    persist();
    feedback.winCivilians();
    dom.loserBox.classList.add('hidden');
    showToast(`💥 ${loserName} התפוצץ! כל השאר קיבלו +1 נק׳ בטבלה!`, 2800);
  });

  dom.btnNextRound.addEventListener('click', () => {
    feedback.tap();
    prepareRound();
  });

  dom.btnExit.addEventListener('click', () => {
    clearTimers();
    feedback.tap();
    onExit();
  });

  return {
    start() {
      boomCounts = {};
      holderIdx = drawStarterIndex(state.players, state.fairness);
      prepareRound();
      switchScreen('bomb');
    },
    stop() {
      if (phase === 'running') {
        pausedLeftMs = Math.max(1500, fuseEndAt - Date.now());
        phase = 'paused';
      }
      clearTimers();
    },
    snapshot() {
      return {
        phase: phase === 'running' ? 'paused' : phase,
        leftMs: phase === 'running' ? Math.max(1500, fuseEndAt - Date.now()) : pausedLeftMs,
        fuseTotalMs, passes, holderIdx, currentPrompt, boomCounts, loserRecorded,
      };
    },
    restore(d) {
      clearTimers();
      ({ phase, fuseTotalMs, passes, holderIdx, currentPrompt, boomCounts, loserRecorded } = d);
      pausedLeftMs = d.leftMs;
      if (phase === 'boom') renderBoom();
      else if (phase === 'paused') renderPaused();
      else renderReady();
      switchScreen('bomb');
    },
  };
}

// ============================================================
// CONTROLLER 3: $20 DRAFT / משחק ה-20 דולר (בחירת שחקן חופשית + תמונות סטודיו!)
// ============================================================
export function createDraft20Controller({
  state,
  persist,
  switchScreen,
  showToast,
  escapeHtml,
  launchConfetti,
  onExit,
}) {
  const $ = (id) => document.getElementById(id);
  const dom = {
    themeName: $('d20ThemeName'),
    lotCounter: $('d20LotCounter'),
    auctionStage: $('d20AuctionStage'),
    showdownStage: $('d20ShowdownStage'),
    itemCard: $('d20ItemCard'),
    photoBackdrop: $('d20PhotoBackdrop'),
    itemEmoji: $('d20ItemEmoji'),
    itemPhoto: $('d20ItemPhoto'),
    itemTag: $('d20ItemTag'),
    btnCountdown: $('d20BtnCountdown'),
    timerFill: $('d20TimerFill'),
    itemName: $('d20ItemName'),
    bidBox: $('d20BidBox'),
    bidStatus: $('d20BidStatus'),
    biddersGrid: $('d20BiddersGrid'),
    maxHint: $('d20MaxHint'),
    btnMinus: $('d20BtnMinus'),
    priceDisplay: $('d20PriceDisplay'),
    btnPlus: $('d20BtnPlus'),
    quickPrices: $('d20QuickPrices'),
    btnSold: $('d20BtnSold'),
    btnSkip: $('d20BtnSkip'),
    btnUndo: $('d20BtnUndo'),
    btnFinishEarly: $('d20BtnFinishEarly'),
    showdownEmoji: $('d20ShowdownEmoji'),
    showdownTitle: $('d20ShowdownTitle'),
    showdownSub: $('d20ShowdownSub'),
    btnGenAllNb: $('d20BtnGenAllNb'),
    btnNbSettings: $('d20BtnNbSettings'),
    finalCards: $('d20FinalCards'),
    btnShare: $('d20BtnShare'),
    btnPlayAgain: $('d20BtnPlayAgain'),
    btnExit: $('d20BtnExit'),
    modalNb: $('modalNanoBanana'),
    nbKeyInput: $('nbApiKeyInput'),
    nbModelSelect: $('nbModelSelect'),
    btnClearNbKey: $('btnClearNbKey'),
    btnSaveNbKey: $('btnSaveNbKey'),
  };

  const OPTIONAL_TIMER_MS = 5000;
  let theme = DRAFT20_THEMES[0];
  let itemsQueue = [];
  let lotIndex = 0;
  let maxItems = 5;
  let participants = []; // { id, name, budget, items: [{ emoji, name, price, photoUrl, bg }], nbImage, nbModel, nbLoading }
  let selectedPlayerId = null;
  let selectedPrice = 1;
  let winnerId = null;
  let stage = 'auction'; // 'auction' | 'showdown'
  let pendingNbAction = null; // null | 'all' | playerId
  let countdownInterval = null;
  let countdownEnd = 0;
  let lastBeepSec = 6;
  let moves = []; // [{ lotIndex, playerId|null, price }] — לביטול המהלך האחרון
  let gameId = '';

  function stopCountdown() {
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
    dom.btnCountdown.textContent = '⏱️ 5 שנ׳';
    dom.btnCountdown.classList.remove('is-hot');
    dom.timerFill.style.width = '0%';
  }

  function startOptionalCountdown() {
    stopCountdown();
    countdownEnd = Date.now() + OPTIONAL_TIMER_MS;
    lastBeepSec = 6;
    feedback.tap();

    const tick = () => {
      const leftMs = Math.max(0, countdownEnd - Date.now());
      const pct = (leftMs / OPTIONAL_TIMER_MS) * 100;
      const secs = leftMs / 1000;

      dom.timerFill.style.width = `${pct.toFixed(1)}%`;
      dom.btnCountdown.textContent = `⏱️ ${secs.toFixed(1)}`;
      dom.btnCountdown.classList.toggle('is-hot', secs <= 2.2);

      const whole = Math.ceil(secs);
      if (whole <= 3 && whole > 0 && whole < lastBeepSec) {
        lastBeepSec = whole;
        feedback.tick();
      }

      if (leftMs <= 0) {
        stopCountdown();
        feedback.timerDone();
        showToast('⏰ הזמן נגמר! סגרו את המכירה או דלגו!', 2000);
      }
    };
    tick();
    countdownInterval = setInterval(tick, 90);
  }

  function pickTheme(forceDifferentFromId = null) {
    const chosenId = state.settings.draft20Theme || 'random';
    if (chosenId !== 'random' && !forceDifferentFromId) {
      const exact = DRAFT20_THEMES.find((t) => t.id === chosenId);
      if (exact) return exact;
    }
    const pool = DRAFT20_THEMES.filter((t) => t.id !== forceDifferentFromId);
    return drawUnseen(state, 'draft20', pool, (t) => t.id)[0];
  }

  function someoneHasEmptySlot() {
    return participants.some((p) => p.items.length < maxItems);
  }

  function loadItemPhoto(item) {
    dom.photoBackdrop.style.background = `radial-gradient(circle at 50% 35%, ${item.bg || '#4c1d95'}, #090b14 82%)`;
    dom.itemPhoto.classList.add('hidden');
    dom.itemPhoto.removeAttribute('src');
    if (item.img) {
      dom.itemPhoto.onload = () => dom.itemPhoto.classList.remove('hidden');
      dom.itemPhoto.onerror = () => dom.itemPhoto.classList.add('hidden');
      dom.itemPhoto.src = item.img;
    }
    // טוענים מראש רק את הפריטים הקרובים, לא את כל הנושא
    itemsQueue.slice(lotIndex + 1, lotIndex + 4).forEach((next) => {
      if (next.img) new Image().src = next.img;
    });
  }

  function getSelectedPlayer() {
    return participants.find((p) => p.id === selectedPlayerId) || null;
  }

  function getCurrentMaxPrice() {
    const p = getSelectedPlayer();
    return p ? p.budget : 20;
  }

  function clampSelectedPrice() {
    const maxP = getCurrentMaxPrice();
    selectedPrice = Math.max(0, Math.min(maxP, selectedPrice));
  }

  function themeHeader() {
    dom.themeName.textContent = `${theme.emoji} ${theme.name}`;
  }

  function renderCurrentLot() {
    stopCountdown();
    if (lotIndex >= itemsQueue.length || !someoneHasEmptySlot()) {
      openShowdown();
      return;
    }
    selectedPlayerId = null;
    selectedPrice = 1;
    renderLot();
  }

  function renderLot() {
    const item = itemsQueue[lotIndex];
    dom.auctionStage.classList.remove('hidden');
    dom.showdownStage.classList.add('hidden');
    dom.btnFinishEarly.classList.remove('hidden');
    dom.btnUndo.classList.toggle('hidden', moves.length === 0);

    themeHeader();
    dom.lotCounter.textContent = `${lotIndex + 1} / ${itemsQueue.length}`;
    dom.itemTag.textContent = item.tag || 'פריט';
    dom.itemEmoji.textContent = item.emoji || '🎁';
    dom.itemName.textContent = item.name;

    loadItemPhoto(item);

    dom.itemCard.style.animation = 'none';
    dom.itemCard.offsetHeight;
    dom.itemCard.style.animation = '';

    renderSelectionUI();
  }

  function renderSelectionUI() {
    clampSelectedPrice();
    const chosen = getSelectedPlayer();
    const maxP = getCurrentMaxPrice();

    // Update hero banner pill
    if (chosen) {
      dom.bidBox.classList.add('has-bid');
      dom.bidStatus.textContent = `זוכה: ${chosen.name} — $${selectedPrice}`;
      dom.maxHint.textContent = `תקציב של ${chosen.name}: $${chosen.budget}`;
      dom.btnSold.disabled = false;
      dom.btnSold.textContent =
        selectedPrice === 0
          ? `🎁 ל${chosen.name} בחינם ($0)!`
          : `🔨 נמכר ל-${chosen.name} ב-$${selectedPrice}!`;
    } else {
      dom.bidBox.classList.remove('has-bid');
      dom.bidStatus.textContent = 'בחרו מי זכה ובכמה — ואז לחצו נמכר!';
      dom.maxHint.textContent = 'בחרו שחקן כדי לראות תקציב';
      dom.btnSold.disabled = true;
      dom.btnSold.textContent = '🔨 בחרו שחקן כדי לסגור מכירה';
    }

    // Update price stepper & quick chips
    dom.priceDisplay.textContent = `$${selectedPrice}`;
    dom.btnMinus.disabled = selectedPrice <= 0;
    dom.btnPlus.disabled = selectedPrice >= maxP;

    Array.from(dom.quickPrices.querySelectorAll('[data-price]')).forEach((btn) => {
      const val = btn.dataset.price;
      if (val === 'max') {
        btn.disabled = !chosen || maxP <= 0;
        btn.classList.toggle('active', Boolean(chosen) && selectedPrice === maxP && maxP > 0);
      } else {
        const num = Number(val);
        btn.disabled = num > maxP;
        btn.classList.toggle('active', selectedPrice === num);
      }
    });

    // Render selectable player cards (tapping ONLY selects — never auto-bids!)
    dom.biddersGrid.innerHTML = participants
      .map((p) => {
        const isSel = p.id === selectedPlayerId;
        const isFull = p.items.length >= maxItems;

        const slotsHtml = Array.from({ length: maxItems }, (_, i) => {
          const owned = p.items[i];
          if (!owned) return `<div class="d20-slot-thumb"></div>`;
          if (owned.photoUrl) {
            return `<div class="d20-slot-thumb filled"><img src="${escapeHtml(owned.photoUrl)}" alt="" /></div>`;
          }
          return `<div class="d20-slot-thumb filled" style="background:${owned.bg};">${owned.emoji}</div>`;
        }).join('');

        return `
          <button
            type="button"
            class="d20-select-card ${isSel ? 'is-selected' : ''}"
            data-d20-pick="${escapeHtml(p.id)}"
            ${isFull ? 'disabled' : ''}
          >
            <div class="d20-duel-head">
              <span class="d20-duel-name">${isSel ? '✅ ' : ''}${escapeHtml(p.name)}</span>
              <span class="d20-duel-cash">$${p.budget}</span>
            </div>
            <div class="d20-slots-strip" style="grid-template-columns:repeat(${maxItems},1fr);">${slotsHtml}</div>
            <div class="d20-max-note">${isFull ? 'הרכב מלא ✓' : `${p.items.length} / ${maxItems} פריטים`}</div>
          </button>`;
      })
      .join('');
  }

  function completeSale() {
    const chosen = getSelectedPlayer();
    const item = itemsQueue[lotIndex];
    if (!chosen || !item || chosen.items.length >= maxItems) return;

    const price = Math.max(0, Math.min(chosen.budget, selectedPrice));

    chosen.budget -= price;
    chosen.items.push({
      emoji: item.emoji,
      name: item.name,
      price,
      photoUrl: item.img || null,
      bg: item.bg || '#1e293b',
    });

    stopCountdown();
    feedback.gavelSold();
    showToast(`🔨 נמכר ל-${chosen.name} ב-$${price}!`, 1700);

    moves.push({ lotIndex, playerId: chosen.id, price });
    lotIndex += 1;
    renderCurrentLot();
  }

  function undoLastMove() {
    const move = moves.pop();
    if (!move) return;
    const buyer = participants.find((p) => p.id === move.playerId);
    if (buyer) {
      buyer.items.pop();
      buyer.budget += move.price;
    }
    lotIndex = move.lotIndex;
    feedback.tap();
    showToast(buyer ? `↩️ המכירה ל${buyer.name} בוטלה` : '↩️ חזרנו לפריט הקודם', 1700);
    renderCurrentLot();
  }

  function openShowdown() {
    stopCountdown();
    stage = 'showdown';
    winnerId = null;
    renderShowdown();
  }

  function renderShowdown() {
    themeHeader();
    dom.btnFinishEarly.classList.add('hidden');
    dom.auctionStage.classList.add('hidden');
    dom.showdownStage.classList.remove('hidden');
    dom.lotCounter.textContent = 'שיפוט 🏆';
    const winPlayer = participants.find((p) => p.id === winnerId);
    dom.showdownEmoji.textContent = winPlayer ? '👑🎉' : '🏆';
    dom.showdownTitle.textContent = winPlayer
      ? `ניצחון ל${winPlayer.name} ב-$20 Draft!`
      : 'מי בנה את ההרכב הכי מטורף ב-$20?!';
    dom.showdownSub.textContent = winPlayer
      ? '+3 נקודות נוספו לטבלת הניקוד המצטברת!'
      : 'השוו בין ההרכבים והכריזו על המנצח. אפשר גם לייצר תמונת AI של כל הרכב (צריך אינטרנט ומפתח).';

    renderFinalCards();
  }

  function openNbSettingsModal(afterSaveAction = null) {
    pendingNbAction = afterSaveAction;
    dom.nbKeyInput.value = getSavedGeminiKey();
    const savedModel = getSavedNbModel();
    dom.nbModelSelect.innerHTML = NANO_BANANA_MODELS.map(
      (m) =>
        `<option value="${m.id}" ${m.id === savedModel ? 'selected' : ''}>${escapeHtml(m.label)}</option>`
    ).join('');
    dom.modalNb.classList.remove('hidden');
  }

  async function generateForPlayer(player) {
    const apiKey = getSavedGeminiKey();
    if (!apiKey) {
      openNbSettingsModal(player.id);
      return;
    }
    if (player.nbLoading) return;
    player.nbLoading = true;
    renderFinalCards();

    try {
      const prompt = buildDraft20CompositePrompt(theme, player);
      const result = await generateNanoBananaImage({
        apiKey,
        preferredModel: getSavedNbModel(),
        prompt,
      });
      player.nbImage = result.dataUrl;
      player.nbModel = result.modelUsed;
      saveAiImage(gameId, player.id, result.dataUrl);
      feedback.reveal();
      showToast(`🍌 התמונה של ${player.name} מוכנה!`, 2000);
    } catch (err) {
      feedback.error();
      const msg =
        err.status === 401 || err.status === 403
          ? 'מפתח ה-Gemini אינו תקין — בדקו ב-🔑 מפתח AI'
          : `שגיאה ביצירת תמונה: ${err.message || 'נסו שוב'}`;
      showToast(msg, 3600);
    } finally {
      player.nbLoading = false;
      renderFinalCards();
    }
  }

  async function generateForAllPlayers() {
    const apiKey = getSavedGeminiKey();
    if (!apiKey) {
      openNbSettingsModal('all');
      return;
    }
    showToast('🍌 Nano Banana 3 מצייר את ההרכבים של כולם...', 2600);
    await Promise.all(participants.map((p) => generateForPlayer(p)));
  }

  function renderFinalCards() {
    dom.finalCards.innerHTML = participants
      .map((p) => {
        const isWin = winnerId === p.id;
        const tilesHtml =
          p.items.length === 0
            ? `<div class="empty-players" style="grid-column:1/-1;">בלי אף פריט 😅</div>`
            : p.items
                .map(
                  (it) => `
                  <div class="d20-final-tile" style="background:radial-gradient(circle,${it.bg},#090b14);">
                    <span class="d20-final-tile-price">$${it.price}</span>
                    ${
                      it.photoUrl
                        ? `<img src="${escapeHtml(it.photoUrl)}" alt="${escapeHtml(it.name)}" />`
                        : `<div class="d20-final-tile-emoji">${it.emoji}</div>`
                    }
                    <div class="d20-final-tile-label">${escapeHtml(it.name)}</div>
                  </div>`
                )
                .join('');

        let nbBlockHtml = '';
        if (p.nbLoading) {
          nbBlockHtml = `
            <div class="d20-nb-loading">
              <span style="font-size:2rem;">🍌✨</span>
              <span>Nano Banana 3 מצייר את התוצאה של ${escapeHtml(p.name)}...</span>
            </div>`;
        } else if (p.nbImage) {
          nbBlockHtml = `
            <div class="d20-nb-result-wrap">
              <span class="d20-nb-badge">🍌 ${escapeHtml(p.nbModel || 'Nano Banana 3')}</span>
              <img class="d20-nb-result-img" src="${p.nbImage}" alt="תמונת AI של ${escapeHtml(p.name)}" />
            </div>`;
        }

        return `
          <div class="d20-final-card ${isWin ? 'is-winner' : ''}">
            <div class="d20-final-head">
              <span class="d20-final-name">${isWin ? '👑 ' : ''}${escapeHtml(p.name)}</span>
              <span class="badge badge-subtle">נותר $${p.budget}</span>
            </div>
            ${nbBlockHtml}
            <div class="d20-final-photo-grid">${tilesHtml}</div>
            <div class="d20-card-nb-actions">
              <button type="button" class="btn btn-secondary btn-sm" data-d20-gen="${escapeHtml(p.id)}" ${p.nbLoading ? 'disabled' : ''}>
                ${p.nbImage ? '🔄 צייר מחדש (Nano Banana 3)' : '🍌 צור תמונת Nano Banana 3'}
              </button>
              <button type="button" class="btn btn-ghost btn-sm" data-d20-prompt="${escapeHtml(p.id)}" title="העתקת הוראה לציור עבור Gemini">
                📋 העתקת הוראה לציור
              </button>
            </div>
            ${
              winnerId
                ? ''
                : `<button type="button" class="btn btn-warning btn-sm btn-full" data-d20-win="${escapeHtml(p.id)}">👑 הניצחון ל${escapeHtml(p.name)} (+3 נק׳)</button>`
            }
          </div>`;
      })
      .join('');
  }

  // Event bindings
  dom.biddersGrid.addEventListener('click', (e) => {
    const card = e.target.closest('[data-d20-pick]');
    if (!card || card.disabled) return;
    selectedPlayerId = card.dataset.d20Pick;
    feedback.tap();
    renderSelectionUI();
  });

  dom.btnMinus.addEventListener('click', () => {
    if (selectedPrice > 0) {
      selectedPrice -= 1;
      feedback.tap();
      renderSelectionUI();
    }
  });

  dom.btnPlus.addEventListener('click', () => {
    if (selectedPrice < getCurrentMaxPrice()) {
      selectedPrice += 1;
      feedback.bidTick();
      renderSelectionUI();
    }
  });

  dom.quickPrices.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-price]');
    if (!btn || btn.disabled) return;
    const val = btn.dataset.price;
    selectedPrice = val === 'max' ? getCurrentMaxPrice() : Number(val);
    feedback.bidTick();
    renderSelectionUI();
  });

  dom.btnCountdown.addEventListener('click', () => {
    if (countdownInterval) {
      stopCountdown();
      feedback.tap();
    } else {
      startOptionalCountdown();
    }
  });

  dom.btnSold.addEventListener('click', completeSale);

  dom.btnSkip.addEventListener('click', () => {
    stopCountdown();
    feedback.tap();
    moves.push({ lotIndex, playerId: null, price: 0 });
    lotIndex += 1;
    renderCurrentLot();
  });

  dom.btnUndo.addEventListener('click', undoLastMove);

  dom.btnFinishEarly.addEventListener('click', () => {
    if (!confirm('לסיים את המכירה עכשיו ולעבור להשוואת ההרכבים?')) return;
    feedback.tap();
    openShowdown();
  });

  dom.btnGenAllNb.addEventListener('click', () => {
    feedback.tap();
    generateForAllPlayers();
  });

  dom.btnNbSettings.addEventListener('click', () => {
    feedback.tap();
    openNbSettingsModal(null);
  });

  dom.btnClearNbKey.addEventListener('click', () => {
    saveGeminiKey('');
    dom.nbKeyInput.value = '';
    feedback.tap();
    showToast('מפתח ה-Gemini נמחק מהטלפון');
  });

  dom.btnSaveNbKey.addEventListener('click', () => {
    const key = dom.nbKeyInput.value.trim();
    const model = dom.nbModelSelect.value;
    saveNbModel(model);
    if (key) saveGeminiKey(key);
    dom.modalNb.classList.add('hidden');
    feedback.tap();

    if (!key) {
      showToast('לא הוזן מפתח — אפשר עדיין להעתיק הוראה לציור בלחיצה על 📋');
      return;
    }
    showToast('המפתח נשמר מקומית בטלפון 🍌', 1800);
    const action = pendingNbAction;
    pendingNbAction = null;
    if (action === 'all') {
      generateForAllPlayers();
    } else if (action) {
      const target = participants.find((p) => p.id === action);
      if (target) generateForPlayer(target);
    }
  });

  dom.finalCards.addEventListener('click', async (e) => {
    const genBtn = e.target.closest('[data-d20-gen]');
    if (genBtn && !genBtn.disabled) {
      const p = participants.find((x) => x.id === genBtn.dataset.d20Gen);
      if (p) {
        feedback.tap();
        generateForPlayer(p);
      }
      return;
    }

    const promptBtn = e.target.closest('[data-d20-prompt]');
    if (promptBtn) {
      const p = participants.find((x) => x.id === promptBtn.dataset.d20Prompt);
      if (p) {
        const promptText = buildDraft20CompositePrompt(theme, p);
        feedback.tap();
        try {
          await navigator.clipboard.writeText(promptText);
          showToast(`ההוראה לציור של ${p.name} הועתקה! הדביקו ב-Gemini 📋`, 2800);
        } catch {
          showToast('לא ניתן להעתיק בדפדפן הזה');
        }
      }
      return;
    }

    const btn = e.target.closest('[data-d20-win]');
    if (!btn || winnerId) return;
    const pid = btn.dataset.d20Win;
    const winPlayer = participants.find((p) => p.id === pid);
    if (!winPlayer) return;

    winnerId = pid;
    for (const p of participants) {
      recordScore(state, p.name, p.id === pid ? 3 : 0);
    }
    persist();
    feedback.winCivilians();
    launchConfetti(true);

    renderShowdown();
  });

  dom.btnShare.addEventListener('click', async () => {
    const winPlayer = participants.find((p) => p.id === winnerId);
    const lines = [
      `💵 משחק ה-20 דולר — ${theme.emoji} ${theme.name}`,
      winPlayer ? `👑 ניצחון ל${winPlayer.name}!` : '',
      '',
      ...participants.map(
        (p) =>
          `${p.id === winnerId ? '👑 ' : '• '}${p.name} (נותר $${p.budget}): ${
            p.items.length ? p.items.map((i) => `${i.emoji} ${i.name} ($${i.price})`).join(', ') : 'כלום 😅'
          }`
      ),
    ];

    const text = lines.filter(Boolean).join('\n');
    feedback.tap();
    if (navigator.share) {
      try {
        await navigator.share({ title: 'משחק ה-20 דולר', text });
        return;
      } catch {
        // fallback
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('תוצאות המכירה הועתקו לוואטסאפ 📋', 2600);
    } catch {
      showToast('לא ניתן להעתיק בדפדפן הזה');
    }
  });

  dom.btnPlayAgain.addEventListener('click', () => {
    feedback.nextPlayer();
    startGame(theme.id);
  });

  dom.btnExit.addEventListener('click', () => {
    stopCountdown();
    feedback.tap();
    onExit();
  });

  function startGame(prevThemeId = null) {
    stopCountdown();
    theme = pickTheme(prevThemeId);
    maxItems = Number(state.settings.draft20MaxItems) || 5;
    itemsQueue = shuffle(theme.items);
    lotIndex = 0;
    winnerId = null;
    stage = 'auction';
    moves = [];
    gameId = `d20_${Date.now()}`;
    clearAiImages();
    participants = state.players.map((p) => ({
      id: p.id,
      name: p.name,
      budget: 20,
      items: [],
      nbImage: null,
      nbModel: null,
      nbLoading: false,
    }));

    persist();
    renderCurrentLot();
    switchScreen('draft20');
  }

  return {
    start() {
      startGame(null);
    },
    stop() {
      stopCountdown();
    },
    isFinished() {
      return stage === 'showdown' && Boolean(winnerId);
    },
    snapshot() {
      return {
        themeId: theme.id,
        order: itemsQueue.map((it) => theme.items.indexOf(it)),
        lotIndex, maxItems, winnerId, stage, moves, gameId, selectedPlayerId, selectedPrice,
        participants: participants.map((p) => ({ ...p, nbImage: null, nbLoading: false })),
      };
    },
    restore(d) {
      stopCountdown();
      const found = DRAFT20_THEMES.find((t) => t.id === d.themeId);
      if (!found) throw new Error('הנושא כבר לא קיים');
      theme = found;
      itemsQueue = d.order.map((i) => theme.items[i]).filter(Boolean);
      ({ lotIndex, maxItems, winnerId, stage, moves, gameId, participants } = d);
      // נתיב התמונה נלקח מהתוכן הנוכחי, למקרה שהתמונה הוחלפה בין גרסאות
      participants.forEach((p) =>
        p.items.forEach((it) => {
          it.photoUrl = theme.items.find((x) => x.name === it.name)?.img || it.photoUrl;
        })
      );
      if (stage === 'auction' && (lotIndex >= itemsQueue.length || !someoneHasEmptySlot())) stage = 'showdown';
      if (stage === 'showdown') {
        renderShowdown();
        loadAiImages(gameId, participants.map((p) => p.id)).then((images) => {
          if (gameId !== d.gameId) return;
          participants.forEach((p) => {
            if (images[p.id]) p.nbImage = images[p.id];
          });
          if (Object.keys(images).length) renderFinalCards();
        });
      } else {
        selectedPlayerId = d.selectedPlayerId;
        selectedPrice = d.selectedPrice;
        renderLot();
      }
      switchScreen('draft20');
    },
  };
}
