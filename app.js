const QUESTION_TIME = 15; // segundos por pregunta

const OST_TRACKS = {
  menu: "./OST/The Regal Waltz.mp3",
  game: "./OST/Neon Heist.mp3"
};

const AudioManager = {
  tracks: {},
  fadeTimers: {},
  currentKey: null,
  muted: false,
  volume: 0.35,
  fadeDuration: 700,
  initialized: false,

  init() {
    if (this.initialized) return;
    Object.entries(OST_TRACKS).forEach(([key, src]) => {
      const audio = new Audio(encodeURI(decodeURI(src)));
      audio.loop = true;
      audio.preload = "auto";
      audio.volume = 0;
      this.tracks[key] = audio;
    });

    try {
      this.muted = localStorage.getItem("trivia_ost_muted") === "1";
    } catch (_) {
      this.muted = false;
    }

    this.initialized = true;
    this.updateButton();
  },

  clearFade(key) {
    if (this.fadeTimers[key]) {
      clearInterval(this.fadeTimers[key]);
      delete this.fadeTimers[key];
    }
  },

  clearAllFades() {
    Object.keys(this.fadeTimers).forEach((key) => this.clearFade(key));
  },

  fadeTo(key, targetVolume, duration = this.fadeDuration, { pauseAtEnd = false, resetOnPause = false } = {}) {
    const audio = this.tracks[key];
    if (!audio) return;

    this.clearFade(key);
    const clampedTarget = Math.max(0, Math.min(1, targetVolume));
    const startVolume = Number.isFinite(audio.volume) ? audio.volume : 0;
    const delta = clampedTarget - startVolume;

    if (duration <= 0 || Math.abs(delta) < 0.005) {
      audio.volume = clampedTarget;
      if (pauseAtEnd && clampedTarget === 0) {
        audio.pause();
        if (resetOnPause) audio.currentTime = 0;
      }
      return;
    }

    const steps = Math.max(1, Math.round(duration / 35));
    const stepTime = duration / steps;
    let currentStep = 0;

    this.fadeTimers[key] = setInterval(() => {
      currentStep += 1;
      const progress = Math.min(1, currentStep / steps);
      const eased = 1 - Math.pow(1 - progress, 2);
      audio.volume = Math.max(0, Math.min(1, startVolume + delta * eased));

      if (progress >= 1) {
        this.clearFade(key);
        if (pauseAtEnd && clampedTarget === 0) {
          audio.pause();
          if (resetOnPause) audio.currentTime = 0;
        }
      }
    }, stepTime);
  },

  async playTrack(key, { instant = false } = {}) {
    this.init();
    const target = this.tracks[key];
    if (!target) return;

    const previousKey = this.currentKey;
    this.currentKey = key;

    if (this.muted) {
      this.clearAllFades();
      Object.values(this.tracks).forEach((audio) => {
        audio.pause();
        audio.volume = 0;
      });
      return;
    }

    if (previousKey && previousKey !== key) {
      this.fadeTo(previousKey, 0, instant ? 0 : this.fadeDuration, {
        pauseAtEnd: true,
        resetOnPause: false
      });
    }

    if (target.paused) {
      target.volume = 0;
      try {
        await target.play();
      } catch (_) {
        return;
      }
    }

    this.fadeTo(key, this.volume, instant ? 0 : this.fadeDuration);
  },

  toggleMute() {
    this.init();
    this.muted = !this.muted;
    try {
      localStorage.setItem("trivia_ost_muted", this.muted ? "1" : "0");
    } catch (_) {}

    if (this.muted) {
      this.clearAllFades();
      Object.values(this.tracks).forEach((audio) => {
        audio.pause();
        audio.volume = 0;
      });
    } else if (this.currentKey) {
      this.playTrack(this.currentKey, { instant: true });
      this.fadeTo(this.currentKey, this.volume, 450);
    }
    this.updateButton();
  },

  retryUnlock() {
    if (!this.initialized || this.muted || !this.currentKey) return;
    const active = this.tracks[this.currentKey];
    if (active && active.paused) {
      active.volume = 0;
      active
        .play()
        .then(() => this.fadeTo(this.currentKey, this.volume, 500))
        .catch(() => {});
    }
  },

  updateButton() {
    const btn = document.getElementById("btn-audio-toggle");
    if (!btn) return;
    btn.textContent = this.muted ? "🔇 Silencio" : "🔊 Música";
    btn.classList.toggle("muted", this.muted);
  }
};

const SUBJECT_FILES = {
  matematicas: "./questions/matematicas.json",
  historia: "./questions/historia.json",
  ciencias: "./questions/ciencias.json",
  tecnologia: "./questions/tecnologia.json",
  anime: "./questions/anime.json",
  videojuegos: "./questions/videojuegos.json",
  peliculas: "./questions/peliculas.json"
};

const SUBJECT_LABELS = {
  todas: "Todas (Mixto)",
  matematicas: "Matemáticas",
  historia: "Historia",
  ciencias: "Ciencias",
  tecnologia: "Tecnología",
  anime: "Anime",
  videojuegos: "Videojuegos",
  peliculas: "Películas"
};

const DIFFICULTY_ORDER = {
  facil: 1,
  media: 2,
  dificil: 3
};

const FALLBACK_QUESTIONS = [
  {
    id: "mat-001",
    subject: "matematicas",
    difficulty: "facil",
    question: "¿Cuánto es 2 + 2?",
    options: ["3", "4", "5", "6"],
    answerIndex: 1
  },
  {
    id: "mat-036",
    subject: "matematicas",
    difficulty: "media",
    question: "¿Cuánto es 12 × 8 - 16?",
    options: ["72", "80", "84", "96"],
    answerIndex: 1
  },
  {
    id: "mat-071",
    subject: "matematicas",
    difficulty: "dificil",
    question: "¿Cuál es la derivada de f(x) = x³ + 4x² - 2x + 7?",
    options: ["3x² + 8x - 2", "x² + 8x - 2", "3x² + 4x - 2", "3x³ + 8x² - 2"],
    answerIndex: 0
  }
];

const FIREBASE_CONFIG = {
  enabled: true,
  databaseURL: "https://triviaversus-default-rtdb.firebaseio.com"
};

const STORAGE_KEYS = {
  ownerId: "trivia_owner_id",
  playerName: "trivia_player_name",
  claimedSlug: "trivia_claimed_name_slug",
  personalRecords: "trivia_personal_records_v2",
  rankingVisible: "trivia_ranking_visible"
};

function normalizeNameSlug(name) {
  return String(name || "")
    .trim()
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "")
    .slice(0, 24);
}

function getOwnerId() {
  try {
    let id = localStorage.getItem(STORAGE_KEYS.ownerId);
    if (!id) {
      id = `own_${Math.random().toString(36).slice(2, 11)}`;
      localStorage.setItem(STORAGE_KEYS.ownerId, id);
    }
    return id;
  } catch (_) {
    return "own_local";
  }
}

function getSavedPlayerName() {
  try {
    return localStorage.getItem(STORAGE_KEYS.playerName) || "Jugador";
  } catch (_) {
    return "Jugador";
  }
}

function getSavedRankingVisible() {
  try {
    return localStorage.getItem(STORAGE_KEYS.rankingVisible) !== "0";
  } catch (_) {
    return true;
  }
}

function getPersonalRecords() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.personalRecords);
    return raw ? JSON.parse(raw) : { timed: {}, untimed: {} };
  } catch (_) {
    return { timed: {}, untimed: {} };
  }
}

function savePersonalRecord(bucket, subject, runStats) {
  const records = getPersonalRecords();
  if (!records[bucket]) records[bucket] = {};
  const prev = records[bucket][subject] || {
    bestScore: 0,
    bestStreak: 0,
    bestCorrect: 0,
    gamesPlayed: 0,
    updatedAt: 0
  };

  records[bucket][subject] = {
    bestScore: Math.max(prev.bestScore, runStats.score),
    bestStreak: Math.max(prev.bestStreak, runStats.bestStreak),
    bestCorrect: Math.max(prev.bestCorrect, runStats.correctCount),
    gamesPlayed: prev.gamesPlayed + 1,
    updatedAt: Date.now()
  };

  try {
    localStorage.setItem(STORAGE_KEYS.personalRecords, JSON.stringify(records));
  } catch (_) {}
}

const ProfileAndLeaderboard = {
  dbUrl(path = "") {
    const base = FIREBASE_CONFIG.databaseURL.replace(/\/+$/, "");
    return `${base}/${path.replace(/^\/+/, "")}.json`;
  },

  async checkAndClaimName(rawName, { releasePrevious = true } = {}) {
    const cleanName = String(rawName || "").trim().replace(/\s+/g, " ");
    const slug = normalizeNameSlug(cleanName);
    const ownerId = getOwnerId();

    if (cleanName.length < 2 || !slug) {
      return { ok: false, reason: "El nombre debe tener al menos 2 caracteres válidos." };
    }

    if (!FIREBASE_CONFIG.enabled || !FIREBASE_CONFIG.databaseURL) {
      try {
        localStorage.setItem(STORAGE_KEYS.playerName, cleanName);
        localStorage.setItem(STORAGE_KEYS.claimedSlug, slug);
      } catch (_) {}
      return { ok: true, name: cleanName, slug };
    }

    try {
      const res = await fetch(this.dbUrl(`profiles/${slug}`), { cache: "no-store" });
      const existing = res.ok ? await res.json() : null;

      if (existing && existing.ownerId && existing.ownerId !== ownerId) {
        return {
          ok: false,
          reason: `El nombre "${existing.name || cleanName}" ya está en uso por otro jugador.`
        };
      }

      const prevSlug = localStorage.getItem(STORAGE_KEYS.claimedSlug);
      if (releasePrevious && prevSlug && prevSlug !== slug) {
        const prevRes = await fetch(this.dbUrl(`profiles/${prevSlug}`), { cache: "no-store" });
        const prevProfile = prevRes.ok ? await prevRes.json() : null;
        if (prevProfile && prevProfile.ownerId === ownerId) {
          await fetch(this.dbUrl(`profiles/${prevSlug}`), { method: "DELETE" }).catch(() => {});
        }
      }

      await fetch(this.dbUrl(`profiles/${slug}`), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          ownerId,
          updatedAt: Date.now()
        })
      });

      try {
        localStorage.setItem(STORAGE_KEYS.playerName, cleanName);
        localStorage.setItem(STORAGE_KEYS.claimedSlug, slug);
      } catch (_) {}

      return { ok: true, name: cleanName, slug };
    } catch (err) {
      console.warn("Error verificando nombre en Firebase:", err);
      return { ok: false, reason: "No se pudo verificar el nombre en Firebase." };
    }
  },

  async submitGlobalScore(bucket, subject, name, runStats) {
    const cleanName = String(name || "").trim().replace(/\s+/g, " ");
    const slug = normalizeNameSlug(cleanName);
    const ownerId = getOwnerId();
    if (!slug || !FIREBASE_CONFIG.enabled || !FIREBASE_CONFIG.databaseURL) return false;

    const path = `leaderboards/${bucket}/${subject}/${slug}`;
    try {
      const res = await fetch(this.dbUrl(path), { cache: "no-store" });
      const current = res.ok ? await res.json() : null;
      const prevBest = Number(current?.bestScore) || 0;

      if (runStats.score <= prevBest && current) {
        return false;
      }

      await fetch(this.dbUrl(path), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: cleanName,
          ownerId,
          bestScore: Math.max(prevBest, Number(runStats.score) || 0),
          bestStreak: Math.max(Number(current?.bestStreak) || 0, Number(runStats.bestStreak) || 0),
          bestCorrect: Math.max(Number(current?.bestCorrect) || 0, Number(runStats.correctCount) || 0),
          updatedAt: Date.now()
        })
      });
      return true;
    } catch (err) {
      console.warn("Error guardando ranking global:", err);
      return false;
    }
  },

  async fetchGlobalLeaderboard(bucket, subject) {
    if (!FIREBASE_CONFIG.enabled || !FIREBASE_CONFIG.databaseURL) return [];
    try {
      const res = await fetch(this.dbUrl(`leaderboards/${bucket}/${subject}`), { cache: "no-store" });
      if (!res.ok) return [];
      const data = await res.json();
      if (!data || typeof data !== "object") return [];

      return Object.entries(data)
        .map(([slug, entry]) => ({
          slug,
          name: entry?.name || slug,
          bestScore: Number(entry?.bestScore) || 0,
          bestStreak: Number(entry?.bestStreak) || 0,
          ownerId: entry?.ownerId || ""
        }))
        .sort((a, b) => b.bestScore - a.bestScore)
        .slice(0, 10);
    } catch (err) {
      console.warn("Error cargando ranking global:", err);
      return [];
    }
  }
};

const MultiplayerAdapter = {
  roomCode: null,
  lastRoomCode: null,
  playerId: null,
  isHost: false,
  players: [],
  roomStatus: "lobby",
  listeners: [],
  pollTimer: null,
  syncInFlight: false,

  generateCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  },

  getPlayerId() {
    if (!this.playerId) {
      this.playerId = `p_${Math.random().toString(36).slice(2, 9)}`;
    }
    return this.playerId;
  },

  roomUrl(roomCode, path = "") {
    const base = FIREBASE_CONFIG.databaseURL.replace(/\/+$/, "");
    return `${base}/rooms/${roomCode}${path}.json`;
  },

  normalizePlayers(rawPlayers) {
    if (!rawPlayers || typeof rawPlayers !== "object") return [];
    return Object.entries(rawPlayers)
      .filter(([, p]) => p && typeof p === "object")
      .map(([key, p]) => ({
        id: p.id || key,
        name: p.name || "Jugador",
        score: Number(p.score) || 0,
        finished: p.finished === true,
        isHost: p.isHost === true,
        joinedAt: Number(p.joinedAt) || 0,
        updatedAt: Number(p.updatedAt) || 0
      }));
  },

  async fetchRoomSnapshot(code = this.roomCode) {
    if (!FIREBASE_CONFIG.enabled || !FIREBASE_CONFIG.databaseURL || !code) return null;
    const res = await fetch(this.roomUrl(code), { cache: "no-store" });
    if (!res.ok) return null;
    return res.json();
  },

  async refreshRoomNow() {
    if (!FIREBASE_CONFIG.enabled || !FIREBASE_CONFIG.databaseURL || !this.roomCode) {
      return this.players;
    }
    const room = await this.fetchRoomSnapshot(this.roomCode);
    this.handleRoomSnapshot(room);
    return this.players;
  },

  async roomExists(code) {
    const data = await this.fetchRoomSnapshot(code);
    return Boolean(data && data.status !== "closed");
  },

  resetLocalSession() {
    this.lastRoomCode = this.roomCode;
    this.roomCode = null;
    this.isHost = false;
    this.players = [];
    this.roomStatus = "lobby";
    state.remoteGameLaunched = false;
    state.lastRoundId = null;
    state.lastEndReason = "";
  },

  async createRoom(hostName) {
    this.stopPolling();
    this.resetLocalSession();

    const id = this.getPlayerId();
    const host = {
      id,
      name: hostName,
      score: 0,
      finished: false,
      isHost: true,
      joinedAt: Date.now(),
      updatedAt: Date.now()
    };
    let code = this.generateCode();

    if (FIREBASE_CONFIG.enabled && FIREBASE_CONFIG.databaseURL) {
      for (let i = 0; i < 6; i++) {
        if (!(await this.roomExists(code))) break;
        code = this.generateCode();
      }
      const payload = {
        createdAt: Date.now(),
        updatedAt: Date.now(),
        hostId: id,
        roundId: 1,
        status: "lobby",
        players: { [id]: host }
      };
      await fetch(this.roomUrl(code), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      this.roomCode = code;
      this.isHost = true;
      this.roomStatus = "lobby";
      this.players = [host];
      this.bindRoomPolling();
      return { roomCode: code, players: this.players };
    }

    this.roomCode = code;
    this.isHost = true;
    this.roomStatus = "lobby";
    this.players = [host, { id: "bot", name: "Rival (Demo)", score: 0, finished: true, isHost: false }];
    return { roomCode: code, players: this.players };
  },

  async joinRoom(code, playerName) {
    this.stopPolling();
    this.resetLocalSession();

    const cleanCode = code.trim().toUpperCase();
    const id = this.getPlayerId();
    const member = {
      id,
      name: playerName,
      score: 0,
      finished: false,
      isHost: false,
      joinedAt: Date.now(),
      updatedAt: Date.now()
    };

    if (FIREBASE_CONFIG.enabled && FIREBASE_CONFIG.databaseURL) {
      const room = await this.fetchRoomSnapshot(cleanCode);
      if (!room || room.status === "closed") {
        throw new Error("La sala no existe o fue cerrada por el anfitrión.");
      }

      await fetch(this.roomUrl(cleanCode, `/players/${id}`), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(member)
      });
      this.roomCode = cleanCode;
      this.isHost = false;
      this.roomStatus = room.status || "lobby";
      this.players = [...this.normalizePlayers(room.players), member];
      this.bindRoomPolling();
      await this.refreshRoomNow();
      return { roomCode: cleanCode, players: this.players };
    }

    this.roomCode = cleanCode;
    this.isHost = false;
    this.roomStatus = "lobby";
    this.players = [{ id: "host", name: "Anfitrión", score: 0, finished: true, isHost: true }, member];
    return { roomCode: cleanCode, players: this.players };
  },

  async setPlayerMatchState(updates) {
    const id = this.modeLocalId();
    const normalized = {
      ...updates,
      score: updates.score !== undefined ? Number(updates.score) || 0 : undefined,
      finished: updates.finished !== undefined ? updates.finished === true : undefined,
      updatedAt: Date.now()
    };
    Object.keys(normalized).forEach((k) => {
      if (normalized[k] === undefined) delete normalized[k];
    });

    const player = this.players.find((p) => p.id === id);
    if (player) Object.assign(player, normalized);

    if (FIREBASE_CONFIG.enabled && FIREBASE_CONFIG.databaseURL && this.roomCode) {
      try {
        await fetch(this.roomUrl(this.roomCode, `/players/${this.getPlayerId()}`), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(normalized)
        });
        await this.refreshRoomNow();
      } catch (err) {
        console.warn("No se pudo actualizar estado del jugador en Firebase:", err);
      }
    }
  },

  async setRoomStatus(status) {
    if (!this.isHost || !this.roomCode) return;
    if (!FIREBASE_CONFIG.enabled || !FIREBASE_CONFIG.databaseURL) return;
    try {
      await fetch(this.roomUrl(this.roomCode), {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status, updatedAt: Date.now() })
      });
      this.roomStatus = status;
    } catch (err) {
      console.warn("No se pudo actualizar el estado de la sala:", err);
    }
  },

  async setGameStarted(questionIds, subject) {
    if (!this.isHost || !this.roomCode) return;
    if (!FIREBASE_CONFIG.enabled || !FIREBASE_CONFIG.databaseURL) return;

    const latest = await this.fetchRoomSnapshot(this.roomCode);
    const currentPlayers = this.normalizePlayers(latest?.players);
    const sourcePlayers = currentPlayers.length ? currentPlayers : this.players;

    const roundId = Date.now();
    state.lastRoundId = roundId;

    const resetPlayers = {};
    sourcePlayers.forEach((p) => {
      resetPlayers[p.id] = {
        ...p,
        score: 0,
        finished: false,
        updatedAt: roundId
      };
    });

    await fetch(this.roomUrl(this.roomCode), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "playing",
        subject,
        questionIds,
        roundId,
        updatedAt: roundId,
        startedAt: roundId,
        players: resetPlayers
      })
    });
    await this.refreshRoomNow();
  },

  async startNextRound(questionIds, subject) {
    if (!this.isHost || !this.roomCode) return false;
    if (!FIREBASE_CONFIG.enabled || !FIREBASE_CONFIG.databaseURL) return false;

    const latest = await this.fetchRoomSnapshot(this.roomCode);
    if (!latest || latest.status === "closed") return false;

    const latestPlayers = this.normalizePlayers(latest.players);
    if (!latestPlayers.length || !latestPlayers.every((p) => p.finished === true)) {
      this.players = latestPlayers;
      renderWaitingScreen();
      return false;
    }

    const roundId = Date.now();
    state.lastRoundId = roundId;

    const resetPlayers = {};
    latestPlayers.forEach((p) => {
      resetPlayers[p.id] = {
        ...p,
        score: 0,
        finished: false,
        updatedAt: roundId
      };
    });

    await fetch(this.roomUrl(this.roomCode), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "playing",
        subject,
        questionIds,
        roundId,
        updatedAt: roundId,
        startedAt: roundId,
        players: resetPlayers
      })
    });
    await this.refreshRoomNow();
    return true;
  },

  async leaveOrCloseRoom() {
    const code = this.roomCode;
    const id = this.getPlayerId();

    if (FIREBASE_CONFIG.enabled && FIREBASE_CONFIG.databaseURL && code) {
      try {
        if (this.isHost) {
          await fetch(this.roomUrl(code), { method: "DELETE" });
        } else {
          await fetch(this.roomUrl(code, `/players/${id}`), { method: "DELETE" });
        }
      } catch (err) {
        console.warn("Error al cerrar/salir de la sala:", err);
      }
    }

    this.stopPolling();
    this.resetLocalSession();
    if ($("room-code")) $("room-code").value = "";
    if ($("lobby-status")) $("lobby-status").classList.add("hidden");
  },

  async submitAnswer(pointsEarned) {
    const id = this.modeLocalId();
    const player = this.players.find((p) => p.id === id);
    if (player) player.score += pointsEarned;

    if (FIREBASE_CONFIG.enabled && FIREBASE_CONFIG.databaseURL && this.roomCode && player) {
      try {
        await fetch(this.roomUrl(this.roomCode, `/players/${this.getPlayerId()}`), {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            score: Number(player.score) || 0,
            finished: false,
            updatedAt: Date.now()
          })
        });
      } catch (err) {
        console.warn("No se pudo enviar puntaje a Firebase:", err);
      }
      return;
    }

    this.simulateRivalAnswer();
  },

  modeLocalId() {
    return FIREBASE_CONFIG.enabled ? this.getPlayerId() : "local";
  },

  simulateRivalAnswer() {
    const rival = this.players.find((p) => p.id !== "local" && p.id !== this.getPlayerId());
    if (!rival) return;
    if (Math.random() < 0.65) {
      rival.score += 100 + Math.floor(Math.random() * 120);
    }
  },

  on(event, callback) {
    this.listeners.push({ event, callback });
  },

  emit(event, payload) {
    this.listeners
      .filter((l) => l.event === event)
      .forEach((l) => l.callback(payload));
  },

  handleRoomSnapshot(room) {
    if (!room || room.status === "closed") {
      this.stopPolling();
      this.resetLocalSession();
      this.emit("roomClosed", { reason: "El anfitrión cerró la sala." });
      return;
    }
    const list = this.normalizePlayers(room.players);
    if (this.isHost && !list.some((p) => p.id === this.getPlayerId())) {
      this.stopPolling();
      this.resetLocalSession();
      this.emit("roomClosed", { reason: "La sesión de anfitrión finalizó." });
      return;
    }
    this.roomStatus = room.status || "lobby";
    this.players = list;
    this.emit("roomUpdate", { roomCode: this.roomCode, players: this.players, room });
  },

  bindRoomPolling() {
    this.startPolling((room) => this.handleRoomSnapshot(room));
  },

  startPolling(onRoom) {
    this.stopPolling();
    const tick = async () => {
      if (!this.roomCode || !FIREBASE_CONFIG.databaseURL || this.syncInFlight) return;
      this.syncInFlight = true;
      try {
        const room = await this.fetchRoomSnapshot(this.roomCode);
        if (!room && !this.roomCode) return;
        onRoom(room);
      } catch (err) {
        console.warn("Error sincronizando sala Firebase:", err);
      } finally {
        this.syncInFlight = false;
      }
    };
    tick();
    this.pollTimer = setInterval(tick, 1000);
  },

  stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
    this.syncInFlight = false;
  }
};

const state = {
  allQuestions: FALLBACK_QUESTIONS.slice(),
  questionQueue: [],
  currentQuestion: null,
  questionNumber: 0,
  score: 0,
  correctCount: 0,
  streak: 0,
  bestStreak: 0,
  timeLeft: QUESTION_TIME,
  timerId: null,
  answered: false,
  mode: "solo", // "solo" | "solo_zen" | "versus"
  playerName: getSavedPlayerName(),
  nameVerified: false,
  subject: "todas",
  leaderboardTab: "global",
  rankingPreferredVisible: getSavedRankingVisible(),
  remoteGameLaunched: false,
  lastRoundId: null,
  lastEndReason: "",
  resultsShownForRound: false,
  scoresRecordedForRound: false
};

const $ = (id) => document.getElementById(id);

const screens = {
  home: $("screen-home"),
  lobby: $("screen-lobby"),
  game: $("screen-game"),
  waiting: $("screen-waiting"),
  results: $("screen-results")
};

let questionsReady = null;

function isUntimedMode(mode = state.mode) {
  return mode === "solo_zen";
}

function getScoreBucket(mode = state.mode) {
  return isUntimedMode(mode) ? "untimed" : "timed";
}

function applyRankingLayout(visible) {
  const layout = document.querySelector(".page-layout");
  const btn = $("btn-ranking-toggle");
  if (!layout) return;

  layout.classList.toggle("ranking-hidden", !visible);
  if (btn) {
    btn.textContent = visible ? "🏆 Ocultar ranking" : "🏆 Ver ranking";
    btn.classList.toggle("is-off", !visible);
  }
}

function setRankingPreference(visible) {
  state.rankingPreferredVisible = Boolean(visible);
  try {
    localStorage.setItem(STORAGE_KEYS.rankingVisible, state.rankingPreferredVisible ? "1" : "0");
  } catch (_) {}
  applyRankingLayout(state.rankingPreferredVisible);
}

function setNameHint(message, kind = "") {
  const el = $("name-status");
  if (!el) return;
  el.textContent = message;
  el.classList.remove("ok", "error");
  if (kind) el.classList.add(kind);
}

async function ensureNameClaimed(showFeedback = true) {
  const input = $("player-name");
  const candidate = input ? input.value : state.playerName;
  const result = await ProfileAndLeaderboard.checkAndClaimName(candidate, { releasePrevious: true });

  if (!result.ok) {
    state.nameVerified = false;
    if (showFeedback) setNameHint(result.reason, "error");
    return false;
  }

  state.playerName = result.name;
  state.nameVerified = true;
  if (input) input.value = result.name;
  if (showFeedback) setNameHint(`Nombre reservado: "${result.name}".`, "ok");
  return true;
}

async function renderLeaderboard() {
  const bucket = $("lb-mode-select") ? $("lb-mode-select").value : "timed";
  const subject = $("lb-subject-select") ? $("lb-subject-select").value : "todas";
  const listEl = $("leaderboard-list");
  if (!listEl) return;

  const modeLabel = bucket === "untimed" ? "Sin Tiempo" : "Con Tiempo";
  const subjLabel = SUBJECT_LABELS[subject] || subject;

  if (state.leaderboardTab === "personal") {
    const records = getPersonalRecords();
    const rec = records?.[bucket]?.[subject];
    if (!rec || rec.gamesPlayed === 0) {
      listEl.innerHTML = `<p class="muted-small">Aún no tienes partidas en <strong>${modeLabel}</strong> · ${subjLabel}.</p>`;
      return;
    }
    listEl.innerHTML = `
      <div class="ranking-row"><span><strong>Récord</strong> · ${rec.gamesPlayed} partida(s)</span><strong>${rec.bestScore} pts</strong></div>
      <div class="ranking-row"><span>Mejor racha</span><strong>${rec.bestStreak}</strong></div>
      <div class="ranking-row"><span>Máx. aciertos</span><strong>${rec.bestCorrect}</strong></div>
    `;
    return;
  }

  listEl.innerHTML = `<p class="muted-small">Cargando ranking global...</p>`;
  const rows = await ProfileAndLeaderboard.fetchGlobalLeaderboard(bucket, subject);
  if (!rows.length) {
    listEl.innerHTML = `<p class="muted-small">Sin marcas en <strong>${modeLabel}</strong> · ${subjLabel}.</p>`;
    return;
  }

  const myOwner = getOwnerId();
  listEl.innerHTML = rows
    .map((r, i) => {
      const mine = r.ownerId === myOwner ? " (Tú)" : "";
      return `<div class="ranking-row"><span><strong>#${i + 1}</strong> ${r.name}${mine} <small>· racha ${r.bestStreak}</small></span><strong>${r.bestScore} pts</strong></div>`;
    })
    .join("");
}

function areAllVersusPlayersFinished() {
  const players = MultiplayerAdapter.players || [];
  return players.length > 0 && players.every((p) => p.finished === true);
}

function getPendingVersusPlayers() {
  return (MultiplayerAdapter.players || []).filter((p) => p.finished !== true);
}

function showScreen(name) {
  Object.values(screens).forEach((el) => el && el.classList.add("hidden"));
  if (screens[name]) screens[name].classList.remove("hidden");
  syncHostControls();

  if (name === "game") {
    applyRankingLayout(false);
    AudioManager.playTrack("game");
  } else {
    applyRankingLayout(state.rankingPreferredVisible);
    if (name === "home") {
      renderLeaderboard();
    }
    AudioManager.playTrack("menu");
  }
}

function setPlayButtonsEnabled(enabled) {
  if ($("btn-solo")) $("btn-solo").disabled = !enabled;
  if ($("btn-solo-zen")) $("btn-solo-zen").disabled = !enabled;
  if ($("btn-start-versus")) $("btn-start-versus").disabled = !enabled || !MultiplayerAdapter.isHost;
}

function setStatusNote(message, isWarn = false) {
  const el = $("data-status");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("warn", isWarn);
}

function syncHostControls() {
  const isVersus = state.mode === "versus" || (screens.lobby && !screens.lobby.classList.contains("hidden"));
  const isHost = MultiplayerAdapter.isHost;

  const btnStart = $("btn-start-versus");
  const lobbyWait = $("lobby-wait-msg");
  const btnBack = $("btn-back-home");
  if (btnStart && lobbyWait) {
    if (isHost) {
      btnStart.classList.remove("hidden");
      btnStart.disabled = !MultiplayerAdapter.roomCode;
      lobbyWait.classList.add("hidden");
      if (btnBack) btnBack.textContent = "← Cerrar sala y volver";
    } else {
      btnStart.classList.add("hidden");
      lobbyWait.classList.remove("hidden");
      if (btnBack) btnBack.textContent = "← Salir de la sala";
    }
  }

  const btnWaitingLeave = $("btn-waiting-leave");
  if (btnWaitingLeave) {
    btnWaitingLeave.textContent = isHost ? "Cerrar sala y volver" : "Salir de la sala";
  }

  const btnReplay = $("btn-replay");
  const resultsWait = $("results-wait-msg");
  const btnHome = $("btn-home");
  if (btnReplay && resultsWait) {
    if (!isVersus) {
      btnReplay.classList.remove("hidden");
      btnReplay.disabled = false;
      btnReplay.textContent = "Jugar de nuevo";
      resultsWait.classList.add("hidden");
      if (btnHome) btnHome.textContent = "Cambiar modo / materia";
    } else if (isHost) {
      btnReplay.classList.remove("hidden");
      btnReplay.disabled = false;
      btnReplay.textContent = "Iniciar nueva ronda";
      resultsWait.classList.add("hidden");
      if (btnHome) btnHome.textContent = "Cerrar sala";
    } else {
      btnReplay.classList.add("hidden");
      btnReplay.disabled = true;
      resultsWait.classList.remove("hidden");
      resultsWait.textContent = "Esperando a que el anfitrión decida si iniciar otra ronda o cerrar la sala...";
      if (btnHome) btnHome.textContent = "Salir de la sala";
    }
  }
}

function shuffle(arr) {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

async function loadQuestions() {
  setPlayButtonsEnabled(false);
  setStatusNote("Cargando archivos de asignaturas...");

  const entries = Object.entries(SUBJECT_FILES);
  const loaded = [];
  const missing = [];

  await Promise.all(
    entries.map(async ([subject, url]) => {
      try {
        const res = await fetch(url, { cache: "no-store" });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const data = await res.json();
        if (!Array.isArray(data) || data.length === 0) throw new Error("Vacío");
        data.forEach((q) => loaded.push({ ...q, subject: q.subject || subject }));
      } catch (err) {
        missing.push(SUBJECT_LABELS[subject] || subject);
      }
    })
  );

  if (loaded.length > 0) {
    state.allQuestions = loaded;
    if (missing.length > 0) {
      setStatusNote(
        `Cargadas ${loaded.length} preguntas. Pendientes por crear: ${missing.join(", ")}.`,
        true
      );
    } else {
      setStatusNote(`Banco completo: ${loaded.length} preguntas en 7 materias.`);
    }
  } else {
    state.allQuestions = FALLBACK_QUESTIONS.slice();
    setStatusNote(
      "No se encontraron archivos en ./questions/*.json; usando respaldo temporal.",
      true
    );
  }

  if ($("btn-solo")) $("btn-solo").disabled = false;
  if ($("btn-solo-zen")) $("btn-solo-zen").disabled = false;
  syncHostControls();
}

function getSubjectPool(subject) {
  const basePool = state.allQuestions.length ? state.allQuestions : FALLBACK_QUESTIONS;
  if (subject === "todas") return basePool;
  const filtered = basePool.filter((q) => q.subject === subject);
  return filtered.length ? filtered : basePool;
}

function buildProgressiveQueue(pool) {
  const easy = shuffle(pool.filter((q) => q.difficulty === "facil"));
  const medium = shuffle(pool.filter((q) => q.difficulty === "media"));
  const hard = shuffle(pool.filter((q) => q.difficulty === "dificil"));
  const other = shuffle(pool.filter((q) => !DIFFICULTY_ORDER[q.difficulty]));

  // Orden ascendente: fáciles -> medias -> difíciles -> sin etiqueta
  return [...easy, ...medium, ...hard, ...other];
}

function refillQuestionQueue(subject, forcedIds = null) {
  const pool = getSubjectPool(subject);
  if (Array.isArray(forcedIds) && forcedIds.length) {
    const map = new Map(pool.map((q, idx) => [q.id ?? idx, q]));
    const picked = forcedIds.map((id) => map.get(id)).filter(Boolean);
    if (picked.length) {
      state.questionQueue = buildProgressiveQueue(picked);
      return;
    }
  }
  state.questionQueue = buildProgressiveQueue(pool);
}

function nextQuestionFromQueue() {
  if (!state.questionQueue.length) {
    refillQuestionQueue(state.subject);
  }
  return state.questionQueue.shift() || null;
}

async function startGame(mode, forcedIds = null) {
  try {
    if (mode === "solo" || mode === "solo_zen" || (mode === "versus" && !forcedIds)) {
      const nameOk = await ensureNameClaimed(true);
      if (!nameOk) return;
    }

    if (!state.allQuestions.length && questionsReady) {
      await questionsReady;
    }

    state.mode = mode;
    state.subject = $("subject-select") ? $("subject-select").value : "todas";

    refillQuestionQueue(state.subject, forcedIds);
    state.currentQuestion = null;
    state.questionNumber = 0;
    state.score = 0;
    state.correctCount = 0;
    state.streak = 0;
    state.bestStreak = 0;
    state.lastEndReason = "";
    state.resultsShownForRound = false;
    state.scoresRecordedForRound = false;

    if (mode === "versus") {
      if (!FIREBASE_CONFIG.enabled) {
        const localPlayer = MultiplayerAdapter.players.find((p) => p.id === "local");
        if (localPlayer) localPlayer.name = state.playerName;
        MultiplayerAdapter.players.forEach((p) => {
          p.score = 0;
          p.finished = false;
        });
      } else if (MultiplayerAdapter.isHost && !forcedIds) {
        const pool = getSubjectPool(state.subject);
        const ids = pool.map((q, i) => q.id ?? i);
        await MultiplayerAdapter.setGameStarted(ids, state.subject);
      } else {
        await MultiplayerAdapter.setPlayerMatchState({ score: 0, finished: false });
      }
    }

    const badge = $("mode-badge");
    if (badge) {
      if (mode === "versus") {
        badge.textContent = `Versus · ${MultiplayerAdapter.roomCode || "DEMO"}`;
      } else if (mode === "solo_zen") {
        badge.textContent = "Sin Tiempo ∞";
      } else {
        badge.textContent = "Con Tiempo";
      }
      badge.classList.remove("hidden");
    }

    showScreen("game");
    renderQuestion();
  } catch (err) {
    console.error("Error al iniciar partida:", err);
    setStatusNote("No se pudo iniciar la partida. Revisa la consola (F12).", true);
    showScreen("home");
  }
}

function renderVersusBar() {
  const bar = $("versus-scoreboard");
  if (!bar) return;
  if (state.mode !== "versus") {
    bar.classList.add("hidden");
    return;
  }
  bar.classList.remove("hidden");
  bar.innerHTML = MultiplayerAdapter.players
    .map((p) => {
      const stateTag = p.finished === true ? " · listo" : " · jugando";
      return `<span><strong>${p.name}${p.isHost ? " 👑" : ""}:</strong> ${p.score} pts${stateTag}</span>`;
    })
    .join("");
}

function renderQuestion() {
  clearInterval(state.timerId);
  state.answered = false;
  state.timeLeft = QUESTION_TIME;

  const q = nextQuestionFromQueue();
  state.currentQuestion = q;
  if (!q) {
    endGame("Sin preguntas disponibles.");
    return;
  }

  state.questionNumber += 1;

  const diffText = q.difficulty ? ` · ${q.difficulty}` : "";
  $("hud-progress").textContent = `#${state.questionNumber}`;
  $("hud-score").textContent = state.score;
  $("hud-streak").textContent = state.streak;
  $("question-subject").textContent = `${SUBJECT_LABELS[q.subject] || q.subject}${diffText}`;
  $("question-text").textContent = q.question;
  $("feedback-box").classList.add("hidden");

  renderVersusBar();

  const container = $("options-container");
  container.innerHTML = "";
  q.options.forEach((opt, idx) => {
    const btn = document.createElement("button");
    btn.className = "option-btn";
    btn.textContent = opt;
    btn.addEventListener("click", () => handleAnswer(idx));
    container.appendChild(btn);
  });

  if (isUntimedMode()) {
    $("hud-timer").textContent = "∞";
    const fill = $("timer-fill");
    fill.style.width = "100%";
    fill.style.background = "var(--primary)";
  } else {
    updateTimerUI();
    state.timerId = setInterval(() => {
      state.timeLeft = Math.max(0, state.timeLeft - 0.1);
      updateTimerUI();
      if (state.timeLeft <= 0) {
        clearInterval(state.timerId);
        handleAnswer(-1);
      }
    }, 100);
  }
}

function updateTimerUI() {
  const secs = Math.ceil(state.timeLeft);
  $("hud-timer").textContent = `${secs}s`;
  const fill = $("timer-fill");
  const pct = (state.timeLeft / QUESTION_TIME) * 100;
  fill.style.width = `${pct}%`;
  fill.style.background =
    pct > 50 ? "var(--primary)" : pct > 25 ? "var(--warning)" : "var(--wrong)";
}

async function handleAnswer(selectedIndex) {
  if (state.answered) return;
  state.answered = true;
  clearInterval(state.timerId);

  const q = state.currentQuestion;
  const buttons = document.querySelectorAll(".option-btn");
  buttons.forEach((btn) => {
    btn.disabled = true;
  });

  const timedOut = !isUntimedMode() && selectedIndex === -1;
  const isCorrect = !timedOut && selectedIndex === q.answerIndex;

  const feedback = $("feedback-box");
  feedback.classList.remove("hidden");

  let earned = 0;
  let endReason = "";

  if (isCorrect) {
    if (buttons[selectedIndex]) buttons[selectedIndex].classList.add("correct");
    const speedBonus = isUntimedMode() ? 0 : Math.round((state.timeLeft / QUESTION_TIME) * 100);
    state.streak += 1;
    state.bestStreak = Math.max(state.bestStreak, state.streak);
    const streakBonus = (state.streak - 1) * 20;
    earned = 100 + speedBonus + streakBonus;
    state.score += earned;
    state.correctCount += 1;
    feedback.textContent = isUntimedMode()
      ? `¡Correcto! +${earned} pts (base 100, racha +${streakBonus}).`
      : `¡Correcto! +${earned} pts (base 100, rapidez +${speedBonus}, racha +${streakBonus}).`;
  } else {
    if (!timedOut && buttons[selectedIndex]) {
      buttons[selectedIndex].classList.add("wrong");
    }
    state.streak = 0;
    endReason = timedOut ? "Se agotó el tiempo." : "Respuesta incorrecta.";
    feedback.textContent = `${endReason} Fin de la partida.`;
  }

  if (state.mode === "versus") {
    await MultiplayerAdapter.submitAnswer(earned);
    renderVersusBar();
  }

  $("hud-score").textContent = state.score;
  $("hud-streak").textContent = state.streak;

  setTimeout(() => {
    if (!isCorrect) {
      endGame(endReason);
      return;
    }
    renderQuestion();
  }, 1500);
}

function renderWaitingScreen() {
  const players = MultiplayerAdapter.players || [];
  const pending = getPendingVersusPlayers();
  const myId = MultiplayerAdapter.modeLocalId();

  $("waiting-score").textContent = state.score;
  $("waiting-correct").textContent = `${state.correctCount} / ${state.questionNumber}`;
  $("waiting-streak").textContent = state.bestStreak;

  if (pending.length > 0) {
    const names = pending.map((p) => p.name).join(", ");
    $("waiting-subtitle").textContent = `Esperando a que terminen: ${names}...`;
  } else {
    $("waiting-subtitle").textContent = "Todos terminaron. Cargando marcador final...";
  }

  const sorted = [...players].sort((a, b) => (b.score || 0) - (a.score || 0));
  $("waiting-players").innerHTML = sorted
    .map((p, i) => {
      const estado = p.finished === true ? "Listo" : "Jugando...";
      const isMe = p.id === myId ? " (Tú)" : "";
      return `<div class="ranking-row"><span><strong>#${i + 1}</strong> ${p.name}${isMe}${p.isHost ? " 👑" : ""} <small>(${estado})</small></span><strong>${Number(p.score) || 0} pts</strong></div>`;
    })
    .join("");
}

function renderResultsRanking(reason = "") {
  const rankingBox = $("final-ranking");
  const liveStatus = $("results-live-status");

  if (state.mode !== "versus") {
    const modeLabel = isUntimedMode() ? "Sin Tiempo" : "Con Tiempo";
    const motivo = reason ? ` · ${reason}` : "";
    $("results-summary").textContent = `${modeLabel} · ${SUBJECT_LABELS[state.subject] || state.subject}${motivo}`;
    if (liveStatus) liveStatus.classList.add("hidden");
    rankingBox.classList.add("hidden");
    syncHostControls();
    return;
  }

  const players = MultiplayerAdapter.players || [];
  const sorted = [...players].sort((a, b) => (b.score || 0) - (a.score || 0));
  const myId = MultiplayerAdapter.modeLocalId();
  const me = sorted.find((p) => p.id === myId);
  if (me && $("final-score")) {
    $("final-score").textContent = Number(me.score) || 0;
  }

  const winner = sorted[0] || { name: state.playerName, score: state.score };
  const motivo = reason ? ` · ${reason}` : "";
  $("results-summary").textContent = `Ganador de la sala ${MultiplayerAdapter.roomCode}: ${winner.name}${motivo}`;

  if (liveStatus) {
    liveStatus.textContent = "Todos los jugadores terminaron. Puntajes finales sincronizados.";
    liveStatus.classList.remove("hidden");
    liveStatus.classList.remove("warn");
  }

  rankingBox.classList.remove("hidden");
  rankingBox.innerHTML = sorted
    .map((p, i) => {
      const isMe = p.id === myId ? " (Tú)" : "";
      return `<div class="ranking-row"><span><strong>#${i + 1}</strong> ${p.name}${isMe}${p.isHost ? " 👑" : ""}</span><strong>${Number(p.score) || 0} pts</strong></div>`;
    })
    .join("");

  syncHostControls();
}

function openResultsScreen() {
  if (state.resultsShownForRound) {
    renderResultsRanking(state.lastEndReason);
    return;
  }
  state.resultsShownForRound = true;
  showScreen("results");
  $("final-score").textContent = state.score;
  $("final-correct").textContent = `${state.correctCount} / ${state.questionNumber}`;
  $("final-streak").textContent = state.bestStreak;
  renderResultsRanking(state.lastEndReason);
}

async function recordRunScores() {
  if (state.scoresRecordedForRound) return;
  state.scoresRecordedForRound = true;

  const bucket = getScoreBucket();
  const stats = {
    score: state.score,
    bestStreak: state.bestStreak,
    correctCount: state.correctCount
  };

  savePersonalRecord(bucket, state.subject, stats);
  await ProfileAndLeaderboard.submitGlobalScore(bucket, state.subject, state.playerName, stats);
  renderLeaderboard();
}

async function endGame(reason = "") {
  clearInterval(state.timerId);
  state.lastEndReason = reason;

  await recordRunScores();

  if (state.mode !== "versus") {
    openResultsScreen();
    return;
  }

  await MultiplayerAdapter.setPlayerMatchState({
    score: state.score,
    finished: true
  });

  if (areAllVersusPlayersFinished()) {
    await MultiplayerAdapter.setRoomStatus("finished");
    openResultsScreen();
  } else {
    showScreen("waiting");
    renderWaitingScreen();
  }
}

function renderLobbyPlayers(roomCode, players) {
  $("active-room-code").textContent = roomCode;
  $("lobby-players").innerHTML = players
    .map((p) => `<span class="player-chip">${p.name}${p.isHost ? " 👑" : ""}</span>`)
    .join("");
  $("lobby-status").classList.remove("hidden");
  syncHostControls();
}

MultiplayerAdapter.on("roomClosed", ({ reason }) => {
  clearInterval(state.timerId);
  state.mode = "solo";
  if ($("mode-badge")) $("mode-badge").classList.add("hidden");
  if ($("room-code")) $("room-code").value = "";
  if ($("lobby-status")) $("lobby-status").classList.add("hidden");
  setStatusNote(reason || "La sala se cerró.", true);
  showScreen("home");
});

MultiplayerAdapter.on("roomUpdate", async ({ roomCode, players, room }) => {
  if (screens.lobby && !screens.lobby.classList.contains("hidden")) {
    renderLobbyPlayers(roomCode, players);
  }
  if (state.mode === "versus" && screens.game && !screens.game.classList.contains("hidden")) {
    renderVersusBar();
  }
  if (state.mode === "versus" && screens.waiting && !screens.waiting.classList.contains("hidden")) {
    renderWaitingScreen();
    if (areAllVersusPlayersFinished()) {
      if (MultiplayerAdapter.isHost && room?.status !== "finished") {
        await MultiplayerAdapter.setRoomStatus("finished");
      }
      openResultsScreen();
      return;
    }
  }
  if (state.mode === "versus" && screens.results && !screens.results.classList.contains("hidden")) {
    renderResultsRanking(state.lastEndReason);
  }

  const isWaitingScreen =
    (screens.lobby && !screens.lobby.classList.contains("hidden")) ||
    (screens.waiting && !screens.waiting.classList.contains("hidden")) ||
    (screens.results && !screens.results.classList.contains("hidden"));

  if (
    !MultiplayerAdapter.isHost &&
    room?.status === "playing" &&
    room?.roundId &&
    room.roundId !== state.lastRoundId &&
    isWaitingScreen
  ) {
    state.lastRoundId = room.roundId;
    state.remoteGameLaunched = true;
    if (room.subject && $("subject-select")) $("subject-select").value = room.subject;
    startGame("versus", room.questionIds || null);
  }
});

if ($("btn-ranking-toggle")) {
  $("btn-ranking-toggle").addEventListener("click", () => {
    const layout = document.querySelector(".page-layout");
    const isHidden = layout && layout.classList.contains("ranking-hidden");
    const nextVisible = Boolean(isHidden);

    if (screens.game && !screens.game.classList.contains("hidden")) {
      applyRankingLayout(nextVisible);
    } else {
      setRankingPreference(nextVisible);
    }
  });
}

if ($("btn-audio-toggle")) {
  $("btn-audio-toggle").addEventListener("click", () => AudioManager.toggleMute());
}
document.addEventListener("pointerdown", () => AudioManager.retryUnlock(), { once: false });

if ($("btn-save-name")) {
  $("btn-save-name").addEventListener("click", async () => {
    await ensureNameClaimed(true);
  });
}

if ($("lb-mode-select")) {
  $("lb-mode-select").addEventListener("change", () => renderLeaderboard());
}

if ($("lb-subject-select")) {
  $("lb-subject-select").addEventListener("change", () => renderLeaderboard());
}

if ($("tab-lb-global")) {
  $("tab-lb-global").addEventListener("click", () => {
    state.leaderboardTab = "global";
    $("tab-lb-global").classList.add("active");
    $("tab-lb-personal").classList.remove("active");
    renderLeaderboard();
  });
}

if ($("tab-lb-personal")) {
  $("tab-lb-personal").addEventListener("click", () => {
    state.leaderboardTab = "personal";
    $("tab-lb-personal").classList.add("active");
    $("tab-lb-global").classList.remove("active");
    renderLeaderboard();
  });
}

if ($("btn-solo")) $("btn-solo").addEventListener("click", () => startGame("solo"));
if ($("btn-solo-zen")) $("btn-solo-zen").addEventListener("click", () => startGame("solo_zen"));
if ($("btn-multi-open")) {
  $("btn-multi-open").addEventListener("click", async () => {
    const ok = await ensureNameClaimed(true);
    if (!ok) return;
    MultiplayerAdapter.resetLocalSession();
    if ($("room-code")) $("room-code").value = "";
    if ($("lobby-status")) $("lobby-status").classList.add("hidden");
    showScreen("lobby");
  });
}

if ($("btn-back-home")) {
  $("btn-back-home").addEventListener("click", async () => {
    await MultiplayerAdapter.leaveOrCloseRoom();
    state.mode = "solo";
    showScreen("home");
  });
}

if ($("btn-waiting-leave")) {
  $("btn-waiting-leave").addEventListener("click", async () => {
    clearInterval(state.timerId);
    await MultiplayerAdapter.leaveOrCloseRoom();
    state.mode = "solo";
    if ($("mode-badge")) $("mode-badge").classList.add("hidden");
    showScreen("home");
  });
}

if ($("btn-home")) {
  $("btn-home").addEventListener("click", async () => {
    clearInterval(state.timerId);
    if (state.mode === "versus") {
      await MultiplayerAdapter.leaveOrCloseRoom();
    }
    state.mode = "solo";
    if ($("mode-badge")) $("mode-badge").classList.add("hidden");
    showScreen("home");
  });
}

if ($("btn-replay")) {
  $("btn-replay").addEventListener("click", async () => {
    if (state.mode === "versus") {
      if (!MultiplayerAdapter.isHost) return;
      await MultiplayerAdapter.refreshRoomNow();
      if (!areAllVersusPlayersFinished()) {
        showScreen("waiting");
        renderWaitingScreen();
        return;
      }
      state.remoteGameLaunched = false;
      const pool = getSubjectPool(state.subject);
      const ids = pool.map((q, i) => q.id ?? i);
      const started = await MultiplayerAdapter.startNextRound(ids, state.subject);
      if (!started) return;
      startGame("versus", ids);
      return;
    }
    startGame(state.mode);
  });
}

if ($("btn-create-room")) {
  $("btn-create-room").addEventListener("click", async () => {
    const ok = await ensureNameClaimed(true);
    if (!ok) {
      showScreen("home");
      return;
    }
    const room = await MultiplayerAdapter.createRoom(state.playerName);
    if ($("room-code")) $("room-code").value = room.roomCode;
    renderLobbyPlayers(room.roomCode, room.players);
  });
}

if ($("btn-join-room")) {
  $("btn-join-room").addEventListener("click", async () => {
    const code = $("room-code") ? $("room-code").value.trim() : "";
    if (code.length < 4) {
      setStatusNote("Ingresa un código de sala de al menos 4 caracteres.", true);
      showScreen("home");
      return;
    }
    const ok = await ensureNameClaimed(true);
    if (!ok) {
      showScreen("home");
      return;
    }
    try {
      const room = await MultiplayerAdapter.joinRoom(code, state.playerName);
      renderLobbyPlayers(room.roomCode, room.players);
    } catch (err) {
      setStatusNote(err.message || "No se pudo unir a la sala.", true);
      showScreen("home");
    }
  });
}

if ($("btn-start-versus")) {
  $("btn-start-versus").addEventListener("click", () => {
    if (!MultiplayerAdapter.isHost) return;
    startGame("versus");
  });
}

function cleanupOnUnload() {
  const code = MultiplayerAdapter.roomCode;
  const id = MultiplayerAdapter.getPlayerId();
  if (!FIREBASE_CONFIG.enabled || !FIREBASE_CONFIG.databaseURL || !code) return;

  const url = MultiplayerAdapter.isHost
    ? MultiplayerAdapter.roomUrl(code)
    : MultiplayerAdapter.roomUrl(code, `/players/${id}`);

  fetch(url, { method: "DELETE", keepalive: true }).catch(() => {});
}

window.addEventListener("pagehide", cleanupOnUnload);
window.addEventListener("beforeunload", cleanupOnUnload);

if ($("player-name")) {
  $("player-name").value = state.playerName;
}
applyRankingLayout(state.rankingPreferredVisible);
ensureNameClaimed(true);
renderLeaderboard();
AudioManager.init();
AudioManager.playTrack("menu");
questionsReady = loadQuestions();
