/**
 * בקר האפליקציה הראשי — מחבר בין ממשק המשתמש, מנוע המשחק, האחסון והאודיו.
 */
import { CATEGORIES, getCategoryName, getCategoryEmoji } from './data/categories.js';
import { BUILTIN_PAIRS } from './data/pairs.js';
import { BUILTIN_LOCATIONS } from './data/locations.js';
import { BUILTIN_QUESTIONS, QUESTION_CATEGORIES, DISCUSSION_PROMPTS } from './data/questions.js';
import { WAVELENGTH_CATEGORIES, BOMB_CATEGORIES, DRAFT20_THEMES } from './data/party-games.js';
import {
  TELEPATHY_CATEGORIES,
  FIVE_SEC_CATEGORIES,
  BLIND_RANK_CATEGORIES,
  PRICE_GUESS_CATEGORIES,
} from './data/social-games.js';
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
import {
  createWavelengthController,
  createBombController,
  createDraft20Controller,
} from './party-modes.js';
import {
  createTelepathyController,
  createFiveSecController,
  createBlindRankController,
  createPriceGuessController,
} from './social-modes.js';
import { generateQrSvg } from './qr.js';
import { MultiPhoneRoomManager } from './room.js';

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
let wakeLockSentinel = null;
let promptCycleIndex = 0;

// Secret voting state
let voteMode = 'open'; // 'open' | 'secret'
let secretVoterIndex = 0;
let secretVotes = {}; // { voterId: targetId }
let secretVotingDone = false;

// Optional multi-phone play style ('local' | 'room')
let playStyle = 'local';
let guestHasVoted = false;

// ============================================================
// DOM REFERENCES
// ============================================================
const $ = (id) => document.getElementById(id);

const screens = {
  lobby: $('screen-lobby'),
  setup: $('screen-setup'),
  reveal: $('screen-reveal'),
  discuss: $('screen-discuss'),
  vote: $('screen-vote'),
  elim: $('screen-elim'),
  summary: $('screen-summary'),
  wavelength: $('screen-wavelength'),
  bomb: $('screen-bomb'),
  draft20: $('screen-draft20'),
  guest: $('screen-guest'),
  telepathy: $('screen-telepathy'),
  fivesec: $('screen-fivesec'),
  blindrank: $('screen-blindrank'),
  priceguess: $('screen-priceguess'),
};

const el = {
  topbarSubtitle: $('topbarSubtitle'),
  btnBrandHome: $('btnBrandHome'),
  btnScoresModal: $('btnScoresModal'),
  btnCustomPacks: $('btnCustomPacks'),
  btnHowToPlay: $('btnHowToPlay'),
  btnMute: $('btnMute'),
  muteIcon: $('muteIcon'),

  // Lobby & Setup
  confettiCanvas: $('confettiCanvas'),
  offlineStatusPill: $('offlineStatusPill'),
  btnOpenJoinRoom: $('btnOpenJoinRoom'),
  lobbyCards: Array.from(document.querySelectorAll('[data-pick-game]')),
  btnBackToLobby: $('btnBackToLobby'),
  setupActiveGamePill: $('setupActiveGamePill'),
  playStyleCard: $('playStyleCard'),
  playStyleTabs: $('playStyleTabs'),
  multiPhoneHostPanel: $('multiPhoneHostPanel'),
  roomBeforeOpen: $('roomBeforeOpen'),
  hostNameInput: $('hostNameInput'),
  btnCreateRoom: $('btnCreateRoom'),
  roomActiveBox: $('roomActiveBox'),
  btnZoomQr: $('btnZoomQr'),
  roomQrThumb: $('roomQrThumb'),
  roomCodeDisplay: $('roomCodeDisplay'),
  btnShareRoomLink: $('btnShareRoomLink'),
  btnCloseRoom: $('btnCloseRoom'),
  roomConnectedCount: $('roomConnectedCount'),
  roomRosterList: $('roomRosterList'),
  localPlayersCard: $('localPlayersCard'),
  addPlayerForm: $('addPlayerForm'),
  playerNameInput: $('playerNameInput'),
  playersList: $('playersList'),
  playerCountBadge: $('playerCountBadge'),
  btnSaveGroup: $('btnSaveGroup'),
  btnShufflePlayers: $('btnShufflePlayers'),
  btnClearPlayers: $('btnClearPlayers'),
  savedGroupsRow: $('savedGroupsRow'),
  categoriesCard: $('categoriesCard'),
  categoriesGrid: $('categoriesGrid'),
  poolStatus: $('poolStatus'),
  btnOpenCustomFromCats: $('btnOpenCustomFromCats'),
  btnResetHistory: $('btnResetHistory'),
  roundOptionsCard: $('roundOptionsCard'),
  impostorCountRow: $('impostorCountRow'),
  impostorCountGroup: $('impostorCountGroup'),
  impostorHint: $('impostorHint'),
  blindImpostorRow: $('blindImpostorRow'),
  toggleBlindImpostor: $('toggleBlindImpostor'),
  blindCategoryHintRow: $('blindCategoryHintRow'),
  toggleBlindCategoryHint: $('toggleBlindCategoryHint'),
  impostorsKnowRow: $('impostorsKnowRow'),
  toggleImpostorsKnow: $('toggleImpostorsKnow'),
  timerSettingRow: $('timerSettingRow'),
  timerOptions: $('timerOptions'),
  bombSpeedRow: $('bombSpeedRow'),
  bombSpeedOptions: $('bombSpeedOptions'),
  bombFilterRow: $('bombFilterRow'),
  bombFilterOptions: $('bombFilterOptions'),
  wlCategoryRow: $('wlCategoryRow'),
  wlCategoryOptions: $('wlCategoryOptions'),
  draft20ThemeRow: $('draft20ThemeRow'),
  draft20ThemeSearchWrap: $('draft20ThemeSearchWrap'),
  draft20ThemeSearch: $('draft20ThemeSearch'),
  draft20ThemeGrid: $('draft20ThemeGrid'),
  draft20CapRow: $('draft20CapRow'),
  draft20CapGroup: $('draft20CapGroup'),
  telCategoryRow: $('telCategoryRow'),
  telCategoryOptions: $('telCategoryOptions'),
  f5CategoryRow: $('f5CategoryRow'),
  f5CategoryOptions: $('f5CategoryOptions'),
  f5DurationRow: $('f5DurationRow'),
  f5DurationGroup: $('f5DurationGroup'),
  brCategoryRow: $('brCategoryRow'),
  brCategoryGrid: $('brCategoryGrid'),
  brSizeRow: $('brSizeRow'),
  brSizeGroup: $('brSizeGroup'),
  pgCategoryRow: $('pgCategoryRow'),
  pgCategoryOptions: $('pgCategoryOptions'),
  pgRoundsRow: $('pgRoundsRow'),
  pgRoundsGroup: $('pgRoundsGroup'),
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
  hostRoomRevealStatus: $('hostRoomRevealStatus'),
  questionAnswerBox: $('questionAnswerBox'),
  questionAnswerInput: $('questionAnswerInput'),
  btnNextReveal: $('btnNextReveal'),
  btnNextRevealText: $('btnNextRevealText'),
  btnAbortRound: $('btnAbortRound'),

  // Discuss
  questionBoardCard: $('questionBoardCard'),
  revealedRealQuestion: $('revealedRealQuestion'),
  questionAnswersGrid: $('questionAnswersGrid'),
  starterPlayerName: $('starterPlayerName'),
  btnRerollStarter: $('btnRerollStarter'),
  discussModeHint: $('discussModeHint'),
  discussionPromptText: $('discussionPromptText'),
  btnNextPrompt: $('btnNextPrompt'),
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
  voteTitle: $('voteTitle'),
  voteSub: $('voteSub'),
  voteModeTabs: $('voteModeTabs'),
  secretVoterBanner: $('secretVoterBanner'),
  secretVoterStep: $('secretVoterStep'),
  secretVoterName: $('secretVoterName'),
  voteTallyCard: $('voteTallyCard'),
  voteTallyList: $('voteTallyList'),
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

  // QR Zoom Modal & Guest Screen
  modalQrZoom: $('modalQrZoom'),
  qrZoomContainer: $('qrZoomContainer'),
  qrZoomCodeText: $('qrZoomCodeText'),
  btnQrCopyLink: $('btnQrCopyLink'),
  guestJoinBox: $('guestJoinBox'),
  guestJoinForm: $('guestJoinForm'),
  guestCodeInput: $('guestCodeInput'),
  guestNameInput: $('guestNameInput'),
  btnJoinRoomSubmit: $('btnJoinRoomSubmit'),
  btnGuestBackLobby: $('btnGuestBackLobby'),
  guestLiveBox: $('guestLiveBox'),
  guestRoomCodeBadge: $('guestRoomCodeBadge'),
  guestMyNameLabel: $('guestMyNameLabel'),
  btnGuestLeave: $('btnGuestLeave'),
  guestWaitCard: $('guestWaitCard'),
  guestRosterList: $('guestRosterList'),
  guestCardPhase: $('guestCardPhase'),
  guestSecretCard: $('guestSecretCard'),
  guestRolePill: $('guestRolePill'),
  guestMainValue: $('guestMainValue'),
  guestSubBlock: $('guestSubBlock'),
  guestSubLabel: $('guestSubLabel'),
  guestSubValue: $('guestSubValue'),
  guestHelperNote: $('guestHelperNote'),
  guestAnswerBox: $('guestAnswerBox'),
  guestAnswerInput: $('guestAnswerInput'),
  btnGuestSendAnswer: $('btnGuestSendAnswer'),
  guestDiscussPhase: $('guestDiscussPhase'),
  guestStarterBadge: $('guestStarterBadge'),
  guestDiscussBody: $('guestDiscussBody'),
  guestVotePhase: $('guestVotePhase'),
  guestVoteGrid: $('guestVoteGrid'),
  guestVoteDoneMsg: $('guestVoteDoneMsg'),
  guestSummaryPhase: $('guestSummaryPhase'),
  guestSummaryTitle: $('guestSummaryTitle'),
  guestSummaryBody: $('guestSummaryBody'),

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

  if (
    name === 'discuss' ||
    name === 'wavelength' ||
    name === 'bomb' ||
    name === 'draft20' ||
    name === 'telepathy' ||
    name === 'fivesec' ||
    name === 'blindrank' ||
    name === 'priceguess'
  ) {
    acquireWakeLock();
  } else {
    releaseWakeLock();
  }

  const subtitles = {
    lobby: '10 משחקי מסיבה בעברית',
    setup: 'הגדרות משחק',
    reveal: 'חשיפת קלפים אישית',
    discuss: 'דיון וחקירה',
    vote: 'הצבעה להדחה',
    elim: 'חשיפת המודח',
    summary: 'סיכום סיבוב וניקוד',
    wavelength: 'על הסקאלה — Wavelength',
    bomb: 'הפצצה — תפוח אדמה לוהט',
    draft20: 'משחק ה-20 דולר ($20 Draft)',
    telepathy: 'טלפתיה! — אמרו את אותה המילה',
    fivesec: '5 שניות! — תנו 3 תשובות מהר',
    blindrank: 'דירוג עיוור (1–5 / 1–10)',
    priceguess: 'כמה זה עולה בישראל? (₪)',
    guest: 'חדר מרובה טלפונים',
  };
  el.topbarSubtitle.textContent = subtitles[name] || '10 משחקי מסיבה בעברית';
}

async function acquireWakeLock() {
  try {
    if ('wakeLock' in navigator && !wakeLockSentinel) {
      wakeLockSentinel = await navigator.wakeLock.request('screen');
      wakeLockSentinel.addEventListener('release', () => {
        wakeLockSentinel = null;
      });
    }
  } catch {
    // unsupported or denied
  }
}

function releaseWakeLock() {
  try {
    if (wakeLockSentinel) {
      wakeLockSentinel.release();
      wakeLockSentinel = null;
    }
  } catch {
    // ignore
  }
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

const GAME_LABELS = {
  undercover: '🎭 המתחזה (מילים דומות)',
  spyfall: '📍 מיקום סודי (Spyfall)',
  questions: '❓ שאלה סודית',
  draft20: '💵 משחק ה-20 דולר ($20)',
  wavelength: '🎯 על הסקאלה (Wavelength)',
  bomb: '💣 הפצצה!',
  telepathy: '🧠 טלפתיה! (אמרו אותה מילה)',
  fivesec: '⚡ 5 שניות! (תנו 3 תשובות)',
  blindrank: '🏆 דירוג עיוור (1–5 / 1–10)',
  priceguess: '💰 כמה זה עולה בישראל? (₪)',
};

function getEffectivePlayers() {
  if (playStyle === 'room' && roomMgr.isHost()) {
    return roomMgr.getAllRoomPlayers();
  }
  return state.players;
}

function renderModeSelector() {
  const mode = state.settings.mode;
  el.setupActiveGamePill.textContent = GAME_LABELS[mode] || '🎭 המתחזה';

  const isUndercover = mode === 'undercover';
  const isPartyQuick =
    mode === 'wavelength' ||
    mode === 'bomb' ||
    mode === 'draft20' ||
    mode === 'telepathy' ||
    mode === 'fivesec' ||
    mode === 'blindrank' ||
    mode === 'priceguess';
  const isBomb = mode === 'bomb';
  const isWl = mode === 'wavelength';
  const isDraft20 = mode === 'draft20';
  const isTelepathy = mode === 'telepathy';
  const isFiveSec = mode === 'fivesec';
  const isBlindRank = mode === 'blindrank';
  const isPriceGuess = mode === 'priceguess';
  const isBlind = Boolean(state.settings.blindImpostor);

  el.playStyleCard.classList.toggle('hidden', isPartyQuick);
  if (isPartyQuick && playStyle === 'room') {
    playStyle = 'local';
  }
  renderPlayStyleUI();

  el.categoriesCard.classList.toggle('hidden', isPartyQuick);
  el.roundOptionsCard.classList.remove('hidden');

  el.impostorCountRow.classList.toggle('hidden', isPartyQuick);
  el.timerSettingRow.classList.toggle('hidden', isPartyQuick);
  el.blindImpostorRow.classList.toggle('hidden', !isUndercover);
  el.toggleBlindImpostor.checked = isBlind;

  el.blindCategoryHintRow.classList.toggle('hidden', !(isUndercover && isBlind));
  el.toggleBlindCategoryHint.checked = Boolean(state.settings.blindCategoryHint);

  const canKnowFellows =
    !isPartyQuick && (state.settings.impostorCount || 1) >= 2 && (mode === 'spyfall' || isBlind);
  el.impostorsKnowRow.classList.toggle('hidden', !canKnowFellows);
  el.toggleImpostorsKnow.checked = Boolean(state.settings.impostorsKnowEachOther);

  el.bombSpeedRow.classList.toggle('hidden', !isBomb);
  el.bombFilterRow.classList.toggle('hidden', !isBomb);
  el.wlCategoryRow.classList.toggle('hidden', !isWl);
  el.draft20ThemeRow.classList.toggle('hidden', !isDraft20);
  el.draft20ThemeSearchWrap.classList.toggle('hidden', !isDraft20);
  el.draft20ThemeGrid.classList.toggle('hidden', !isDraft20);
  el.draft20CapRow.classList.toggle('hidden', !isDraft20);
  el.telCategoryRow.classList.toggle('hidden', !isTelepathy);
  el.f5CategoryRow.classList.toggle('hidden', !isFiveSec);
  el.f5DurationRow.classList.toggle('hidden', !isFiveSec);
  el.brCategoryRow.classList.toggle('hidden', !isBlindRank);
  el.brCategoryGrid.classList.toggle('hidden', !isBlindRank);
  el.brSizeRow.classList.toggle('hidden', !isBlindRank);
  el.pgCategoryRow.classList.toggle('hidden', !isPriceGuess);
  el.pgRoundsRow.classList.toggle('hidden', !isPriceGuess);

  renderBombOptions();
  renderWavelengthCategoryOptions();
  renderDraft20Options();
  renderTelepathyOptions();
  renderFiveSecOptions();
  renderBlindRankOptions();
  renderPriceGuessOptions();

  const effectivePlayers = getEffectivePlayers();
  const minPlayers = isBlindRank ? 1 : isPartyQuick ? 2 : 3;
  el.btnStartGame.disabled =
    (playStyle === 'room' && !isPartyQuick && !roomMgr.isHost()) ||
    effectivePlayers.length < minPlayers;
}

function renderPlayStyleUI() {
  Array.from(el.playStyleTabs.querySelectorAll('.tab-btn')).forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.playStyle === playStyle);
  });

  const isRoomTab = playStyle === 'room';
  el.multiPhoneHostPanel.classList.toggle('hidden', !isRoomTab);
  el.localPlayersCard.classList.toggle('hidden', isRoomTab);

  if (isRoomTab) {
    const hosting = roomMgr.isHost();
    el.roomBeforeOpen.classList.toggle('hidden', hosting);
    el.roomActiveBox.classList.toggle('hidden', !hosting);
    if (!hosting && !el.hostNameInput.value && state.players[0]) {
      el.hostNameInput.value = state.players[0].name;
    }
    if (hosting) {
      const roster = roomMgr.getAllRoomPlayers();
      el.roomCodeDisplay.textContent = roomMgr.roomCode;
      el.roomConnectedCount.textContent = `מחוברים בחדר: ${roster.length} (מינימום 3 שחקנים)`;
      el.roomRosterList.innerHTML = roster
        .map(
          (p) =>
            `<li class="player-chip"><span>🟢 ${escapeHtml(p.name)}${p.isHost ? ' (מארח)' : ''}</span></li>`
        )
        .join('');
    }
  }
}

function renderBombOptions() {
  const speed = state.settings.bombSpeed || 'normal';
  const filter = state.settings.bombFilter || 'all';
  Array.from(el.bombSpeedOptions.querySelectorAll('.pill-btn')).forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.speed === speed);
  });
  el.bombFilterOptions.innerHTML = BOMB_CATEGORIES.map(
    (c) =>
      `<button type="button" class="pill-btn ${filter === c.id ? 'active' : ''}" data-bfilter="${c.id}">${c.emoji} ${escapeHtml(c.name)}</button>`
  ).join('');
}

function renderWavelengthCategoryOptions() {
  const active = state.settings.wavelengthCategory || 'all';
  el.wlCategoryOptions.innerHTML = WAVELENGTH_CATEGORIES.map(
    (c) =>
      `<button type="button" class="pill-btn ${active === c.id ? 'active' : ''}" data-wlcat="${c.id}">${c.emoji} ${escapeHtml(c.name)}</button>`
  ).join('');
}

function renderDraft20Options() {
  const chosen = state.settings.draft20Theme || 'random';
  const cap = Number(state.settings.draft20MaxItems) || 5;
  const query = (el.draft20ThemeSearch?.value || '').trim().toLowerCase();

  const allThemes = [{ id: 'random', name: 'נושא אקראי (מתוך 40!)', emoji: '🎲' }, ...DRAFT20_THEMES];
  const filtered = query
    ? allThemes.filter(
        (t) =>
          t.id === 'random' ||
          t.id === chosen ||
          t.name.toLowerCase().includes(query) ||
          (t.desc || '').toLowerCase().includes(query)
      )
    : allThemes;

  el.draft20ThemeGrid.innerHTML = filtered
    .map(
      (t) =>
        `<button type="button" class="cat-chip ${chosen === t.id ? 'selected' : ''}" data-dtheme="${t.id}"><span>${t.emoji}</span><span>${escapeHtml(t.name)}</span></button>`
    )
    .join('');

  Array.from(el.draft20CapGroup.querySelectorAll('.seg-btn')).forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.dcap) === cap);
  });
}

function renderTelepathyOptions() {
  const active = state.settings.telepathyCategory || 'all';
  el.telCategoryOptions.innerHTML = TELEPATHY_CATEGORIES.map(
    (c) =>
      `<button type="button" class="pill-btn ${active === c.id ? 'active' : ''}" data-telcat="${c.id}">${c.emoji} ${escapeHtml(c.name)}</button>`
  ).join('');
}

function renderFiveSecOptions() {
  const active = state.settings.fiveSecCategory || 'all';
  const dur = Number(state.settings.fiveSecDuration) || 5;
  el.f5CategoryOptions.innerHTML = FIVE_SEC_CATEGORIES.map(
    (c) =>
      `<button type="button" class="pill-btn ${active === c.id ? 'active' : ''}" data-f5cat="${c.id}">${c.emoji} ${escapeHtml(c.name)}</button>`
  ).join('');
  Array.from(el.f5DurationGroup.querySelectorAll('.seg-btn')).forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.f5dur) === dur);
  });
}

function renderBlindRankOptions() {
  const chosen = state.settings.blindRankCategory || 'israeli_food';
  const size = Number(state.settings.blindRankSize) === 10 ? 10 : 5;
  const allCats = [{ id: 'random', name: 'קטגוריה אקראית', emoji: '🎲' }, ...BLIND_RANK_CATEGORIES];
  el.brCategoryGrid.innerHTML = allCats
    .map(
      (c) =>
        `<button type="button" class="cat-chip ${chosen === c.id ? 'selected' : ''}" data-brcat="${c.id}"><span>${c.emoji}</span><span>${escapeHtml(c.name)}</span></button>`
    )
    .join('');

  Array.from(el.brSizeGroup.querySelectorAll('.seg-btn')).forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.brsize) === size);
  });
}

function renderPriceGuessOptions() {
  const active = state.settings.priceGuessCategory || 'all';
  const rounds = Number(state.settings.priceGuessRounds) === 8 ? 8 : 5;
  el.pgCategoryOptions.innerHTML = PRICE_GUESS_CATEGORIES.map(
    (c) =>
      `<button type="button" class="pill-btn ${active === c.id ? 'active' : ''}" data-pgcat="${c.id}">${c.emoji} ${escapeHtml(c.name)}</button>`
  ).join('');

  Array.from(el.pgRoundsGroup.querySelectorAll('.seg-btn')).forEach((btn) => {
    btn.classList.toggle('active', Number(btn.dataset.pgrounds) === rounds);
  });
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
        <span class="player-chip-name" data-rename-player="${escapeHtml(p.id)}" title="לחץ לשינוי שם">${escapeHtml(p.name)}</span>
        <button type="button" class="player-chip-remove" data-remove-player="${escapeHtml(p.id)}" aria-label="הסר את ${escapeHtml(p.name)}">✕</button>
      </li>`
      )
      .join('');
  }

  renderSavedGroups();

  // עדכון מגבלת מתחזים בהתאם לכמות השחקנים
  const activeCount = getEffectivePlayers().length;
  const maxImp = getMaxImpostors(activeCount);
  if (state.settings.impostorCount > maxImp) {
    state.settings.impostorCount = maxImp;
    persist();
  }

  Array.from(el.impostorCountGroup.querySelectorAll('.seg-btn')).forEach((btn) => {
    const count = Number(btn.dataset.impostors);
    btn.disabled = count > maxImp;
    btn.classList.toggle('active', count === state.settings.impostorCount);
  });

  if (activeCount <= 4) {
    el.impostorHint.textContent = 'ל-3–4 שחקנים מתאים מתחזה 1';
  } else if (activeCount <= 6) {
    el.impostorHint.textContent = 'ל-5–6 שחקנים אפשר 1 או 2 מתחזים';
  } else {
    el.impostorHint.textContent = 'ל-7+ שחקנים אפשר עד 3 מתחזים!';
  }

  renderModeSelector();
}

function renderSavedGroups() {
  const groups = state.playerGroups || [];
  if (groups.length === 0) {
    el.savedGroupsRow.classList.add('hidden');
    el.savedGroupsRow.innerHTML = '';
    return;
  }
  el.savedGroupsRow.classList.remove('hidden');
  el.savedGroupsRow.innerHTML =
    `<span class="hint-text">קבוצות שמורות:</span>` +
    groups
      .map(
        (g) => `
        <span class="saved-group-pill" data-load-group="${escapeHtml(g.id)}">
          <span>👥 ${escapeHtml(g.name)} (${g.players.length})</span>
          <button type="button" class="saved-group-del" data-del-group="${escapeHtml(g.id)}" aria-label="מחק קבוצה">✕</button>
        </span>`
      )
      .join('');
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
  const mode = state.settings.mode;
  const usedSet = new Set(state.usedIds[mode] || []);

  if (mode === 'questions') {
    const activeQCat = state.settings.questionCategory || 'all';
    const pool = getAvailablePool('questions', [activeQCat], state.customPack);
    const playedInPool = pool.filter((item) => usedSet.has(item.id)).length;

    el.categoriesGrid.classList.remove('hidden');
    el.btnOpenCustomFromCats.classList.add('hidden');
    el.categoriesGrid.innerHTML = QUESTION_CATEGORIES.map((cat) => {
      const count =
        cat.id === 'all'
          ? BUILTIN_QUESTIONS.length
          : BUILTIN_QUESTIONS.filter((q) => q.category === cat.id).length;
      const isSel = activeQCat === cat.id;
      return `
        <button type="button" class="cat-chip ${isSel ? 'selected' : ''}" data-qcat="${cat.id}" aria-pressed="${isSel}">
          <span>${cat.emoji}</span>
          <span>${escapeHtml(cat.name)}</span>
          <span class="cat-count">${count}</span>
        </button>`;
    }).join('');

    el.poolStatus.innerHTML = `
      <span>❓ זמינות: <b>${pool.length}</b> שאלות ישראליות</span>
      <span>שוחקו: ${playedInPool} / ${pool.length}</span>
    `;
    return;
  }

  const pool = getAvailablePool(mode, state.settings.categories, state.customPack);
  const playedInPool = pool.filter((item) => usedSet.has(item.id)).length;
  el.categoriesGrid.classList.remove('hidden');
  el.btnOpenCustomFromCats.classList.remove('hidden');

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

  const unit = mode === 'spyfall' ? 'מיקומים' : 'זוגות מילים';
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
  const effectivePlayers = getEffectivePlayers();
  if (effectivePlayers.length < 3) {
    feedback.error();
    showToast('צריך לפחות 3 שחקנים כדי להתחיל!');
    return;
  }

  const activeCats =
    state.settings.mode === 'questions'
      ? [state.settings.questionCategory || 'all']
      : state.settings.categories;
  const pool = getAvailablePool(state.settings.mode, activeCats, state.customPack);
  if (pool.length === 0) {
    feedback.error();
    showToast('החבילה שנבחרה ריקה — הוסף מילים או בחר קטגוריה נוספת');
    return;
  }

  try {
    const { round, nextUsedIds, poolWrapped } = createRound({
      players: effectivePlayers,
      settings: state.settings,
      customPack: state.customPack,
      usedIds: state.usedIds,
    });

    activeRound = round;
    activeRound.isMultiPhone = playStyle === 'room' && roomMgr.isHost();
    scoresAppliedForRoundId = null;
    isEarlySpyGuessMode = false;
    state.usedIds[state.settings.mode] = nextUsedIds;
    persist();

    transport.emit('ROUND_STARTED', { roundId: round.id, mode: round.mode });
    feedback.nextPlayer();

    if (poolWrapped) {
      showToast('עברתם על כל המילים בחבילה! החבילה אופסה אוטומטית 🔄', 3200);
    }

    if (activeRound.isMultiPhone) {
      roomMgr.sendPrivateCardsForRound(activeRound, transport);
      showToast('📡 הקלפים הסודיים נשלחו לכל הטלפונים בחדר!', 2400);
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
  } else if (card.mode === 'questions') {
    cardDom.card.classList.add('theme-word');
    cardDom.subBlock.classList.add('hidden');
    cardDom.rolePill.textContent = '❓ השאלה הסודית שלך';
    cardDom.mainValue.textContent = card.question;
    cardDom.helperNote.textContent =
      'ענה תשובה קצרה וכנה לשאלה שלך — התשובות של כולם ייחשפו מיד בדיון!';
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

function updateHostRevealRoomStatus() {
  if (!activeRound || !activeRound.isMultiPhone) {
    el.hostRoomRevealStatus.classList.add('hidden');
    return;
  }
  const all = roomMgr.getAllRoomPlayers();
  const guestsViewed = all.filter((p) => !p.isHost && p.viewed).length;
  const totalViewed = guestsViewed + (hasViewedCurrentCard ? 1 : 0);
  el.hostRoomRevealStatus.classList.remove('hidden');
  el.hostRoomRevealStatus.textContent = `📡 מצב מרובה טלפונים • צפו בקלף: ${totalViewed} מתוך ${all.length}`;
}

function renderRevealStep() {
  const isMulti = Boolean(activeRound.isMultiPhone);
  const idx = isMulti ? 0 : activeRound.revealIndex;
  const total = activeRound.assignments.length;
  const current = activeRound.assignments[idx];
  const card = transport.getPrivateCardForPlayer(activeRound, current.playerId);

  hasViewedCurrentCard = false;
  isHoldingCard = false;

  el.revealProgressBar.style.width = isMulti ? '100%' : `${Math.round(((idx + 1) / total) * 100)}%`;
  el.revealStepLabel.textContent = isMulti
    ? 'הקלף האישי שלך (כל השאר קיבלו לטלפון שלהם 📡)'
    : `שחקן ${idx + 1} מתוך ${total}`;
  el.revealModeBadge.textContent =
    activeRound.mode === 'spyfall'
      ? '📍 מיקום סודי'
      : activeRound.mode === 'questions'
      ? '❓ שאלה סודית'
      : activeRound.secret.blindImpostor
      ? '🙈 מתחזה עיוור'
      : '🎭 מילים דומות';
  el.revealPlayerName.textContent = current.playerName;
  el.questionAnswerBox.classList.add('hidden');
  el.questionAnswerInput.value = '';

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
  updateHostRevealRoomStatus();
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
    const isLast = activeRound.isMultiPhone || activeRound.revealIndex === activeRound.assignments.length - 1;
    el.btnNextReveal.disabled = false;
    el.btnNextRevealText.textContent = isLast
      ? 'הבנתי — מתחילים בדיון! 🎤'
      : 'הבנתי, השחקן הבא ←';
    if (activeRound.mode === 'questions') {
      el.questionAnswerBox.classList.remove('hidden');
    }
    updateHostRevealRoomStatus();
    transport.emit('CARD_VIEWED', {
      playerId: activeRound.assignments[activeRound.isMultiPhone ? 0 : activeRound.revealIndex].playerId,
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
  if (activeRound.mode === 'questions') {
    const idx = activeRound.isMultiPhone ? 0 : activeRound.revealIndex;
    const current = activeRound.assignments[idx];
    if (current) {
      current.answer = el.questionAnswerInput.value.trim();
    }
  }
  feedback.nextPlayer();

  if (!activeRound.isMultiPhone && activeRound.revealIndex < activeRound.assignments.length - 1) {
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
  if (activeRound.isMultiPhone) {
    roomMgr.broadcastDiscussion(activeRound);
  }

  if (startClock && activeRound.timerSecondsTotal > 0) {
    startTimer();
  } else {
    updateTimerDisplay();
  }
}

function renderDiscussionUI() {
  const starter = activeRound.assignments.find((a) => a.playerId === activeRound.starterPlayerId);
  el.starterPlayerName.textContent = starter ? starter.playerName : activeRound.assignments[0].playerName;

  if (activeRound.mode === 'questions') {
    el.questionBoardCard.classList.remove('hidden');
    el.revealedRealQuestion.textContent = `״${activeRound.secret.civilianQuestion}״`;
    el.questionAnswersGrid.innerHTML = activeRound.assignments
      .map(
        (a) => `
        <div class="q-answer-item">
          <div class="q-answer-player">${escapeHtml(a.playerName)}</div>
          <div class="q-answer-val ${a.answer ? '' : 'oral'}">${
            a.answer ? escapeHtml(a.answer) : 'ענה בעל פה 💬'
          }</div>
        </div>`
      )
      .join('');
    el.discussModeHint.textContent =
      'חקרו אחד את השני — של מי התשובה לא הגיונית בכלל ביחס לשאלה האמיתית?!';
  } else {
    el.questionBoardCard.classList.add('hidden');
    el.discussModeHint.textContent =
      activeRound.mode === 'spyfall'
        ? 'שואלים אחד את השני שאלות קצרות כדי לחשוף מי לא באמת מכיר את המקום!'
        : 'כל שחקן בתורו נותן רמז אחד על המילה — חפשו מי נשמע קצת לא קשור!';
  }

  const prompts = DISCUSSION_PROMPTS[activeRound.mode] || DISCUSSION_PROMPTS.undercover;
  el.discussionPromptText.textContent = `💡 ${prompts[promptCycleIndex % prompts.length]}`;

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
  voteMode = 'open';
  secretVoterIndex = 0;
  secretVotes = {};
  secretVotingDone = false;

  renderVotingUI();
  switchScreen('vote');
  if (activeRound.isMultiPhone) {
    roomMgr.broadcastVoting(getAlivePlayers(activeRound));
  }
}

function renderVotingUI() {
  const alive = getAlivePlayers(activeRound);

  Array.from(el.voteModeTabs.querySelectorAll('.tab-btn')).forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.voteMode === voteMode);
  });

  if (voteMode === 'open') {
    el.voteTitle.textContent = 'את מי מדיחים? 🗳️';
    el.voteSub.textContent = 'בחרו את השחקן שקיבל את רוב הקולות — והחליטו בביטחון!';
    el.secretVoterBanner.classList.add('hidden');
    el.voteTallyCard.classList.add('hidden');
    renderVoteGrid(alive, null);
    updateVoteConfirmButton();
    return;
  }

  // Secret pass-and-play voting mode
  if (!secretVotingDone) {
    const voter = alive[secretVoterIndex];
    el.voteTitle.textContent = 'הצבעה חשאית 🔒';
    el.voteSub.textContent = 'כל שחקן בוחר בחשאי את החשוד שלו ומעביר את הטלפון הלאה.';
    el.secretVoterBanner.classList.remove('hidden');
    el.voteTallyCard.classList.add('hidden');
    el.secretVoterStep.textContent = `מצביע ${secretVoterIndex + 1} מתוך ${alive.length}`;
    el.secretVoterName.textContent = voter.playerName;
    selectedVotePlayerId = null;
    renderVoteGrid(alive, voter.playerId);
    updateVoteConfirmButton();
  } else {
    // Tally revealed!
    el.voteTitle.textContent = 'הקולות נספרו! 📊';
    el.voteSub.textContent = 'בדקו מי קיבל את מרב הקולות (אפשר לשנות בחירה במקרה של תיקו).';
    el.secretVoterBanner.classList.add('hidden');
    el.voteTallyCard.classList.remove('hidden');

    const counts = {};
    alive.forEach((a) => {
      counts[a.playerId] = 0;
    });
    Object.values(secretVotes).forEach((targetId) => {
      if (counts[targetId] !== undefined) counts[targetId] += 1;
    });

    const sorted = [...alive].sort((a, b) => counts[b.playerId] - counts[a.playerId]);
    const maxVotes = Math.max(1, counts[sorted[0]?.playerId] || 1);
    const isTie = sorted.length >= 2 && counts[sorted[0].playerId] === counts[sorted[1].playerId];

    el.voteTallyList.innerHTML = sorted
      .map((a) => {
        const c = counts[a.playerId] || 0;
        const pct = Math.round((c / maxVotes) * 100);
        return `
          <li class="tally-row">
            <div class="tally-top">
              <span>${escapeHtml(a.playerName)}</span>
              <span>${c} ${c === 1 ? 'קול' : 'קולות'}</span>
            </div>
            <div class="tally-bar-bg">
              <div class="tally-bar-fill" style="width:${pct}%"></div>
            </div>
          </li>`;
      })
      .join('');

    selectedVotePlayerId = !isTie && sorted[0] ? sorted[0].playerId : null;
    if (isTie) {
      showToast('⚖️ יש תיקו בהצבעה! בחרו יחד את מי להדיח', 3200);
    }
    renderVoteGrid(alive, null);
    updateVoteConfirmButton();
  }
}

function renderVoteGrid(alive, disabledPlayerId) {
  el.voteGrid.innerHTML = alive
    .map((a) => {
      const initial = escapeHtml(a.playerName.trim().charAt(0) || '?');
      const isDisabled = disabledPlayerId && a.playerId === disabledPlayerId;
      const isSel = selectedVotePlayerId === a.playerId;
      return `
        <button
          type="button"
          class="vote-card ${isSel ? 'selected' : ''}"
          data-vote-id="${escapeHtml(a.playerId)}"
          ${isDisabled ? 'disabled style="opacity:0.35;cursor:not-allowed;"' : ''}
        >
          <div class="vote-avatar">${initial}</div>
          <div class="vote-name">${escapeHtml(a.playerName)}${isDisabled ? ' (אתה)' : ''}</div>
        </button>`;
    })
    .join('');
}

function updateVoteConfirmButton() {
  const alive = getAlivePlayers(activeRound);
  if (voteMode === 'secret' && !secretVotingDone) {
    if (!selectedVotePlayerId) {
      el.btnConfirmEliminate.disabled = true;
      el.btnConfirmEliminate.textContent = 'בחר חשוד להצבעה החשאית 🔒';
    } else {
      const isLast = secretVoterIndex === alive.length - 1;
      el.btnConfirmEliminate.disabled = false;
      el.btnConfirmEliminate.textContent = isLast
        ? 'אשר והצג את תוצאות ההצבעה 📊'
        : 'אשר הצבעה חשאית והעבר טלפון ←';
    }
    return;
  }

  if (!selectedVotePlayerId) {
    el.btnConfirmEliminate.disabled = true;
    el.btnConfirmEliminate.textContent = 'בחר שחקן להדחה';
  } else {
    const target = activeRound.assignments.find((a) => a.playerId === selectedVotePlayerId);
    el.btnConfirmEliminate.disabled = false;
    el.btnConfirmEliminate.textContent = `הדח את ${target ? target.playerName : ''} 🗳️`;
  }
}

function confirmElimination() {
  if (!activeRound || !selectedVotePlayerId) return;

  if (voteMode === 'secret' && !secretVotingDone) {
    const alive = getAlivePlayers(activeRound);
    const voter = alive[secretVoterIndex];
    secretVotes[voter.playerId] = selectedVotePlayerId;
    feedback.nextPlayer();

    if (secretVoterIndex < alive.length - 1) {
      secretVoterIndex += 1;
      renderVotingUI();
    } else {
      secretVotingDone = true;
      feedback.dramatic(true);
      renderVotingUI();
    }
    return;
  }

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
  el.summaryCategoryBadge.textContent =
    activeRound.mode === 'questions'
      ? '❓ שאלה סודית'
      : `${getCategoryEmoji(catId)} ${getCategoryName(catId)}`;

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
  } else if (activeRound.mode === 'questions') {
    el.summarySecretContent.innerHTML = `
      <div class="secret-box civilian-box">
        <div class="secret-box-label">שאלת האזרחים</div>
        <div class="secret-box-value" style="font-size:1rem;">${escapeHtml(activeRound.secret.civilianQuestion)}</div>
      </div>
      <div class="secret-box impostor-box">
        <div class="secret-box-label">שאלת המתחזה</div>
        <div class="secret-box-value" style="font-size:1rem;">${escapeHtml(activeRound.secret.impostorQuestion)}</div>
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
      } else if (activeRound.mode === 'questions') {
        const ansNote = a.answer ? ` • תשובה: "${a.answer}"` : '';
        roleDetail = `${a.isImpostor ? 'מתחזה' : 'אזרח'}${ansNote}`;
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
  if (activeRound.isMultiPhone) {
    roomMgr.broadcastSummary(activeRound);
  }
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

  const topImp = [...entries].sort((a, b) => (b.impostorWins || 0) - (a.impostorWins || 0))[0];
  const topCiv = [...entries].sort((a, b) => (b.civilianWins || 0) - (a.civilianWins || 0))[0];

  containerEl.innerHTML = entries
    .map((entry, i) => {
      let badge = '';
      if (i === 0 && entry.points > 0) badge = '<span class="leader-badge">👑 מוביל</span>';
      else if (topImp && topImp.name === entry.name && (entry.impostorWins || 0) >= 2) {
        badge = '<span class="leader-badge">🕵️ מלך ההתחזות</span>';
      } else if (topCiv && topCiv.name === entry.name && (entry.civilianWins || 0) >= 2) {
        badge = '<span class="leader-badge">🔍 בלש על</span>';
      }

      return `
      <li class="leader-item">
        <div class="leader-left">
          <div class="leader-rank">${i + 1}</div>
          <div>
            <div class="leader-name">${escapeHtml(entry.name)}${badge}</div>
            <div class="leader-meta">${entry.wins} ניצחונות מתוך ${entry.rounds} סיבובים</div>
          </div>
        </div>
        <div class="leader-points">${entry.points} נק׳</div>
      </li>`;
    })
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
  // Topbar & Lobby navigation
  el.btnBrandHome.addEventListener('click', () => {
    const inActiveDeduction =
      activeRound &&
      (screens.reveal.classList.contains('active') ||
        screens.discuss.classList.contains('active') ||
        screens.vote.classList.contains('active') ||
        screens.elim.classList.contains('active'));
    if (inActiveDeduction) {
      if (!confirm('לעצור את הסיבוב הנוכחי ולחזור ללובי?')) return;
    }
    if (roomMgr.isGuest()) {
      if (!confirm('לצאת מהחדר ולחזור ללובי?')) return;
      roomMgr.destroy();
    }
    stopTimer();
    wavelengthCtrl.stop();
    bombCtrl.stop();
    draft20Ctrl.stop();
    telepathyCtrl.stop();
    fiveSecCtrl.stop();
    blindRankCtrl.stop();
    priceGuessCtrl.stop();
    feedback.tap();
    switchScreen('lobby');
  });

  el.btnBackToLobby.addEventListener('click', () => {
    feedback.tap();
    switchScreen('lobby');
  });

  // Lobby game picker cards
  el.lobbyCards.forEach((btn) => {
    btn.addEventListener('click', () => {
      state.settings.mode = btn.dataset.pickGame;
      persist();
      feedback.tap();
      renderSetup();
      switchScreen('setup');
    });
  });

  el.btnOpenJoinRoom.addEventListener('click', () => {
    feedback.tap();
    openGuestJoinScreen('');
  });

  // Optional Single vs Multi-Phone tabs
  el.playStyleTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-play-style]');
    if (!btn) return;
    const next = btn.dataset.playStyle;
    if (next === playStyle) return;
    playStyle = next;
    feedback.tap();
    renderPlayers();
  });

  el.btnCreateRoom.addEventListener('click', async () => {
    const hostName = el.hostNameInput.value.trim() || state.players[0]?.name || 'מארח';
    el.btnCreateRoom.disabled = true;
    el.btnCreateRoom.textContent = 'מתחבר...';
    try {
      const { roomCode, joinUrl } = await roomMgr.createHostRoom(hostName);
      const svg = generateQrSvg(joinUrl);
      el.roomQrThumb.innerHTML = svg;
      el.qrZoomContainer.innerHTML = svg;
      el.qrZoomCodeText.textContent = roomCode;
      feedback.reveal();
      renderPlayers();
      showToast(`📡 חדר ${roomCode} נפתח! לחץ על ה-QR הקטן להגדלה`, 2800);
    } catch (err) {
      feedback.error();
      showToast(err.message || 'שגיאה בפתיחת חדר', 3600);
    } finally {
      el.btnCreateRoom.disabled = false;
      el.btnCreateRoom.textContent = '📡 פתח חדר';
    }
  });

  el.btnZoomQr.addEventListener('click', () => {
    if (!roomMgr.isHost()) return;
    openModal(el.modalQrZoom);
  });

  const shareRoomUrl = async () => {
    if (!roomMgr.isHost()) return;
    const url = roomMgr.getJoinUrl();
    const text = `🕵️ בואו לשחק איתי ב"המתחזה"! קוד חדר: ${roomMgr.roomCode}\n${url}`;
    feedback.tap();
    if (navigator.share) {
      try {
        await navigator.share({ title: 'הצטרפו לחדר המשחק', text, url });
        return;
      } catch {
        // fallback
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      showToast('קישור ההצטרפות לחדר הועתק 📋', 2400);
    } catch {
      showToast(`קוד החדר: ${roomMgr.roomCode}`);
    }
  };

  el.btnShareRoomLink.addEventListener('click', shareRoomUrl);
  el.btnQrCopyLink.addEventListener('click', shareRoomUrl);

  el.btnCloseRoom.addEventListener('click', () => {
    roomMgr.destroy();
    feedback.tap();
    renderPlayers();
    showToast('החדר נסגר');
  });

  // Guest Join & Live controls
  el.btnGuestBackLobby.addEventListener('click', () => {
    roomMgr.destroy();
    feedback.tap();
    switchScreen('lobby');
  });

  el.btnGuestLeave.addEventListener('click', () => {
    roomMgr.destroy();
    feedback.tap();
    switchScreen('lobby');
    showToast('יצאת מהחדר');
  });

  el.guestJoinForm.addEventListener('submit', async (e) => {
    e.preventDefault();
    const code = el.guestCodeInput.value.trim();
    const name = el.guestNameInput.value.trim();
    el.btnJoinRoomSubmit.disabled = true;
    el.btnJoinRoomSubmit.textContent = 'מתחבר לחדר...';
    try {
      const res = await roomMgr.joinRoom(code, name);
      el.guestJoinBox.classList.add('hidden');
      el.guestLiveBox.classList.remove('hidden');
      el.guestRoomCodeBadge.textContent = res.roomCode;
      el.guestMyNameLabel.textContent = name;
      renderGuestRoster(res.roster);
      showGuestPhase('wait');
      feedback.winCivilians();
      showToast(`🟢 התחברת לחדר ${res.roomCode}!`, 2200);
    } catch (err) {
      feedback.error();
      showToast(err.message || 'שגיאה בהצטרפות לחדר', 3500);
    } finally {
      el.btnJoinRoomSubmit.disabled = false;
      el.btnJoinRoomSubmit.textContent = 'הצטרף לחדר 🚀';
    }
  });

  const endGuestHold = () => {
    if (el.guestSecretCard.classList.contains('is-holding')) {
      el.guestSecretCard.classList.remove('is-holding');
      feedback.hide();
    }
  };
  el.guestSecretCard.addEventListener('pointerdown', (e) => {
    if (e.cancelable) e.preventDefault();
    el.guestSecretCard.classList.add('is-holding');
    feedback.reveal();
    roomMgr.sendToHost({ type: 'CARD_VIEWED' });
  });
  el.guestSecretCard.addEventListener('pointerup', endGuestHold);
  el.guestSecretCard.addEventListener('pointercancel', endGuestHold);
  el.guestSecretCard.addEventListener('pointerleave', endGuestHold);
  el.guestSecretCard.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('blur', endGuestHold);

  el.btnGuestSendAnswer.addEventListener('click', () => {
    const answer = el.guestAnswerInput.value.trim();
    if (!answer) return;
    roomMgr.sendToHost({ type: 'SUBMIT_ANSWER', answer });
    feedback.nextPlayer();
    showToast('התשובה שלך נשלחה ללוח הדיון ✓', 2000);
  });

  el.guestVoteGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-gvote-id]');
    if (!btn || guestHasVoted) return;
    guestHasVoted = true;
    roomMgr.sendToHost({ type: 'SUBMIT_VOTE', targetId: btn.dataset.gvoteId });
    el.guestVoteDoneMsg.classList.remove('hidden');
    Array.from(el.guestVoteGrid.querySelectorAll('button')).forEach((b) => {
      b.disabled = true;
      if (b === btn) b.classList.add('is-highlighted');
    });
    feedback.nextPlayer();
    showToast('הצבעתך נשלחה למארח 🗳️', 2000);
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

  // (Game selection moved to App-Store Lobby cards)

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

  // Remove or rename player
  el.playersList.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-remove-player]');
    if (delBtn) {
      const id = delBtn.dataset.removePlayer;
      state.players = state.players.filter((p) => p.id !== id);
      persist();
      feedback.tap();
      renderPlayers();
      return;
    }
    const renameEl = e.target.closest('[data-rename-player]');
    if (renameEl) {
      const id = renameEl.dataset.renamePlayer;
      const target = state.players.find((p) => p.id === id);
      if (!target) return;
      const updated = prompt('שינוי שם שחקן:', target.name);
      if (!updated || !updated.trim()) return;
      const clean = updated.trim().slice(0, 22);
      if (state.players.some((p) => p.id !== id && p.name.toLowerCase() === clean.toLowerCase())) {
        feedback.error();
        showToast('כבר יש שחקן בשם הזה!');
        return;
      }
      target.name = clean;
      persist();
      feedback.tap();
      renderPlayers();
    }
  });

  // Save, load, delete player groups
  el.btnSaveGroup.addEventListener('click', () => {
    if (state.players.length < 3) {
      feedback.error();
      showToast('צריך לפחות 3 שחקנים כדי לשמור קבוצה');
      return;
    }
    const groupName = prompt('שם לקבוצת השחקנים (למשל: החבר׳ה מהצבא / משפחה):');
    if (!groupName || !groupName.trim()) return;
    state.playerGroups = state.playerGroups || [];
    state.playerGroups.unshift({
      id: generateId('grp'),
      name: groupName.trim().slice(0, 24),
      players: state.players.map((p) => p.name),
    });
    state.playerGroups = state.playerGroups.slice(0, 8);
    persist();
    feedback.tap();
    renderSavedGroups();
    showToast(`הקבוצה "${groupName.trim()}" נשמרה 💾`);
  });

  el.savedGroupsRow.addEventListener('click', (e) => {
    const delBtn = e.target.closest('[data-del-group]');
    if (delBtn) {
      e.stopPropagation();
      const id = delBtn.dataset.delGroup;
      state.playerGroups = (state.playerGroups || []).filter((g) => g.id !== id);
      persist();
      feedback.tap();
      renderSavedGroups();
      return;
    }
    const loadPill = e.target.closest('[data-load-group]');
    if (loadPill) {
      const g = (state.playerGroups || []).find((item) => item.id === loadPill.dataset.loadGroup);
      if (!g) return;
      state.players = g.players.map((name) => ({ id: generateId('p'), name }));
      persist();
      feedback.tap();
      renderPlayers();
      showToast(`נטענה הקבוצה "${g.name}" (${g.players.length} שחקנים) 👥`);
    }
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

  // Categories selection (Undercover/Spyfall multi-select + Questions single-select)
  el.categoriesGrid.addEventListener('click', (e) => {
    const qChip = e.target.closest('[data-qcat]');
    if (qChip) {
      state.settings.questionCategory = qChip.dataset.qcat;
      persist();
      feedback.tap();
      renderCategories();
      return;
    }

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

  // Bomb options
  el.bombSpeedOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('.pill-btn');
    if (!btn) return;
    state.settings.bombSpeed = btn.dataset.speed;
    persist();
    feedback.tap();
    renderBombOptions();
  });

  el.bombFilterOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('.pill-btn');
    if (!btn) return;
    state.settings.bombFilter = btn.dataset.bfilter;
    persist();
    feedback.tap();
    renderBombOptions();
  });

  // Wavelength category options
  el.wlCategoryOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-wlcat]');
    if (!btn) return;
    state.settings.wavelengthCategory = btn.dataset.wlcat;
    persist();
    feedback.tap();
    renderWavelengthCategoryOptions();
  });

  // Draft $20 theme search, theme & cap options
  el.draft20ThemeSearch?.addEventListener('input', () => {
    renderDraft20Options();
  });

  el.draft20ThemeGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dtheme]');
    if (!btn) return;
    state.settings.draft20Theme = btn.dataset.dtheme;
    persist();
    feedback.tap();
    renderDraft20Options();
  });

  el.draft20CapGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-dcap]');
    if (!btn) return;
    state.settings.draft20MaxItems = Number(btn.dataset.dcap);
    persist();
    feedback.tap();
    renderDraft20Options();
  });

  // Telepathy category options
  el.telCategoryOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-telcat]');
    if (!btn) return;
    state.settings.telepathyCategory = btn.dataset.telcat;
    persist();
    feedback.tap();
    renderTelepathyOptions();
  });

  // 5 Seconds category & duration options
  el.f5CategoryOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-f5cat]');
    if (!btn) return;
    state.settings.fiveSecCategory = btn.dataset.f5cat;
    persist();
    feedback.tap();
    renderFiveSecOptions();
  });

  el.f5DurationGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-f5dur]');
    if (!btn) return;
    state.settings.fiveSecDuration = Number(btn.dataset.f5dur);
    persist();
    feedback.tap();
    renderFiveSecOptions();
  });

  // Blind Ranking category & size options
  el.brCategoryGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-brcat]');
    if (!btn) return;
    state.settings.blindRankCategory = btn.dataset.brcat;
    persist();
    feedback.tap();
    renderBlindRankOptions();
  });

  el.brSizeGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-brsize]');
    if (!btn) return;
    state.settings.blindRankSize = Number(btn.dataset.brsize);
    persist();
    feedback.tap();
    renderBlindRankOptions();
  });

  // Price Guess category & rounds options
  el.pgCategoryOptions.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pgcat]');
    if (!btn) return;
    state.settings.priceGuessCategory = btn.dataset.pgcat;
    persist();
    feedback.tap();
    renderPriceGuessOptions();
  });

  el.pgRoundsGroup.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-pgrounds]');
    if (!btn) return;
    state.settings.priceGuessRounds = Number(btn.dataset.pgrounds);
    persist();
    feedback.tap();
    renderPriceGuessOptions();
  });

  // Start Game (dispatches all 9 game modes)
  el.btnStartGame.addEventListener('click', () => {
    const mode = state.settings.mode;
    if (mode === 'wavelength') {
      if (state.players.length < 2) {
        feedback.error();
        showToast('צריך לפחות 2 שחקנים למשחק על הסקאלה!');
        return;
      }
      feedback.nextPlayer();
      wavelengthCtrl.start();
      return;
    }
    if (mode === 'bomb') {
      if (state.players.length < 2) {
        feedback.error();
        showToast('צריך לפחות 2 שחקנים למשחק הפצצה!');
        return;
      }
      feedback.nextPlayer();
      bombCtrl.start();
      return;
    }
    if (mode === 'draft20') {
      if (state.players.length < 2) {
        feedback.error();
        showToast('צריך לפחות 2 שחקנים למשחק ה-20 דולר!');
        return;
      }
      feedback.nextPlayer();
      draft20Ctrl.start();
      return;
    }
    if (mode === 'telepathy') {
      if (state.players.length < 2) {
        feedback.error();
        showToast('צריך לפחות 2 שחקנים למשחק טלפתיה!');
        return;
      }
      feedback.nextPlayer();
      telepathyCtrl.start();
      return;
    }
    if (mode === 'fivesec') {
      if (state.players.length < 2) {
        feedback.error();
        showToast('צריך לפחות 2 שחקנים למשחק 5 שניות!');
        return;
      }
      feedback.nextPlayer();
      fiveSecCtrl.start();
      return;
    }
    if (mode === 'blindrank') {
      if (state.players.length < 1) {
        feedback.error();
        showToast('הוסיפו לפחות שחקן 1 לדירוג עיוור!');
        return;
      }
      feedback.nextPlayer();
      blindRankCtrl.start();
      return;
    }
    if (mode === 'priceguess') {
      if (state.players.length < 2) {
        feedback.error();
        showToast('צריך לפחות 2 שחקנים למשחק כמה זה עולה!');
        return;
      }
      feedback.nextPlayer();
      priceGuessCtrl.start();
      return;
    }
    startNewRound();
  });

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

  el.btnNextPrompt.addEventListener('click', () => {
    if (!activeRound) return;
    const prompts = DISCUSSION_PROMPTS[activeRound.mode] || DISCUSSION_PROMPTS.undercover;
    promptCycleIndex = (promptCycleIndex + 1) % prompts.length;
    el.discussionPromptText.textContent = `💡 ${prompts[promptCycleIndex]}`;
    feedback.tap();
  });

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
  el.voteModeTabs.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-vote-mode]');
    if (!btn || !activeRound) return;
    const nextMode = btn.dataset.voteMode;
    if (nextMode === voteMode) return;
    voteMode = nextMode;
    selectedVotePlayerId = null;
    secretVoterIndex = 0;
    secretVotes = {};
    secretVotingDone = false;
    feedback.tap();
    renderVotingUI();
  });

  el.voteGrid.addEventListener('click', (e) => {
    const card = e.target.closest('[data-vote-id]');
    if (!card || card.disabled) return;
    selectedVotePlayerId = card.dataset.voteId;
    feedback.tap();

    Array.from(el.voteGrid.querySelectorAll('.vote-card')).forEach((c) => {
      c.classList.toggle('selected', c.dataset.voteId === selectedVotePlayerId);
    });

    updateVoteConfirmButton();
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
    let reloaded = false;
    navigator.serviceWorker.addEventListener('controllerchange', () => {
      if (reloaded) return;
      reloaded = true;
      window.location.reload();
    });
    navigator.serviceWorker.register('./sw.js').then((reg) => {
      reg.update().catch(() => {});
    }).catch(() => {});
  }
}

const exitPartyModeToSetup = () => {
  switchScreen('lobby');
};

// ============================================================
// MULTI-PHONE ROOM MANAGER + GUEST SCREEN HANDLERS
// ============================================================
function openGuestJoinScreen(prefillCode = '') {
  el.guestJoinBox.classList.remove('hidden');
  el.guestLiveBox.classList.add('hidden');
  if (prefillCode) el.guestCodeInput.value = prefillCode;
  if (!el.guestNameInput.value && state.players[0]) {
    el.guestNameInput.value = state.players[0].name;
  }
  switchScreen('guest');
}

function renderGuestRoster(roster) {
  el.guestRosterList.innerHTML = (roster || [])
    .map((p) => `<li class="player-chip"><span>🟢 ${escapeHtml(p.name)}</span></li>`)
    .join('');
}

function showGuestPhase(phase) {
  el.guestWaitCard.classList.toggle('hidden', phase !== 'wait');
  el.guestCardPhase.classList.toggle('hidden', phase !== 'card');
  el.guestDiscussPhase.classList.toggle('hidden', phase !== 'discuss');
  el.guestVotePhase.classList.toggle('hidden', phase !== 'vote');
  el.guestSummaryPhase.classList.toggle('hidden', phase !== 'summary');
}

const roomMgr = new MultiPhoneRoomManager({
  onRosterChange() {
    renderPlayers();
  },
  onGuestUpdate() {
    updateHostRevealRoomStatus();
  },
  onGuestAnswer(guestId, answer) {
    if (!activeRound) return;
    const a = activeRound.assignments.find((x) => x.playerId === guestId);
    if (a) {
      a.answer = answer;
      if (screens.discuss.classList.contains('active')) {
        renderDiscussionUI();
        roomMgr.broadcastDiscussion(activeRound);
      }
      showToast(`💬 ${a.playerName} שלח/ה תשובה!`, 1600);
    }
  },
  onGuestVote(guestId, targetId) {
    if (!activeRound) return;
    const voter = activeRound.assignments.find((x) => x.playerId === guestId);
    const target = activeRound.assignments.find((x) => x.playerId === targetId);
    if (voter && target) {
      showToast(`🗳️ ${voter.playerName} הצביע/ה (בעל פה/חדר)`, 1600);
    }
  },
  onHostMessage(msg) {
    if (msg.type === 'ROSTER') {
      renderGuestRoster(msg.roster);
    } else if (msg.type === 'PRIVATE_CARD' && msg.card) {
      populateSecretCard(
        {
          card: el.guestSecretCard,
          rolePill: el.guestRolePill,
          mainValue: el.guestMainValue,
          subBlock: el.guestSubBlock,
          subLabel: el.guestSubLabel,
          subValue: el.guestSubValue,
          helperNote: el.guestHelperNote,
        },
        msg.card
      );
      el.guestAnswerInput.value = '';
      el.guestAnswerBox.classList.toggle('hidden', msg.card.mode !== 'questions');
      showGuestPhase('card');
      feedback.nextPlayer();
      showToast('🃏 קיבלת את הקלף הסודי שלך! החזק לחוץ לצפייה', 2400);
    } else if (msg.type === 'DISCUSSION') {
      el.guestStarterBadge.textContent = msg.starterName ? `מתחיל: ${msg.starterName} 🎤` : 'דיון';
      if (msg.mode === 'questions' && msg.realQuestion) {
        const answersHtml = (msg.answers || [])
          .map(
            (a) =>
              `<div class="q-answer-item"><div class="q-answer-player">${escapeHtml(a.name)}</div><div class="q-answer-val">${escapeHtml(a.answer || 'בעל פה 💬')}</div></div>`
          )
          .join('');
        el.guestDiscussBody.innerHTML = `<div style="font-weight:900;color:#fff;margin-bottom:10px;">❓ ״${escapeHtml(msg.realQuestion)}״</div><div class="question-answers-grid">${answersHtml}</div>`;
      } else if (msg.mode === 'spyfall' && msg.poolLocations?.length) {
        const locs = [...msg.poolLocations]
          .sort((a, b) => a.localeCompare(b, 'he'))
          .map((l) => `<span class="loc-pill">📍 ${escapeHtml(l)}</span>`)
          .join('');
        el.guestDiscussBody.innerHTML = `<p style="margin-top:0;">מיקומים אפשריים:</p><div class="locations-pill-grid">${locs}</div>`;
      } else {
        el.guestDiscussBody.textContent = 'הדיון התחיל! תנו רמזים חכמים ותפסו את המתחזה.';
      }
      showGuestPhase('discuss');
      feedback.tap();
    } else if (msg.type === 'VOTING') {
      guestHasVoted = false;
      el.guestVoteDoneMsg.classList.add('hidden');
      el.guestVoteGrid.innerHTML = (msg.alive || [])
        .filter((p) => p.id !== roomMgr.myPlayerId)
        .map(
          (p) =>
            `<button type="button" class="peek-player-btn" data-gvote-id="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button>`
        )
        .join('');
      showGuestPhase('vote');
      feedback.dramatic(true);
    } else if (msg.type === 'SUMMARY') {
      el.guestSummaryTitle.textContent =
        msg.winner === 'civilians' ? '🎉 האזרחים ניצחו!' : '🕵️🔥 המתחזים ניצחו!';
      const secretText =
        msg.mode === 'spyfall'
          ? `המיקום היה: ${msg.secret?.locationName || ''}`
          : msg.mode === 'questions'
          ? `שאלת האזרחים: "${msg.secret?.civilianQuestion || ''}" | שאלת המתחזה: "${msg.secret?.impostorQuestion || ''}"`
          : `מילת האזרחים: "${msg.secret?.civilianWord || ''}"${msg.secret?.impostorWord ? ` | מילת המתחזה: "${msg.secret.impostorWord}"` : ' (מתחזה עיוור)'}`;
      el.guestSummaryBody.textContent = `המתחזים היו: ${(msg.impostors || []).join(', ')} • ${secretText}`;
      showGuestPhase('summary');
      feedback.winCivilians();
    } else if (msg.type === 'RETURN_LOBBY') {
      renderGuestRoster(msg.roster);
      showGuestPhase('wait');
    }
  },
  onDisconnected() {
    showToast('החיבור למארח נותק', 3000);
    roomMgr.destroy();
    switchScreen('lobby');
  },
  onError(message) {
    showToast(message, 3200);
  },
});

// ============================================================
// LIVE OFFLINE-READY INDICATOR (CHECKING SW + MEDIA CACHE)
// ============================================================
async function updateOfflineStatusPill() {
  if (!el.offlineStatusPill) return;
  if (!('caches' in window)) {
    el.offlineStatusPill.textContent = '🌐 מצב דפדפן';
    return;
  }
  try {
    const keys = await caches.keys();
    const mediaName = keys.find((k) => k.startsWith('hamithaze-media'));
    if (!mediaName) {
      el.offlineStatusPill.textContent = '📥 מכין עבודה אופליין...';
      setTimeout(updateOfflineStatusPill, 3500);
      return;
    }
    const cache = await caches.open(mediaName);
    const cachedImgs = await cache.keys();
    const count = cachedImgs.length;
    if (count >= 620) {
      el.offlineStatusPill.classList.add('is-ready');
      el.offlineStatusPill.textContent = '✈️ מוכן 100% אופליין';
    } else {
      el.offlineStatusPill.textContent = `📥 שומר לאופליין (${count}/674)...`;
      setTimeout(updateOfflineStatusPill, 3000);
    }
  } catch {
    el.offlineStatusPill.textContent = '✈️ זמין אופליין';
  }
}

const wavelengthCtrl = createWavelengthController({
  state,
  persist,
  switchScreen,
  showToast,
  launchConfetti,
  onExit: exitPartyModeToSetup,
});

const bombCtrl = createBombController({
  state,
  persist,
  switchScreen,
  showToast,
  escapeHtml,
  onExit: exitPartyModeToSetup,
});

const draft20Ctrl = createDraft20Controller({
  state,
  persist,
  switchScreen,
  showToast,
  escapeHtml,
  launchConfetti,
  onExit: exitPartyModeToSetup,
});

const telepathyCtrl = createTelepathyController({
  state,
  persist,
  switchScreen,
  showToast,
  launchConfetti,
  onExit: exitPartyModeToSetup,
});

const fiveSecCtrl = createFiveSecController({
  state,
  persist,
  switchScreen,
  showToast,
  launchConfetti,
  onExit: exitPartyModeToSetup,
});

const blindRankCtrl = createBlindRankController({
  state,
  switchScreen,
  showToast,
  escapeHtml,
  launchConfetti,
  onExit: exitPartyModeToSetup,
});

const priceGuessCtrl = createPriceGuessController({
  state,
  persist,
  switchScreen,
  showToast,
  escapeHtml,
  launchConfetti,
  onExit: exitPartyModeToSetup,
});

bindEvents();
renderSetup();
registerServiceWorker();
updateOfflineStatusPill();

// אם הגיעו דרך סריקת QR (?room=1234) — פותח ישירות את מסך ההצטרפות לחדר!
const urlRoomCode = new URLSearchParams(window.location.search).get('room');
if (urlRoomCode) {
  openGuestJoinScreen(urlRoomCode.replace(/\D/g, '').slice(0, 4));
} else {
  switchScreen('lobby');
}
