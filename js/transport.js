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
    return {
      playerId: assignment.playerId,
      playerName: assignment.playerName,
      mode: round.mode,
      isImpostor: assignment.isImpostor,
      isBlind: assignment.isBlind,
      word: assignment.word || null,
      location: assignment.location || null,
      role: assignment.role || null,
      category: round.item.category,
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
