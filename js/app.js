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
import {
  loadAppState,
  saveAppState,
  generateId,
  clampBombSeconds,
  BOMB_MIN_SECONDS,
  BOMB_MAX_SECONDS,
} from './storage.js';
import { redrawStarter, renameInFairness } from './fairness.js';
import { loadSession, saveSession, clearSession } from './session.js';
import { createNavigation } from './navigation.js';
import { createOfflineManager } from './offline.js';
import { IMAGE_CREDITS } from './data/image-credits.js';
import { feedback } from './feedback.js';
import { LocalPassAndPlayTransport } from './transport.js';
import {
  shuffle,
  getMaxImpostors,
  getAvailablePool,
  createRound,
  tallyVotes,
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

// הסיבוב השמור: { kind, screen, finished, left, data }. נשאר גם אחרי רענון, חזור או סגירה.
let session = loadSession();
let currentScreen = 'lobby';
let lastElimination = null; // תוצאת ההדחה האחרונה, לשחזור המסך
let voteId = ''; // מזהה ההצבעה הנוכחית, כדי שקול באיחור לא ייספר בהצבעה הבאה
let guestPhaseKey = '';
let offlineMgr = null;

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
  offlineBar: $('offlineBar'),
  offlineFill: $('offlineFill'),
  offlineHint: $('offlineHint'),
  resumeCard: $('resumeCard'),
  resumeTitle: $('resumeTitle'),
  resumeSub: $('resumeSub'),
  btnResume: $('btnResume'),
  btnResumeDiscard: $('btnResumeDiscard'),
  creditsList: $('creditsList'),
  creditsBox: $('creditsBox'),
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
  btnBombCustom: $('btnBombCustom'),
  bombCustomRow: $('bombCustomRow'),
  bombCustomInput: $('bombCustomInput'),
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
  guestWaitTitle: $('guestWaitTitle'),
  guestConnLabel: $('guestConnLabel'),
  guestElimPhase: $('guestElimPhase'),
  guestElimTitle: $('guestElimTitle'),
  guestElimBody: $('guestElimBody'),
  guestTallyBox: $('guestTallyBox'),
  guestTallyList: $('guestTallyList'),
  guestVoteTitle: $('guestVoteTitle'),
  guestVoteProgress: $('guestVoteProgress'),
  roomVoteStatus: $('roomVoteStatus'),
  roomConnStatus: $('roomConnStatus'),
  tallyTitle: $('tallyTitle'),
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
  currentScreen = name;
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
    name === 'priceguess' ||
    name === 'guest'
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

  if (name === 'lobby') {
    renderResumeCard();
    forgetInviteCode();
  }
  if (GAME_SCREENS.has(name)) saveActiveGame();
  else rememberScreen(name);
  nav.sync();
}

// ============================================================
// המשחק הפעיל: שמירה, המשך וכפתור חזור
// ============================================================
const PARTY_KINDS = ['wavelength', 'bomb', 'draft20', 'telepathy', 'fivesec', 'blindrank', 'priceguess'];
const ROUND_SCREENS = ['reveal', 'discuss', 'vote', 'elim', 'summary'];
const GAME_SCREENS = new Set([...PARTY_KINDS, ...ROUND_SCREENS]);
const RESUME_MAX_AGE_MS = 12 * 60 * 60 * 1000;

function kindOfScreen(screen) {
  if (ROUND_SCREENS.includes(screen)) return 'round';
  return PARTY_KINDS.includes(screen) ? screen : null;
}

function snapshotRound() {
  return {
    round: activeRound,
    promptCycleIndex,
    hasViewedCurrentCard,
    answerDraft: el.questionAnswerInput.value,
    voteMode,
    secretVoterIndex,
    secretVotes,
    secretVotingDone,
    selectedVotePlayerId,
    voteId,
    lastElimination,
    isEarlySpyGuessMode,
    guessDraft: el.lastGuessInput.value,
    scoresAppliedForRoundId,
  };
}

/** נקרא אחרי כל פעולה, בכל שנייה של טיימר וכשהדף מוסתר. */
function saveActiveGame() {
  const kind = kindOfScreen(currentScreen);
  if (!kind) return;
  if (kind === 'round') {
    if (!activeRound) return;
    session = {
      kind,
      mode: activeRound.mode,
      screen: currentScreen,
      finished: Boolean(activeRound.summaryShown),
      data: snapshotRound(),
    };
  } else {
    session = {
      kind,
      mode: kind,
      screen: kind,
      finished: Boolean(partyCtrls[kind].isFinished?.()),
      data: partyCtrls[kind].snapshot(),
    };
  }
  saveSession({ ...session, view: currentScreen });
}

/** שינוי שהגיע מאורח בזמן שהמארח במסך אחר — עדיין צריך להישמר. */
function saveRoundState() {
  if (kindOfScreen(currentScreen) === 'round') {
    saveActiveGame();
  } else if (activeRound && session?.kind === 'round') {
    session.data = snapshotRound();
    session.finished = Boolean(activeRound.summaryShown);
    saveSession({ ...session, view: currentScreen });
  }
}

/** מחוץ למשחק: זוכרים באיזה מסך היינו, בלי לגעת בסיבוב השמור. */
function rememberScreen(name) {
  if (session) saveSession({ ...session, view: name });
}

function dropActiveGame() {
  stopTimer();
  activeRound = null;
  session = null;
  clearSession();
  syncRoom();
}

function hasOpenGame() {
  return Boolean(session && !session.finished);
}

/** עוזבים את המסך בלי לאבד כלום: שומרים, עוצרים טיימרים וחוזרים ללובי. */
function leaveToLobby({ byExitButton = false } = {}) {
  const kind = kindOfScreen(currentScreen);
  if (kind) {
    if (kind === 'round') stopTimer();
    else partyCtrls[kind].stop();
    saveActiveGame();
    if (session && byExitButton) {
      session.left = true;
      saveSession({ ...session, view: 'lobby' });
    }
    if (hasOpenGame() && !byExitButton) showToast('הסיבוב נשמר — אפשר להמשיך אותו מכאן ▶', 2200);
  }
  switchScreen('lobby');
}

/** טוען את הסיבוב לזיכרון בלי להציג אותו (כדי שאורחים בחדר יקבלו מצב גם כשהמארח בלובי). */
function loadRound(d) {
  activeRound = d.round;
  activeRound.timerRunning = false;
  ({
    promptCycleIndex,
    voteMode,
    secretVoterIndex,
    secretVotes,
    secretVotingDone,
    selectedVotePlayerId,
    voteId,
    lastElimination,
    isEarlySpyGuessMode,
    scoresAppliedForRoundId,
  } = d);
  if (activeRound.isMultiPhone) playStyle = 'room';
}

function restoreRound(d, screen) {
  loadRound(d);

  if (screen === 'reveal') {
    renderRevealStep();
    if (d.hasViewedCurrentCard) markCardViewed();
    el.questionAnswerInput.value = d.answerDraft || '';
  } else if (screen === 'discuss') {
    renderDiscussionUI();
  } else if (screen === 'vote') {
    renderVotingUI(selectedVotePlayerId);
  } else if (screen === 'elim') {
    if (isEarlySpyGuessMode) renderEarlySpyGuess();
    else {
      renderEliminationReveal({
        ...lastElimination,
        eliminated: activeRound.assignments.find((a) => a.playerId === lastElimination.playerId),
      });
    }
    el.lastGuessInput.value = d.guessDraft || '';
  } else {
    renderSummary();
  }
  switchScreen(screen);
  syncRoom();
}

/** ממשיכים את הסיבוב השמור. מחזיר false אם אי אפשר (למשל תוכן שהוסר בעדכון). */
function resumeGame() {
  if (!session) return false;
  const { kind, data, screen } = session;
  try {
    if (kind === 'round') restoreRound(data, screen);
    else partyCtrls[kind].restore(data);
    return true;
  } catch {
    dropActiveGame();
    switchScreen('lobby');
    showToast('לא ניתן להמשיך את הסיבוב הקודם אחרי העדכון. השחקנים והניקוד נשמרו.', 3600);
    return false;
  }
}

function renderResumeCard() {
  const inRoom = roomMgr.isGuest();
  const show = inRoom || hasOpenGame();
  el.resumeCard.classList.toggle('hidden', !show);
  if (!show) return;
  el.btnResumeDiscard.classList.toggle('hidden', inRoom);
  el.resumeTitle.textContent = inRoom ? `📡 חדר ${roomMgr.roomCode}` : GAME_LABELS[session.mode];
  el.resumeSub.textContent = inRoom ? 'המקום שלך בחדר שמור' : 'יש סיבוב פתוח — ממשיכים מאותה נקודה';
  el.btnResume.textContent = inRoom ? '▶ חזרה לחדר' : '▶ המשך סיבוב';
}

function getOpenModal() {
  return document.querySelector('.modal-backdrop:not(.hidden)');
}

const nav = createNavigation({
  getLevel: () => (currentScreen === 'lobby' ? 0 : 1) + (getOpenModal() ? 1 : 0),
  onBack() {
    const modal = getOpenModal();
    if (modal) closeModal(modal);
    else leaveToLobby();
  },
});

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

/** חדר בכמה טלפונים קיים רק במשחקי הקלפים; בשאר המצבים משחקים בטלפון אחד. */
function isRoomPlay() {
  return playStyle === 'room' && !PARTY_KINDS.includes(state.settings.mode);
}

function getEffectivePlayers() {
  if (isRoomPlay() && roomMgr.isHost()) return roomMgr.getConnectedPlayers();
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
    (isRoomPlay() && !roomMgr.isHost()) ||
    effectivePlayers.length < minPlayers;
}

function renderPlayStyleUI() {
  Array.from(el.playStyleTabs.querySelectorAll('.tab-btn')).forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.playStyle === playStyle);
  });

  const isRoomTab = isRoomPlay();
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
      const connected = roster.filter((p) => p.connected).length;
      renderRoomQr();
      el.roomCodeDisplay.textContent = roomMgr.roomCode;
      el.roomConnectedCount.textContent = `מחוברים בחדר: ${connected} (צריך לפחות 3)`;
      el.roomRosterList.innerHTML = roster
        .map(
          (p) =>
            `<li class="player-chip"><span>${p.connected ? '🟢' : '🔴'} ${escapeHtml(p.name)}${
              p.isHost ? ' (מארח)' : p.connected ? '' : ' (מנותק)'
            }</span>${
              p.isHost
                ? ''
                : `<button type="button" class="player-chip-remove" data-remove-guest="${escapeHtml(p.id)}" aria-label="הסרת ${escapeHtml(p.name)} מהחדר">✕</button>`
            }</li>`
        )
        .join('');
    }
  }
}

// רשימות ארוכות מוצגות מקוצרות: כמה ראשונות + מה שנבחר, וכפתור להצגת הכול
const CHIP_LIMIT = 8;
const expandedGrids = new Set();

function limitedChips(key, items, isSelected, toHtml) {
  const expanded = expandedGrids.has(key);
  if (items.length <= CHIP_LIMIT + 2) return items.map(toHtml).join('');
  const shown = expanded ? items : items.filter((it, i) => i < CHIP_LIMIT || isSelected(it));
  return (
    shown.map(toHtml).join('') +
    `<button type="button" class="cat-chip cat-more" data-expand="${key}" aria-expanded="${expanded}">${
      expanded ? '▲ הצגת פחות' : `▼ עוד ${items.length - shown.length}`
    }</button>`
  );
}

// "מספר אחר" פתוח גם כשהמספר שנשמר הוא אחד מהכפתורים
let bombCustomOpen = false;

function renderBombOptions() {
  const seconds = state.settings.bombSeconds;
  const filter = state.settings.bombFilter || 'all';
  Array.from(el.bombSpeedOptions.querySelectorAll('.pill-btn')).forEach((btn) => {
    btn.classList.toggle('active', !bombCustomOpen && Number(btn.dataset.seconds) === seconds);
  });
  const isPreset = Boolean(el.bombSpeedOptions.querySelector(`[data-seconds="${seconds}"]`));
  const showCustom = bombCustomOpen || !isPreset;
  el.btnBombCustom.classList.toggle('active', showCustom);
  el.btnBombCustom.setAttribute('aria-expanded', String(showCustom));
  el.bombCustomRow.classList.toggle('hidden', !showCustom);
  if (document.activeElement !== el.bombCustomInput) el.bombCustomInput.value = seconds;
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

  const allThemes = [{ id: 'random', name: `נושא אקראי (מתוך ${DRAFT20_THEMES.length})`, emoji: '🎲' }, ...DRAFT20_THEMES];
  const filtered = query
    ? allThemes.filter(
        (t) =>
          t.id === 'random' ||
          t.id === chosen ||
          t.name.toLowerCase().includes(query) ||
          (t.desc || '').toLowerCase().includes(query)
      )
    : allThemes;

  const themeHtml = (t) =>
    `<button type="button" class="cat-chip ${chosen === t.id ? 'selected' : ''}" data-dtheme="${t.id}"><span>${t.emoji}</span><span>${escapeHtml(t.name)}</span></button>`;
  el.draft20ThemeGrid.innerHTML = query
    ? filtered.map(themeHtml).join('')
    : limitedChips('themes', filtered, (t) => t.id === chosen, themeHtml);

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
  el.brCategoryGrid.innerHTML = limitedChips(
    'blindrank',
    allCats,
    (c) => c.id === chosen,
    (c) =>
      `<button type="button" class="cat-chip ${chosen === c.id ? 'selected' : ''}" data-brcat="${c.id}"><span>${c.emoji}</span><span>${escapeHtml(c.name)}</span></button>`
  );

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
      <span>❓ זמינות: <b>${pool.length}</b> שאלות</span>
      <span>שוחקו: ${playedInPool} / ${pool.length}</span>
    `;
    return;
  }

  const pool = getAvailablePool(mode, state.settings.categories, state.customPack);
  const playedInPool = pool.filter((item) => usedSet.has(item.id)).length;
  el.categoriesGrid.classList.remove('hidden');
  el.btnOpenCustomFromCats.classList.remove('hidden');

  const selected = new Set(state.settings.categories);

  const chipHtml = (cat) => {
    const count = getCategoryCount(cat.id);
    const isSel = selected.has(cat.id);
    return `
      <button type="button" class="cat-chip ${isSel ? 'selected' : ''}" data-cat="${cat.id}" aria-pressed="${isSel}">
        <span>${cat.emoji}</span>
        <span>${escapeHtml(cat.name)}</span>
        <span class="cat-count">${count}</span>
      </button>`;
  };
  // "מעורבב" והחבילה האישית תמיד גלויים; השאר לפי הסדר
  const ordered = [
    ...CATEGORIES.filter((c) => c.id === 'all'),
    ...CATEGORIES.filter((c) => c.id === 'custom'),
    ...CATEGORIES.filter((c) => c.id !== 'all' && c.id !== 'custom'),
  ];
  el.categoriesGrid.innerHTML = limitedChips('categories', ordered, (c) => selected.has(c.id), chipHtml);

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
  if (activeRound?.isMultiPhone && roomMgr.isHost()) playStyle = 'room';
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
    showToast('החבילה שנבחרה ריקה — הוסיפו מילים או בחרו קטגוריה נוספת');
    return;
  }

  try {
    const { round, nextUsedIds, poolWrapped } = createRound({
      players: effectivePlayers,
      settings: state.settings,
      customPack: state.customPack,
      usedIds: state.usedIds,
      fairness: state.fairness,
    });

    activeRound = round;
    activeRound.isMultiPhone = isRoomPlay() && roomMgr.isHost();
    lastElimination = null;
    promptCycleIndex = Math.floor(Math.random() * 50);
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
      roomMgr.resetViewed();
      const away = roomMgr.getAllRoomPlayers().filter((p) => !p.connected).map((p) => p.name);
      showToast(
        away.length
          ? `📡 הקלפים נשלחו. לא מחוברים ולכן לא בסיבוב: ${away.join(', ')}`
          : '📡 הקלפים הסודיים נשלחו לכל הטלפונים בחדר!',
        away.length ? 4200 : 2400
      );
    }

    renderRevealStep();
    switchScreen('reveal');
    syncRoom();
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
      cardDom.rolePill.textContent = '🕵️ קיבלת את תפקיד המתחזה!';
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
        'בלי מילה: להקשיב לרמזים של כולם, להשתלב ולאלתר בלי לעורר חשד!';
    } else {
      // במצב מילים דומות רגיל, האזרח והמתחזה רואים עיצוב זהה לגמרי!
      cardDom.card.classList.add('theme-word');
      cardDom.subBlock.classList.add('hidden');
      cardDom.rolePill.textContent = '🔐 המילה הסודית שלך';
      cardDom.mainValue.textContent = card.word;
      cardDom.helperNote.textContent =
        'הרמז צריך להראות שהמילה מוכרת לך — בלי להסגיר אותה למתחזה!';
    }
  } else if (card.mode === 'questions') {
    cardDom.card.classList.add('theme-word');
    cardDom.subBlock.classList.add('hidden');
    cardDom.rolePill.textContent = '❓ השאלה הסודית שלך';
    cardDom.mainValue.textContent = card.question;
    cardDom.helperNote.textContent =
      'עונים תשובה קצרה וכנה — התשובות של כולם ייחשפו מיד בדיון!';
  } else {
    // Spyfall
    if (card.isImpostor) {
      cardDom.card.classList.add('theme-impostor');
      cardDom.rolePill.textContent = '🕵️ קיבלת את תפקיד המתחזה!';
      cardDom.mainValue.textContent = 'המיקום לא ידוע';

      if (card.fellowImpostors && card.fellowImpostors.length > 0) {
        cardDom.subBlock.classList.remove('hidden');
        cardDom.subLabel.textContent = 'שותפים למתחזה';
        cardDom.subValue.textContent = card.fellowImpostors.join(', ');
      } else {
        cardDom.subBlock.classList.add('hidden');
      }

      cardDom.helperNote.textContent =
        'מקשיבים לשאלות ולתשובות כדי להבין איפה כולם נמצאים — ומנחשים את המקום לפני שנתפסים!';
    } else {
      cardDom.card.classList.add('theme-location');
      cardDom.subBlock.classList.remove('hidden');
      cardDom.rolePill.textContent = '📍 המיקום הסודי';
      cardDom.mainValue.textContent = card.location;
      cardDom.subLabel.textContent = 'התפקיד שלך במקום';
      cardDom.subValue.textContent = card.role;
      cardDom.helperNote.textContent =
        'שואלים ועונים לפי התפקיד שלך — בלי לחשוף את המקום למתחזה!';
    }
  }
}

function updateHostRevealRoomStatus() {
  if (!activeRound || !activeRound.isMultiPhone) {
    el.hostRoomRevealStatus.classList.add('hidden');
    return;
  }
  const all = roomMgr.getAllRoomPlayers();
  const inRound = new Set(activeRound.assignments.map((a) => a.playerId));
  const guests = all.filter((p) => !p.isHost && inRound.has(p.id));
  const totalViewed = guests.filter((p) => p.viewed).length + (hasViewedCurrentCard ? 1 : 0);
  const away = guests.filter((p) => !p.connected).map((p) => p.name);
  el.hostRoomRevealStatus.classList.remove('hidden');
  el.hostRoomRevealStatus.textContent =
    `📡 חדר ${roomMgr.roomCode} • צפו בקלף: ${totalViewed} מתוך ${activeRound.assignments.length}` +
    (away.length ? ` • התנתקו (המקום שמור): ${away.join(', ')}` : '');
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
  el.btnNextRevealText.textContent = 'קודם מחזיקים את הקלף כדי לצפות 👆';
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
    markCardViewed();
    transport.emit('CARD_VIEWED', {
      playerId: activeRound.assignments[activeRound.isMultiPhone ? 0 : activeRound.revealIndex].playerId,
    });
  }
}

function markCardViewed() {
  hasViewedCurrentCard = true;
  const isLast = activeRound.isMultiPhone || activeRound.revealIndex === activeRound.assignments.length - 1;
  el.btnNextReveal.disabled = false;
  el.btnNextRevealText.textContent = isLast ? 'הבנתי — מתחילים בדיון! 🎤' : 'הבנתי, השחקן הבא ←';
  if (activeRound.mode === 'questions') {
    el.questionAnswerBox.classList.remove('hidden');
  }
  updateHostRevealRoomStatus();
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
  syncRoom();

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
            a.answer ? escapeHtml(a.answer) : 'תשובה בעל פה 💬'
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
    aliveImpostors === 1 ? 'מתחזה אחד במשחק' : `${aliveImpostors} מתחזים במשחק`;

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
  // לפי שעון אמיתי, כדי שמסך כבוי לא יעצור את הזמן
  let last = Date.now();

  timerIntervalId = setInterval(() => {
    if (!activeRound || !activeRound.timerRunning) return;
    const passed = Math.floor((Date.now() - last) / 1000);
    if (passed < 1) return;
    last += passed * 1000;
    activeRound.timerSecondsLeft = Math.max(0, activeRound.timerSecondsLeft - passed);
    updateTimerDisplay();
    saveActiveGame();

    if (activeRound.timerSecondsLeft > 0 && activeRound.timerSecondsLeft <= 5) {
      feedback.tick();
    } else if (activeRound.timerSecondsLeft === 0) {
      stopTimer();
      feedback.timerDone();
      showToast('⏰ נגמר הזמן! זה הרגע להצביע ולהדיח!', 3400);
      updateTimerDisplay();
    }
  }, 250);
}

function rerollStarter() {
  if (!activeRound) return;
  const alive = getAlivePlayers(activeRound);
  if (alive.length <= 1) return;
  const current = alive.find((a) => a.playerId === activeRound.starterPlayerId);
  const picked = redrawStarter(
    alive.map((a) => ({ id: a.playerId, name: a.playerName })),
    current?.playerName,
    state.fairness
  );
  if (!picked) return;
  const rest = activeRound.assignments.map((a) => a.playerId).filter((id) => id !== picked.id);
  activeRound.starterPlayerId = picked.id;
  activeRound.speakingOrder = [picked.id, ...shuffle(rest)];
  persist();
  syncRoom();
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
  voteMode = activeRound.isMultiPhone ? 'room' : 'open';
  voteId = `vote_${Date.now()}`;
  secretVoterIndex = 0;
  secretVotes = {};
  secretVotingDone = false;

  renderVotingUI();
  switchScreen('vote');
  syncRoom();
}

/** חדר בכמה טלפונים: כל שחקן מצביע מהטלפון שלו, והקולות נספרים כאן. */
function castRoomVote(voterId, targetId, forVoteId = voteId) {
  if (!activeRound?.isMultiPhone || activeRound.status !== 'voting') return false;
  if (secretVotingDone || forVoteId !== voteId || voterId === targetId) return false;
  const alive = new Set(getAlivePlayers(activeRound).map((a) => a.playerId));
  if (!alive.has(voterId) || !alive.has(targetId)) return false;

  secretVotes[voterId] = targetId;
  const { cast, total } = tallyVotes(activeRound, secretVotes);
  if (cast >= total) {
    closeRoomVoting();
  } else {
    renderVotingUI();
    saveRoundState();
    syncRoom();
  }
  return true;
}

function closeRoomVoting() {
  if (secretVotingDone) return;
  secretVotingDone = true;
  feedback.dramatic(true);
  renderVotingUI();
  saveRoundState();
  syncRoom();
}

function renderRoomVoteStatus(alive) {
  const { cast, total } = tallyVotes(activeRound, secretVotes);
  const away = new Set(roomMgr.getAllRoomPlayers().filter((p) => !p.connected).map((p) => p.id));
  el.roomVoteStatus.classList.remove('hidden');
  el.roomVoteStatus.innerHTML = `
    <div class="room-vote-count">הצביעו ${cast} מתוך ${total}</div>
    <div class="pg-chips">${alive
      .map(
        (a) =>
          `<span class="pg-chip">${secretVotes[a.playerId] ? '✅' : away.has(a.playerId) ? '🔴' : '⏳'} ${escapeHtml(a.playerName)}</span>`
      )
      .join('')}</div>`;
}

function renderVotingUI(keepSelectedId = null) {
  const alive = getAlivePlayers(activeRound);

  Array.from(el.voteModeTabs.querySelectorAll('.tab-btn')).forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.voteMode === voteMode);
  });
  el.voteModeTabs.classList.toggle('hidden', voteMode === 'room');
  el.roomVoteStatus.classList.add('hidden');
  el.voteGrid.classList.remove('hidden');

  if (voteMode === 'room' && !secretVotingDone) {
    const canVote = alive.some((a) => a.playerId === 'host_self');
    el.voteTitle.textContent = 'הצבעה מכל הטלפונים 📡';
    el.voteSub.textContent = canVote
      ? 'כל אחד מצביע בטלפון שלו. במי החשד שלך? אפשר לשנות עד לסגירת ההצבעה.'
      : 'כל מי שעדיין במשחק מצביע מהטלפון שלו.';
    el.secretVoterBanner.classList.add('hidden');
    el.voteTallyCard.classList.add('hidden');
    renderRoomVoteStatus(alive);
    selectedVotePlayerId = secretVotes.host_self || null;
    renderVoteGrid(alive, 'host_self');
    el.voteGrid.classList.toggle('hidden', !canVote);
    updateVoteConfirmButton();
    return;
  }

  if (voteMode === 'open') {
    el.voteTitle.textContent = 'את מי מדיחים? 🗳️';
    el.voteSub.textContent = 'דברו ביניכם, ובחרו את מי שקיבל את רוב הקולות.';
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
    selectedVotePlayerId = keepSelectedId;
    renderVoteGrid(alive, voter.playerId);
    updateVoteConfirmButton();
  } else {
    // Tally revealed!
    el.voteTitle.textContent = 'הקולות נספרו! 📊';
    el.voteSub.textContent = 'בדקו מי קיבל את מרב הקולות (אפשר לשנות בחירה במקרה של תיקו).';
    el.secretVoterBanner.classList.add('hidden');
    el.voteTallyCard.classList.remove('hidden');

    el.tallyTitle.textContent = voteMode === 'room' ? '📊 תוצאות ההצבעה מהטלפונים' : '📊 תוצאות ההצבעה החשאית';

    const tally = tallyVotes(activeRound, secretVotes);
    const { counts, isTie } = tally;
    const byId = Object.fromEntries(alive.map((a) => [a.playerId, a]));
    const sorted = tally.sorted.map((id) => byId[id]);
    const maxVotes = Math.max(1, counts[tally.sorted[0]] || 0);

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

    selectedVotePlayerId = keepSelectedId || (isTie ? null : tally.leaders[0]);
    if (isTie && !keepSelectedId) {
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
          <div class="vote-name">${escapeHtml(a.playerName)}${isDisabled ? ' (לא על עצמך)' : ''}</div>
        </button>`;
    })
    .join('');
}

function updateVoteConfirmButton() {
  const alive = getAlivePlayers(activeRound);
  if (voteMode === 'room' && !secretVotingDone) {
    const { cast } = tallyVotes(activeRound, secretVotes);
    el.btnConfirmEliminate.disabled = cast === 0;
    el.btnConfirmEliminate.textContent =
      cast === 0 ? 'ממתינים להצבעות...' : 'סגירת ההצבעה והצגת התוצאות 📊';
    return;
  }
  if (voteMode === 'secret' && !secretVotingDone) {
    if (!selectedVotePlayerId) {
      el.btnConfirmEliminate.disabled = true;
      el.btnConfirmEliminate.textContent = 'בחרו חשוד להצבעה החשאית 🔒';
    } else {
      const isLast = secretVoterIndex === alive.length - 1;
      el.btnConfirmEliminate.disabled = false;
      el.btnConfirmEliminate.textContent = isLast
        ? 'אישור והצגת התוצאות 📊'
        : 'אישור והעברת הטלפון הלאה ←';
    }
    return;
  }

  if (!selectedVotePlayerId) {
    el.btnConfirmEliminate.disabled = true;
    el.btnConfirmEliminate.textContent = 'בחרו שחקן להדחה';
  } else {
    const target = activeRound.assignments.find((a) => a.playerId === selectedVotePlayerId);
    el.btnConfirmEliminate.disabled = false;
    el.btnConfirmEliminate.textContent = `להדיח את ${target ? target.playerName : ''} 🗳️`;
  }
}

function confirmElimination() {
  if (!activeRound) return;
  if (voteMode === 'room' && !secretVotingDone) {
    closeRoomVoting();
    return;
  }
  if (!selectedVotePlayerId) return;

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

  if (activeRound.status === 'voting') activeRound.status = 'elimination';
  lastElimination = {
    playerId: result.eliminated.playerId,
    outcome: result.outcome,
    remainingImpostors: result.remainingImpostors,
  };

  feedback.dramatic(result.eliminated.isImpostor);
  renderEliminationReveal(result);
  switchScreen('elim');
  syncRoom();
}

function renderEliminationReveal(result) {
  const { eliminated, outcome, remainingImpostors } = result;

  el.elimCard.classList.remove('is-impostor', 'is-civilian');
  el.elimCard.classList.add(eliminated.isImpostor ? 'is-impostor' : 'is-civilian');

  el.elimEmoji.textContent = eliminated.isImpostor ? '🕵️' : '😱';
  el.elimKicker.textContent = 'הודח בהצבעה';
  el.elimPlayerName.textContent = eliminated.playerName;
  el.elimVerdict.textContent = eliminated.isImpostor
    ? 'בינגו! נחשף קלף מתחזה!'
    : 'אופס... נחשף קלף אזרח!';

  if (outcome === 'last_guess') {
    el.elimDetail.textContent =
      activeRound.mode === 'spyfall'
        ? 'תפסתם את המתחזה, אבל לפני שחוגגים — נשאר למתחזה ניחוש אחד אחרון של המיקום!'
        : 'תפסתם את המתחזה העיוור! עכשיו נשאר למתחזה ניחוש אחד אחרון של המילה הסודית!';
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
        ? 'המשחק ממשיך! נשאר ביניכם עוד מתחזה אחד.'
        : `המשחק ממשיך! נשארו עוד ${remainingImpostors} מתחזים ביניכם.`;

    el.elimNextActions.innerHTML = `
      <button type="button" class="btn btn-primary btn-xl" id="btnContinueDiscuss">
        המשך לדיון 💬
      </button>
      <button type="button" class="btn btn-secondary btn-lg" id="btnContinueVote">
        ישר להצבעה נוספת 🗳️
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
  activeRound.status = 'early_guess';
  renderEarlySpyGuess();
  feedback.dramatic(true);
  switchScreen('elim');
  syncRoom();
}

function renderEarlySpyGuess() {
  el.elimCard.classList.remove('is-impostor', 'is-civilian');
  el.elimCard.classList.add('is-impostor');
  el.elimEmoji.textContent = '🎯';
  el.elimKicker.textContent = 'עצירת חירום — מיקום סודי';
  el.elimPlayerName.textContent = 'זמן לניחוש של המתחזה!';
  el.elimVerdict.textContent = 'ניחוש מיקום על כל הקופה';
  el.elimDetail.textContent =
    'המתחזה מנחש את המיקום הסודי כבר עכשיו. ניחוש נכון = ניצחון למתחזים. טעות = ניצחון לאזרחים.';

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
}

function showLastGuessPanel(isEarly) {
  el.lastGuessCard.classList.remove('hidden');
  el.lastGuessInput.value = '';
  el.btnGuessCorrect.textContent = '🔥 ניחוש נכון! המתחזה מנצח';

  el.lastGuessDesc.textContent =
    activeRound.mode === 'spyfall'
      ? isEarly
        ? 'המתחזה אומר בקול (או בוחר מהרשימה) מה המיקום הסודי:'
        : 'נשאר ניחוש אחד אחרון למתחזה: מה המיקום הסודי?'
      : 'ניחוש נכון של מילת האזרחים גונב להם את הניצחון!';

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
  const filtered = q ? sorted.filter((name) => name.toLowerCase().includes(q)) : sorted;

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
  saveActiveGame();
}

function showSummaryScreen() {
  stopTimer();
  activeRound.summaryShown = true;
  const civiliansWon = activeRound.winner === 'civilians';
  if (civiliansWon) feedback.winCivilians();
  else feedback.winImpostor();
  renderSummary();
  switchScreen('summary');
  launchConfetti(civiliansWon);
  syncRoom();
}

function renderSummary() {
  const civiliansWon = activeRound.winner === 'civilians';

  el.winnerBanner.classList.remove('win-civilians', 'win-impostors');
  el.winnerBanner.classList.add(civiliansWon ? 'win-civilians' : 'win-impostors');
  el.winnerEmoji.textContent = civiliansWon ? '🎉' : '🕵️🔥';
  el.winnerTitle.textContent = civiliansWon ? 'האזרחים ניצחו!' : 'המתחזים ניצחו!';

  const reasonTexts = {
    caught_all: 'תפסתם את כל המתחזים בזמן!',
    outnumbered: 'המתחזים הצליחו להטעות אתכם והשתלטו על המשחק!',
    last_guess_win: activeRound.lastGuessText
      ? `ניחוש נכון ברגע האחרון ("${activeRound.lastGuessText}") — והמתחזה גונב את הניצחון!`
      : 'ניחוש אחרון מדויק — והמתחזה גונב את הניצחון!',
    last_guess_fail: activeRound.lastGuessText
      ? `הניחוש האחרון "${activeRound.lastGuessText}" היה שגוי — הניצחון של האזרחים!`
      : 'הניחוש האחרון של המתחזה היה שגוי — הניצחון של האזרחים!',
    early_guess_win: activeRound.lastGuessText
      ? `המיקום פוצח ("${activeRound.lastGuessText}") — ניצחון למתחזה!`
      : 'המיקום פוצח מוקדם — ניצחון למתחזה!',
    early_guess_fail: activeRound.lastGuessText
      ? `ההימור של המתחזה על "${activeRound.lastGuessText}" היה שגוי!`
      : 'הימור מוקדם מדי של המתחזה — וטעות!',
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
        roleDetail = a.isImpostor ? 'מתחזה • בלי לדעת את המקום' : `אזרח • תפקיד: ${a.role}`;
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

/** שינוי שם מעביר איתו את הניקוד, את היסטוריית ההגרלות ואת המקום בסיבוב הפתוח. */
function renamePlayer(player, nextName) {
  const prevName = player.name;
  if (prevName === nextName) return;
  if (state.scores[prevName]) {
    const a = state.scores[prevName];
    const b = state.scores[nextName];
    const merged = { ...a };
    if (b) for (const k of Object.keys(a)) merged[k] = (a[k] || 0) + (b[k] || 0);
    state.scores[nextName] = merged;
    delete state.scores[prevName];
  }
  renameInFairness(state.fairness, prevName, nextName);
  const d = session?.data;
  if (d?.round && !d.round.isMultiPhone) {
    const a = d.round.assignments.find((x) => x.playerId === player.id);
    if (a) a.playerName = nextName;
    if (d.round.pointDeltas?.[prevName] !== undefined) {
      d.round.pointDeltas[nextName] = d.round.pointDeltas[prevName];
      delete d.round.pointDeltas[prevName];
    }
  } else if (session?.kind === 'draft20') {
    d.participants.forEach((p) => {
      if (p.id === player.id) p.name = nextName;
    });
  } else if (session?.kind === 'priceguess' && d.sessionPoints[prevName] !== undefined) {
    d.sessionPoints[nextName] = d.sessionPoints[prevName];
    delete d.sessionPoints[prevName];
  } else if (session?.kind === 'bomb' && d.boomCounts[prevName] !== undefined) {
    d.boomCounts[nextName] = d.boomCounts[prevName];
    delete d.boomCounts[prevName];
  }
  player.name = nextName;
  rememberScreen(currentScreen);
}

/** קרדיט ליוצרי התמונות מוויקישיתוף. */
function renderCredits() {
  el.creditsList.innerHTML = IMAGE_CREDITS.map(
    (c) =>
      `<li><a href="${escapeHtml(c.source)}" target="_blank" rel="noopener">${escapeHtml(c.title)}</a> — ${escapeHtml(c.author)}, ${escapeHtml(c.license)}</li>`
  ).join('');
  el.creditsBox.classList.toggle('hidden', IMAGE_CREDITS.length === 0);
}

// ============================================================
// EVENT WIRING
// ============================================================
function bindEvents() {
  // Topbar & Lobby navigation
  el.btnBrandHome.addEventListener('click', () => {
    feedback.tap();
    leaveToLobby();
  });

  el.btnBackToLobby.addEventListener('click', () => {
    feedback.tap();
    switchScreen('lobby');
  });

  el.btnResume.addEventListener('click', () => {
    feedback.nextPlayer();
    if (roomMgr.isGuest()) switchScreen('guest');
    else resumeGame();
  });

  el.btnResumeDiscard.addEventListener('click', () => {
    if (!confirm('למחוק את הסיבוב הפתוח? השחקנים והניקוד נשארים.')) return;
    feedback.tap();
    dropActiveGame();
    renderResumeCard();
  });

  el.offlineStatusPill.addEventListener('click', () => {
    const { status } = offlineMgr.getState();
    feedback.tap();
    if (status === 'downloading') offlineMgr.cancel();
    else if (status === 'idle') offlineMgr.download();
    else if (status === 'ready') showToast('כל התמונות כבר שמורות בטלפון. אפשר לשחק גם בלי אינטרנט ✈️', 2600);
  });

  el.roomRosterList.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-remove-guest]');
    if (!btn) return;
    const p = roomMgr.getAllRoomPlayers().find((x) => x.id === btn.dataset.removeGuest);
    if (p && confirm(`להסיר את ${p.name} מהחדר?`)) roomMgr.removeGuest(p.id);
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
    if (roomMgr.isGuest()) {
      switchScreen('guest');
      return;
    }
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
      const { roomCode } = await roomMgr.createHostRoom(hostName);
      feedback.reveal();
      renderPlayers();
      showToast(`📡 חדר ${roomCode} נפתח! לחיצה על ה-QR הקטן מגדילה אותו`, 2800);
    } catch (err) {
      feedback.error();
      showToast(err.message || 'שגיאה בפתיחת חדר', 3600);
    } finally {
      el.btnCreateRoom.disabled = false;
      el.btnCreateRoom.textContent = '📡 פתיחת חדר';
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
    const live = activeRound?.isMultiPhone && !activeRound.summaryShown;
    if (!confirm(live ? 'לסגור את החדר? הסיבוב הפתוח בחדר יימחק.' : 'לסגור את החדר לכולם?')) return;
    if (activeRound?.isMultiPhone) dropActiveGame();
    roomMgr.destroy();
    feedback.tap();
    renderPlayers();
    showToast('החדר נסגר');
  });

  // Guest Join & Live controls
  el.btnGuestBackLobby.addEventListener('click', () => {
    feedback.tap();
    switchScreen('lobby');
  });

  el.btnGuestLeave.addEventListener('click', () => {
    if (!confirm('לצאת מהחדר?')) return;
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
      guestPhaseKey = '';
      await roomMgr.joinRoom(code, name);
      forgetInviteCode();
      showGuestLive();
      renderGuestState(roomMgr.lastState || { phase: 'lobby', roster: [] });
      feedback.winCivilians();
      showToast(`🟢 התחברת לחדר ${roomMgr.roomCode}!`, 2200);
    } catch (err) {
      feedback.error();
      showToast(err.message || 'שגיאה בהצטרפות לחדר', 3500);
    } finally {
      el.btnJoinRoomSubmit.disabled = false;
      el.btnJoinRoomSubmit.textContent = 'כניסה לחדר 🚀';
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
  el.guestSecretCard.addEventListener('keydown', (e) => {
    if (e.code !== 'Space' && e.code !== 'Enter') return;
    e.preventDefault();
    el.guestSecretCard.classList.add('is-holding');
    roomMgr.sendToHost({ type: 'CARD_VIEWED' });
  });
  el.guestSecretCard.addEventListener('keyup', endGuestHold);
  el.guestSecretCard.addEventListener('pointerup', endGuestHold);
  el.guestSecretCard.addEventListener('pointercancel', endGuestHold);
  el.guestSecretCard.addEventListener('pointerleave', endGuestHold);
  el.guestSecretCard.addEventListener('contextmenu', (e) => e.preventDefault());
  window.addEventListener('blur', endGuestHold);

  el.btnGuestSendAnswer.addEventListener('click', () => {
    const answer = el.guestAnswerInput.value.trim();
    if (!answer) return;
    if (!roomMgr.sendToHost({ type: 'SUBMIT_ANSWER', answer, roundId: roomMgr.lastState?.roundId })) {
      showToast('אין כרגע חיבור למארח — מתחברים מחדש, נסו שוב בעוד רגע');
      return;
    }
    feedback.nextPlayer();
    showToast('התשובה שלך נשלחה ללוח הדיון ✓', 2000);
  });

  el.guestVoteGrid.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-gvote-id]');
    if (!btn || btn.disabled) return;
    const sent = roomMgr.sendToHost({
      type: 'SUBMIT_VOTE',
      targetId: btn.dataset.gvoteId,
      voteId: roomMgr.lastState?.vote?.id,
    });
    if (!sent) showToast('אין כרגע חיבור למארח — מתחברים מחדש, נסו שוב בעוד רגע');
    else feedback.nextPlayer();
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
      renamePlayer(target, clean);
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

  document.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-expand]');
    if (!btn) return;
    const key = btn.dataset.expand;
    if (!expandedGrids.delete(key)) expandedGrids.add(key);
    feedback.tap();
    if (key === 'categories') renderCategories();
    else if (key === 'themes') renderDraft20Options();
    else renderBlindRankOptions();
  });

  // Reset played history
  el.btnResetHistory.addEventListener('click', () => {
    const mode = state.settings.mode;
    if ((state.usedIds[mode] || []).length === 0) {
      showToast('עוד לא שיחקתם כאן, אין מה לאפס');
      return;
    }
    state.usedIds[mode] = [];
    persist();
    feedback.tap();
    renderCategories();
    showToast('אותחל. מעכשיו הכול יכול לעלות שוב 🔄');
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
    feedback.tap();
    bombCustomOpen = btn === el.btnBombCustom;
    if (!bombCustomOpen) {
      state.settings.bombSeconds = Number(btn.dataset.seconds);
      persist();
    }
    renderBombOptions();
    if (bombCustomOpen) {
      el.bombCustomInput.focus();
      el.bombCustomInput.select();
    }
  });

  // נשמר תוך כדי הקלדה כשהמספר בטווח; ביציאה מהשדה מספר חריג מתוקן לקצה הקרוב
  el.bombCustomInput.addEventListener('input', () => {
    const digits = el.bombCustomInput.value.replace(/\D/g, '');
    if (digits !== el.bombCustomInput.value) el.bombCustomInput.value = digits;
    if (digits && clampBombSeconds(digits) === Number(digits)) {
      state.settings.bombSeconds = Number(digits);
      persist();
    }
  });
  el.bombCustomInput.addEventListener('change', () => {
    const typed = el.bombCustomInput.value;
    const fixed = clampBombSeconds(typed) ?? state.settings.bombSeconds;
    if (typed && Number(typed) !== fixed) showToast(`אפשר בין ${BOMB_MIN_SECONDS} ל-${BOMB_MAX_SECONDS} — נקבע ${fixed}`);
    state.settings.bombSeconds = fixed;
    el.bombCustomInput.value = fixed;
    persist();
  });
  el.bombCustomInput.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') el.bombCustomInput.blur();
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

  // Start Game (כל 10 המצבים)
  el.btnStartGame.addEventListener('click', () => {
    const { mode } = state.settings;
    const min = mode === 'blindrank' ? 1 : PARTY_KINDS.includes(mode) ? 2 : 3;
    if (getEffectivePlayers().length < min) {
      feedback.error();
      showToast(min === 1 ? 'צריך לפחות שחקן אחד!' : `צריך לפחות ${min} שחקנים כדי להתחיל!`);
      return;
    }
    if (hasOpenGame() && !session.left && !confirm(`יש סיבוב פתוח (${GAME_LABELS[session.mode]}). להתחיל חדש במקומו?`)) {
      return;
    }
    if (PARTY_KINDS.includes(mode)) {
      feedback.nextPlayer();
      activeRound = null;
      partyCtrls[mode].start();
      syncRoom();
    } else {
      startNewRound();
    }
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
    dropActiveGame();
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
    feedback.tap();
    if (voteMode === 'room' && !secretVotingDone) {
      castRoomVote('host_self', card.dataset.voteId);
      return;
    }
    selectedVotePlayerId = card.dataset.voteId;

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
      el.btnGuessCorrect.textContent = '🔥 בול! ניחוש נכון — המתחזה מנצח!';
    } else {
      el.btnGuessCorrect.textContent = '🔥 ניחוש נכון! המתחזה מנצח';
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
      showToast('הבקשה הועתקה! הדביקו ב-ChatGPT או Gemini, והחזירו לכאן את התשובה 📋', 3400);
    } catch {
      el.aiJsonImport.value = promptText;
      el.aiJsonImport.select();
      showToast('הבקשה מוצגת בתיבה — העתיקו אותה מכאן');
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
  if (!('serviceWorker' in navigator) || !window.isSecureContext) return;
  // בלי רענון אוטומטי כשמגיעה גרסה חדשה: היא נטענת בפתיחה הבאה, ולא קוטעת סיבוב
  navigator.serviceWorker
    .register('./sw.js')
    .then((reg) => reg.update())
    .catch(() => {});
}

const exitPartyModeToSetup = () => leaveToLobby({ byExitButton: true });

// ============================================================
// MULTI-PHONE ROOM MANAGER + GUEST SCREEN HANDLERS
// ============================================================
function renderGuestRoster(roster) {
  el.guestRosterList.innerHTML = (roster || [])
    .map(
      (p) =>
        `<li class="player-chip"><span>${p.connected === false ? '🔴' : '🟢'} ${escapeHtml(p.name)}</span></li>`
    )
    .join('');
}

function showGuestLive() {
  el.guestJoinBox.classList.add('hidden');
  el.guestLiveBox.classList.remove('hidden');
  renderGuestConnection();
}

function renderGuestConnection() {
  el.guestRoomCodeBadge.textContent = roomMgr.roomCode || '';
  el.guestMyNameLabel.textContent = roomMgr.guestName;
  el.guestConnLabel.textContent = roomMgr.online ? '🟢 מחובר לחדר' : '🟠 מתחברים מחדש לחדר';
  el.guestLiveBox.classList.toggle('is-offline', !roomMgr.online);
}

/**
 * מציג לאורח את המצב המלא שהגיע מהמארח. אפשר לקרוא שוב ושוב עם אותו מצב בלי תופעות לוואי,
 * ולכן גם מי שחזר מרענון או מניתוק רואה מיד את אותו קלף ואת אותו שלב.
 */
let guestCardJson = '';
function renderGuestState(st) {
  const { phase } = st;
  const inCardPhase = ['card', 'discuss', 'vote', 'guess'].includes(phase) && Boolean(st.card);
  renderGuestConnection();
  renderGuestRoster(st.roster);

  el.guestWaitCard.classList.toggle('hidden', phase !== 'lobby');
  el.guestWaitTitle.textContent = st.roundInProgress
    ? 'יש סיבוב באמצע — נכנסים בסיבוב הבא'
    : 'מחכים שהמארח יתחיל את הסיבוב...';
  el.guestCardPhase.classList.toggle('hidden', !inCardPhase);
  el.guestCardPhase.classList.toggle('is-secondary', phase !== 'card');
  el.guestDiscussPhase.classList.toggle('hidden', phase !== 'discuss');
  el.guestVotePhase.classList.toggle('hidden', phase !== 'vote');
  el.guestElimPhase.classList.toggle('hidden', phase !== 'elim' && phase !== 'guess');
  el.guestSummaryPhase.classList.toggle('hidden', phase !== 'summary');

  if (inCardPhase) {
    const cardJson = `${st.roundId}|${JSON.stringify(st.card)}`;
    if (cardJson !== guestCardJson) {
      guestCardJson = cardJson;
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
        st.card
      );
      el.guestAnswerInput.value = st.myAnswer || '';
    }
    const canAnswer = st.mode === 'questions' && (phase === 'card' || (phase === 'discuss' && !st.myAnswer));
    el.guestAnswerBox.classList.toggle('hidden', !canAnswer);
    el.btnGuestSendAnswer.textContent = st.myAnswer ? 'עדכון ✓' : 'שליחה ✓';
  }

  if (phase === 'discuss') renderGuestDiscussion(st);
  if (phase === 'vote') renderGuestVote(st.vote);
  if (phase === 'guess') {
    el.guestElimTitle.textContent = '🎯 המתחזה מנחש את המיקום!';
    el.guestElimBody.textContent = 'ניחוש נכון = ניצחון למתחזים. טעות = ניצחון לאזרחים.';
  }
  if (phase === 'elim' && st.elim) {
    el.guestElimTitle.textContent = `${st.elim.isImpostor ? '🕵️' : '😱'} ${st.elim.name}: ${
      st.elim.isImpostor ? 'קלף מתחזה!' : 'קלף אזרח!'
    }`;
    el.guestElimBody.textContent =
      st.elim.outcome === 'last_guess'
        ? 'נשאר למתחזה ניחוש אחד אחרון. ניחוש נכון גונב את הניצחון!'
        : st.elim.outcome === 'continue'
        ? 'המשחק ממשיך — מחכים למארח.'
        : 'הסיבוב הוכרע! מיד הסיכום.';
  }
  if (phase === 'summary' && st.summary) {
    const { winner, secret, impostors, points } = st.summary;
    el.guestSummaryTitle.textContent = winner === 'civilians' ? '🎉 האזרחים ניצחו!' : '🕵️🔥 המתחזים ניצחו!';
    const secretText =
      st.mode === 'spyfall'
        ? `המיקום: ${secret.locationName}`
        : st.mode === 'questions'
        ? `שאלת האזרחים: "${secret.civilianQuestion}" | שאלת המתחזה: "${secret.impostorQuestion}"`
        : `מילת האזרחים: "${secret.civilianWord}"${
            secret.impostorWord ? ` | מילת המתחזה: "${secret.impostorWord}"` : ' (מתחזה עיוור)'
          }`;
    el.guestSummaryBody.textContent = `${impostors.length > 1 ? 'המתחזים' : 'המתחזה'}: ${impostors.join(', ')} • ${secretText}${
      Number.isFinite(points) ? ` • הניקוד שלך בסיבוב: ${points > 0 ? `+${points}` : 0}` : ''
    }`;
  }

  // צלילים והודעות רק כשהשלב באמת התחלף
  const key = `${st.roundId || ''}|${phase}|${st.vote?.id || ''}|${st.elim?.name || ''}`;
  if (key === guestPhaseKey) return;
  const first = guestPhaseKey === '';
  guestPhaseKey = key;
  if (first) return;
  if (phase === 'card') {
    feedback.nextPlayer();
    showToast('🃏 הקלף הסודי שלך הגיע! מחזיקים לחוץ כדי לצפות', 2400);
  } else if (phase === 'vote' || phase === 'elim') {
    feedback.dramatic(true);
  } else if (phase === 'summary') {
    feedback.winCivilians();
  } else {
    feedback.tap();
  }
  if (currentScreen === 'guest') window.scrollTo({ top: 0, behavior: 'instant' });
}

function renderGuestDiscussion(st) {
  el.guestStarterBadge.textContent = st.starterName ? `בפתיחה: ${st.starterName} 🎤` : 'דיון';
  if (st.mode === 'questions') {
    const answersHtml = (st.answers || [])
      .map(
        (a) =>
          `<div class="q-answer-item"><div class="q-answer-player">${escapeHtml(a.name)}</div><div class="q-answer-val">${escapeHtml(a.answer || 'בעל פה 💬')}</div></div>`
      )
      .join('');
    el.guestDiscussBody.innerHTML = `<div class="guest-real-question">❓ ״${escapeHtml(st.realQuestion)}״</div><div class="question-answers-grid">${answersHtml}</div>`;
  } else if (st.mode === 'spyfall') {
    const locs = [...(st.poolLocations || [])]
      .sort((a, b) => a.localeCompare(b, 'he'))
      .map((l) => `<span class="loc-pill">📍 ${escapeHtml(l)}</span>`)
      .join('');
    const open = el.guestDiscussBody.querySelector('details')?.open ? 'open' : '';
    el.guestDiscussBody.innerHTML = `<p>שאלו זה את זה שאלות קצרות על המקום.</p><details ${open}><summary>🗺️ מיקומים אפשריים (${st.poolLocations.length})</summary><div class="locations-pill-grid">${locs}</div></details>`;
  } else {
    el.guestDiscussBody.textContent = 'הדיון התחיל! תנו רמזים חכמים ותפסו את המתחזה.';
  }
}

function tallyRowsHtml(rows) {
  const max = Math.max(1, ...rows.map((x) => x.votes));
  return rows
    .map(
      ({ name, votes }) => `
      <li class="tally-row">
        <div class="tally-top"><span>${escapeHtml(name)}</span><span>${votes} ${votes === 1 ? 'קול' : 'קולות'}</span></div>
        <div class="tally-bar-bg"><div class="tally-bar-fill" style="width:${Math.round((votes / max) * 100)}%"></div></div>
      </li>`
    )
    .join('');
}

function renderGuestVote(vote) {
  const canVote = vote.canVote && !vote.tally;
  el.guestVoteTitle.textContent = vote.tally
    ? '📊 תוצאות ההצבעה'
    : vote.canVote
    ? '🗳️ במי החשד שלך?'
    : '🗳️ ההצבעה בעיצומה';
  el.guestVoteProgress.textContent = vote.tally
    ? 'מחכים שהמארח יאשר את ההדחה.'
    : `הצביעו ${vote.cast} מתוך ${vote.total}`;
  el.guestVoteGrid.classList.toggle('hidden', !canVote);
  el.guestVoteGrid.innerHTML = vote.alive
    .filter((p) => p.id !== roomMgr.myPlayerId)
    .map(
      (p) =>
        `<button type="button" class="peek-player-btn ${vote.myVote === p.id ? 'is-highlighted' : ''}" aria-pressed="${vote.myVote === p.id}" data-gvote-id="${escapeHtml(p.id)}">${escapeHtml(p.name)}</button>`
    )
    .join('');
  el.guestVoteDoneMsg.classList.toggle('hidden', !canVote || !vote.myVote);
  el.guestTallyBox.classList.toggle('hidden', !vote.tally);
  el.guestTallyList.innerHTML = vote.tally ? tallyRowsHtml(vote.tally) : '';
}

/** המצב שנשלח לאורח אחד: רק הקלף שלו, ומה שמותר לכולם לראות בשלב הנוכחי. */
function buildGuestState(guestId) {
  const round = activeRound?.isMultiPhone ? activeRound : null;
  const me = round?.assignments.find((a) => a.playerId === guestId);
  if (!me) return { phase: 'lobby', roundInProgress: Boolean(round && round.status !== 'finished') };

  const phases = { revealing: 'card', discussing: 'discuss', early_guess: 'guess', voting: 'vote' };
  const phase = phases[round.status] || (round.summaryShown ? 'summary' : 'elim');
  const card = transport.getPrivateCardForPlayer(round, guestId);
  // כשהמתחזה לא אמור לדעת שהוא מתחזה, גם המידע שנשלח לטלפון לא מגלה את זה
  if (round.mode === 'questions' || (round.mode === 'undercover' && !card.isBlind)) delete card.isImpostor;

  const st = {
    phase,
    roundId: round.id,
    mode: round.mode,
    card,
    myAnswer: me.answer || '',
  };
  if (phase === 'discuss') {
    st.starterName = round.assignments.find((a) => a.playerId === round.starterPlayerId)?.playerName || '';
    if (round.mode === 'questions') {
      st.realQuestion = round.secret.civilianQuestion;
      st.answers = round.assignments.map((a) => ({ name: a.playerName, answer: a.answer || '' }));
    }
    if (round.mode === 'spyfall') st.poolLocations = round.poolLocations;
  } else if (phase === 'vote') {
    const alive = getAlivePlayers(round);
    const { cast, total, counts, sorted } = tallyVotes(round, secretVotes);
    const names = Object.fromEntries(alive.map((a) => [a.playerId, a.playerName]));
    st.vote = {
      id: voteId,
      alive: alive.map((a) => ({ id: a.playerId, name: a.playerName })),
      canVote: !me.eliminated,
      myVote: secretVotes[guestId] || null,
      cast,
      total,
      tally: secretVotingDone ? sorted.map((id) => ({ name: names[id], votes: counts[id] })) : null,
    };
  } else if (phase === 'elim' && lastElimination) {
    const out = round.assignments.find((a) => a.playerId === lastElimination.playerId);
    st.elim = { name: out.playerName, isImpostor: out.isImpostor, outcome: lastElimination.outcome };
  } else if (phase === 'summary') {
    st.summary = {
      winner: round.winner,
      secret: round.secret,
      impostors: round.assignments.filter((a) => a.isImpostor).map((a) => a.playerName),
      points: round.pointDeltas[me.playerName],
    };
  }
  return st;
}

/** המארח: כל שינוי בסיבוב נשלח לכל הטלפונים. */
function syncRoom() {
  if (roomMgr.isHost()) roomMgr.pushState();
}

function renderRoomQr() {
  const url = roomMgr.getJoinUrl();
  if (el.qrZoomContainer.dataset.url === url) return;
  const svg = generateQrSvg(url);
  el.qrZoomContainer.dataset.url = url;
  el.roomQrThumb.innerHTML = svg;
  el.qrZoomContainer.innerHTML = svg;
  el.qrZoomCodeText.textContent = roomMgr.roomCode;
}

function openGuestJoinScreen(prefillCode = '') {
  el.guestJoinBox.classList.remove('hidden');
  el.guestLiveBox.classList.add('hidden');
  if (prefillCode) el.guestCodeInput.value = prefillCode;
  switchScreen('guest');
}

const roomMgr = new MultiPhoneRoomManager({
  buildGuestState,
  isInRound(guestId) {
    return Boolean(
      activeRound?.isMultiPhone &&
        !activeRound.summaryShown &&
        activeRound.assignments.some((a) => a.playerId === guestId)
    );
  },
  onRosterChange() {
    renderPlayers();
    updateHostRevealRoomStatus();
    if (currentScreen === 'vote' && voteMode === 'room' && !secretVotingDone) renderVotingUI();
  },
  onConnection(online) {
    if (roomMgr.isGuest()) {
      renderGuestConnection();
      return;
    }
    el.roomConnStatus.classList.toggle('hidden', online);
    if (currentScreen === 'setup') renderPlayers();
  },
  onGuestViewed() {
    updateHostRevealRoomStatus();
  },
  onGuestAnswer(guestId, answer, roundId) {
    if (!activeRound?.isMultiPhone || activeRound.id !== roundId || !answer) return;
    const a = activeRound.assignments.find((x) => x.playerId === guestId);
    // אחרי שהתשובות נחשפו אפשר להשלים תשובה חסרה, אבל לא לשנות
    const allowed = activeRound.status === 'revealing' || (activeRound.status === 'discussing' && !a?.answer);
    if (!a || !allowed) return;
    a.answer = answer;
    if (currentScreen === 'discuss') renderDiscussionUI();
    showToast(`💬 התקבלה תשובה מ${a.playerName}`, 1600);
    saveRoundState();
    syncRoom();
  },
  onGuestVote: castRoomVote,
  onState: renderGuestState,
  onEnded(message) {
    guestPhaseKey = '';
    showToast(message, 3200);
    if (currentScreen === 'guest') switchScreen('lobby');
    else renderResumeCard();
  },
});

// ============================================================
// OFFLINE DOWNLOAD BUTTON (LOBBY)
// ============================================================
function renderOfflineState({ status, done, total, missingMb, failed }) {
  const pill = el.offlineStatusPill;
  pill.classList.toggle('is-ready', status === 'ready');
  pill.classList.toggle('is-busy', status === 'downloading');
  pill.disabled = status === 'checking' || status === 'unsupported';
  el.offlineBar.classList.toggle('hidden', status !== 'downloading');
  el.offlineFill.style.width = `${Math.round((done / Math.max(1, total)) * 100)}%`;
  el.offlineHint.classList.toggle('hidden', status !== 'idle' && status !== 'downloading');

  if (status === 'ready') pill.textContent = '✈️ הכול שמור לאופליין';
  else if (status === 'checking') pill.textContent = '⏳ בודקים מה שמור...';
  else if (status === 'unsupported') pill.textContent = '🌐 אופליין לא נתמך בדפדפן הזה';
  else if (status === 'downloading') {
    pill.textContent = `⏸ ${Math.round((done / total) * 100)}% — עצירה`;
    el.offlineHint.textContent = `יורדות תמונות: ${done} מתוך ${total}. אפשר לשחק בינתיים.`;
  } else {
    pill.textContent = failed
      ? '↻ ניסיון נוסף להורדה'
      : done > 0
      ? `⬇️ השלמת הורדה (כ-${missingMb} מ״ב)`
      : `⬇️ הורדת הכול לאופליין (כ-${missingMb} מ״ב)`;
    el.offlineHint.textContent = failed
      ? `${failed} תמונות לא ירדו. מה שכבר ירד נשמר.`
      : done > 0
      ? `כבר שמורות ${done} מתוך ${total} תמונות.`
      : 'בלי הורדה המשחק עובד גם אופליין, אבל בלי חלק מהתמונות.';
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
  persist,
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

const partyCtrls = {
  wavelength: wavelengthCtrl,
  bomb: bombCtrl,
  draft20: draft20Ctrl,
  telepathy: telepathyCtrl,
  fivesec: fiveSecCtrl,
  blindrank: blindRankCtrl,
  priceguess: priceGuessCtrl,
};

/**
 * קוד חדר מקישור הזמנה. עובר מיד מהכתובת לזיכרון הלשונית, כדי שרענון או חזור
 * אחרי שיצאו מהחדר לא יקפיצו שוב את מסך ההצטרפות.
 */
const INVITE_KEY = 'hamithaze_invite_code';
function takeInviteCode() {
  const clean = (v) => (v || '').replace(/\D/g, '').slice(0, 4);
  const fromUrl = clean(new URLSearchParams(window.location.search).get('room'));
  try {
    if (!fromUrl) return clean(sessionStorage.getItem(INVITE_KEY));
    sessionStorage.setItem(INVITE_KEY, fromUrl);
    window.history.replaceState(window.history.state, '', window.location.pathname);
  } catch {
    // בלי אחסון: הקוד נשאר בכתובת
  }
  return fromUrl;
}

function forgetInviteCode() {
  try {
    sessionStorage.removeItem(INVITE_KEY);
  } catch {
    // ignore
  }
}

function init() {
  bindEvents();
  renderCredits();

  // כל פעולה במסך משחק נשמרת מיד אחריה, וגם כשהאפליקציה עוברת לרקע או נסגרת
  const saveSoon = () => setTimeout(saveActiveGame, 0);
  for (const type of ['click', 'input', 'change', 'submit', 'pointerup']) {
    document.addEventListener(type, saveSoon);
  }
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) saveActiveGame();
    else if (GAME_SCREENS.has(currentScreen) && currentScreen !== 'reveal') acquireWakeLock();
  });
  window.addEventListener('pagehide', saveActiveGame);

  // פתיחה או סגירה של כל חלונית מעדכנת את כפתור חזור
  const modalWatcher = new MutationObserver(() => nav.sync());
  document
    .querySelectorAll('.modal-backdrop')
    .forEach((m) => modalWatcher.observe(m, { attributes: true, attributeFilter: ['class'] }));

  offlineMgr = createOfflineManager(renderOfflineState);
  offlineMgr.init();
  registerServiceWorker();

  // --- חזרה לאותה נקודה אחרי רענון או סגירה ---
  if (roomMgr.hasSavedHostRoom()) {
    if (session?.kind === 'round' && session.data.round.isMultiPhone) loadRound(session.data);
    playStyle = 'room';
    roomMgr.resumeHostRoom();
  }
  renderSetup();

  const urlRoomCode = takeInviteCode();
  const savedGuest = roomMgr.getSavedGuestRoom();
  if (savedGuest && (!urlRoomCode || urlRoomCode === savedGuest.code) && !roomMgr.isHost()) {
    roomMgr.resumeGuestRoom();
    showGuestLive();
    renderGuestState(roomMgr.lastState || { phase: 'lobby', roster: [] });
    const active = Date.now() - savedGuest.savedAt < 2 * 60 * 60 * 1000;
    switchScreen(active ? 'guest' : 'lobby');
    return;
  }
  if (urlRoomCode && !roomMgr.isHost()) {
    openGuestJoinScreen(urlRoomCode);
    return;
  }

  const recent = session && Date.now() - (session.savedAt || 0) < RESUME_MAX_AGE_MS;
  if (recent && GAME_SCREENS.has(session.view)) resumeGame();
  else if (recent && session.view === 'setup') switchScreen('setup');
  else switchScreen('lobby');
}

init();
