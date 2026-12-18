const QUESTION_TIME = 15; // segundos por pregunta

const SUBJECT_LABELS = {
  todas: "Todas",
  matematicas: "Matemáticas",
  historia: "Historia",
  ciencias: "Ciencias",
  tecnologia: "Tecnología"
};

const FALLBACK_QUESTIONS = [
  {
    id: "m1",
    subject: "matematicas",
    question: "¿Cuánto es 12 × 8 - 16?",
    options: ["72", "80", "84", "96"],
    answerIndex: 1
  },
  {
    id: "m2",
    subject: "matematicas",
    question: "Si un triángulo tiene ángulos de 50° y 60°, ¿cuánto mide el tercero?",
    options: ["60°", "70°", "80°", "90°"],
    answerIndex: 1
  },
  {
    id: "h1",
    subject: "historia",
    question: "¿En qué año llegó Cristóbal Colón a América?",
    options: ["1482", "1492", "1502", "1519"],
    answerIndex: 1
  },
  {
    id: "h2",
    subject: "historia",
    question: "¿Qué civilización construyó Machu Picchu?",
    options: ["Azteca", "Maya", "Inca", "Olmeca"],
    answerIndex: 2
  },
  {
    id: "c1",
    subject: "ciencias",
    question: "¿Cuál es el símbolo químico del sodio?",
    options: ["So", "Sd", "Na", "S"],
    answerIndex: 2
  },
  {
    id: "c2",
    subject: "ciencias",
    question: "¿Qué planeta del sistema solar es conocido como el planeta rojo?",
    options: ["Venus", "Marte", "Júpiter", "Mercurio"],
    answerIndex: 1
  },
  {
    id: "t1",
    subject: "tecnologia",
    question: "¿Qué significa la sigla HTML?",
    options: [
      "HyperText Markup Language",
      "High Transfer Machine Language",
      "HyperTool Modern Link",
      "Home Textual Markup Logic"
    ],
    answerIndex: 0
  },
  {
    id: "t2",
    subject: "tecnologia",
    question: "¿Cuál de estos protocolos se usa para cifrar páginas web?",
    options: ["HTTP", "FTP", "HTTPS", "SMTP"],
    answerIndex: 2
  }
];

const FIREBASE_CONFIG = {
  enabled: false,
  databaseURL: ""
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
  setStatusNote("Cargando banco de preguntas...");

  try {
    const res = await fetch("./questions.json", { cache: "no-store" });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    if (!Array.isArray(data) || data.length === 0) {
      throw new Error("questions.json vacío o inválido");
    }
    state.allQuestions = data;
    setStatusNote(`Banco cargado: ${data.length} preguntas (hasta fallar o acabar el tiempo).`);
  } catch (err) {
    console.warn("Usando preguntas de respaldo:", err);
    state.allQuestions = FALLBACK_QUESTIONS.slice();
    const isFile = location.protocol === "file:";
    setStatusNote(
      isFile
        ? "Modo local sin servidor: usando preguntas de respaldo automáticamente."
        : "No se pudo leer questions.json; usando preguntas de respaldo automáticamente.",
      true
    );
  } finally {
    setPlayButtonsEnabled(true);
  }
}

function getSubjectPool(subject) {
  const basePool = state.allQuestions.length ? state.allQuestions : FALLBACK_QUESTIONS;
  if (subject === "todas") return basePool;
  const filtered = basePool.filter((q) => q.subject === subject);
  return filtered.length ? filtered : basePool;
}

function refillQuestionQueue(subject, forcedIds = null) {
  const pool = getSubjectPool(subject);
  if (Array.isArray(forcedIds) && forcedIds.length) {
    const map = new Map(pool.map((q, idx) => [q.id ?? idx, q]));
    const picked = forcedIds.map((id) => map.get(id)).filter(Boolean);
    if (picked.length) {
      state.questionQueue = shuffle(picked);
      return;
    }
  }
  state.questionQueue = shuffle(pool);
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

  $("hud-progress").textContent = `#${state.questionNumber}`;
  $("hud-score").textContent = state.score;
  $("hud-streak").textContent = state.streak;
  $("question-subject").textContent = SUBJECT_LABELS[q.subject] || q.subject;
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
