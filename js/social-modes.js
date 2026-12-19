/**
 * בקרים ל-3 המשחקים הוויראליים החדשים (100% אופליין, בהשראת התאומים סבן ואור טולדנו):
 * 1. 🎙️ רוורס! (Reverse Voice Challenge — הקלטה והיפוך קול אמיתי בדפדפן)
 * 2. 🏆 דירוג עיוור (Blind Ranking 1–5 / 1–10)
 * 3. 💰 כמה זה עולה בישראל? (ניחוש מחירים ב-₪)
 */
import {
  REVERSE_CATEGORIES,
  REVERSE_PACK,
  BLIND_RANK_CATEGORIES,
  PRICE_GUESS_ITEMS,
} from './data/social-games.js';
import { shuffle } from './engine.js';
import { feedback } from './feedback.js';

const $ = (id) => (typeof document !== 'undefined' ? document.getElementById(id) : null);

function addScore(state, playerName, delta) {
  if (!playerName || !delta) return;
  if (!state.scores[playerName]) {
    state.scores[playerName] = { points: 0, wins: 0, games: 0 };
  }
  state.scores[playerName].points += delta;
  if (delta > 0) state.scores[playerName].wins += 1;
  state.scores[playerName].games += 1;
}

/**
 * פונקציה טהורה לחישוב ניקוד בסיבוב "כמה זה עולה?" (קלה לבדיקה אוטומטית).
 * @param {number} realPrice
 * @param {Array<{playerId: string, playerName: string, guess: number}>} guesses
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
// AUDIO HELPERS FOR REVERSE VOICE (100% OFFLINE WEB AUDIO API)
// ============================================================
function getAudioContext(existingCtx) {
  const AudioCtx = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtx) throw new Error('הדפדפן לא תומך בעיבוד אודיו');
  const ctx = existingCtx || new AudioCtx();
  if (ctx.state === 'suspended') {
    ctx.resume().catch(() => {});
  }
  return ctx;
}

function decodeAudioBlob(ctx, arrayBuffer) {
  return new Promise((resolve, reject) => {
    const copy = arrayBuffer.slice(0);
    const maybePromise = ctx.decodeAudioData(
      copy,
      (decoded) => resolve(decoded),
      (err) => reject(err || new Error('שגיאה בפענוח ההקלטה'))
    );
    if (maybePromise && typeof maybePromise.then === 'function') {
      maybePromise.then(resolve).catch(reject);
    }
  });
}

function trimAndReverseAudioBuffer(ctx, sourceBuf) {
  const numChannels = sourceBuf.numberOfChannels;
  const sampleRate = sourceBuf.sampleRate;
  const length = sourceBuf.length;

  // חיתוך שקט בקצוות כדי שההיפוך יתחיל מיד בלי השהיה מתה
  const threshold = 0.014;
  let start = 0;
  let end = length - 1;

  for (let i = 0; i < length; i += 1) {
    let peak = 0;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const v = Math.abs(sourceBuf.getChannelData(ch)[i]);
      if (v > peak) peak = v;
    }
    if (peak > threshold) {
      start = Math.max(0, i - Math.floor(sampleRate * 0.08));
      break;
    }
  }

  for (let i = length - 1; i >= start; i -= 1) {
    let peak = 0;
    for (let ch = 0; ch < numChannels; ch += 1) {
      const v = Math.abs(sourceBuf.getChannelData(ch)[i]);
      if (v > peak) peak = v;
    }
    if (peak > threshold) {
      end = Math.min(length - 1, i + Math.floor(sampleRate * 0.1));
      break;
    }
  }

  const trimmedLen = Math.max(1, end - start + 1);
  const forwardBuf = ctx.createBuffer(numChannels, trimmedLen, sampleRate);
  const reversedBuf = ctx.createBuffer(numChannels, trimmedLen, sampleRate);

  for (let ch = 0; ch < numChannels; ch += 1) {
    const src = sourceBuf.getChannelData(ch);
    const fwd = forwardBuf.getChannelData(ch);
    const rev = reversedBuf.getChannelData(ch);
    for (let i = 0; i < trimmedLen; i += 1) {
      const sample = src[start + i];
      fwd[i] = sample;
      rev[trimmedLen - 1 - i] = sample;
    }
  }

  return { forwardBuf, reversedBuf };
}

function pickSupportedMimeType() {
  if (typeof MediaRecorder === 'undefined' || !MediaRecorder.isTypeSupported) return '';
  const candidates = [
    'audio/webm;codecs=opus',
    'audio/webm',
    'audio/mp4',
    'audio/ogg;codecs=opus',
  ];
  return candidates.find((m) => MediaRecorder.isTypeSupported(m)) || '';
}

// ============================================================
// 1. 🎙️ רוורס! (REVERSE VOICE CHALLENGE)
// ============================================================
export function createReverseController({ state, persist, switchScreen, showToast, launchConfetti, onExit }) {
  const dom = {
    roundBadge: $('revRoundBadge'),
    scoreBadge: $('revScoreBadge'),
    recorderName: $('revRecorderName'),
    guesserName: $('revGuesserName'),
    promptBox: $('revPromptBox'),
    promptText: $('revPromptText'),
    btnHoldPrompt: $('revBtnHoldPrompt'),
    btnSwapPrompt: $('revBtnSwapPrompt'),
    customPromptInput: $('revCustomPromptInput'),
    btnUseCustom: $('revBtnUseCustom'),
    btnRecordOrig: $('revBtnRecordOrig'),
    recOrigTimer: $('revRecOrigTimer'),
    stage2Box: $('revStage2Box'),
    btnPlayReversed: $('revBtnPlayReversed'),
    btnPlaySlowRev: $('revBtnPlaySlowRev'),
    btnRecordMimic: $('revBtnRecordMimic'),
    recMimicTimer: $('revRecMimicTimer'),
    mimicPlaybackRow: $('revMimicPlaybackRow'),
    btnPlayMimicForward: $('revBtnPlayMimicForward'),
    btnPlayMimicRaw: $('revBtnPlayMimicRaw'),
    stage3Box: $('revStage3Box'),
    btnRevealPrompt: $('revBtnRevealPrompt'),
    revealAnswerBox: $('revRevealAnswerBox'),
    revealedPhraseText: $('revRevealedPhraseText'),
    btnPlayOrigForward: $('revBtnPlayOrigForward'),
    btnScoredWin: $('revBtnScoredWin'),
    btnScoredMiss: $('revBtnScoredMiss'),
    btnExit: $('revBtnExit'),
  };

  let audioCtx = null;
  let activeSource = null;
  let mediaStream = null;
  let mediaRecorder = null;
  let recChunks = [];
  let recTimerId = null;
  let recStartMs = 0;
  let recordingTarget = null; // 'orig' | 'mimic' | null

  let deck = [];
  let roundNum = 0;
  let turnIndex = 0;
  let currentPrompt = null;
  let promptRevealed = false;
  let origForwardBuf = null;
  let origReversedBuf = null;
  let mimicForwardBuf = null; // החיקוי אחרי שהפכנו אותו בחזרה קדימה!
  let mimicRawBuf = null;

  function stopPlayback() {
    if (activeSource) {
      try {
        activeSource.stop();
        activeSource.disconnect();
      } catch {
        // ignore
      }
      activeSource = null;
    }
  }

  function stopMicStream() {
    if (recTimerId) {
      clearInterval(recTimerId);
      recTimerId = null;
    }
    if (mediaRecorder && mediaRecorder.state === 'recording') {
      try {
        mediaRecorder.stop();
      } catch {
        // ignore
      }
    }
    mediaRecorder = null;
    if (mediaStream) {
      mediaStream.getTracks().forEach((t) => t.stop());
      mediaStream = null;
    }
    recordingTarget = null;
    dom.btnRecordOrig?.classList.remove('is-recording');
    dom.btnRecordMimic?.classList.remove('is-recording');
    if (dom.recOrigTimer) dom.recOrigTimer.textContent = '';
    if (dom.recMimicTimer) dom.recMimicTimer.textContent = '';
  }

  function playBuffer(buffer, playbackRate = 1.0, label = '') {
    if (!buffer) {
      feedback.error();
      showToast('עדיין אין הקלטה להשמעה');
      return;
    }
    try {
      stopPlayback();
      audioCtx = getAudioContext(audioCtx);
      const source = audioCtx.createBufferSource();
      source.buffer = buffer;
      source.playbackRate.value = playbackRate;
      source.connect(audioCtx.destination);
      source.onended = () => {
        if (activeSource === source) activeSource = null;
      };
      activeSource = source;
      source.start(0);
      if (label) showToast(label, 1400);
    } catch {
      feedback.error();
      showToast('שגיאה בהשמעת האודיו');
    }
  }

  function getActivePair() {
    const players = state.players;
    if (players.length === 0) {
      return { recorder: { name: 'מקליט' }, guesser: { name: 'מנחש' } };
    }
    if (players.length === 1) {
      return { recorder: players[0], guesser: players[0] };
    }
    const recorder = players[turnIndex % players.length];
    const guesser = players[(turnIndex + 1) % players.length];
    return { recorder, guesser };
  }

  function drawNextPrompt() {
    const cat = state.settings.reverseCategory || 'all';
    if (deck.length === 0) {
      const pool = cat === 'all' ? REVERSE_PACK : REVERSE_PACK.filter((x) => x.cat === cat);
      deck = shuffle(pool.length > 0 ? pool : REVERSE_PACK);
    }
    currentPrompt = deck.pop();
  }

  function updatePromptMask(peeking = false) {
    if (!currentPrompt) return;
    const show = peeking || promptRevealed;
    dom.promptText.textContent = show ? `״${currentPrompt.text}״` : '🔒 החזק למטה להצצה במשפט הסודי';
    dom.promptBox.classList.toggle('is-revealed', show);
  }

  function renderTurn() {
    const { recorder, guesser } = getActivePair();
    const catMeta = REVERSE_CATEGORIES.find((c) => c.id === (state.settings.reverseCategory || 'all'));
    dom.roundBadge.textContent = `סיבוב #${roundNum} • ${catMeta ? `${catMeta.emoji} ${catMeta.name}` : '🎙️ רוורס'}`;
    dom.scoreBadge.textContent = `🏆 ${state.scores[guesser.name]?.points || 0} נק׳ ל${guesser.name}`;
    dom.recorderName.textContent = recorder.name;
    dom.guesserName.textContent = guesser.name;
    dom.customPromptInput.value = '';

    updatePromptMask(false);

    dom.btnRecordOrig.textContent = origReversedBuf ? '🔄 הקלט מחדש את המשפט' : '🎙️ לחץ להקלטת המשפט';
    dom.stage2Box.classList.toggle('hidden', !origReversedBuf);
    dom.stage3Box.classList.toggle('hidden', !origReversedBuf);
    dom.mimicPlaybackRow.classList.toggle('hidden', !mimicForwardBuf);
    dom.btnRecordMimic.textContent = mimicForwardBuf
      ? '🔄 הקלט חיקוי מחדש'
      : '🎙️ הקלט חיקוי בהפוך! (אתגר סבן 😂)';

    dom.revealAnswerBox.classList.toggle('hidden', !promptRevealed);
    dom.btnRevealPrompt.classList.toggle('hidden', promptRevealed);
    dom.revealedPhraseText.textContent = currentPrompt ? `״${currentPrompt.text}״` : '';
  }

  function startNewTurn() {
    stopPlayback();
    stopMicStream();
    roundNum += 1;
    promptRevealed = false;
    origForwardBuf = null;
    origReversedBuf = null;
    mimicForwardBuf = null;
    mimicRawBuf = null;
    drawNextPrompt();
    renderTurn();
  }

  async function toggleRecording(target) {
    // אם כבר מקליטים לאותו יעד — עוצרים ומעבדים
    if (recordingTarget === target && mediaRecorder && mediaRecorder.state === 'recording') {
      mediaRecorder.stop();
      return;
    }

    // אם מקליטים ליעד אחר — נעצור קודם
    if (recordingTarget) {
      stopMicStream();
    }

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      feedback.error();
      showToast('הדפדפן לא מאפשר גישה למיקרופון (נדרש HTTPS או localhost)', 3600);
      return;
    }

    stopPlayback();

    try {
      audioCtx = getAudioContext(audioCtx);
      mediaStream = await navigator.mediaDevices.getUserMedia({
        audio: {
          echoCancellation: true,
          noiseSuppression: true,
          autoGainControl: true,
        },
      });

      const mimeType = pickSupportedMimeType();
      recChunks = [];
      mediaRecorder = mimeType
        ? new MediaRecorder(mediaStream, { mimeType })
        : new MediaRecorder(mediaStream);

      recordingTarget = target;
      recStartMs = Date.now();
      const btn = target === 'orig' ? dom.btnRecordOrig : dom.btnRecordMimic;
      const timerEl = target === 'orig' ? dom.recOrigTimer : dom.recMimicTimer;

      btn.classList.add('is-recording');
      btn.textContent = '⏹️ עצור הקלטה';
      timerEl.textContent = '🔴 מקליט... 0.0 שנ׳';
      feedback.tap();

      recTimerId = setInterval(() => {
        const secs = (Date.now() - recStartMs) / 1000;
        timerEl.textContent = `🔴 מקליט... ${secs.toFixed(1)} שנ׳`;
        if (secs >= 12) {
          if (mediaRecorder && mediaRecorder.state === 'recording') {
            mediaRecorder.stop();
          }
        }
      }, 100);

      mediaRecorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) recChunks.push(ev.data);
      };

      mediaRecorder.onstop = async () => {
        const chunks = recChunks.slice();
        const usedMime = mediaRecorder?.mimeType || mimeType || 'audio/webm';
        const finishedTarget = target;
        stopMicStream();

        if (chunks.length === 0) {
          feedback.error();
          showToast('ההקלטה הייתה קצרה מדי — נסו שוב');
          renderTurn();
          return;
        }

        try {
          const blob = new Blob(chunks, { type: usedMime });
          const ab = await blob.arrayBuffer();
          audioCtx = getAudioContext(audioCtx);
          const decoded = await decodeAudioBlob(audioCtx, ab);
          const { forwardBuf, reversedBuf } = trimAndReverseAudioBuffer(audioCtx, decoded);

          if (finishedTarget === 'orig') {
            origForwardBuf = forwardBuf;
            origReversedBuf = reversedBuf;
            mimicForwardBuf = null;
            mimicRawBuf = null;
            feedback.nextPlayer();
            renderTurn();
            showToast('⏪ הוקלט והתהפך! העבירו למנחש להאזנה', 2200);
          } else {
            mimicRawBuf = forwardBuf;
            mimicForwardBuf = reversedBuf;
            feedback.gavelSold();
            renderTurn();
            showToast('⏩ החיקוי התהפך בחזרה! לחצו להשמעה 😂', 2400);
          }
        } catch {
          feedback.error();
          showToast('לא הצלחנו לעבד את ההקלטה — נסו להקליט שוב למשך 1–2 שניות לפחות', 3200);
          renderTurn();
        }
      };

      mediaRecorder.start(100);
    } catch (err) {
      stopMicStream();
      feedback.error();
      const msg =
        err?.name === 'NotAllowedError' || err?.name === 'PermissionDeniedError'
          ? 'אין הרשאת מיקרופון — אשרו גישה למיקרופון בהגדרות הדפדפן 🎙️'
          : 'לא נמצא מיקרופון זמין במכשיר';
      showToast(msg, 3600);
      renderTurn();
    }
  }

  // Bind events once
  if (dom.btnHoldPrompt) {
    const startPeek = (e) => {
      if (e && e.cancelable) e.preventDefault();
      updatePromptMask(true);
      feedback.reveal();
    };
    const endPeek = () => {
      if (!promptRevealed) updatePromptMask(false);
    };
    dom.btnHoldPrompt.addEventListener('pointerdown', startPeek);
    dom.btnHoldPrompt.addEventListener('pointerup', endPeek);
    dom.btnHoldPrompt.addEventListener('pointercancel', endPeek);
    dom.btnHoldPrompt.addEventListener('pointerleave', endPeek);
    dom.btnHoldPrompt.addEventListener('contextmenu', (e) => e.preventDefault());
  }

  dom.btnSwapPrompt?.addEventListener('click', () => {
    if (recordingTarget) return;
    drawNextPrompt();
    promptRevealed = false;
    origForwardBuf = null;
    origReversedBuf = null;
    mimicForwardBuf = null;
    mimicRawBuf = null;
    feedback.tap();
    renderTurn();
    showToast('הוגרל משפט סודי חדש 🔀', 1500);
  });

  dom.btnUseCustom?.addEventListener('click', () => {
    const val = dom.customPromptInput.value.trim();
    if (!val) {
      feedback.error();
      showToast('כתבו קודם משפט או מילה משלכם');
      return;
    }
    currentPrompt = { id: 'custom', cat: 'custom', text: val };
    dom.customPromptInput.value = '';
    promptRevealed = false;
    origForwardBuf = null;
    origReversedBuf = null;
    mimicForwardBuf = null;
    mimicRawBuf = null;
    feedback.tap();
    renderTurn();
    showToast('המשפט שלכם נטען ומוסתר! 🔒', 1800);
  });

  dom.btnRecordOrig?.addEventListener('click', () => toggleRecording('orig'));
  dom.btnRecordMimic?.addEventListener('click', () => toggleRecording('mimic'));

  dom.btnPlayReversed?.addEventListener('click', () => {
    playBuffer(origReversedBuf, 1.0, '⏪ משמיע בהילוך אחורי...');
  });
  dom.btnPlaySlowRev?.addEventListener('click', () => {
    playBuffer(origReversedBuf, 0.78, '🐌 משמיע בהילוך אחורי איטי...');
  });
  dom.btnPlayMimicForward?.addEventListener('click', () => {
    playBuffer(mimicForwardBuf, 1.0, '⏩ משמיע את החיקוי הפוך בחזרה!');
  });
  dom.btnPlayMimicRaw?.addEventListener('click', () => {
    playBuffer(mimicRawBuf, 1.0, '🗣️ משמיע איך נשמע החיקוי עצמו');
  });
  dom.btnPlayOrigForward?.addEventListener('click', () => {
    playBuffer(origForwardBuf, 1.0, '▶️ משמיע את ההקלטה המקורית');
  });

  dom.btnRevealPrompt?.addEventListener('click', () => {
    promptRevealed = true;
    feedback.reveal();
    renderTurn();
  });

  dom.btnScoredWin?.addEventListener('click', () => {
    const { guesser } = getActivePair();
    addScore(state, guesser.name, 2);
    persist();
    feedback.winCivilians();
    if (launchConfetti) launchConfetti();
    showToast(`🎉 כל הכבוד ${guesser.name}! +2 נק׳`, 2000);
    turnIndex += 1;
    startNewTurn();
  });

  dom.btnScoredMiss?.addEventListener('click', () => {
    feedback.dramatic(false);
    showToast('לא נורא — עוברים לזוג הבא! 🎙️', 1700);
    turnIndex += 1;
    startNewTurn();
  });

  dom.btnExit?.addEventListener('click', () => {
    stop();
    feedback.tap();
    onExit();
  });

  function start() {
    deck = [];
    roundNum = 0;
    turnIndex = 0;
    startNewTurn();
    switchScreen('reverse');
  }

  function stop() {
    stopPlayback();
    stopMicStream();
  }

  return { start, stop };
}

// ============================================================
// 2. 🏆 דירוג עיוור (BLIND RANKING 1–5 / 1–10)
// ============================================================
export function createBlindRankController({
  state,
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
  let placed = []; // Array(totalSlots).fill(null)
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

  function getActiveRankerName() {
    if (!state.players || state.players.length === 0) return 'המדרג/ת';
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
                ? 'מקום 1 — הכי טוב! (לחץ לנעילה)'
                : isLast
                ? `מקום ${rankNum} — הכי גרוע (לחץ לנעילה)`
                : `מקום ${rankNum} — פנוי`
            }</span>
            <span class="br-slot-state">${isFilled ? '🔒' : '👆'}</span>
          </button>`;
      })
      .join('');
  }

  function startRound(forceRandomCat = false) {
    activeCat = pickCategory(forceRandomCat);
    totalSlots = Number(state.settings.blindRankSize) === 10 ? 10 : 5;
    const pool = shuffle(activeCat.items);
    totalSlots = Math.min(totalSlots, pool.length);
    queue = pool.slice(0, totalSlots);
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
        // fallback to clipboard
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
    turnPlayerIdx = 0;
    startRound(false);
    switchScreen('blindrank');
  }

  function stop() {}

  return { start, stop };
}

// ============================================================
// 3. 💰 כמה זה עולה בישראל? (PRICE GUESS ₪)
// ============================================================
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
    itemEmoji: $('pgItemEmoji'),
    itemName: $('pgItemName'),
    inputsList: $('pgInputsList'),
    btnReveal: $('pgBtnReveal'),
    resultCard: $('pgResultCard'),
    realPriceVal: $('pgRealPriceVal'),
    realPriceNote: $('pgRealPriceNote'),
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
  let sessionPoints = {}; // { playerName: number }

  function formatNis(n) {
    return `${Number(n).toLocaleString('he-IL')} ₪`;
  }

  function renderPlayItem() {
    const item = itemsQueue[roundIdx];
    const catNames = { food: '🥙 אוכל וסופר', tech: '📱 טכנולוגיה וקניות', life: '🇮🇱 חיים בישראל' };

    dom.playStage.classList.remove('hidden');
    dom.finalStage.classList.add('hidden');
    dom.progressBadge.textContent = `פריט ${roundIdx + 1} מתוך ${totalRounds}`;
    dom.catBadge.textContent = catNames[item.cat] || '💰 בישראל';
    dom.itemEmoji.textContent = item.emoji;
    dom.itemName.textContent = item.name;

    dom.resultCard.classList.add('hidden');
    dom.btnReveal.classList.remove('hidden');
    dom.inputsList.classList.remove('hidden');

    dom.inputsList.innerHTML = state.players
      .map(
        (p) => `
        <div class="pg-guess-row">
          <label class="pg-player-label" for="pgInput_${escapeHtml(p.id)}">${escapeHtml(p.name)}</label>
          <div class="pg-input-wrap">
            <input
              type="number"
              inputmode="decimal"
              min="0"
              step="any"
              class="pg-price-input"
              id="pgInput_${escapeHtml(p.id)}"
              data-pg-player-id="${escapeHtml(p.id)}"
              data-pg-player-name="${escapeHtml(p.name)}"
              placeholder="ניחוש..."
            />
            <span class="pg-nis-unit">₪</span>
          </div>
        </div>`
      )
      .join('');
  }

  function revealCurrentPrice() {
    if (revealed) return;
    const item = itemsQueue[roundIdx];
    const inputs = Array.from(dom.inputsList.querySelectorAll('.pg-price-input'));
    const guesses = inputs
      .map((inp) => {
        const raw = inp.value.trim();
        if (raw === '') return null;
        const val = Number(raw);
        if (!Number.isFinite(val) || val < 0) return null;
        return {
          playerId: inp.dataset.pgPlayerId,
          playerName: inp.dataset.pgPlayerName,
          guess: val,
        };
      })
      .filter(Boolean);

    if (guesses.length === 0) {
      feedback.error();
      showToast('הזינו לפחות ניחוש אחד בשקלים כדי לחשוף את המחיר! 💰');
      return;
    }

    revealed = true;
    const scored = scorePriceGuesses(item.price, guesses);
    let anyBullseye = false;

    scored.forEach((entry) => {
      if (entry.points > 0) {
        addScore(state, entry.playerName, entry.points);
        sessionPoints[entry.playerName] = (sessionPoints[entry.playerName] || 0) + entry.points;
      }
      if (entry.isBullseye) anyBullseye = true;
    });
    persist();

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
              <div class="pg-rank-sub">ניחש/ה ${formatNis(entry.guess)} · ${diffLabel}</div>
            </div>
            ${entry.badge ? `<span class="badge badge-warning">${entry.badge}</span>` : ''}
          </div>`;
      })
      .join('');

    dom.btnNextItem.textContent =
      roundIdx + 1 >= totalRounds ? '🏆 לתוצאות המשחק!' : 'לפריט הבא ←';

    if (anyBullseye) {
      feedback.winCivilians();
      if (launchConfetti) launchConfetti();
    } else {
      feedback.gavelSold();
    }
  }

  function showFinalPodium() {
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

    feedback.winCivilians();
    if (launchConfetti) launchConfetti();
  }

  dom.btnReveal?.addEventListener('click', revealCurrentPrice);

  dom.btnNextItem?.addEventListener('click', () => {
    feedback.nextPlayer();
    if (roundIdx + 1 >= totalRounds) {
      showFinalPodium();
    } else {
      roundIdx += 1;
      revealed = false;
      renderPlayItem();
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
    const cat = state.settings.priceGuessCategory || 'all';
    const pool = cat === 'all' ? PRICE_GUESS_ITEMS : PRICE_GUESS_ITEMS.filter((x) => x.cat === cat);
    const shuffled = shuffle(pool.length > 0 ? pool : PRICE_GUESS_ITEMS);
    totalRounds = Math.min(Number(state.settings.priceGuessRounds) === 8 ? 8 : 5, shuffled.length);
    itemsQueue = shuffled.slice(0, totalRounds);
    roundIdx = 0;
    revealed = false;
    sessionPoints = {};
    renderPlayItem();
    switchScreen('priceguess');
  }

  function stop() {}

  return { start, stop };
}
