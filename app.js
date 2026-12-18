const QUESTION_TIME = 15; // segundos por pregunta
const QUESTIONS_PER_GAME = 5;

const SUBJECT_LABELS = {
  todas: "Todas",
  matematicas: "Matemáticas",
  historia: "Historia",
  ciencias: "Ciencias",
  tecnologia: "Tecnología"
};

const FALLBACK_QUESTIONS = [
  {
    subject: "matematicas",
    question: "¿Cuánto es 12 × 8 - 16?",
    options: ["72", "80", "84", "96"],
    answerIndex: 1
  },
  {
    subject: "historia",
    question: "¿En qué año llegó Cristóbal Colón a América?",
    options: ["1482", "1492", "1502", "1519"],
    answerIndex: 1
  },
  {
    subject: "ciencias",
    question: "¿Cuál es el símbolo químico del sodio?",
    options: ["So", "Sd", "Na", "S"],
    answerIndex: 2
  },
  {
    subject: "tecnologia",
    question: "¿Qué significa la sigla HTML?",
    options: [
      "HyperText Markup Language",
      "High Transfer Machine Language",
      "HyperTool Modern Link",
      "Home Textual Markup Logic"
    ],
    answerIndex: 0
  }
];

/**
 * Adaptador de multijugador (estructura lista para conectar Firebase Realtime DB,
 * Supabase Realtime o WebSockets en la siguiente fase).
 */
const MultiplayerAdapter = {
  isConnected: false,
  roomCode: null,
  players: [],

  generateCode() {
    const chars = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    return Array.from({ length: 6 }, () => chars[Math.floor(Math.random() * chars.length)]).join("");
  },

  createRoom(hostName) {
    this.roomCode = this.generateCode();
    this.players = [
      { id: "local", name: hostName, score: 0 },
      { id: "bot", name: "Rival (Demo)", score: 0 }
    ];
    return { roomCode: this.roomCode, players: this.players };
  },

  joinRoom(code, playerName) {
    this.roomCode = code.toUpperCase();
    this.players = [
      { id: "host", name: "Anfitrión", score: 0 },
      { id: "local", name: playerName, score: 0 }
    ];
    return { roomCode: this.roomCode, players: this.players };
  },

  submitAnswer(playerId, pointsEarned) {
    const player = this.players.find((p) => p.id === playerId);
    if (player) player.score += pointsEarned;
  },

  simulateRivalAnswer() {
    const rival = this.players.find((p) => p.id !== "local");
    if (!rival) return;
    if (Math.random() < 0.65) {
      const speedBonus = Math.floor(Math.random() * 120);
      rival.score += 100 + speedBonus;
    }
  }
};

const state = {
  allQuestions: [],
  sessionQuestions: [],
  currentIndex: 0,
  score: 0,
  correctCount: 0,
  streak: 0,
  bestStreak: 0,
  timeLeft: QUESTION_TIME,
  timerId: null,
  answered: false,
  mode: "solo",
  playerName: "Jugador",
  subject: "todas"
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
  Object.values(screens).forEach((el) => el.classList.add("hidden"));
  screens[name].classList.remove("hidden");
}

function setPlayButtonsEnabled(enabled) {
  $("btn-solo").disabled = !enabled;
  $("btn-start-versus").disabled = !enabled;
}

function setStatusNote(message, isWarn = false) {
  const el = $("data-status");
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
    setStatusNote(`Banco cargado: ${data.length} preguntas listas.`);
  } catch (err) {
    console.warn("Usando preguntas de respaldo:", err);
    state.allQuestions = FALLBACK_QUESTIONS;
    const isFile = location.protocol === "file:";
    setStatusNote(
      isFile
        ? "Modo file:// sin servidor: usando preguntas de respaldo. En GitHub Pages o Live Server cargará questions.json."
        : "No se pudo leer questions.json; usando preguntas de respaldo.",
      true
    );
  } finally {
    setPlayButtonsEnabled(true);
  }
}

async function startGame(mode) {
  if (!state.allQuestions.length && questionsReady) {
    await questionsReady;
  }

  state.mode = mode;
  state.subject = $("subject-select").value;
  state.playerName = $("player-name").value.trim() || "Jugador";

  const pool =
    state.subject === "todas"
      ? state.allQuestions
      : state.allQuestions.filter((q) => q.subject === state.subject);

  const sourcePool = pool.length ? pool : state.allQuestions;
  state.sessionQuestions = shuffle(sourcePool).slice(
    0,
    Math.min(QUESTIONS_PER_GAME, sourcePool.length)
  );

  if (!state.sessionQuestions.length) {
    setStatusNote("No hay preguntas disponibles para iniciar.", true);
    return;
  }

  state.currentIndex = 0;
  state.score = 0;
  state.correctCount = 0;
  state.streak = 0;
  state.bestStreak = 0;

  if (mode === "versus") {
    const localPlayer = MultiplayerAdapter.players.find((p) => p.id === "local");
    if (localPlayer) localPlayer.name = state.playerName;
    MultiplayerAdapter.players.forEach((p) => (p.score = 0));
  }

  const badge = $("mode-badge");
  badge.textContent = mode === "versus" ? `Versus · ${MultiplayerAdapter.roomCode}` : "Solitario";
  badge.classList.remove("hidden");

  showScreen("game");
  renderQuestion();
}

function renderVersusBar() {
  const bar = $("versus-scoreboard");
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

  const q = state.sessionQuestions[state.currentIndex];
  if (!q) {
    endGame();
    return;
  }

  $("hud-progress").textContent = `${state.currentIndex + 1} / ${state.sessionQuestions.length}`;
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

function handleAnswer(selectedIndex) {
  if (state.answered) return;
  state.answered = true;
  clearInterval(state.timerId);

  const q = state.sessionQuestions[state.currentIndex];
  const buttons = document.querySelectorAll(".option-btn");
  buttons.forEach((btn, idx) => {
    btn.disabled = true;
    if (idx === q.answerIndex) btn.classList.add("correct");
    if (idx === selectedIndex && selectedIndex !== q.answerIndex) btn.classList.add("wrong");
  });

  const feedback = $("feedback-box");
  feedback.classList.remove("hidden");

  let earned = 0;
  if (selectedIndex === q.answerIndex) {
    const speedBonus = Math.round((state.timeLeft / QUESTION_TIME) * 100);
    state.streak += 1;
    state.bestStreak = Math.max(state.bestStreak, state.streak);
    const streakBonus = (state.streak - 1) * 20;
    earned = 100 + speedBonus + streakBonus;
    state.score += earned;
    state.correctCount += 1;
    feedback.textContent = `¡Correcto! +${earned} pts (base 100, rapidez +${speedBonus}, racha +${streakBonus}).`;
  } else {
    state.streak = 0;
    feedback.textContent =
      selectedIndex === -1
        ? `Tiempo agotado. La respuesta correcta era: "${q.options[q.answerIndex]}".`
        : `Incorrecto. La respuesta correcta era: "${q.options[q.answerIndex]}".`;
  }

  if (state.mode === "versus") {
    MultiplayerAdapter.submitAnswer("local", earned);
    MultiplayerAdapter.simulateRivalAnswer();
    renderVersusBar();
  }

  $("hud-score").textContent = state.score;
  $("hud-streak").textContent = state.streak;

  setTimeout(() => {
    state.currentIndex += 1;
    renderQuestion();
  }, 1500);
}

function endGame() {
  showScreen("results");
  $("final-score").textContent = state.score;
  $("final-correct").textContent = `${state.correctCount} / ${state.sessionQuestions.length}`;
  $("final-streak").textContent = state.bestStreak;

  const rankingBox = $("final-ranking");
  if (state.mode === "versus") {
    const sorted = [...MultiplayerAdapter.players].sort((a, b) => b.score - a.score);
    const winner = sorted[0];
    $("results-summary").textContent = `Ganador de la sala ${MultiplayerAdapter.roomCode}: ${winner.name}`;
    rankingBox.classList.remove("hidden");
    rankingBox.innerHTML = sorted
      .map(
        (p, i) =>
          `<div class="ranking-row"><span>#${i + 1} ${p.name}</span><strong>${p.score} pts</strong></div>`
      )
      .join("");
  } else {
    $("results-summary").textContent = `Materia: ${SUBJECT_LABELS[state.subject]}`;
    rankingBox.classList.add("hidden");
  }
}

function renderLobbyPlayers(roomCode, players) {
  $("active-room-code").textContent = roomCode;
  $("lobby-players").innerHTML = players
    .map((p) => `<span class="player-chip">${p.name}</span>`)
    .join("");
  $("lobby-status").classList.remove("hidden");
}

// Eventos
$("btn-solo").addEventListener("click", () => startGame("solo"));
$("btn-multi-open").addEventListener("click", () => showScreen("lobby"));
$("btn-back-home").addEventListener("click", () => showScreen("home"));
$("btn-home").addEventListener("click", () => {
  $("mode-badge").classList.add("hidden");
  showScreen("home");
});
$("btn-replay").addEventListener("click", () => startGame(state.mode));

$("btn-create-room").addEventListener("click", () => {
  const name = $("player-name").value.trim() || "Jugador";
  const room = MultiplayerAdapter.createRoom(name);
  $("room-code").value = room.roomCode;
  renderLobbyPlayers(room.roomCode, room.players);
});

$("btn-join-room").addEventListener("click", () => {
  const code = $("room-code").value.trim();
  if (code.length < 4) {
    setStatusNote("Ingresa un código de sala de al menos 4 caracteres.", true);
    showScreen("lobby");
    return;
  }
  const name = $("player-name").value.trim() || "Jugador";
  const room = MultiplayerAdapter.joinRoom(code, name);
  renderLobbyPlayers(room.roomCode, room.players);
});

$("btn-start-versus").addEventListener("click", () => startGame("versus"));

questionsReady = loadQuestions();
