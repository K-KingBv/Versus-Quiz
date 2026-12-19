const QUESTION_TIME = 15; // segundos por pregunta

const OST_TRACKS = {
  menu: "./OST/The Regal Waltz.mp3",
  game: "./OST/Neon Heist.mp3"
};

const AudioManager = {
  tracks: {},
  currentKey: null,
  muted: false,
  volume: 0.35,
  fadeDuration: 700, // ms para fade-out y fade-in
  initialized: false,

  init() {
    if (this.initialized) return;
    Object.entries(OST_TRACKS).forEach(([key, src]) => {
      const audio = new Audio(encodeURI(decodeURI(src)));
      audio.loop = true;
      audio.preload = "auto";
      audio.volume = this.volume;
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

  async playTrack(key) {
    this.init();
    if (!this.tracks[key]) return;

    if (this.currentKey && this.currentKey !== key) {
      const prev = this.tracks[this.currentKey];
      prev.pause();
      prev.currentTime = 0;
    }

    this.currentKey = key;
    if (this.muted) return;

    const target = this.tracks[key];
    target.volume = this.volume;
    try {
      await target.play();
    } catch (_) {
      // Autoplay bloqueado hasta la primera interacción del usuario
    }
  },

  toggleMute() {
    this.init();
    this.muted = !this.muted;
    try {
      localStorage.setItem("trivia_ost_muted", this.muted ? "1" : "0");
    } catch (_) {}

    if (this.muted) {
      Object.values(this.tracks).forEach((audio) => audio.pause());
    } else if (this.currentKey) {
      this.playTrack(this.currentKey);
    }
    this.updateButton();
  },

  retryUnlock() {
    if (!this.initialized || this.muted || !this.currentKey) return;
    const active = this.tracks[this.currentKey];
    if (active && active.paused) {
      active.play().catch(() => {});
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
  todas: "Todas",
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
  mode: "solo",
  playerName: "Jugador",
  subject: "todas",
  remoteGameLaunched: false,
  lastRoundId: null,
  lastEndReason: "",
  resultsShownForRound: false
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
    AudioManager.playTrack("game");
  } else {
    AudioManager.playTrack("menu");
  }
}

function setPlayButtonsEnabled(enabled) {
  if ($("btn-solo")) $("btn-solo").disabled = !enabled;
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

  return [...other, ...hard, ...medium, ...easy].reverse();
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
  return state.questionQueue.pop() || null;
}

async function startGame(mode, forcedIds = null) {
  try {
    if (!state.allQuestions.length && questionsReady) {
      await questionsReady;
    }

    state.mode = mode;
    state.subject = $("subject-select") ? $("subject-select").value : "todas";
    state.playerName = $("player-name") ? ($("player-name").value.trim() || "Jugador") : "Jugador";

    refillQuestionQueue(state.subject, forcedIds);
    state.currentQuestion = null;
    state.questionNumber = 0;
    state.score = 0;
    state.correctCount = 0;
    state.streak = 0;
    state.bestStreak = 0;
    state.lastEndReason = "";
    state.resultsShownForRound = false;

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
      badge.textContent = mode === "versus" ? `Versus · ${MultiplayerAdapter.roomCode || "DEMO"}` : "Solitario ∞";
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

  const timedOut = selectedIndex === -1;
  const isCorrect = !timedOut && selectedIndex === q.answerIndex;

  const feedback = $("feedback-box");
  feedback.classList.remove("hidden");

  let earned = 0;
  let endReason = "";

  if (isCorrect) {
    if (buttons[selectedIndex]) buttons[selectedIndex].classList.add("correct");
    const speedBonus = Math.round((state.timeLeft / QUESTION_TIME) * 100);
    state.streak += 1;
    state.bestStreak = Math.max(state.bestStreak, state.streak);
    const streakBonus = (state.streak - 1) * 20;
    earned = 100 + speedBonus + streakBonus;
    state.score += earned;
    state.correctCount += 1;
    feedback.textContent = `¡Correcto! +${earned} pts (base 100, rapidez +${speedBonus}, racha +${streakBonus}).`;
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
    const motivo = reason ? ` · ${reason}` : "";
    $("results-summary").textContent = `Materia: ${SUBJECT_LABELS[state.subject]}${motivo}`;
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

async function endGame(reason = "") {
  clearInterval(state.timerId);
  state.lastEndReason = reason;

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

if ($("btn-audio-toggle")) {
  $("btn-audio-toggle").addEventListener("click", () => AudioManager.toggleMute());
}
document.addEventListener("pointerdown", () => AudioManager.retryUnlock(), { once: false });

if ($("btn-solo")) $("btn-solo").addEventListener("click", () => startGame("solo"));
if ($("btn-multi-open")) {
  $("btn-multi-open").addEventListener("click", () => {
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
    const name = $("player-name") ? ($("player-name").value.trim() || "Jugador") : "Jugador";
    const room = await MultiplayerAdapter.createRoom(name);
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
    const name = $("player-name") ? ($("player-name").value.trim() || "Jugador") : "Jugador";
    try {
      const room = await MultiplayerAdapter.joinRoom(code, name);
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

AudioManager.init();
AudioManager.playTrack("menu");
questionsReady = loadQuestions();
