/**
 * חדר למשחק בכמה טלפונים (WebRTC ישיר בין הטלפונים דרך PeerJS — בלי שרת משלנו).
 *
 * עקרונות:
 * - לכל טלפון יש מזהה קבוע (token). מי שהתנתק וחזר מזוהה לפיו ומקבל בחזרה את אותו מקום ואותו קלף.
 * - המארח מחזיק את האמת. בכל שינוי הוא שולח לכל אורח מצב מלא (STATE) עם הקלף של אותו אורח בלבד,
 *   ולכן אורח שחוזר באמצע מקבל מיד את התמונה המלאה.
 * - פרטי החדר נשמרים בטלפון, כך שגם רענון אצל המארח פותח מחדש את אותו קוד חדר.
 */
const PEERJS_SRC = './js/vendor/peerjs.min.js';
const PEER_PREFIX = 'hamithaze-rm-';
const PROTOCOL = 2;
const MAX_PLAYERS = 12;

const TOKEN_KEY = 'hamithaze_guest_token';
const HOST_KEY = 'hamithaze_room_host_v1';
const GUEST_KEY = 'hamithaze_room_guest_v1';

const PING_MS = 5000;
const STALE_MS = 16000;
// חדר ישן מזה לא נפתח מעצמו
const ROOM_MAX_AGE_MS = 12 * 60 * 60 * 1000;
const MAX_ATTEMPTS = 60;
const RETRY_DELAYS = [600, 1500, 2500, 4000, 6000, 8000];

let peerJsLoadPromise = null;

function loadPeerJs() {
  if (window.Peer) return Promise.resolve(window.Peer);
  if (!peerJsLoadPromise) {
    peerJsLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = PEERJS_SRC;
      script.async = true;
      script.onload = () =>
        window.Peer ? resolve(window.Peer) : reject(new Error('רכיב החדר נטען אך לא זמין'));
      script.onerror = () => {
        peerJsLoadPromise = null;
        reject(new Error('לא הצלחנו לטעון את רכיב החדר. בדקו את החיבור לאינטרנט.'));
      };
      document.head.appendChild(script);
    });
  }
  return peerJsLoadPromise;
}

function randomToken() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
}

function randomRoomCode() {
  return String(1000 + Math.floor(Math.random() * 9000));
}

function readJson(key) {
  try {
    return JSON.parse(localStorage.getItem(key) || 'null');
  } catch {
    return null;
  }
}

function writeJson(key, value) {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify({ ...value, savedAt: Date.now() }));
  } catch {
    // אחסון חסום — החדר עובד, רק בלי חזרה אחרי רענון
  }
}

function readFresh(key) {
  const saved = readJson(key);
  return saved?.code && Date.now() - (saved.savedAt || 0) < ROOM_MAX_AGE_MS ? saved : null;
}

function getDeviceToken() {
  let token = null;
  try {
    token = localStorage.getItem(TOKEN_KEY);
    if (!token) {
      token = randomToken();
      localStorage.setItem(TOKEN_KEY, token);
    }
  } catch {
    token = token || randomToken();
  }
  return token;
}

const cleanName = (name, fallback) => String(name || '').trim().slice(0, 22) || fallback;

function safeSend(conn, payload) {
  if (!conn || !conn.open) return false;
  try {
    conn.send(payload);
    return true;
  } catch {
    return false;
  }
}

export class MultiPhoneRoomManager {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.reset();
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) this.wake();
    });
    window.addEventListener('online', () => this.wake());
    // סגירה מסודרת: הצד השני יודע מיד, וקוד החדר מתפנה לפתיחה מחדש אחרי רענון
    window.addEventListener('pagehide', (e) => {
      if (!e.persisted && this.peer) this.peer.destroy();
    });
  }

  reset() {
    this.role = null; // 'host' | 'guest' | null
    this.roomCode = null;
    this.peer = null;
    this.online = false; // מארח: רשום בשרת הקישור. אורח: מחובר למארח.
    this.hostName = '';
    this.hostToken = null;
    this.guestName = '';
    this.myPlayerId = null;
    this.guests = new Map(); // id -> { id, token, name, conn, lastSeen, viewed }
    this.hostConn = null;
    this.hostLastSeen = 0;
    this.lastState = null;
    this.attempt = 0;
    this.epoch = (this.epoch || 0) + 1; // מבטל טיימרים ואירועים של חיבורים קודמים
    clearTimeout(this.retryTimer);
    clearInterval(this.pingTimer);
  }

  isHost() {
    return this.role === 'host';
  }

  isGuest() {
    return this.role === 'guest';
  }

  getJoinUrl() {
    return `${window.location.origin}${window.location.pathname}?room=${encodeURIComponent(this.roomCode || '')}`;
  }

  /** יש להפעיל כשהמסך חוזר לחזית או כשהרשת חוזרת. */
  wake() {
    this.attempt = 0;
    if (this.isHost() && !this.online) this._retryHost(true);
    if (this.isGuest() && !this.online) this._scheduleGuestRetry(true);
  }

  // ============================================================
  // מארח
  // ============================================================
  async createHostRoom(hostName) {
    this.destroy();
    await loadPeerJs();
    let lastError = null;
    for (let i = 0; i < 4; i += 1) {
      this.reset();
      this.role = 'host';
      this.roomCode = randomRoomCode();
      this.hostToken = randomToken();
      this.hostName = cleanName(hostName, 'מארח');
      this.myPlayerId = 'host_self';
      this.connecting = true;
      try {
        await this._openHostPeer();
        this._startHostPing();
        this._persistHost();
        this._rosterChanged();
        return { roomCode: this.roomCode, joinUrl: this.getJoinUrl() };
      } catch (err) {
        lastError = err;
        if (err.type !== 'unavailable-id') break; // קוד תפוס — מנסים קוד אחר
      } finally {
        this.connecting = false;
      }
    }
    this.destroy();
    throw new Error(
      lastError?.type === 'timeout'
        ? 'פתיחת החדר ארכה יותר מדי זמן. בדקו את החיבור לאינטרנט ונסו שוב.'
        : 'לא הצלחנו לפתוח חדר. בדקו את החיבור לאינטרנט ונסו שוב.'
    );
  }

  hasSavedHostRoom() {
    return Boolean(readFresh(HOST_KEY));
  }

  /** אחרי רענון אצל המארח: אותו קוד, אותם אורחים. ההתחברות עצמה ברקע. */
  resumeHostRoom() {
    const saved = readFresh(HOST_KEY);
    if (!saved) return false;
    this.reset();
    this.role = 'host';
    this.roomCode = saved.code;
    this.hostToken = saved.token;
    this.hostName = cleanName(saved.hostName, 'מארח');
    this.myPlayerId = 'host_self';
    for (const g of saved.guests || []) {
      this.guests.set(g.id, { ...g, conn: null, lastSeen: 0, viewed: Boolean(g.viewed) });
    }
    this._startHostPing();
    this._retryHost(true);
    return true;
  }

  async _openHostPeer() {
    const Peer = await loadPeerJs();
    const epoch = this.epoch;
    return new Promise((resolve, reject) => {
      const peer = new Peer(`${PEER_PREFIX}${this.roomCode}`, { debug: 0, token: this.hostToken });
      this.peer = peer;
      let settled = false;
      const fail = (type) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        peer.destroy();
        reject(Object.assign(new Error(type), { type }));
      };
      const timeout = setTimeout(() => fail('timeout'), 12000);

      peer.on('open', () => {
        if (epoch !== this.epoch) return peer.destroy();
        clearTimeout(timeout);
        settled = true;
        this.attempt = 0;
        this._setOnline(true);
        resolve();
      });
      peer.on('connection', (conn) => {
        if (epoch === this.epoch) this._acceptGuest(conn);
      });
      peer.on('disconnected', () => {
        // נותק רק שרת הקישור; אורחים מחוברים ממשיכים. נרשמים מחדש כדי שאחרים יוכלו לחזור.
        if (!settled || epoch !== this.epoch || peer.destroyed || this.peer !== peer) return;
        this._setOnline(false);
        this._retryHost();
      });
      peer.on('error', (err) => {
        fail(err.type || 'network');
      });
    });
  }

  _retryHost(now = false) {
    if (!this.isHost()) return;
    clearTimeout(this.retryTimer);
    const epoch = this.epoch;
    const delay = now ? 0 : RETRY_DELAYS[Math.min(this.attempt, RETRY_DELAYS.length - 1)];
    this.retryTimer = setTimeout(async () => {
      if (epoch !== this.epoch || this.online || this.connecting) return;
      this.attempt += 1;
      this.connecting = true;
      try {
        const alive = this.peer && !this.peer.destroyed;
        if (alive && this.peer.disconnected) {
          const peer = this.peer;
          peer.reconnect();
          await new Promise((r) => setTimeout(r, 3000));
          if (epoch === this.epoch && peer.open && !peer.disconnected) this._setOnline(true);
        } else if (!alive) {
          await this._openHostPeer();
        }
      } catch {
        // ננסה שוב
      } finally {
        this.connecting = false;
      }
      if (epoch === this.epoch && !this.online && this.attempt < MAX_ATTEMPTS) this._retryHost();
    }, delay);
  }

  _setOnline(value) {
    if (this.online === value) return;
    this.online = value;
    this.cb.onConnection?.(value);
  }

  _startHostPing() {
    const epoch = this.epoch;
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (epoch !== this.epoch) return;
      let changed = false;
      for (const g of this.guests.values()) {
        if (!g.conn) continue;
        safeSend(g.conn, { type: 'PING' });
        if (!g.conn.open || Date.now() - g.lastSeen > STALE_MS) {
          const { conn } = g;
          g.conn = null;
          changed = true;
          try {
            conn.close();
          } catch {
            // כבר סגור
          }
        }
      }
      if (changed) this._rosterChanged();
    }, PING_MS);
  }

  _persistHost() {
    if (!this.isHost()) return;
    writeJson(HOST_KEY, {
      code: this.roomCode,
      token: this.hostToken,
      hostName: this.hostName,
      guests: [...this.guests.values()].map(({ id, token, name, viewed }) => ({ id, token, name, viewed })),
    });
  }

  _uniqueName(name, exceptId) {
    const taken = new Set([this.hostName, ...[...this.guests.values()].filter((g) => g.id !== exceptId).map((g) => g.name)]);
    if (!taken.has(name)) return name;
    let n = 2;
    while (taken.has(`${name.slice(0, 19)} ${n}`)) n += 1;
    return `${name.slice(0, 19)} ${n}`;
  }

  _acceptGuest(conn) {
    let guest = null;

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'JOIN') {
        const token = typeof msg.token === 'string' && msg.token ? msg.token.slice(0, 64) : randomToken();
        guest = [...this.guests.values()].find((g) => g.token === token) || null;
        if (!guest) {
          if (this.guests.size + 1 >= MAX_PLAYERS) {
            safeSend(conn, { type: 'REJECTED', reason: 'החדר מלא (עד 12 שחקנים).' });
            setTimeout(() => conn.close(), 400);
            return;
          }
          const id = `guest_${randomToken().slice(0, 10)}`;
          guest = { id, token, name: this._uniqueName(cleanName(msg.name, 'אורח')), viewed: false, conn: null };
          this.guests.set(id, guest);
        } else if (msg.name && !this.cb.isInRound?.(guest.id)) {
          guest.name = this._uniqueName(cleanName(msg.name, guest.name), guest.id);
        }
        const previous = guest.conn;
        guest.conn = conn;
        guest.lastSeen = Date.now();
        if (previous && previous !== conn) previous.close();
        safeSend(conn, {
          type: 'JOIN_OK',
          v: PROTOCOL,
          playerId: guest.id,
          name: guest.name,
          roomCode: this.roomCode,
        });
        this._rosterChanged();
        return;
      }

      if (!guest || guest.conn !== conn) return;
      guest.lastSeen = Date.now();

      if (msg.type === 'CARD_VIEWED') {
        if (guest.viewed) return;
        guest.viewed = true;
        this._persistHost();
        this.cb.onGuestViewed?.(guest.id);
      } else if (msg.type === 'SUBMIT_ANSWER') {
        this.cb.onGuestAnswer?.(guest.id, String(msg.answer || '').trim().slice(0, 60), msg.roundId);
      } else if (msg.type === 'SUBMIT_VOTE') {
        this.cb.onGuestVote?.(guest.id, String(msg.targetId || ''), msg.voteId);
      } else if (msg.type === 'LEAVE') {
        guest.conn = null;
        // באמצע סיבוב שומרים את המקום, כדי שאפשר יהיה להתחרט ולחזור לאותו קלף
        if (!this.cb.isInRound?.(guest.id)) this.guests.delete(guest.id);
        this._rosterChanged();
      }
    });

    const dropped = () => {
      if (guest && guest.conn === conn) {
        guest.conn = null;
        this._rosterChanged();
      }
    };
    conn.on('close', dropped);
    conn.on('error', dropped);
  }

  /** כל מי שבחדר, כולל מנותקים זמנית. */
  getAllRoomPlayers() {
    if (!this.isHost()) return [];
    return [
      { id: 'host_self', name: this.hostName, isHost: true, connected: true, viewed: false },
      ...[...this.guests.values()].map((g) => ({
        id: g.id,
        name: g.name,
        isHost: false,
        connected: Boolean(g.conn && g.conn.open),
        viewed: g.viewed,
      })),
    ];
  }

  getConnectedPlayers() {
    return this.getAllRoomPlayers().filter((p) => p.connected);
  }

  removeGuest(id) {
    const g = this.guests.get(id);
    if (!g) return;
    safeSend(g.conn, { type: 'REMOVED' });
    const { conn } = g;
    this.guests.delete(id);
    setTimeout(() => conn?.close(), 400);
    this._rosterChanged();
  }

  resetViewed() {
    for (const g of this.guests.values()) g.viewed = false;
    this._persistHost();
  }

  _rosterChanged() {
    this._persistHost();
    this.cb.onRosterChange?.();
    this.pushState();
  }

  /** שולח לכל אורח מחובר את המצב המלא שלו (הקלף של אחרים לעולם לא נשלח). */
  pushState() {
    if (!this.isHost()) return;
    const roster = this.getAllRoomPlayers().map(({ id, name, isHost, connected }) => ({ id, name, isHost, connected }));
    for (const g of this.guests.values()) {
      if (g.conn?.open) {
        safeSend(g.conn, { type: 'STATE', roster, ...(this.cb.buildGuestState?.(g.id) || { phase: 'lobby' }) });
      }
    }
  }

  // ============================================================
  // אורח
  // ============================================================
  getSavedGuestRoom() {
    return readFresh(GUEST_KEY);
  }

  async joinRoom(code, playerName) {
    const cleanCode = String(code || '').replace(/\D/g, '').slice(0, 4);
    if (cleanCode.length !== 4) throw new Error('נא להזין קוד חדר בן 4 ספרות.');
    const name = cleanName(playerName, '');
    if (!name) throw new Error('נא להזין את השם שלך לפני ההצטרפות.');

    this.destroy();
    this.role = 'guest';
    this.roomCode = cleanCode;
    this.guestName = name;
    this.connecting = true;
    try {
      await this._connectToHost();
    } catch (err) {
      const message =
        err.type === 'rejected'
          ? err.message
          : err.type === 'peer-unavailable' || err.type === 'timeout'
          ? 'לא נמצא חדר פעיל עם הקוד הזה. ודאו שהמארח פתח את החדר.'
          : 'לא ניתן להתחבר לחדר כרגע — בדקו את הקוד ואת החיבור לאינטרנט.';
      this.reset();
      throw new Error(message);
    } finally {
      this.connecting = false;
    }
  }

  /** אחרי רענון אצל אורח: מציגים מיד את המצב האחרון ומתחברים ברקע. */
  resumeGuestRoom() {
    const saved = this.getSavedGuestRoom();
    if (!saved) return false;
    this.reset();
    this.role = 'guest';
    this.roomCode = saved.code;
    this.guestName = saved.name;
    this.myPlayerId = saved.playerId;
    this.lastState = saved.state || null;
    this._scheduleGuestRetry(true);
    return true;
  }

  _persistGuest() {
    writeJson(GUEST_KEY, {
      code: this.roomCode,
      name: this.guestName,
      playerId: this.myPlayerId,
      state: this.lastState,
    });
  }

  async _connectToHost() {
    const Peer = await loadPeerJs();
    const epoch = this.epoch;
    if (this.peer) this.peer.destroy();

    return new Promise((resolve, reject) => {
      const peer = new Peer({ debug: 0 });
      this.peer = peer;
      let settled = false;
      const fail = (type, message) => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        peer.destroy();
        reject(Object.assign(new Error(message || type), { type }));
      };
      const timeout = setTimeout(() => fail('timeout'), 12000);
      peer.on('error', (err) => fail(err.type || 'network'));

      peer.on('open', () => {
        if (settled) return;
        const conn = peer.connect(`${PEER_PREFIX}${this.roomCode}`, { reliable: true });
        conn.on('open', () => conn.send({ type: 'JOIN', v: PROTOCOL, token: getDeviceToken(), name: this.guestName }));

        const dropped = () => {
          if (!settled) return fail('closed');
          if (epoch !== this.epoch || this.hostConn !== conn) return;
          this.hostConn = null;
          this._setOnline(false);
          this._scheduleGuestRetry();
        };
        conn.on('close', dropped);
        conn.on('error', dropped);

        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (epoch !== this.epoch) return conn.close();
          this.hostLastSeen = Date.now();

          if (msg.type === 'PING') {
            safeSend(conn, { type: 'PONG' });
          } else if (msg.type === 'JOIN_OK') {
            if (msg.v !== PROTOCOL) {
              return fail('rejected', 'אצל המארח רצה גרסה ישנה — בקשו לרענן את הדף ולפתוח חדר מחדש.');
            }
            settled = true;
            clearTimeout(timeout);
            this.hostConn = conn;
            this.guestName = msg.name;
            this.myPlayerId = msg.playerId;
            this.attempt = 0;
            this._persistGuest();
            this._setOnline(true);
            this._startGuestWatch();
            resolve();
          } else if (msg.type === 'REJECTED') {
            fail('rejected', msg.reason);
          } else if (msg.type === 'STATE') {
            this.lastState = msg;
            this._persistGuest();
            this.cb.onState?.(msg);
          } else if (msg.type === 'CLOSED' || msg.type === 'REMOVED') {
            this.destroy();
            this.cb.onEnded?.(msg.type === 'CLOSED' ? 'המארח סגר את החדר' : 'המארח הסיר אותך מהחדר');
          }
        });
      });
    });
  }

  _startGuestWatch() {
    const epoch = this.epoch;
    clearInterval(this.pingTimer);
    this.pingTimer = setInterval(() => {
      if (epoch !== this.epoch || !this.hostConn || document.hidden) return;
      if (this.hostConn.open && Date.now() - this.hostLastSeen < STALE_MS) return;
      const conn = this.hostConn;
      this.hostConn = null;
      this._setOnline(false);
      conn.close();
      this._scheduleGuestRetry(true);
    }, PING_MS);
  }

  _scheduleGuestRetry(now = false) {
    if (!this.isGuest()) return;
    clearTimeout(this.retryTimer);
    const epoch = this.epoch;
    const delay = now ? 0 : RETRY_DELAYS[Math.min(this.attempt, RETRY_DELAYS.length - 1)];
    this.retryTimer = setTimeout(async () => {
      if (epoch !== this.epoch || this.online || this.connecting) return;
      this.attempt += 1;
      this.connecting = true;
      let rejected = null;
      try {
        await this._connectToHost();
      } catch (err) {
        if (err.type === 'rejected') rejected = err.message;
      } finally {
        this.connecting = false;
      }
      if (epoch !== this.epoch) return;
      if (rejected) {
        this.destroy();
        this.cb.onEnded?.(rejected);
      } else if (!this.online && this.attempt < MAX_ATTEMPTS) {
        this._scheduleGuestRetry();
      }
    }, delay);
  }

  sendToHost(payload) {
    return safeSend(this.hostConn, payload);
  }

  // ============================================================
  // יציאה יזומה (אורח עוזב / מארח סוגר). ניתוק רגיל לא עובר כאן.
  // ============================================================
  destroy() {
    const { peer, role } = this;
    if (role === 'host') {
      for (const g of this.guests.values()) safeSend(g.conn, { type: 'CLOSED' });
      writeJson(HOST_KEY, null);
    } else if (role === 'guest') {
      safeSend(this.hostConn, { type: 'LEAVE' });
      writeJson(GUEST_KEY, null);
    }
    this.reset();
    this.connecting = false;
    if (peer && !peer.destroyed) setTimeout(() => peer.destroy(), role ? 400 : 0);
  }
}
