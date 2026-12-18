const QUESTION_TIME = 15; // segundos por pregunta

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
  playerId: null,
  players: [],
  listeners: [],
  pollTimer: null,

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

  async createRoom(hostName) {
    this.roomCode = this.generateCode();
    const id = this.getPlayerId();
    const host = { id, name: hostName, score: 0, isHost: true };

    if (FIREBASE_CONFIG.enabled && FIREBASE_CONFIG.databaseURL) {
      const payload = {
        createdAt: Date.now(),
        status: "lobby",
        players: { [id]: host }
      };
      await fetch(this.roomUrl(this.roomCode), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload)
      });
      this.startPolling((room) => {
        this.players = Object.values(room?.players || {});
        this.emit("roomUpdate", { roomCode: this.roomCode, players: this.players, room });
      });
      return { roomCode: this.roomCode, players: [host] };
    }

    this.players = [
      host,
      { id: "bot", name: "Rival (Demo)", score: 0, isHost: false }
    ];
    return { roomCode: this.roomCode, players: this.players };
  },

  async joinRoom(code, playerName) {
    this.roomCode = code.toUpperCase();
    const id = this.getPlayerId();
    const member = { id, name: playerName, score: 0, isHost: false };

    if (FIREBASE_CONFIG.enabled && FIREBASE_CONFIG.databaseURL) {
      await fetch(this.roomUrl(this.roomCode, `/players/${id}`), {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(member)
      });
      this.startPolling((room) => {
        this.players = Object.values(room?.players || {});
        this.emit("roomUpdate", { roomCode: this.roomCode, players: this.players, room });
      });
      return { roomCode: this.roomCode, players: [member] };
    }

    this.players = [
      { id: "host", name: "Anfitrión", score: 0, isHost: true },
      member
    ];
    return { roomCode: this.roomCode, players: this.players };
  },

  async setGameStarted(questionIds, subject) {
    if (!FIREBASE_CONFIG.enabled || !FIREBASE_CONFIG.databaseURL || !this.roomCode) return;
    await fetch(this.roomUrl(this.roomCode), {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        status: "playing",
        subject,
        questionIds,
        startedAt: Date.now()
      })
    });
  },

  async submitAnswer(pointsEarned) {
    const id = this.modeLocalId();
    const player = this.players.find((p) => p.id === id);
    if (player) player.score += pointsEarned;

    if (FIREBASE_CONFIG.enabled && FIREBASE_CONFIG.databaseURL && this.roomCode && player) {
      try {
        await fetch(this.roomUrl(this.roomCode, `/players/${this.getPlayerId()}/score`), {
          method: "PUT",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(player.score)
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

  startPolling(onRoom) {
    this.stopPolling();
    const tick = async () => {
      if (!this.roomCode || !FIREBASE_CONFIG.databaseURL) return;
      try {
        const res = await fetch(this.roomUrl(this.roomCode), { cache: "no-store" });
        if (!res.ok) return;
        const room = await res.json();
        if (room) onRoom(room);
      } catch (err) {
        console.warn("Error sincronizando sala Firebase:", err);
      }
    };
    tick();
    this.pollTimer = setInterval(tick, 1200);
  },

  stopPolling() {
    if (this.pollTimer) {
      clearInterval(this.pollTimer);
      this.pollTimer = null;
    }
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
  remoteGameLaunched: false
};

const $ = (id) => document.getElementById(id);

const screens = {
  home: $("screen-home"),
  lobby: $("screen-lobby"),
  game: $("screen-game"),
  results: $("screen-results")
};

let questionsReady = null;

function showScreen(name) {
  Object.values(screens).forEach((el) => el && el.classList.add("hidden"));
  if (screens[name]) screens[name].classList.remove("hidden");
}

function setPlayButtonsEnabled(enabled) {
  if ($("btn-solo")) $("btn-solo").disabled = !enabled;
  if ($("btn-start-versus")) $("btn-start-versus").disabled = !enabled;
}

function setStatusNote(message, isWarn = false) {
  const el = $("data-status");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("warn", isWarn);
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

  setPlayButtonsEnabled(true);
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
  const other = shuffle(
    pool.filter((q) => !DIFFICULTY_ORDER[q.difficulty])
  );

  // pop() toma desde el final, así que invertimos para sacar fácil -> media -> difícil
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

    if (mode === "versus") {
      if (!FIREBASE_CONFIG.enabled) {
        const localPlayer = MultiplayerAdapter.players.find((p) => p.id === "local");
        if (localPlayer) localPlayer.name = state.playerName;
        MultiplayerAdapter.players.forEach((p) => (p.score = 0));
      } else if (!forcedIds) {
        const pool = getSubjectPool(state.subject);
        const ids = pool.map((q, i) => q.id ?? i);
        await MultiplayerAdapter.setGameStarted(ids, state.subject);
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
    .map((p) => `<span><strong>${p.name}:</strong> ${p.score} pts</span>`)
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

function endGame(reason = "") {
  clearInterval(state.timerId);
  showScreen("results");
  $("final-score").textContent = state.score;
  $("final-correct").textContent = `${state.correctCount} / ${state.questionNumber}`;
  $("final-streak").textContent = state.bestStreak;

  const rankingBox = $("final-ranking");
  if (state.mode === "versus") {
    const sorted = [...MultiplayerAdapter.players].sort((a, b) => b.score - a.score);
    const winner = sorted[0] || { name: state.playerName, score: state.score };
    const motivo = reason ? ` · ${reason}` : "";
    $("results-summary").textContent = `Ganador de la sala ${MultiplayerAdapter.roomCode}: ${winner.name}${motivo}`;
    rankingBox.classList.remove("hidden");
    rankingBox.innerHTML = sorted
      .map(
        (p, i) =>
          `<div class="ranking-row"><span>#${i + 1} ${p.name}</span><strong>${p.score} pts</strong></div>`
      )
      .join("");
  } else {
    const motivo = reason ? ` · ${reason}` : "";
    $("results-summary").textContent = `Materia: ${SUBJECT_LABELS[state.subject]}${motivo}`;
    rankingBox.classList.add("hidden");
  }
}

function renderLobbyPlayers(roomCode, players) {
  $("active-room-code").textContent = roomCode;
  $("lobby-players").innerHTML = players
    .map((p) => `<span class="player-chip">${p.name}</span>`)
    .join("");
  $("lobby-status").classList.remove("hidden");
  $("btn-start-versus").disabled = false;
}

MultiplayerAdapter.on("roomUpdate", ({ roomCode, players, room }) => {
  if (screens.lobby && !screens.lobby.classList.contains("hidden")) {
    renderLobbyPlayers(roomCode, players);
  }
  if (state.mode === "versus" && screens.game && !screens.game.classList.contains("hidden")) {
    renderVersusBar();
  }
  if (
    room?.status === "playing" &&
    !state.remoteGameLaunched &&
    screens.lobby &&
    !screens.lobby.classList.contains("hidden")
  ) {
    state.remoteGameLaunched = true;
    if (room.subject && $("subject-select")) $("subject-select").value = room.subject;
    startGame("versus", room.questionIds || null);
  }
});

if ($("btn-solo")) $("btn-solo").addEventListener("click", () => startGame("solo"));
if ($("btn-multi-open")) $("btn-multi-open").addEventListener("click", () => showScreen("lobby"));
if ($("btn-back-home")) {
  $("btn-back-home").addEventListener("click", () => {
    MultiplayerAdapter.stopPolling();
    state.remoteGameLaunched = false;
    showScreen("home");
  });
}
if ($("btn-home")) {
  $("btn-home").addEventListener("click", () => {
    clearInterval(state.timerId);
    MultiplayerAdapter.stopPolling();
    state.remoteGameLaunched = false;
    if ($("mode-badge")) $("mode-badge").classList.add("hidden");
    showScreen("home");
  });
}
if ($("btn-replay")) {
  $("btn-replay").addEventListener("click", () => {
    state.remoteGameLaunched = false;
    startGame(state.mode);
  });
}

if ($("btn-create-room")) {
  $("btn-create-room").addEventListener("click", async () => {
    const name = $("player-name") ? ($("player-name").value.trim() || "Jugador") : "Jugador";
    state.remoteGameLaunched = false;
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
      showScreen("lobby");
      return;
    }
    const name = $("player-name") ? ($("player-name").value.trim() || "Jugador") : "Jugador";
    state.remoteGameLaunched = false;
    const room = await MultiplayerAdapter.joinRoom(code, name);
    renderLobbyPlayers(room.roomCode, room.players);
  });
}

if ($("btn-start-versus")) $("btn-start-versus").addEventListener("click", () => startGame("versus"));

questionsReady = loadQuestions();
