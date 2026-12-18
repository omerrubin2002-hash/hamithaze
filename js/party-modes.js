/**
 * בקרים עצמאיים ומודולריים לשני משחקי המסיבה המהירים:
 * 1. 🎯 על הסקאלה (Wavelength)
 * 2. 💣 הפצצה (Pass the Bomb)
 */
import { WAVELENGTH_SPECTRUMS, BOMB_PROMPTS, DRAFT20_THEMES } from './data/party-games.js';
import { shuffle } from './engine.js';
import { feedback } from './feedback.js';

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

  let deck = [];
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
    if (deck.length === 0) {
      deck = shuffle(getWlPool());
    }
    const item = deck.pop();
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

  function setupTurn(keepAxis = false) {
    const players = state.players.length ? state.players : [{ name: 'מנחה' }];
    const psychic = players[psychicIdx % players.length];

    if (!keepAxis) {
      currentAxis = drawAxis();
    }
    targetValue = 14 + Math.floor(Math.random() * 73); // 14..86
    phase = 'peek';
    hasPeeked = false;

    dom.psychicName.textContent = psychic.name;
    dom.teamScore.textContent = String(teamScore);
    dom.streak.textContent = String(streak);
    dom.clueInput.value = '';
    dom.clueInputWrap.classList.add('hidden');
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
      `העבר ל-${psychic.name}! החזק לחוץ כדי לראות איפה המטרה הסודית — ותחשוב על רמז אחד חד!`;

    dom.btnHoldPeek.classList.remove('hidden');
    dom.btnReadyForGuess.classList.remove('hidden');
    dom.btnReadyForGuess.disabled = true;
    dom.btnLockGuess.classList.add('hidden');
    dom.btnNextTurn.classList.add('hidden');
  }

  function enterGuessPhase() {
    phase = 'guess';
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
      'המנחה אומר רמז אחד בקול! עכשיו שאר הקבוצה מזיזה את המחוג ונועלת ניחוש 🎯';
    feedback.nextPlayer();
  }

  function lockAndReveal() {
    phase = 'reveal';
    const res = evaluateWavelengthScore(targetValue, guessValue);
    teamScore += res.points;
    streak = res.points > 0 ? streak + 1 : 0;
    dom.teamScore.textContent = String(teamScore);
    dom.streak.textContent = String(streak);

    // עדכון טבלת הניקוד המצטברת למנחה הסיבוב
    if (res.points > 0 && state.players.length > 0) {
      const psychic = state.players[psychicIdx % state.players.length];
      const prev = state.scores[psychic.name] || { points: 0, wins: 0, rounds: 0, impostorWins: 0, civilianWins: 0 };
      state.scores[psychic.name] = {
        ...prev,
        points: prev.points + res.points,
        wins: prev.wins + (res.points >= 3 ? 1 : 0),
        rounds: prev.rounds + 1,
      };
      persist();
    }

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

    if (res.points >= 3) {
      feedback.winCivilians();
      launchConfetti(true);
    } else if (res.points > 0) {
      feedback.reveal();
    } else {
      feedback.dramatic(false);
    }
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
      deck = [];
      teamScore = 0;
      streak = 0;
      psychicIdx = 0;
      setupTurn(false);
      switchScreen('wavelength');
    },
    stop() {
      draggingDial = false;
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

  let deck = [];
  let currentPrompt = null;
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
    if (deck.length === 0) {
      deck = shuffle(getFilteredPool());
    }
    return deck.pop();
  }

  function prepareRound() {
    clearTimers();
    passes = 0;
    loserRecorded = false;
    currentPrompt = drawPrompt();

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
    const speedKey = state.settings.bombSpeed || 'normal';
    const cfg = SPEED_RANGES[speedKey] || SPEED_RANGES.normal;

    fuseTotalMs = cfg.min + Math.floor(Math.random() * (cfg.max - cfg.min));
    fuseEndAt = Date.now() + fuseTotalMs;
    running = true;
    passes = 0;

    dom.stageCard.className = 'card bomb-stage-card is-ticking';
    dom.emoji.textContent = '🧨';
    dom.promptLabel.textContent = 'זרקו תשובה והעבירו מהר!!';
    dom.readyTools.classList.add('hidden');
    dom.btnIgnite.classList.add('hidden');
    dom.btnPass.classList.remove('hidden');
    updateHolderUI();

    scheduleNextTick();
    explosionTimerId = setTimeout(explodeBomb, fuseTotalMs);
  }

  function explodeBomb() {
    clearTimers();
    feedback.bombExplode();

    dom.stageCard.className = 'card bomb-stage-card is-exploded';
    dom.emoji.textContent = '💥';
    dom.promptLabel.textContent = `הפצצה התפוצצה אחרי ${passes} העברות!`;
    dom.btnPass.classList.add('hidden');
    dom.btnNextRound.classList.remove('hidden');

    if (state.players.length >= 2) {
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
    if (!running) return;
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
      const prev = state.scores[p.name] || { points: 0, wins: 0, rounds: 0, impostorWins: 0, civilianWins: 0 };
      const survived = p.name !== loserName;
      state.scores[p.name] = {
        ...prev,
        points: prev.points + (survived ? 1 : 0),
        wins: prev.wins + (survived ? 1 : 0),
        rounds: prev.rounds + 1,
      };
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
      deck = [];
      boomCounts = {};
      holderIdx = Math.floor(Math.random() * Math.max(1, state.players.length));
      prepareRound();
      switchScreen('bomb');
    },
    stop() {
      clearTimers();
    },
  };
}

// ============================================================
// CONTROLLER 3: $20 DRAFT / משחק ה-20 דולר (מכירה פומבית)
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
    themeDesc: $('d20ThemeDesc'),
    auctionStage: $('d20AuctionStage'),
    showdownStage: $('d20ShowdownStage'),
    itemCard: $('d20ItemCard'),
    itemTag: $('d20ItemTag'),
    itemEmoji: $('d20ItemEmoji'),
    itemName: $('d20ItemName'),
    bidBox: $('d20BidBox'),
    bidStatus: $('d20BidStatus'),
    biddersGrid: $('d20BiddersGrid'),
    bumpRow: $('d20BumpRow'),
    btnResetBid: $('d20BtnResetBid'),
    btnSold: $('d20BtnSold'),
    btnSkip: $('d20BtnSkip'),
    btnFinishEarly: $('d20BtnFinishEarly'),
    liveInventories: $('d20LiveInventories'),
    showdownEmoji: $('d20ShowdownEmoji'),
    showdownTitle: $('d20ShowdownTitle'),
    showdownSub: $('d20ShowdownSub'),
    finalCards: $('d20FinalCards'),
    btnShare: $('d20BtnShare'),
    btnPlayAgain: $('d20BtnPlayAgain'),
    btnExit: $('d20BtnExit'),
  };

  let theme = DRAFT20_THEMES[0];
  let itemsQueue = [];
  let lotIndex = 0;
  let maxItems = 5;
  let participants = []; // { id, name, budget, items: [{ emoji, name, price }] }
  let currentBid = 0;
  let leadingBidderId = null;
  let winnerId = null;

  function pickTheme(forceDifferentFromId = null) {
    const chosenId = state.settings.draft20Theme || 'random';
    if (chosenId !== 'random' && !forceDifferentFromId) {
      const exact = DRAFT20_THEMES.find((t) => t.id === chosenId);
      if (exact) return exact;
    }
    const pool = forceDifferentFromId
      ? DRAFT20_THEMES.filter((t) => t.id !== forceDifferentFromId)
      : DRAFT20_THEMES;
    return pool[Math.floor(Math.random() * pool.length)] || DRAFT20_THEMES[0];
  }

  function someoneCanStillBid() {
    return participants.some((p) => p.budget >= 1 && p.items.length < maxItems);
  }

  function renderCurrentLot() {
    if (lotIndex >= itemsQueue.length || !someoneCanStillBid()) {
      openShowdown();
      return;
    }

    const item = itemsQueue[lotIndex];
    currentBid = 0;
    leadingBidderId = null;

    dom.themeName.textContent = `${theme.emoji} ${theme.name}`;
    dom.themeDesc.textContent = theme.desc;
    dom.lotCounter.textContent = `פריט ${lotIndex + 1} / ${itemsQueue.length}`;

    dom.itemTag.textContent = item.tag || 'פריט';
    dom.itemEmoji.textContent = item.emoji || '🎁';
    dom.itemName.textContent = item.name;

    // Retrigger card entrance animation
    dom.itemCard.style.animation = 'none';
    dom.itemCard.offsetHeight;
    dom.itemCard.style.animation = '';

    renderBidState();
    renderInventories();
  }

  function renderBidState() {
    const leader = participants.find((p) => p.id === leadingBidderId);

    if (leader && currentBid > 0) {
      dom.bidBox.classList.add('has-bid');
      dom.bidStatus.textContent = `🔨 הצעה מובילה: $${currentBid} — ${leader.name}`;
      dom.bumpRow.classList.remove('hidden');
      dom.btnSold.disabled = false;
      dom.btnSold.textContent = `🔨 נמכר ל-${leader.name} ב-$${currentBid}!`;
    } else {
      dom.bidBox.classList.remove('has-bid');
      dom.bidStatus.textContent = 'לחצו על שחקן כדי לפתוח בהצעה מ-$1!';
      dom.bumpRow.classList.add('hidden');
      dom.btnSold.disabled = true;
      dom.btnSold.textContent = '🔨 נמכר! (בחר מציע קודם)';
    }

    const minNeededForOthers = currentBid + 1;

    dom.biddersGrid.innerHTML = participants
      .map((p) => {
        const isLeading = p.id === leadingBidderId;
        const isFull = p.items.length >= maxItems;
        const cantAfford = isLeading ? false : p.budget < minNeededForOthers;
        const disabled = isFull || cantAfford;
        return `
          <button
            type="button"
            class="d20-bidder-btn ${isLeading ? 'is-leading' : ''}"
            data-bidder-id="${escapeHtml(p.id)}"
            ${disabled ? 'disabled' : ''}
          >
            <div class="d20-bidder-top">
              <span class="d20-bidder-name">${isLeading ? '👑 ' : ''}${escapeHtml(p.name)}</span>
              <span class="d20-bidder-money">$${p.budget}</span>
            </div>
            <div class="d20-bidder-slots">${
              isFull ? 'מלא (סגור)' : `${p.items.length} / ${maxItems} פריטים`
            }</div>
          </button>`;
      })
      .join('');
  }

  function renderInventories() {
    dom.liveInventories.innerHTML = participants
      .map((p) => {
        const listText =
          p.items.length === 0
            ? 'עדיין לא קנה כלום'
            : p.items.map((it) => `${it.emoji} ${it.name} ($${it.price})`).join(' · ');
        return `
          <div class="d20-inv-row">
            <div class="d20-inv-head">
              <span>${escapeHtml(p.name)}</span>
              <span style="color:#6ee7b7;">נותר $${p.budget}</span>
            </div>
            <div class="d20-inv-items">${escapeHtml(listText)}</div>
          </div>`;
      })
      .join('');
  }

  function openShowdown() {
    dom.auctionStage.classList.add('hidden');
    dom.showdownStage.classList.remove('hidden');
    dom.lotCounter.textContent = 'שיפוט 🏆';
    winnerId = null;

    dom.showdownEmoji.textContent = '🏆';
    dom.showdownTitle.textContent = 'זמן לשפוט — למי יצאה התוצאה הכי טובה?!';
    dom.showdownSub.textContent = 'השוו בין כל ההרכבים ובחרו מנצח שיקבל +3 נק׳ בטבלת הניקוד!';

    renderFinalCards();
  }

  function renderFinalCards() {
    dom.finalCards.innerHTML = participants
      .map((p) => {
        const isWin = winnerId === p.id;
        const itemsHtml =
          p.items.length === 0
            ? `<li><span>לא קנה שום פריט 😅</span><span class="d20-item-price">$0</span></li>`
            : p.items
                .map(
                  (it) =>
                    `<li><span>${it.emoji} ${escapeHtml(it.name)}</span><span class="d20-item-price">$${it.price}</span></li>`
                )
                .join('');
        return `
          <div class="d20-final-card ${isWin ? 'is-winner' : ''}">
            <div class="d20-final-head">
              <span class="d20-final-name">${isWin ? '👑 ' : ''}${escapeHtml(p.name)}</span>
              <span class="badge badge-subtle">נותר $${p.budget}</span>
            </div>
            <ul class="d20-final-list">${itemsHtml}</ul>
            ${
              winnerId
                ? ''
                : `<button type="button" class="btn btn-warning btn-sm btn-full" data-d20-win="${escapeHtml(p.id)}">👑 בחר ב-${escapeHtml(p.name)} כמנצח (+3 נק׳)</button>`
            }
          </div>`;
      })
      .join('');
  }

  // Event bindings
  dom.biddersGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bidder-id]');
    if (!btn || btn.disabled) return;
    const pid = btn.dataset.bidderId;
    const p = participants.find((x) => x.id === pid);
    if (!p || p.items.length >= maxItems) return;

    if (leadingBidderId === pid) {
      // לחיצה חוזרת על המוביל מעלה בעוד $1 אם יש תקציב
      if (currentBid + 1 <= p.budget) {
        currentBid += 1;
        feedback.bidTick();
        renderBidState();
      }
      return;
    }

    const nextBid = currentBid + 1;
    if (p.budget < nextBid) return;
    leadingBidderId = pid;
    currentBid = nextBid;
    feedback.bidTick();
    renderBidState();
  });

  dom.bumpRow.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-bump]');
    if (!btn || !leadingBidderId) return;
    const leader = participants.find((p) => p.id === leadingBidderId);
    if (!leader) return;
    const bump = btn.dataset.bump;
    if (bump === 'allin') {
      currentBid = leader.budget;
    } else {
      currentBid = Math.min(leader.budget, currentBid + Number(bump));
    }
    feedback.bidTick();
    renderBidState();
  });

  dom.btnResetBid.addEventListener('click', () => {
    currentBid = 0;
    leadingBidderId = null;
    feedback.tap();
    renderBidState();
  });

  dom.btnSold.addEventListener('click', () => {
    if (!leadingBidderId || currentBid <= 0) return;
    const leader = participants.find((p) => p.id === leadingBidderId);
    const item = itemsQueue[lotIndex];
    if (!leader || !item) return;

    leader.budget -= currentBid;
    leader.items.push({ emoji: item.emoji, name: item.name, price: currentBid });
    feedback.gavelSold();
    showToast(`🔨 נמכר ל-${leader.name} ב-$${currentBid}!`, 1700);

    lotIndex += 1;
    renderCurrentLot();
  });

  dom.btnSkip.addEventListener('click', () => {
    feedback.tap();
    lotIndex += 1;
    renderCurrentLot();
  });

  dom.btnFinishEarly.addEventListener('click', () => {
    feedback.tap();
    openShowdown();
  });

  dom.finalCards.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-d20-win]');
    if (!btn || winnerId) return;
    const pid = btn.dataset.d20Win;
    const winPlayer = participants.find((p) => p.id === pid);
    if (!winPlayer) return;

    winnerId = pid;
    for (const p of participants) {
      const prev = state.scores[p.name] || { points: 0, wins: 0, rounds: 0, impostorWins: 0, civilianWins: 0 };
      const won = p.id === pid;
      state.scores[p.name] = {
        ...prev,
        points: prev.points + (won ? 3 : 0),
        wins: prev.wins + (won ? 1 : 0),
        rounds: prev.rounds + 1,
      };
    }
    persist();
    feedback.winCivilians();
    launchConfetti(true);

    dom.showdownEmoji.textContent = '👑🎉';
    dom.showdownTitle.textContent = `${winPlayer.name} ניצח ב-$20 Draft!`;
    dom.showdownSub.textContent = '+3 נקודות נוספו לטבלת הניקוד המצטברת!';
    renderFinalCards();
  });

  dom.btnShare.addEventListener('click', async () => {
    const winPlayer = participants.find((p) => p.id === winnerId);
    const lines = [
      `💵 משחק ה-20 דולר — ${theme.emoji} ${theme.name}`,
      winPlayer ? `👑 המנצח: ${winPlayer.name}!` : '',
      '',
      ...participants.map(
        (p) =>
          `${p.id === winnerId ? '👑 ' : '• '}${p.name} (נותר $${p.budget}): ${
            p.items.length ? p.items.map((i) => `${i.emoji} ${i.name} ($${i.price})`).join(', ') : 'כלום 😅'
          }`
      ),
    ].filter((l) => l !== null && l !== undefined);

    const text = lines.join('\n').trim();
    feedback.tap();
    if (navigator.share) {
      try {
        await navigator.share({ title: 'משחק ה-20 דולר', text });
        return;
      } catch {
        // fallback to clipboard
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
    feedback.tap();
    onExit();
  });

  function startGame(prevThemeId = null) {
    theme = pickTheme(prevThemeId);
    maxItems = Number(state.settings.draft20MaxItems) || 5;
    itemsQueue = shuffle(theme.items);
    lotIndex = 0;
    winnerId = null;
    participants = state.players.map((p) => ({
      id: p.id,
      name: p.name,
      budget: 20,
      items: [],
    }));

    dom.auctionStage.classList.remove('hidden');
    dom.showdownStage.classList.add('hidden');
    renderCurrentLot();
    switchScreen('draft20');
  }

  return {
    start() {
      startGame(null);
    },
    stop() {},
  };
}

