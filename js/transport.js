/**
 * שכבת תקשורת (Transport Abstraction) שמפרידה בין לוגיקת המשחק לדרך שבה שחקנים מקבלים מידע.
 *
 * ב-MVP: LocalPassAndPlayTransport (טלפון אחד שעובר מיד ליד).
 * בעתיד: ניתן להוסיף RoomCodeTransport (WebSocket / Firebase / WebRTC) עם קוד חדר בן 4 אותיות
 * כך שכל שחקן יקבל את הקלף האישי שלו ישירות לטלפון שלו בלי לשנות את engine.js!
 */
export class LocalPassAndPlayTransport {
  constructor() {
    this.type = 'local';
    this.listeners = new Set();
  }

  subscribe(handler) {
    this.listeners.add(handler);
    return () => this.listeners.delete(handler);
  }

  emit(eventType, payload = {}) {
    const event = { type: eventType, payload, timestamp: Date.now() };
    for (const handler of this.listeners) {
      handler(event);
    }
  }

  /**
   * מחזיר רק את המידע הפרטי המותר לצפייה עבור שחקן ספציפי (שימושי גם במעבר לרשת).
   */
  getPrivateCardForPlayer(round, playerId) {
    const assignment = round.assignments.find((a) => a.playerId === playerId);
    if (!assignment) return null;

    const showFellows =
      Boolean(round.options?.impostorsKnowEachOther) &&
      assignment.isImpostor &&
      assignment.isBlind;

    const fellowImpostors = showFellows
      ? round.assignments
          .filter((a) => a.isImpostor && a.playerId !== playerId)
          .map((a) => a.playerName)
      : [];

    const showCategoryHint =
      round.mode === 'undercover' &&
      assignment.isImpostor &&
      assignment.isBlind &&
      Boolean(round.options?.blindCategoryHint);

    return {
      playerId: assignment.playerId,
      playerName: assignment.playerName,
      mode: round.mode,
      isImpostor: assignment.isImpostor,
      isBlind: assignment.isBlind,
      word: assignment.word || null,
      question: assignment.question || null,
      location: assignment.location || null,
      role: assignment.role || null,
      category: round.item.category,
      showCategoryHint,
      fellowImpostors,
    };
  }
}

/**
 * שלד מתועד להרחבה עתידית של מצב מרובה טלפונים עם קוד חדר.
 */
export class RoomTransportStub {
  constructor(roomCode) {
    this.type = 'room';
    this.roomCode = roomCode;
  }

  async connect() {
    throw new Error('מצב מרובה טלפונים עם קוד חדר יתווסף בגרסה הבאה.');
  }
}
