/**
 * מנהל חדרים אופציונלי למשחק בכמה טלפונים (WebRTC Peer-to-Peer דרך PeerJS — ללא שרת בתשלום!).
 *
 * נטען בעצלנות (Lazy Load) רק כשהמשתמש בוחר "כמה טלפונים" או נכנס עם קישור ?room=XXXX,
 * כך שמצב "טלפון אחד" נשאר 100% אופליין ומהיר בלי שום בקשת רשת!
 */

const PEERJS_CDN = 'https://unpkg.com/peerjs@1.5.4/dist/peerjs.min.js';
const PEER_PREFIX = 'hamithaze-rm-';

let peerJsLoadPromise = null;

function loadPeerJs() {
  if (typeof window !== 'undefined' && window.Peer) {
    return Promise.resolve(window.Peer);
  }
  if (!peerJsLoadPromise) {
    peerJsLoadPromise = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = PEERJS_CDN;
      script.async = true;
      script.onload = () => {
        if (window.Peer) resolve(window.Peer);
        else reject(new Error('PeerJS נטען אך לא זמין'));
      };
      script.onerror = () => {
        peerJsLoadPromise = null;
        reject(new Error('נדרש חיבור אינטרנט כדי לפתוח או להצטרף לחדר מרובה טלפונים.'));
      };
      document.head.appendChild(script);
    });
  }
  return peerJsLoadPromise;
}

function randomRoomCode() {
  return String(1000 + Math.floor(Math.random() * 9000));
}

export class MultiPhoneRoomManager {
  constructor(callbacks = {}) {
    this.cb = callbacks;
    this.role = null; // 'host' | 'guest' | null
    this.roomCode = null;
    this.peer = null;
    this.hostName = '';
    this.guestName = '';
    this.myPlayerId = null;

    // Host state: Map<playerId, { id, name, conn, viewed, answer, vote }>
    this.guests = new Map();
    // Guest state
    this.hostConn = null;
  }

  isActive() {
    return Boolean(this.role && this.peer && !this.peer.destroyed);
  }

  isHost() {
    return this.role === 'host' && this.isActive();
  }

  isGuest() {
    return this.role === 'guest' && this.isActive();
  }

  getJoinUrl() {
    const base = `${window.location.origin}${window.location.pathname}`;
    return `${base}?room=${encodeURIComponent(this.roomCode || '')}`;
  }

  getAllRoomPlayers() {
    if (!this.isHost()) return [];
    const list = [{ id: 'host_self', name: this.hostName || 'מארח', isHost: true, connected: true }];
    for (const g of this.guests.values()) {
      list.push({
        id: g.id,
        name: g.name,
        isHost: false,
        connected: Boolean(g.conn && g.conn.open),
        viewed: Boolean(g.viewed),
        answer: g.answer || '',
        vote: g.vote || null,
      });
    }
    return list;
  }

  async createHostRoom(hostName) {
    this.destroy();
    const Peer = await loadPeerJs();
    const code = randomRoomCode();
    this.hostName = (hostName || '').trim() || 'מארח';

    return new Promise((resolve, reject) => {
      const peer = new Peer(`${PEER_PREFIX}${code}`, { debug: 0 });
      let settled = false;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          peer.destroy();
          reject(new Error('פתיחת החדר ארכה יותר מדי זמן. בדוק חיבור אינטרנט ונסה שוב.'));
        }
      }, 12000);

      peer.on('open', () => {
        if (settled) return;
        settled = true;
        clearTimeout(timeout);
        this.peer = peer;
        this.role = 'host';
        this.roomCode = code;
        this.myPlayerId = 'host_self';
        this.guests.clear();
        this._emitHostRoster();
        resolve({ roomCode: code, joinUrl: this.getJoinUrl() });
      });

      peer.on('connection', (conn) => {
        this._handleIncomingGuest(conn);
      });

      peer.on('error', (err) => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          reject(new Error(`שגיאת חיבור לחדר (${err.type || err.message})`));
        } else {
          this.cb.onError?.(`שגיאת רשת בחדר: ${err.type || err.message}`);
        }
      });
    });
  }

  _handleIncomingGuest(conn) {
    let guestId = null;

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;

      if (msg.type === 'JOIN') {
        const cleanName = String(msg.name || '').trim().slice(0, 22) || 'אורח';
        guestId = `guest_${conn.peer.slice(-6)}_${Math.random().toString(36).slice(2, 5)}`;
        this.guests.set(guestId, {
          id: guestId,
          name: cleanName,
          conn,
          viewed: false,
          answer: '',
          vote: null,
        });
        conn.send({
          type: 'JOIN_OK',
          playerId: guestId,
          roomCode: this.roomCode,
          roster: this._publicRoster(),
        });
        this._emitHostRoster();
        return;
      }

      if (!guestId || !this.guests.has(guestId)) return;
      const g = this.guests.get(guestId);

      if (msg.type === 'CARD_VIEWED') {
        g.viewed = true;
        this.cb.onGuestUpdate?.(guestId, { viewed: true });
      } else if (msg.type === 'SUBMIT_ANSWER') {
        g.answer = String(msg.answer || '').trim().slice(0, 60);
        this.cb.onGuestAnswer?.(guestId, g.answer);
      } else if (msg.type === 'SUBMIT_VOTE') {
        g.vote = msg.targetId || null;
        this.cb.onGuestVote?.(guestId, g.vote);
      }
    });

    conn.on('close', () => {
      if (guestId && this.guests.has(guestId)) {
        this.guests.delete(guestId);
        this._emitHostRoster();
      }
    });
  }

  _publicRoster() {
    return this.getAllRoomPlayers().map((p) => ({
      id: p.id,
      name: p.name,
      isHost: p.isHost,
    }));
  }

  _emitHostRoster() {
    const roster = this._publicRoster();
    this._broadcast({ type: 'ROSTER', roster });
    this.cb.onRosterChange?.(roster);
  }

  _broadcast(payload) {
    for (const g of this.guests.values()) {
      if (g.conn && g.conn.open) {
        try {
          g.conn.send(payload);
        } catch {
          // ignore closed peer
        }
      }
    }
  }

  sendPrivateCardsForRound(round, transport) {
    if (!this.isHost()) return;
    for (const g of this.guests.values()) {
      g.viewed = false;
      g.answer = '';
      g.vote = null;
      const card = transport.getPrivateCardForPlayer(round, g.id);
      if (card && g.conn && g.conn.open) {
        g.conn.send({
          type: 'PRIVATE_CARD',
          roundId: round.id,
          card,
        });
      }
    }
  }

  broadcastDiscussion(round) {
    if (!this.isHost()) return;
    const starter = round.assignments.find((a) => a.playerId === round.starterPlayerId);
    this._broadcast({
      type: 'DISCUSSION',
      mode: round.mode,
      starterName: starter ? starter.playerName : '',
      realQuestion: round.mode === 'questions' ? round.secret.civilianQuestion : null,
      answers:
        round.mode === 'questions'
          ? round.assignments.map((a) => ({ name: a.playerName, answer: a.answer || '' }))
          : [],
      poolLocations: round.mode === 'spyfall' ? round.poolLocations : [],
    });
  }

  broadcastVoting(alivePlayers) {
    if (!this.isHost()) return;
    for (const g of this.guests.values()) g.vote = null;
    this._broadcast({
      type: 'VOTING',
      alive: alivePlayers.map((a) => ({ id: a.playerId, name: a.playerName })),
    });
  }

  broadcastSummary(round) {
    if (!this.isHost()) return;
    this._broadcast({
      type: 'SUMMARY',
      winner: round.winner,
      mode: round.mode,
      secret: round.secret,
      impostors: round.assignments.filter((a) => a.isImpostor).map((a) => a.playerName),
    });
  }

  broadcastLobbyReturn() {
    if (!this.isHost()) return;
    this._broadcast({ type: 'RETURN_LOBBY', roster: this._publicRoster() });
  }

  // ---- Guest methods ----
  async joinRoom(code, playerName) {
    this.destroy();
    const cleanCode = String(code || '').replace(/\D/g, '').slice(0, 4);
    if (cleanCode.length !== 4) {
      throw new Error('נא להזין קוד חדר בן 4 ספרות.');
    }
    const cleanName = String(playerName || '').trim().slice(0, 22);
    if (!cleanName) {
      throw new Error('נא להזין את השם שלך לפני ההצטרפות.');
    }

    const Peer = await loadPeerJs();

    return new Promise((resolve, reject) => {
      const peer = new Peer(undefined, { debug: 0 });
      let settled = false;

      const timeout = setTimeout(() => {
        if (!settled) {
          settled = true;
          peer.destroy();
          reject(new Error('לא נמצא חדר פעיל עם הקוד הזה. ודא שהמארח פתח את החדר.'));
        }
      }, 12000);

      peer.on('open', () => {
        const conn = peer.connect(`${PEER_PREFIX}${cleanCode}`, { reliable: true });
        conn.on('open', () => {
          conn.send({ type: 'JOIN', name: cleanName });
        });

        conn.on('data', (msg) => {
          if (!msg || typeof msg !== 'object') return;
          if (msg.type === 'JOIN_OK' && !settled) {
            settled = true;
            clearTimeout(timeout);
            this.peer = peer;
            this.hostConn = conn;
            this.role = 'guest';
            this.roomCode = cleanCode;
            this.guestName = cleanName;
            this.myPlayerId = msg.playerId;
            resolve({ playerId: msg.playerId, roomCode: cleanCode, roster: msg.roster || [] });
            return;
          }
          this.cb.onHostMessage?.(msg);
        });

        conn.on('close', () => {
          if (settled) {
            this.cb.onDisconnected?.();
          }
        });

        conn.on('error', () => {
          if (!settled) {
            settled = true;
            clearTimeout(timeout);
            peer.destroy();
            reject(new Error('החיבור למארח נכשל.'));
          }
        });
      });

      peer.on('error', () => {
        if (!settled) {
          settled = true;
          clearTimeout(timeout);
          peer.destroy();
          reject(new Error('לא ניתן להתחבר לחדר כרגע — בדוק את הקוד וחיבור האינטרנט.'));
        }
      });
    });
  }

  sendToHost(payload) {
    if (this.hostConn && this.hostConn.open) {
      this.hostConn.send(payload);
    }
  }

  destroy() {
    try {
      for (const g of this.guests.values()) {
        try { g.conn?.close(); } catch {}
      }
      this.guests.clear();
      try { this.hostConn?.close(); } catch {}
      this.hostConn = null;
      if (this.peer && !this.peer.destroyed) this.peer.destroy();
    } catch {
      // ignore
    }
    this.peer = null;
    this.role = null;
    this.roomCode = null;
    this.myPlayerId = null;
  }
}
