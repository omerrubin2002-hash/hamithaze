/**
 * בקר האפליקציה הראשי — מחבר בין ממשק המשתמש, מנוע המשחק, האחסון והאודיו.
 */
import { CATEGORIES, getCategoryName, getCategoryEmoji } from './data/categories.js';
import { BUILTIN_PAIRS } from './data/pairs.js';
import { BUILTIN_LOCATIONS } from './data/locations.js';
import { loadAppState, saveAppState, generateId } from './storage.js';
import { feedback } from './feedback.js';
import { LocalPassAndPlayTransport } from './transport.js';
import {
  shuffle,
  getMaxImpostors,
  getAvailablePool,
  createRound,
  getAlivePlayers,
  getAliveImpostors,
  eliminatePlayer,
  resolveImpostorGuess,
  applyRoundToScores,
  isExactSecretMatch,
  buildShareableSummaryText,
} from './engine.js';
import {
  buildHebrewPackPrompt,
  parseImportedPackJson,
  exportCustomPackJson,
} from './ai-pack.js';

const TIMER_CIRCUMFERENCE = 2 * Math.PI * 78; // ~490.09

const state = loadAppState();
const transport = new LocalPassAndPlayTransport();

let activeRound = null;
let hasViewedCurrentCard = false;
let isHoldingCard = false;
let selectedVotePlayerId = null;
let timerIntervalId = null;
let toastTimerId = null;
let scoresAppliedForRoundId = null;
let isEarlySpyGuessMode = false;

// ============================================================
// DOM REFERENCES
// ============================================================
const $ = (id) => document.getElementById(id);

const screens = {
  setup: $('screen-setup'),
  reveal: $('screen-reveal'),
  discuss: $('screen-discuss'),
  vote: $('screen-vote'),
  elim: $('screen-elim'),
  summary: $('screen-summary'),
};

const el = {
  topbarSubtitle: $('topbarSubtitle'),
  btnBrandHome: $('btnBrandHome'),
  btnScoresModal: $('btnScoresModal'),
  btnCustomPacks: $('btnCustomPacks'),
  btnHowToPlay: $('btnHowToPlay'),
  btnMute: $('btnMute'),
  muteIcon: $('muteIcon'),

  // Setup
  confettiCanvas: $('confettiCanvas'),
  modeCards: Array.from(document.querySelectorAll('.mode-card')),
  addPlayerForm: $('addPlayerForm'),
  playerNameInput: $('playerNameInput'),
  playersList: $('playersList'),
  playerCountBadge: $('playerCountBadge'),
  btnShufflePlayers: $('btnShufflePlayers'),
  btnClearPlayers: $('btnClearPlayers'),
  categoriesGrid: $('categoriesGrid'),
  poolStatus: $('poolStatus'),
  btnOpenCustomFromCats: $('btnOpenCustomFromCats'),
  btnResetHistory: $('btnResetHistory'),
  impostorCountGroup: $('impostorCountGroup'),
  impostorHint: $('impostorHint'),
  blindImpostorRow: $('blindImpostorRow'),
  toggleBlindImpostor: $('toggleBlindImpostor'),
  blindCategoryHintRow: $('blindCategoryHintRow'),
  toggleBlindCategoryHint: $('toggleBlindCategoryHint'),
  impostorsKnowRow: $('impostorsKnowRow'),
  toggleImpostorsKnow: $('toggleImpostorsKnow'),
  timerOptions: $('timerOptions'),
  btnStartGame: $('btnStartGame'),

  // Reveal
  revealProgressBar: $('revealProgressBar'),
  revealStepLabel: $('revealStepLabel'),
  revealModeBadge: $('revealModeBadge'),
  revealPlayerName: $('revealPlayerName'),
  secretCard: $('secretCard'),
  cardRolePill: $('cardRolePill'),
  cardMainValue: $('cardMainValue'),
  cardSubBlock: $('cardSubBlock'),
  cardSubLabel: $('cardSubLabel'),
  cardSubValue: $('cardSubValue'),
  cardHelperNote: $('cardHelperNote'),
  btnNextReveal: $('btnNextReveal'),
  btnNextRevealText: $('btnNextRevealText'),
  btnAbortRound: $('btnAbortRound'),

  // Discuss
  starterPlayerName: $('starterPlayerName'),
  btnRerollStarter: $('btnRerollStarter'),
  discussModeHint: $('discussModeHint'),
  timerCard: $('timerCard'),
  timerRing: $('timerRing'),
  timerDisplay: $('timerDisplay'),
  timerStatus: $('timerStatus'),
  btnToggleTimer: $('btnToggleTimer'),
  btnAddTime: $('btnAddTime'),
  impostorsLeftBadge: $('impostorsLeftBadge'),
  discussPlayersList: $('discussPlayersList'),
  btnOpenPeekModal: $('btnOpenPeekModal'),
  spyfallTools: $('spyfallTools'),
  btnShowLocationsList: $('btnShowLocationsList'),
  btnEarlySpyGuess: $('btnEarlySpyGuess'),
  btnGoToVote: $('btnGoToVote'),

  // Vote
  voteGrid: $('voteGrid'),
  btnConfirmEliminate: $('btnConfirmEliminate'),
  btnBackToDiscuss: $('btnBackToDiscuss'),

  // Elimination & Last Guess
  elimCard: $('elimCard'),
  elimEmoji: $('elimEmoji'),
  elimKicker: $('elimKicker'),
  elimPlayerName: $('elimPlayerName'),
  elimVerdict: $('elimVerdict'),
  elimDetail: $('elimDetail'),
  lastGuessCard: $('lastGuessCard'),
  lastGuessDesc: $('lastGuessDesc'),
  lastGuessInput: $('lastGuessInput'),
  lastGuessSuggestions: $('lastGuessSuggestions'),
  btnGuessCorrect: $('btnGuessCorrect'),
  btnGuessWrong: $('btnGuessWrong'),
  elimNextActions: $('elimNextActions'),

  // Summary
  winnerBanner: $('winnerBanner'),
  winnerEmoji: $('winnerEmoji'),
  winnerTitle: $('winnerTitle'),
  winnerReason: $('winnerReason'),
  btnShareSummary: $('btnShareSummary'),
  summaryCategoryBadge: $('summaryCategoryBadge'),
  summarySecretContent: $('summarySecretContent'),
  summaryRolesList: $('summaryRolesList'),
  summaryLeaderboard: $('summaryLeaderboard'),
  btnResetScoresSummary: $('btnResetScoresSummary'),
  btnNewRoundQuick: $('btnNewRoundQuick'),
  btnBackToSetup: $('btnBackToSetup'),

  // Modals
  modalCustomPack: $('modalCustomPack'),
  modalScores: $('modalScores'),
  modalLocations: $('modalLocations'),
  modalHowTo: $('modalHowTo'),
  modalPeekCard: $('modalPeekCard'),
  peekSelectStep: $('peekSelectStep'),
  peekHoldStep: $('peekHoldStep'),
  peekPlayersGrid: $('peekPlayersGrid'),
  peekTargetName: $('peekTargetName'),
  btnPeekBackList: $('btnPeekBackList'),
  peekSecretCard: $('peekSecretCard'),
  peekRolePill: $('peekRolePill'),
  peekMainValue: $('peekMainValue'),
  peekSubBlock: $('peekSubBlock'),
  peekSubLabel: $('peekSubLabel'),
  peekSubValue: $('peekSubValue'),
  peekHelperNote: $('peekHelperNote'),
  modalLeaderboard: $('modalLeaderboard'),
  btnResetScoresModal: $('btnResetScoresModal'),
  possibleLocationsGrid: $('possibleLocationsGrid'),

  // Custom Pack Form
  customPairForm: $('customPairForm'),
  editPairId: $('editPairId'),
  customWordA: $('customWordA'),
  customWordB: $('customWordB'),
  btnSaveCustomPair: $('btnSaveCustomPair'),
  btnCancelEditPair: $('btnCancelEditPair'),
  customPairsList: $('customPairsList'),

  customLocationForm: $('customLocationForm'),
  editLocationId: $('editLocationId'),
  customLocName: $('customLocName'),
  customLocRoles: $('customLocRoles'),
  btnSaveCustomLoc: $('btnSaveCustomLoc'),
  btnCancelEditLoc: $('btnCancelEditLoc'),
  customLocationsList: $('customLocationsList'),

  aiTopicInput: $('aiTopicInput'),
  btnCopyAiPrompt: $('btnCopyAiPrompt'),
  aiJsonImport: $('aiJsonImport'),
  btnImportAiJson: $('btnImportAiJson'),
  btnExportCustomJson: $('btnExportCustomJson'),

  toast: $('toast'),
};

// ============================================================
// HELPERS
// ============================================================
function persist() {
  saveAppState(state);
}

function showToast(message, durationMs = 2600) {
  el.toast.textContent = message;
  el.toast.classList.add('show');
  clearTimeout(toastTimerId);
  toastTimerId = setTimeout(() => {
    el.toast.classList.remove('show');
  }, durationMs);
}

function switchScreen(name) {
  Object.entries(screens).forEach(([key, node]) => {
    node.classList.toggle('active', key === name);
  });
  window.scrollTo({ top: 0, behavior: 'instant' });

  const subtitles = {
    setup: 'משחק מסיבות בעברית',
    reveal: 'חשיפת קלפים אישית',
    discuss: 'דיון וחקירה',
    vote: 'הצבעה להדחה',
    elim: 'חשיפת המודח',
    summary: 'סיכום סיבוב וניקוד',
  };
  el.topbarSubtitle.textContent = subtitles[name] || 'משחק מסיבות בעברית';
}

function openModal(modalEl) {
  modalEl.classList.remove('hidden');
  feedback.tap();
}

function closeModal(modalEl) {
  modalEl.classList.add('hidden');
}

function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function formatClock(totalSeconds) {
  const safe = Math.max(0, Math.floor(totalSeconds));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

function stopTimer() {
  if (timerIntervalId) {
    clearInterval(timerIntervalId);
    timerIntervalId = null;
  }
  if (activeRound) activeRound.timerRunning = false;
}

// ============================================================
// SETUP SCREEN RENDERING
// ============================================================
function renderMuteState() {
  const muted = Boolean(state.settings.muted);
  feedback.setMuted(muted);
  el.btnMute.setAttribute('aria-pressed', String(muted));
  el.muteIcon.textContent = muted ? '🔇' : '🔊';
}

function renderModeSelector() {
  const mode = state.settings.mode;
  el.modeCards.forEach((btn) => {
    const isSelected = btn.dataset.mode === mode;
    btn.classList.toggle('selected', isSelected);
    btn.setAttribute('aria-checked', String(isSelected));
  });
  const isUndercover = mode === 'undercover';
  const isBlind = Boolean(state.settings.blindImpostor);
  el.blindImpostorRow.classList.toggle('hidden', !isUndercover);
  el.toggleBlindImpostor.checked = isBlind;

  el.blindCategoryHintRow.classList.toggle('hidden', !(isUndercover && isBlind));
  el.toggleBlindCategoryHint.checked = Boolean(state.settings.blindCategoryHint);

  const canKnowFellows =
    (state.settings.impostorCount || 1) >= 2 && (mode === 'spyfall' || isBlind);
  el.impostorsKnowRow.classList.toggle('hidden', !canKnowFellows);
  el.toggleImpostorsKnow.checked = Boolean(state.settings.impostorsKnowEachOther);
}

function renderPlayers() {
  const players = state.players;
  el.playerCountBadge.textContent = `${players.length} / 12`;

  if (players.length === 0) {
    el.playersList.innerHTML = `<li class="empty-players">הוסיפו לפחות 3 שחקנים כדי להתחיל לשחק</li>`;
  } else {
    el.playersList.innerHTML = players
      .map(
        (p) => `
      <li class="player-chip">
        <span>${escapeHtml(p.name)}</span>
        <button type="button" class="player-chip-remove" data-remove-player="${escapeHtml(p.id)}" aria-label="הסר את ${escapeHtml(p.name)}">✕</button>
      </li>`
      )
      .join('');
  }

  // עדכון מגבלת מתחזים בהתאם לכמות השחקנים
  const maxImp = getMaxImpostors(players.length);
  if (state.settings.impostorCount > maxImp) {
    state.settings.impostorCount = maxImp;
    persist();
  }

  Array.from(el.impostorCountGroup.querySelectorAll('.seg-btn')).forEach((btn) => {
    const count = Number(btn.dataset.impostors);
    btn.disabled = count > maxImp;
    btn.classList.toggle('active', count === state.settings.impostorCount);
  });

  if (players.length <= 4) {
    el.impostorHint.textContent = 'ל-3–4 שחקנים מתאים מתחזה 1';
  } else if (players.length <= 6) {
    el.impostorHint.textContent = 'ל-5–6 שחקנים אפשר 1 או 2 מתחזים';
  } else {
    el.impostorHint.textContent = 'ל-7+ שחקנים אפשר עד 3 מתחזים!';
  }

  el.btnStartGame.disabled = players.length < 3;
  renderModeSelector();
}

function getCategoryCount(catId) {
  const mode = state.settings.mode;
  const builtin = mode === 'spyfall' ? BUILTIN_LOCATIONS : BUILTIN_PAIRS;
  const custom = mode === 'spyfall' ? state.customPack.locations : state.customPack.pairs;

  if (catId === 'all') return builtin.length + custom.length;
  if (catId === 'custom') return custom.length;
  return builtin.filter((item) => item.category === catId).length;
}

function renderCategories() {
  const selected = new Set(state.settings.categories);

  el.categoriesGrid.innerHTML = CATEGORIES.map((cat) => {
    const count = getCategoryCount(cat.id);
    const isSel = selected.has(cat.id);
    return `
      <button type="button" class="cat-chip ${isSel ? 'selected' : ''}" data-cat="${cat.id}" aria-pressed="${isSel}">
        <span>${cat.emoji}</span>
        <span>${escapeHtml(cat.name)}</span>
        <span class="cat-count">${count}</span>
      </button>`;
  }).join('');

  const pool = getAvailablePool(state.settings.mode, state.settings.categories, state.customPack);
  const usedSet = new Set(state.usedIds[state.settings.mode] || []);
  const playedInPool = pool.filter((item) => usedSet.has(item.id)).length;
  const unit = state.settings.mode === 'spyfall' ? 'מיקומים' : 'זוגות מילים';

  el.poolStatus.innerHTML = `
    <span>זמינים בסיבוב: <b>${pool.length}</b> ${unit}</span>
    <span>שוחקו: ${playedInPool} / ${pool.length}</span>
  `;
}

function renderTimerOptions() {
  const mins = Number(state.settings.timerMinutes);
  Array.from(el.timerOptions.querySelectorAll('.pill-btn')).forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.minutes) === mins);
  });
}

function renderSetup() {
  renderMuteState();
  renderModeSelector();
  renderPlayers();
  renderCategories();
  renderTimerOptions();
}

// ============================================================
// START ROUND & REVEAL FLOW
// ============================================================
function startNewRound() {
  if (state.players.length < 3) {
    feedback.error();
    showToast('צריך לפחות 3 שחקנים כדי להתחיל!');
    return;
  }

  const pool = getAvailablePool(state.settings.mode, state.settings.categories, state.customPack);
  if (pool.length === 0) {
    feedback.error();
    showToast('החבילה שנבחרה ריקה — הוסף מילים או בחר קטגוריה נוספת');
    return;
  }

  try {
    const { round, nextUsedIds, poolWrapped } = createRound({
      players: state.players,
      settings: state.settings,
      customPack: state.customPack,
      usedIds: state.usedIds,
    });

    activeRound = round;
    scoresAppliedForRoundId = null;
    isEarlySpyGuessMode = false;
    state.usedIds[state.settings.mode] = nextUsedIds;
    persist();

    transport.emit('ROUND_STARTED', { roundId: round.id, mode: round.mode });
    feedback.nextPlayer();

    if (poolWrapped) {
      showToast('עברתם על כל המילים בחבילה! החבילה אופסה אוטומטית 🔄', 3200);
    }

    renderRevealStep();
    switchScreen('reveal');
  } catch (err) {
    feedback.error();
    showToast(err.message || 'שגיאה ביצירת סיבוב');
  }
}

function populateSecretCard(cardDom, card) {
  cardDom.card.classList.remove('is-holding', 'theme-word', 'theme-location', 'theme-impostor');

  if (card.mode === 'undercover') {
    if (card.isBlind) {
      cardDom.card.classList.add('theme-impostor');
      cardDom.rolePill.textContent = '🕵️ אתה המתחזה!';
      cardDom.mainValue.textContent = 'אין לך מילה!';

      const subParts = [];
      if (card.showCategoryHint) {
        subParts.push(`קטגוריה: ${getCategoryEmoji(card.category)} ${getCategoryName(card.category)}`);
      }
      if (card.fellowImpostors && card.fellowImpostors.length > 0) {
        subParts.push(`שותפים למתחזה: ${card.fellowImpostors.join(', ')}`);
      }

      if (subParts.length > 0) {
        cardDom.subBlock.classList.remove('hidden');
        cardDom.subLabel.textContent = 'מידע סודי למתחזה';
        cardDom.subValue.textContent = subParts.join(' • ');
      } else {
        cardDom.subBlock.classList.add('hidden');
      }

      cardDom.helperNote.textContent =
        'אתה מתחזה עיוור — הקשב טוב לרמזים של כולם, תשתלב ואלתר בלי שיחשדו בך!';
    } else {
      // במצב מילים דומות רגיל, האזרח והמתחזה רואים עיצוב זהה לגמרי!
      cardDom.card.classList.add('theme-word');
      cardDom.subBlock.classList.add('hidden');
      cardDom.rolePill.textContent = '🔐 המילה הסודית שלך';
      cardDom.mainValue.textContent = card.word;
      cardDom.helperNote.textContent =
        'תן רמז חכם שמראה שאתה יודע את המילה — בלי להסגיר אותה למתחזה!';
    }
  } else {
    // Spyfall
    if (card.isImpostor) {
      cardDom.card.classList.add('theme-impostor');
      cardDom.rolePill.textContent = '🕵️ אתה המתחזה!';
      cardDom.mainValue.textContent = 'המיקום לא ידוע';

      if (card.fellowImpostors && card.fellowImpostors.length > 0) {
        cardDom.subBlock.classList.remove('hidden');
        cardDom.subLabel.textContent = 'שותפים למתחזה';
        cardDom.subValue.textContent = card.fellowImpostors.join(', ');
      } else {
        cardDom.subBlock.classList.add('hidden');
      }

      cardDom.helperNote.textContent =
        'הקשב לשאלות והתשובות כדי להבין איפה אתם נמצאים — ונחש את המקום לפני שיתפסו אותך!';
    } else {
      cardDom.card.classList.add('theme-location');
      cardDom.subBlock.classList.remove('hidden');
      cardDom.rolePill.textContent = '📍 המיקום הסודי';
      cardDom.mainValue.textContent = card.location;
      cardDom.subLabel.textContent = 'התפקיד שלך במקום';
      cardDom.subValue.textContent = card.role;
      cardDom.helperNote.textContent =
        'שאל וענה על שאלות בהתאם לתפקיד שלך — בלי לחשוף את המקום למתחזה!';
    }
  }
}

function renderRevealStep() {
  const idx = activeRound.revealIndex;
  const total = activeRound.assignments.length;
  const current = activeRound.assignments[idx];
  const card = transport.getPrivateCardForPlayer(activeRound, current.playerId);

  hasViewedCurrentCard = false;
  isHoldingCard = false;

  el.revealProgressBar.style.width = `${Math.round(((idx + 1) / total) * 100)}%`;
  el.revealStepLabel.textContent = `שחקן ${idx + 1} מתוך ${total}`;
  el.revealModeBadge.textContent =
    activeRound.mode === 'spyfall'
      ? '📍 מיקום סודי'
      : activeRound.secret.blindImpostor
      ? '🙈 מתחזה עיוור'
      : '🎭 מילים דומות';
  el.revealPlayerName.textContent = current.playerName;

  populateSecretCard(
    {
      card: el.secretCard,
      rolePill: el.cardRolePill,
      mainValue: el.cardMainValue,
      subBlock: el.cardSubBlock,
      subLabel: el.cardSubLabel,
      subValue: el.cardSubValue,
      helperNote: el.cardHelperNote,
    },
    card
  );

  el.btnNextReveal.disabled = true;
  el.btnNextRevealText.textContent = 'החזק קודם על הקלף כדי לצפות 👆';
}

function startHoldReveal(e) {
  if (!activeRound || !screens.reveal.classList.contains('active')) return;
  if (e && e.cancelable) e.preventDefault();
  if (isHoldingCard) return;

  isHoldingCard = true;
  el.secretCard.classList.add('is-holding');
  feedback.reveal();

  if (!hasViewedCurrentCard) {
    hasViewedCurrentCard = true;
    const isLast = activeRound.revealIndex === activeRound.assignments.length - 1;
    el.btnNextReveal.disabled = false;
    el.btnNextRevealText.textContent = isLast
      ? 'הבנתי — מתחילים בדיון! 🎤'
      : 'הבנתי, השחקן הבא ←';
    transport.emit('CARD_VIEWED', {
      playerId: activeRound.assignments[activeRound.revealIndex].playerId,
    });
  }
}

function endHoldReveal() {
  if (!isHoldingCard) return;
  isHoldingCard = false;
  el.secretCard.classList.remove('is-holding');
  feedback.hide();
}

function advanceReveal() {
  if (!activeRound || !hasViewedCurrentCard) return;
  endHoldReveal();
  feedback.nextPlayer();

  if (activeRound.revealIndex < activeRound.assignments.length - 1) {
    activeRound.revealIndex += 1;
    renderRevealStep();
  } else {
    enterDiscussionScreen(true);
  }
}

// ============================================================
// DISCUSSION & TIMER SCREEN
// ============================================================
function enterDiscussionScreen(startClock = false) {
  activeRound.status = 'discussing';
  renderDiscussionUI();
  switchScreen('discuss');
  transport.emit('DISCUSSION_STARTED', { starterPlayerId: activeRound.starterPlayerId });

  if (startClock && activeRound.timerSecondsTotal > 0) {
    startTimer();
  } else {
    updateTimerDisplay();
  }
}

function renderDiscussionUI() {
  const starter = activeRound.assignments.find((a) => a.playerId === activeRound.starterPlayerId);
  el.starterPlayerName.textContent = starter ? starter.playerName : activeRound.assignments[0].playerName;

  el.discussModeHint.textContent =
    activeRound.mode === 'spyfall'
      ? 'שואלים אחד את השני שאלות קצרות כדי לחשוף מי לא באמת מכיר את המקום!'
      : 'כל שחקן בתורו נותן רמז אחד על המילה — חפשו מי נשמע קצת לא קשור!';

  const aliveImpostors = getAliveImpostors(activeRound).length;
  el.impostorsLeftBadge.textContent =
    aliveImpostors === 1 ? 'מתחזה 1 במשחק' : `${aliveImpostors} מתחזים במשחק`;

  const orderIds = activeRound.speakingOrder || activeRound.assignments.map((a) => a.playerId);
  const byId = Object.fromEntries(activeRound.assignments.map((a) => [a.playerId, a]));
  const orderedAssignments = orderIds.map((id) => byId[id]).filter(Boolean);
  let turnNum = 0;

  el.discussPlayersList.innerHTML = orderedAssignments
    .map((a) => {
      const classes = ['discuss-pill'];
      if (!a.eliminated) turnNum += 1;
      const isFirstAlive = !a.eliminated && a.playerId === activeRound.starterPlayerId;
      if (isFirstAlive) classes.push('is-starter');
      if (a.eliminated) classes.push('is-out');
      const prefix = a.eliminated ? '❌ ' : isFirstAlive ? '1. 🎤 ' : `${turnNum}. `;
      return `<span class="${classes.join(' ')}">${prefix}${escapeHtml(a.playerName)}</span>`;
    })
    .join('');

  el.spyfallTools.classList.toggle('hidden', activeRound.mode !== 'spyfall');
  updateTimerDisplay();
}

function updateTimerDisplay() {
  if (!activeRound) return;

  if (activeRound.timerSecondsTotal === 0) {
    el.timerCard.classList.remove('timer-urgent');
    el.timerDisplay.textContent = '∞';
    el.timerStatus.textContent = 'ללא טיימר (דיון חופשי)';
    el.timerRing.style.strokeDashoffset = '0';
    el.btnToggleTimer.classList.add('hidden');
    el.btnAddTime.classList.add('hidden');
    return;
  }

  el.btnToggleTimer.classList.remove('hidden');
  el.btnAddTime.classList.remove('hidden');

  const left = activeRound.timerSecondsLeft;
  const total = Math.max(1, activeRound.timerSecondsTotal);
  const ratio = Math.max(0, Math.min(1, left / total));

  el.timerDisplay.textContent = formatClock(left);
  el.timerRing.style.strokeDasharray = String(TIMER_CIRCUMFERENCE);
  el.timerRing.style.strokeDashoffset = String(TIMER_CIRCUMFERENCE * (1 - ratio));

  el.timerCard.classList.toggle('timer-urgent', left <= 15 && left > 0);
  if (left === 0) {
    el.timerStatus.textContent = 'הזמן נגמר! עוברים להצבעה ⏰';
    el.btnToggleTimer.textContent = '▶ הפעל';
  } else {
    el.timerStatus.textContent = activeRound.timerRunning ? 'הזמן רץ...' : 'מושהה';
    el.btnToggleTimer.textContent = activeRound.timerRunning ? '⏸ השהה' : '▶ המשך';
  }
}

function startTimer() {
  if (!activeRound || activeRound.timerSecondsTotal === 0 || activeRound.timerSecondsLeft <= 0) {
    updateTimerDisplay();
    return;
  }
  stopTimer();
  activeRound.timerRunning = true;
  updateTimerDisplay();

  timerIntervalId = setInterval(() => {
    if (!activeRound || !activeRound.timerRunning) return;
    activeRound.timerSecondsLeft = Math.max(0, activeRound.timerSecondsLeft - 1);
    updateTimerDisplay();

    if (activeRound.timerSecondsLeft > 0 && activeRound.timerSecondsLeft <= 5) {
      feedback.tick();
    } else if (activeRound.timerSecondsLeft === 0) {
      stopTimer();
      feedback.timerDone();
      showToast('⏰ נגמר הזמן! זה הרגע להצביע ולהדיח!', 3400);
      updateTimerDisplay();
    }
  }, 1000);
}

function rerollStarter() {
  if (!activeRound) return;
  const alive = getAlivePlayers(activeRound);
  if (alive.length <= 1) return;
  const eliminated = activeRound.assignments.filter((a) => a.eliminated);
  let nextAlive = shuffle(alive);
  if (nextAlive[0].playerId === activeRound.starterPlayerId && nextAlive.length > 1) {
    [nextAlive[0], nextAlive[1]] = [nextAlive[1], nextAlive[0]];
  }
  activeRound.speakingOrder = [...nextAlive, ...eliminated].map((a) => a.playerId);
  activeRound.starterPlayerId = nextAlive[0].playerId;
  feedback.tap();
  renderDiscussionUI();
}

// ============================================================
// VOTING & ELIMINATION FLOW
// ============================================================
function openVotingScreen() {
  stopTimer();
  activeRound.status = 'voting';
  selectedVotePlayerId = null;

  const alive = getAlivePlayers(activeRound);
  el.voteGrid.innerHTML = alive
    .map((a) => {
      const initial = escapeHtml(a.playerName.trim().charAt(0) || '?');
      return `
        <button type="button" class="vote-card" data-vote-id="${escapeHtml(a.playerId)}">
          <div class="vote-avatar">${initial}</div>
          <div class="vote-name">${escapeHtml(a.playerName)}</div>
        </button>`;
    })
    .join('');

  el.btnConfirmEliminate.disabled = true;
  el.btnConfirmEliminate.textContent = 'בחר שחקן להדחה';
  switchScreen('vote');
}

function confirmElimination() {
  if (!activeRound || !selectedVotePlayerId) return;
  isEarlySpyGuessMode = false;

  const result = eliminatePlayer(activeRound, selectedVotePlayerId);
  transport.emit('PLAYER_ELIMINATED', {
    playerId: result.eliminated.playerId,
    isImpostor: result.eliminated.isImpostor,
    outcome: result.outcome,
  });

  feedback.dramatic(result.eliminated.isImpostor);
  renderEliminationReveal(result);
  switchScreen('elim');
}

function renderEliminationReveal(result) {
  const { eliminated, outcome, remainingImpostors } = result;

  el.elimCard.classList.remove('is-impostor', 'is-civilian');
  el.elimCard.classList.add(eliminated.isImpostor ? 'is-impostor' : 'is-civilian');

  el.elimEmoji.textContent = eliminated.isImpostor ? '🕵️' : '😱';
  el.elimKicker.textContent = 'השחקן שהודח בהצבעה';
  el.elimPlayerName.textContent = eliminated.playerName;
  el.elimVerdict.textContent = eliminated.isImpostor
    ? 'בינגו! הוא היה מתחזה!'
    : 'אופס... הוא היה אזרח תמים!';

  if (outcome === 'last_guess') {
    el.elimDetail.textContent =
      activeRound.mode === 'spyfall'
        ? 'תפסתם את המתחזה, אבל לפני שחוגגים — יש לו ניחוש אחד אחרון לגלות את המיקום!'
        : 'תפסתם את המתחזה העיוור! עכשיו יש לו ניחוש אחד אחרון לגלות את המילה הסודית!';
    showLastGuessPanel(false);
    el.elimNextActions.innerHTML = '';
    return;
  }

  el.lastGuessCard.classList.add('hidden');

  if (outcome === 'civilians_win' || outcome === 'impostors_win') {
    applyScoresOnce();
    el.elimDetail.textContent =
      outcome === 'civilians_win'
        ? 'כל המתחזים נתפסו — האזרחים ניצחו בסיבוב!'
        : 'המתחזים השתלטו על השולחן וניצחו בסיבוב!';

    el.elimNextActions.innerHTML = `
      <button type="button" class="btn btn-primary btn-xl" id="btnViewSummaryNow">
        צפה בסיכום וטבלת הניקוד 🏆
      </button>`;
    $('btnViewSummaryNow').addEventListener('click', () => {
      showSummaryScreen();
    });
  } else {
    el.elimDetail.textContent =
      remainingImpostors === 1
        ? 'המשחק ממשיך! נשאר עוד מתחזה 1 שמסתתר ביניכם.'
        : `המשחק ממשיך! נשארו עוד ${remainingImpostors} מתחזים ביניכם.`;

    el.elimNextActions.innerHTML = `
      <button type="button" class="btn btn-primary btn-xl" id="btnContinueDiscuss">
        המשך לדיון 💬
      </button>
      <button type="button" class="btn btn-secondary btn-lg" id="btnContinueVote">
        עבור מיד להצבעה נוספת 🗳️
      </button>`;
    $('btnContinueDiscuss').addEventListener('click', () => {
      feedback.tap();
      enterDiscussionScreen(false);
    });
    $('btnContinueVote').addEventListener('click', () => {
      feedback.tap();
      openVotingScreen();
    });
  }
}

function openEarlySpyGuess() {
  if (!activeRound || activeRound.mode !== 'spyfall') return;
  stopTimer();
  isEarlySpyGuessMode = true;

  el.elimCard.classList.remove('is-impostor', 'is-civilian');
  el.elimCard.classList.add('is-impostor');
  el.elimEmoji.textContent = '🎯';
  el.elimKicker.textContent = 'עצירת חירום — מיקום סודי';
  el.elimPlayerName.textContent = 'המתחזה חושף את עצמו!';
  el.elimVerdict.textContent = 'ניחוש מיקום על כל הקופה';
  el.elimDetail.textContent =
    'המתחזה מנסה לנחש את המיקום הסודי כבר עכשיו. צדק = ניצחון למתחזים! טעה = ניצחון לאזרחים!';

  showLastGuessPanel(true);
  el.elimNextActions.innerHTML = `
    <button type="button" class="btn btn-ghost btn-full" id="btnCancelEarlyGuess">
      ביטול וחזרה לדיון
    </button>`;
  $('btnCancelEarlyGuess').addEventListener('click', () => {
    isEarlySpyGuessMode = false;
    feedback.tap();
    enterDiscussionScreen(false);
  });

  feedback.dramatic(true);
  switchScreen('elim');
}

function showLastGuessPanel(isEarly) {
  el.lastGuessCard.classList.remove('hidden');
  el.lastGuessInput.value = '';
  el.btnGuessCorrect.textContent = '🔥 ניחש נכון! המתחזה ניצח';

  el.lastGuessDesc.textContent =
    activeRound.mode === 'spyfall'
      ? isEarly
        ? 'המתחזה אומר בקול (או בוחר למטה) מה לדעתו המיקום הסודי:'
        : 'תפסתם את המתחזה, אבל יש לו ניחוש אחד אחרון! מה לדעתו המיקום הסודי?'
      : 'תפסתם את המתחזה העיוור! אם הוא מנחש נכון את המילה של האזרחים — הוא גונב את הניצחון!';

  if (activeRound.mode === 'spyfall' && activeRound.poolLocations.length > 0) {
    renderGuessSuggestions('');
    el.lastGuessSuggestions.classList.remove('hidden');
  } else {
    el.lastGuessSuggestions.classList.add('hidden');
    el.lastGuessSuggestions.innerHTML = '';
  }
}

function renderGuessSuggestions(filterText) {
  if (!activeRound || activeRound.mode !== 'spyfall') return;
  const q = filterText.trim().toLowerCase();
  const sorted = [...activeRound.poolLocations].sort((a, b) => a.localeCompare(b, 'he'));
  const filtered = q ? sorted.filter((name) => name.toLowerCase().includes(q)) : sorted.slice(0, 18);

  el.lastGuessSuggestions.innerHTML = filtered
    .map((loc) => `<button type="button" class="guess-sug-btn" data-guess-loc="${escapeHtml(loc)}">${escapeHtml(loc)}</button>`)
    .join('');
}

function handleResolveGuess(guessedCorrectly) {
  if (!activeRound) return;
  const guessText = el.lastGuessInput.value.trim();
  resolveImpostorGuess(activeRound, guessedCorrectly, guessText, isEarlySpyGuessMode);
  applyScoresOnce();
  transport.emit('LAST_GUESS_RESOLVED', { guessedCorrectly, guessText });
  showSummaryScreen();
}

// ============================================================
// SUMMARY & LEADERBOARD
// ============================================================
function applyScoresOnce() {
  if (!activeRound || scoresAppliedForRoundId === activeRound.id) return;
  scoresAppliedForRoundId = activeRound.id;
  state.scores = applyRoundToScores(state.scores, activeRound);
  persist();
}

function showSummaryScreen() {
  stopTimer();
  const civiliansWon = activeRound.winner === 'civilians';

  if (civiliansWon) {
    feedback.winCivilians();
  } else {
    feedback.winImpostor();
  }

  el.winnerBanner.classList.remove('win-civilians', 'win-impostors');
  el.winnerBanner.classList.add(civiliansWon ? 'win-civilians' : 'win-impostors');
  el.winnerEmoji.textContent = civiliansWon ? '🎉' : '🕵️🔥';
  el.winnerTitle.textContent = civiliansWon ? 'האזרחים ניצחו!' : 'המתחזים ניצחו!';

  const reasonTexts = {
    caught_all: 'תפסתם את כל המתחזים בזמן!',
    outnumbered: 'המתחזים הצליחו להטעות אתכם והשתלטו על המשחק!',
    last_guess_win: activeRound.lastGuessText
      ? `המתחזה ניחש נכון ברגע האחרון ("${activeRound.lastGuessText}") וגנב את הניצחון!`
      : 'המתחזה פגע בול בניחוש האחרון וגנב את הניצחון!',
    last_guess_fail: activeRound.lastGuessText
      ? `המתחזה ניחש "${activeRound.lastGuessText}" וטעה — הניצחון נשאר אצל האזרחים!`
      : 'המתחזה פספס את הניחוש האחרון — הניצחון שלכם!',
    early_guess_win: activeRound.lastGuessText
      ? `המתחזה פיצח את המיקום ("${activeRound.lastGuessText}") וניצח בסיבוב!`
      : 'המתחזה פיצח את המיקום מוקדם וניצח בסיבוב!',
    early_guess_fail: activeRound.lastGuessText
      ? `המתחזה הימר על "${activeRound.lastGuessText}" וטעה!`
      : 'המתחזה הימר מוקדם מדי וטעה!',
  };
  el.winnerReason.textContent = reasonTexts[activeRound.winReason] || '';

  const catId = activeRound.item.category;
  el.summaryCategoryBadge.textContent = `${getCategoryEmoji(catId)} ${getCategoryName(catId)}`;

  // חשיפת סוד הסיבוב
  if (activeRound.mode === 'undercover') {
    el.summarySecretContent.innerHTML = `
      <div class="secret-box civilian-box">
        <div class="secret-box-label">מילת האזרחים</div>
        <div class="secret-box-value">${escapeHtml(activeRound.secret.civilianWord)}</div>
      </div>
      <div class="secret-box impostor-box">
        <div class="secret-box-label">מילת המתחזה</div>
        <div class="secret-box-value">${
          activeRound.secret.blindImpostor
            ? '🙈 עיוור (ללא מילה)'
            : escapeHtml(activeRound.secret.impostorWord)
        }</div>
      </div>`;
  } else {
    el.summarySecretContent.innerHTML = `
      <div class="secret-box civilian-box">
        <div class="secret-box-label">המיקום הסודי</div>
        <div class="secret-box-value">📍 ${escapeHtml(activeRound.secret.locationName)}</div>
      </div>`;
  }

  // רשימת שחקנים ותפקידים
  el.summaryRolesList.innerHTML = activeRound.assignments
    .map((a) => {
      const delta = activeRound.pointDeltas[a.playerName] || 0;
      let roleDetail = '';
      if (activeRound.mode === 'undercover') {
        roleDetail = a.isImpostor
          ? a.isBlind
            ? 'מתחזה עיוור (ללא מילה)'
            : `מתחזה • מילה: "${a.word}"`
          : `אזרח • מילה: "${a.word}"`;
      } else {
        roleDetail = a.isImpostor ? 'מתחזה • לא ידע את המקום' : `אזרח • תפקיד: ${a.role}`;
      }

      return `
        <li class="summary-role-item ${a.isImpostor ? 'is-impostor' : ''}">
          <div class="role-item-main">
            <div class="role-item-name">
              <span>${a.isImpostor ? '🕵️' : '👤'}</span>
              <span>${escapeHtml(a.playerName)}</span>
            </div>
            <div class="role-item-sub">${escapeHtml(roleDetail)}</div>
          </div>
          <span class="points-delta ${delta === 0 ? 'zero' : ''}">${delta > 0 ? `+${delta}` : '0'}</span>
        </li>`;
    })
    .join('');

  renderLeaderboard(el.summaryLeaderboard);
  switchScreen('summary');
  launchConfetti(civiliansWon);
}

// ============================================================
// CONFETTI CELEBRATION (LIGHTWEIGHT CANVAS)
// ============================================================
function launchConfetti(civiliansWon) {
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const canvas = el.confettiCanvas;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const dpr = Math.min(window.devicePixelRatio || 1, 2);
  canvas.width = window.innerWidth * dpr;
  canvas.height = window.innerHeight * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const palette = civiliansWon
    ? ['#10b981', '#38bdf8', '#a78bfa', '#fbbf24', '#f8fafc']
    : ['#f43f5e', '#fb923c', '#f59e0b', '#c084fc', '#fda4af'];

  const pieces = Array.from({ length: 75 }, () => ({
    x: Math.random() * window.innerWidth,
    y: -20 - Math.random() * 140,
    w: 6 + Math.random() * 6,
    h: 9 + Math.random() * 8,
    vx: (Math.random() - 0.5) * 4.5,
    vy: 2.8 + Math.random() * 4.5,
    rot: Math.random() * Math.PI * 2,
    vrot: (Math.random() - 0.5) * 0.22,
    color: palette[Math.floor(Math.random() * palette.length)],
  }));

  const start = performance.now();
  const duration = 2300;

  function frame(now) {
    const elapsed = now - start;
    const alpha = elapsed > 1600 ? Math.max(0, 1 - (elapsed - 1600) / 700) : 1;
    ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);

    for (const p of pieces) {
      p.x += p.vx;
      p.y += p.vy;
      p.vy += 0.08;
      p.rot += p.vrot;
      ctx.save();
      ctx.globalAlpha = alpha;
      ctx.translate(p.x, p.y);
      ctx.rotate(p.rot);
      ctx.fillStyle = p.color;
      ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h);
      ctx.restore();
    }

    if (elapsed < duration) {
      requestAnimationFrame(frame);
    } else {
      ctx.clearRect(0, 0, window.innerWidth, window.innerHeight);
    }
  }
  requestAnimationFrame(frame);
}

function renderLeaderboard(containerEl) {
  const entries = Object.entries(state.scores)
    .map(([name, data]) => ({ name, ...data }))
    .sort((a, b) => b.points - a.points || b.wins - a.wins || a.name.localeCompare(b.name, 'he'));

  if (entries.length === 0) {
    containerEl.innerHTML = `<li class="empty-players">עדיין לא נצברו נקודות. שחקו סיבוב ראשון!</li>`;
    return;
  }

  containerEl.innerHTML = entries
    .map(
      (entry, i) => `
      <li class="leader-item">
        <div class="leader-left">
          <div class="leader-rank">${i + 1}</div>
          <div>
            <div class="leader-name">${escapeHtml(entry.name)}</div>
            <div class="leader-meta">${entry.wins} ניצחונות מתוך ${entry.rounds} סיבובים</div>
          </div>
        </div>
        <div class="leader-points">${entry.points} נק׳</div>
      </li>`
    )
    .join('');
}

// ============================================================
// CUSTOM PACKS & AI IMPORT/EXPORT MODAL
// ============================================================
function renderCustomPacksLists() {
  const pairs = state.customPack.pairs;
  if (pairs.length === 0) {
    el.customPairsList.innerHTML = `<li class="empty-players">עדיין אין זוגות מילים אישיים. הוסיפו את הבדיחות של החבר׳ה למעלה!</li>`;
  } else {
    el.customPairsList.innerHTML = pairs
      .map(
        (p) => `
        <li class="custom-item-row">
          <div class="custom-item-text">
            <div class="custom-item-title">${escapeHtml(p.wordA)} ↔ ${escapeHtml(p.wordB)}</div>
          </div>
          <div class="custom-item-btns">
            <button type="button" class="mini-icon-btn" data-edit-pair="${escapeHtml(p.id)}" title="ערוך">✏️</button>
            <button type="button" class="mini-icon-btn" data-del-pair="${escapeHtml(p.id)}" title="מחק">🗑️</button>
          </div>
        </li>`
      )
      .join('');
  }

  const locs = state.customPack.locations;
  if (locs.length === 0) {
    el.customLocationsList.innerHTML = `<li class="empty-players">עדיין אין מיקומים סודיים אישיים.</li>`;
  } else {
    el.customLocationsList.innerHTML = locs
      .map(
        (l) => `
        <li class="custom-item-row">
          <div class="custom-item-text">
            <div class="custom-item-title">📍 ${escapeHtml(l.name)}</div>
            <div class="custom-item-sub">${escapeHtml(l.roles.join(' · '))}</div>
          </div>
          <div class="custom-item-btns">
            <button type="button" class="mini-icon-btn" data-edit-loc="${escapeHtml(l.id)}" title="ערוך">✏️</button>
            <button type="button" class="mini-icon-btn" data-del-loc="${escapeHtml(l.id)}" title="מחק">🗑️</button>
          </div>
        </li>`
      )
      .join('');
  }
}

function resetPairForm() {
  el.editPairId.value = '';
  el.customWordA.value = '';
  el.customWordB.value = '';
  el.btnSaveCustomPair.textContent = '+ הוסף זוג מילים';
  el.btnCancelEditPair.classList.add('hidden');
}

function resetLocForm() {
  el.editLocationId.value = '';
  el.customLocName.value = '';
  el.customLocRoles.value = '';
  el.btnSaveCustomLoc.textContent = '+ הוסף מיקום';
  el.btnCancelEditLoc.classList.add('hidden');
}

function switchCustomTab(tabName) {
  document.querySelectorAll('#modalCustomPack .tab-btn').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.tab === tabName);
  });
  document.querySelectorAll('#modalCustomPack .tab-panel').forEach((panel) => {
    panel.classList.toggle('active', panel.id === `tab-${tabName}`);
  });
}

// ============================================================
// EVENT WIRING
// ============================================================
function bindEvents() {
  // Topbar
  el.btnBrandHome.addEventListener('click', () => {
    if (activeRound && !screens.setup.classList.contains('active') && !screens.summary.classList.contains('active')) {
      if (!confirm('לעצור את הסיבוב הנוכחי ולחזור להגדרות?')) return;
    }
    stopTimer();
    feedback.tap();
    renderSetup();
    switchScreen('setup');
  });

  el.btnMute.addEventListener('click', () => {
    state.settings.muted = !state.settings.muted;
    persist();
    renderMuteState();
    if (!state.settings.muted) feedback.tap();
    showToast(state.settings.muted ? 'צלילים ורטט הושתקו 🔇' : 'צלילים ורטט הופעלו 🔊', 1600);
  });

  el.btnScoresModal.addEventListener('click', () => {
    renderLeaderboard(el.modalLeaderboard);
    openModal(el.modalScores);
  });

  el.btnCustomPacks.addEventListener('click', () => {
    renderCustomPacksLists();
    switchCustomTab(state.settings.mode === 'spyfall' ? 'locations' : 'pairs');
    openModal(el.modalCustomPack);
  });

  el.btnOpenCustomFromCats.addEventListener('click', () => {
    renderCustomPacksLists();
    switchCustomTab(state.settings.mode === 'spyfall' ? 'locations' : 'pairs');
    openModal(el.modalCustomPack);
  });

  el.btnHowToPlay.addEventListener('click', () => openModal(el.modalHowTo));

  // Close modals
  document.querySelectorAll('[data-close-modal]').forEach((btn) => {
    btn.addEventListener('click', () => {
      closeModal($(btn.dataset.closeModal));
    });
  });

  document.querySelectorAll('.modal-backdrop').forEach((backdrop) => {
    backdrop.addEventListener('click', (e) => {
      if (e.target === backdrop) closeModal(backdrop);
    });
  });

  // Mode selector
  el.modeCards.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.mode = btn.dataset.mode;
      persist();
      feedback.tap();
      renderModeSelector();
      renderCategories();
    });
  });

  // Add player
  el.addPlayerForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = el.playerNameInput.value.trim();
    if (!name) return;
    if (state.players.length >= 12) {
      feedback.error();
      showToast('המקסימום הוא 12 שחקנים');
      return;
    }
    if (state.players.some((p) => p.name.toLowerCase() === name.toLowerCase())) {
      feedback.error();
      showToast('כבר יש שחקן בשם הזה!');
      return;
    }
    state.players.push({ id: generateId('p'), name });
    el.playerNameInput.value = '';
    persist();
    feedback.tap();
    renderPlayers();
  });

  // Remove player
  el.playersList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-player]');
    if (!btn) return;
    const id = btn.dataset.removePlayer;
    state.players = state.players.filter((p) => p.id !== id);
    persist();
    feedback.tap();
    renderPlayers();
  });

  // Shuffle & clear players
  el.btnShufflePlayers.addEventListener('click', () => {
    if (state.players.length < 2) return;
    state.players = shuffle(state.players);
    persist();
    feedback.tap();
    renderPlayers();
    showToast('סדר השחקנים עורבב 🔀', 1500);
  });

  el.btnClearPlayers.addEventListener('click', () => {
    if (state.players.length === 0) return;
    if (!confirm('למחוק את כל רשימת השחקנים?')) return;
    state.players = [];
    persist();
    feedback.tap();
    renderPlayers();
  });

  // Categories selection
  el.categoriesGrid.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-cat]');
    if (!chip) return;
    const catId = chip.dataset.cat;

    if (catId === 'custom' && getCategoryCount('custom') === 0) {
      showToast('החבילה האישית עדיין ריקה — הוסיפו כאן את המילים שלכם!');
      renderCustomPacksLists();
      switchCustomTab(state.settings.mode === 'spyfall' ? 'locations' : 'pairs');
      openModal(el.modalCustomPack);
      return;
    }

    let next = new Set(state.settings.categories);
    if (catId === 'all') {
      next = new Set(['all']);
    } else {
      next.delete('all');
      if (next.has(catId)) {
        next.delete(catId);
      } else {
        next.add(catId);
      }
      if (next.size === 0) next.add('all');
    }

    state.settings.categories = Array.from(next);
    persist();
    feedback.tap();
    renderCategories();
  });

  // Reset played history
  el.btnResetHistory.addEventListener('click', () => {
    const mode = state.settings.mode;
    if ((state.usedIds[mode] || []).length === 0) {
      showToast('אין עדיין מילים ששוחקו במצב הזה');
      return;
    }
    state.usedIds[mode] = [];
    persist();
    feedback.tap();
    renderCategories();
    showToast('היסטוריית המילים ששוחקו אופסה בהצלחה 🔄');
  });

  // Impostor count
  el.impostorCountGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('.seg-btn');
    if (!btn || btn.disabled) return;
    state.settings.impostorCount = Number(btn.dataset.impostors);
    persist();
    feedback.tap();
    renderPlayers();
  });

  // Blind impostor & smart option toggles
  el.toggleBlindImpostor.addEventListener('change', () => {
    state.settings.blindImpostor = el.toggleBlindImpostor.checked;
    persist();
    feedback.tap();
    renderModeSelector();
  });

  el.toggleBlindCategoryHint.addEventListener('change', () => {
    state.settings.blindCategoryHint = el.toggleBlindCategoryHint.checked;
    persist();
    feedback.tap();
  });

  el.toggleImpostorsKnow.addEventListener('change', () => {
    state.settings.impostorsKnowEachOther = el.toggleImpostorsKnow.checked;
    persist();
    feedback.tap();
  });

  // Timer options
  el.timerOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('.pill-btn');
    if (!btn) return;
    state.settings.timerMinutes = Number(btn.dataset.minutes);
    persist();
    feedback.tap();
    renderTimerOptions();
  });

  // Start Game
  el.btnStartGame.addEventListener('click', startNewRound);

  // Reveal Card hold mechanics (Pointer Events + Keyboard fallback)
  el.secretCard.addEventListener('pointerdown', startHoldReveal);
  el.secretCard.addEventListener('pointerup', endHoldReveal);
  el.secretCard.addEventListener('pointercancel', endHoldReveal);
  el.secretCard.addEventListener('pointerleave', endHoldReveal);
  el.secretCard.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('blur', endHoldReveal);

  el.secretCard.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      e.preventDefault();
      startHoldReveal();
    }
  });
  el.secretCard.addEventListener('keyup', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      endHoldReveal();
    }
  });

  el.btnNextReveal.addEventListener('click', advanceReveal);

  el.btnAbortRound.addEventListener('click', () => {
    if (!confirm('לבטל את הסיבוב ולחזור להגדרות?')) return;
    stopTimer();
    activeRound = null;
    renderSetup();
    switchScreen('setup');
  });

  // Discussion controls
  el.btnRerollStarter.addEventListener('click', rerollStarter);

  el.btnToggleTimer.addEventListener('click', () => {
    if (!activeRound || activeRound.timerSecondsTotal === 0) return;
    feedback.tap();
    if (activeRound.timerRunning) {
      stopTimer();
      updateTimerDisplay();
    } else {
      if (activeRound.timerSecondsLeft === 0) {
        activeRound.timerSecondsLeft = activeRound.timerSecondsTotal;
      }
      startTimer();
    }
  });

  el.btnAddTime.addEventListener('click', () => {
    if (!activeRound || activeRound.timerSecondsTotal === 0) return;
    activeRound.timerSecondsLeft += 30;
    activeRound.timerSecondsTotal = Math.max(activeRound.timerSecondsTotal, activeRound.timerSecondsLeft);
    feedback.tap();
    updateTimerDisplay();
    if (!activeRound.timerRunning) startTimer();
  });

  el.btnShowLocationsList.addEventListener('click', () => {
    if (!activeRound) return;
    const sorted = [...activeRound.poolLocations].sort((a, b) => a.localeCompare(b, 'he'));
    el.possibleLocationsGrid.innerHTML = sorted
      .map((loc) => `<span class="loc-pill">📍 ${escapeHtml(loc)}</span>`)
      .join('');
    openModal(el.modalLocations);
  });

  el.btnEarlySpyGuess.addEventListener('click', openEarlySpyGuess);
  el.btnGoToVote.addEventListener('click', () => {
    feedback.tap();
    openVotingScreen();
  });

  // Safe Re-Peek Modal ("שכחתי את הקלף שלי")
  const endPeekHold = () => {
    if (el.peekSecretCard.classList.contains('is-holding')) {
      el.peekSecretCard.classList.remove('is-holding');
      feedback.hide();
    }
  };

  el.btnOpenPeekModal.addEventListener('click', () => {
    if (!activeRound) return;
    el.peekSelectStep.classList.remove('hidden');
    el.peekHoldStep.classList.add('hidden');
    endPeekHold();
    const alive = getAlivePlayers(activeRound);
    el.peekPlayersGrid.innerHTML = alive
      .map(
        (a) =>
          `<button type="button" class="peek-player-btn" data-peek-id="${escapeHtml(a.playerId)}">${escapeHtml(a.playerName)}</button>`
      )
      .join('');
    openModal(el.modalPeekCard);
  });

  el.peekPlayersGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-peek-id]');
    if (!btn || !activeRound) return;
    const card = transport.getPrivateCardForPlayer(activeRound, btn.dataset.peekId);
    if (!card) return;
    el.peekTargetName.textContent = card.playerName;
    populateSecretCard(
      {
        card: el.peekSecretCard,
        rolePill: el.peekRolePill,
        mainValue: el.peekMainValue,
        subBlock: el.peekSubBlock,
        subLabel: el.peekSubLabel,
        subValue: el.peekSubValue,
        helperNote: el.peekHelperNote,
      },
      card
    );
    el.peekSelectStep.classList.add('hidden');
    el.peekHoldStep.classList.remove('hidden');
    feedback.tap();
  });

  el.btnPeekBackList.addEventListener('click', () => {
    endPeekHold();
    el.peekHoldStep.classList.add('hidden');
    el.peekSelectStep.classList.remove('hidden');
    feedback.tap();
  });

  el.peekSecretCard.addEventListener('pointerdown', (e) => {
    if (e.cancelable) e.preventDefault();
    el.peekSecretCard.classList.add('is-holding');
    feedback.reveal();
  });
  el.peekSecretCard.addEventListener('pointerup', endPeekHold);
  el.peekSecretCard.addEventListener('pointercancel', endPeekHold);
  el.peekSecretCard.addEventListener('pointerleave', endPeekHold);
  el.peekSecretCard.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('blur', endPeekHold);

  // Share round summary to WhatsApp / native share
  el.btnShareSummary.addEventListener('click', async () => {
    if (!activeRound) return;
    const text = buildShareableSummaryText(activeRound, state.scores);
    feedback.tap();
    if (navigator.share) {
      try {
        await navigator.share({ title: 'המתחזה — סיכום סיבוב', text });
        return;
      } catch {
        // user cancelled share sheet or unsupported
      }
    }
    try {
      await navigator.clipboard.writeText(text);
      showToast('סיכום הסיבוב הועתק! אפשר להדביק בוואטסאפ 📋', 2800);
    } catch {
      showToast('לא ניתן להעתיק אוטומטית בדפדפן הזה');
    }
  });

  // Voting controls
  el.voteGrid.addEventListener('click', (e) => {
    const card = e.target.closest('[data-vote-id]');
    if (!card) return;
    selectedVotePlayerId = card.dataset.voteId;
    feedback.tap();

    Array.from(el.voteGrid.querySelectorAll('.vote-card')).forEach((c) => {
      c.classList.toggle('selected', c.dataset.voteId === selectedVotePlayerId);
    });

    const target = activeRound.assignments.find((a) => a.playerId === selectedVotePlayerId);
    el.btnConfirmEliminate.disabled = false;
    el.btnConfirmEliminate.textContent = `הדח את ${target ? target.playerName : ''} 🗳️`;
  });

  el.btnConfirmEliminate.addEventListener('click', confirmElimination);
  el.btnBackToDiscuss.addEventListener('click', () => {
    feedback.tap();
    enterDiscussionScreen(false);
  });

  // Last Guess controls
  el.lastGuessInput.addEventListener('input', () => {
    const val = el.lastGuessInput.value;
    if (activeRound && activeRound.mode === 'spyfall') {
      renderGuessSuggestions(val);
    }
    if (activeRound && isExactSecretMatch(activeRound, val)) {
      el.btnGuessCorrect.textContent = '🔥 בול! ניחש נכון — המתחזה ניצח!';
    } else {
      el.btnGuessCorrect.textContent = '🔥 ניחש נכון! המתחזה ניצח';
    }
  });

  el.lastGuessSuggestions.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-guess-loc]');
    if (!btn) return;
    el.lastGuessInput.value = btn.dataset.guessLoc;
    el.lastGuessInput.dispatchEvent(new Event('input'));
    feedback.tap();
  });

  el.btnGuessCorrect.addEventListener('click', () => handleResolveGuess(true));
  el.btnGuessWrong.addEventListener('click', () => handleResolveGuess(false));

  // Summary actions
  el.btnNewRoundQuick.addEventListener('click', startNewRound);
  el.btnBackToSetup.addEventListener('click', () => {
    feedback.tap();
    renderSetup();
    switchScreen('setup');
  });

  const handleResetScores = () => {
    if (Object.keys(state.scores).length === 0) return;
    if (!confirm('לאפס את כל טבלת הניקוד המצטברת?')) return;
    state.scores = {};
    persist();
    feedback.tap();
    renderLeaderboard(el.summaryLeaderboard);
    renderLeaderboard(el.modalLeaderboard);
    showToast('טבלת הניקוד אופסה 🏆');
  };
  el.btnResetScoresSummary.addEventListener('click', handleResetScores);
  el.btnResetScoresModal.addEventListener('click', handleResetScores);

  // Custom Pack Tabs
  document.querySelectorAll('#modalCustomPack .tab-btn').forEach((btn) => {
    btn.addEventListener('click', () => {
      feedback.tap();
      switchCustomTab(btn.dataset.tab);
    });
  });

  // Custom Pair CRUD
  el.customPairForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const wordA = el.customWordA.value.trim();
    const wordB = el.customWordB.value.trim();
    if (!wordA || !wordB) return;
    if (wordA === wordB) {
      feedback.error();
      showToast('שתי המילים צריכות להיות שונות זו מזו');
      return;
    }

    const editId = el.editPairId.value;
    if (editId) {
      const target = state.customPack.pairs.find((p) => p.id === editId);
      if (target) {
        target.wordA = wordA;
        target.wordB = wordB;
      }
      showToast('זוג המילים עודכן ✅');
    } else {
      state.customPack.pairs.unshift({
        id: generateId('cpair'),
        category: 'custom',
        wordA,
        wordB,
      });
      showToast('נוסף לחבילה האישית ✨');
    }

    persist();
    feedback.tap();
    resetPairForm();
    renderCustomPacksLists();
    renderCategories();
  });

  el.btnCancelEditPair.addEventListener('click', resetPairForm);

  el.customPairsList.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit-pair]');
    if (editBtn) {
      const p = state.customPack.pairs.find((item) => item.id === editBtn.dataset.editPair);
      if (p) {
        el.editPairId.value = p.id;
        el.customWordA.value = p.wordA;
        el.customWordB.value = p.wordB;
        el.btnSaveCustomPair.textContent = '💾 שמור שינויים';
        el.btnCancelEditPair.classList.remove('hidden');
        el.customWordA.focus();
      }
      return;
    }
    const delBtn = e.target.closest('[data-del-pair]');
    if (delBtn) {
      state.customPack.pairs = state.customPack.pairs.filter((p) => p.id !== delBtn.dataset.delPair);
      persist();
      feedback.tap();
      renderCustomPacksLists();
      renderCategories();
    }
  });

  // Custom Location CRUD
  el.customLocationForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const name = el.customLocName.value.trim();
    const roles = el.customLocRoles.value
      .split(',')
      .map((r) => r.trim())
      .filter(Boolean);

    if (!name || roles.length < 2) {
      feedback.error();
      showToast('נא להזין שם מקום ולפחות 2 תפקידים מופרדים בפסיק');
      return;
    }

    const editId = el.editLocationId.value;
    if (editId) {
      const target = state.customPack.locations.find((l) => l.id === editId);
      if (target) {
        target.name = name;
        target.roles = roles;
      }
      showToast('המיקום עודכן ✅');
    } else {
      state.customPack.locations.unshift({
        id: generateId('cloc'),
        category: 'custom',
        name,
        roles,
      });
      showToast('מיקום סודי נוסף לחבילה האישית ✨');
    }

    persist();
    feedback.tap();
    resetLocForm();
    renderCustomPacksLists();
    renderCategories();
  });

  el.btnCancelEditLoc.addEventListener('click', resetLocForm);

  el.customLocationsList.addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit-loc]');
    if (editBtn) {
      const loc = state.customPack.locations.find((item) => item.id === editBtn.dataset.editLoc);
      if (loc) {
        el.editLocationId.value = loc.id;
        el.customLocName.value = loc.name;
        el.customLocRoles.value = loc.roles.join(', ');
        el.btnSaveCustomLoc.textContent = '💾 שמור שינויים';
        el.btnCancelEditLoc.classList.remove('hidden');
        el.customLocName.focus();
      }
      return;
    }
    const delBtn = e.target.closest('[data-del-loc]');
    if (delBtn) {
      state.customPack.locations = state.customPack.locations.filter(
        (l) => l.id !== delBtn.dataset.delLoc
      );
      persist();
      feedback.tap();
      renderCustomPacksLists();
      renderCategories();
    }
  });

  // AI Pack Generator Prep (Prompt Copy + JSON Import/Export)
  el.btnCopyAiPrompt.addEventListener('click', async () => {
    const promptText = buildHebrewPackPrompt(el.aiTopicInput.value);
    try {
      await navigator.clipboard.writeText(promptText);
      feedback.tap();
      showToast('הפרומפט הועתק! הדביקו ב-ChatGPT או Gemini והחזירו את ה-JSON לכאן 📋', 3400);
    } catch {
      el.aiJsonImport.value = promptText;
      el.aiJsonImport.select();
      showToast('הפרומפט הוצג בתיבה — העתיקו אותו מכאן');
    }
  });

  el.btnImportAiJson.addEventListener('click', () => {
    const parsed = parseImportedPackJson(el.aiJsonImport.value);
    if (parsed.error) {
      feedback.error();
      showToast(parsed.error, 3400);
      return;
    }
    state.customPack.pairs = [...parsed.pairs, ...state.customPack.pairs];
    state.customPack.locations = [...parsed.locations, ...state.customPack.locations];
    el.aiJsonImport.value = '';
    persist();
    feedback.winCivilians();
    renderCustomPacksLists();
    renderCategories();
    showToast(
      `יובאו בהצלחה ${parsed.pairs.length} זוגות מילים ו-${parsed.locations.length} מיקומים! 🎉`,
      3400
    );
  });

  el.btnExportCustomJson.addEventListener('click', async () => {
    const json = exportCustomPackJson(state.customPack);
    el.aiJsonImport.value = json;
    try {
      await navigator.clipboard.writeText(json);
      feedback.tap();
      showToast('גיבוי החבילה האישית הועתק ללוח 📋');
    } catch {
      showToast('גיבוי החבילה מוצג בתיבת הטקסט');
    }
  });
}

// ============================================================
// PWA SERVICE WORKER REGISTRATION & INIT
// ============================================================
function registerServiceWorker() {
  if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost' || location.hostname === '127.0.0.1')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

bindEvents();
renderSetup();
registerServiceWorker();
