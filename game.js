import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getDatabase, ref, onValue, get, runTransaction, push, query, orderByChild, limitToLast } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig, isConfigured } from "./firebase-config.js?v=4";

const $ = (s) => document.querySelector(s);
const rand = (a, b) => a + Math.random() * (b - a);
const fmt = (n) => Number(n).toLocaleString("vi-VN") + "đ";
const shortLabel = (n) => (n === 0 ? "May mắn" : n >= 1e6 ? n / 1e6 + "tr" : n >= 1000 ? n / 1000 + "K" : String(n));
const fmtTime = (ms) => new Date(ms).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });
const prizeText = (p) => (p.type === "money" ? fmt(p.value) : p.type === "extra" ? "Quay thêm 1 lượt" : p.type === "fun" ? p.label || "Việc vui" : "Chúc may mắn");
const esc = (s) => String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const TWO_PI = Math.PI * 2;
const buzz = (p) => { try { navigator.vibrate && navigator.vibrate(p); } catch (_) {} };

const DEFAULT_PRIZES = [
  { value: 5000, weight: 25 }, { value: 10000, weight: 25 }, { value: 20000, weight: 20 },
  { value: 50000, weight: 14 }, { value: 100000, weight: 8 }, { value: 200000, weight: 3 },
  { value: 500000, weight: 1 }, { value: 0, weight: 4 },
];
const WISHES = [
  "Chúc bạn năm mới vạn sự như ý, tỷ sự như mơ, triệu triệu bất ngờ, không chờ cũng đến!",
  "Xuân sang phúc lộc đầy nhà, sức khỏe dồi dào, cả nhà bình an!",
  "Năm mới tiền vào như nước, tiền ra nhỏ giọt, học hành tấn tới!",
  "Chúc bạn ăn Tết no nê, lì xì đầy túi, vui vẻ cả năm!",
  "An khang thịnh vượng, phát tài phát lộc, vạn sự hanh thông!",
  "Tết đến xuân về, chúc bạn luôn xinh đẹp, mạnh khỏe, hạnh phúc ngập tràn!",
];

/* ====================== Trạng thái ====================== */
const token = new URLSearchParams(location.search).get("token");
let prizes = normalizePrizes(DEFAULT_PRIZES);
let rawInvite, boardOn = false, unsubBoard = null;
let invite; // undefined = đang tải, null = không tồn tại
let rot = 0;
let spinning = false;
let ledMode = "idle"; // idle | spin | win
let fxOn = localStorage.getItem("tetFx") !== "0";
let currentWish = "";

const els = {
  greeting: $("#greeting"), spin: $("#spinBtn"), pointer: $("#pointer"), canvas: $("#wheel"), stage: $("#stage"),
  resultCard: $("#resultCard"), resultList: $("#resultList"),
  modalBg: $("#modalBg"), envelope: $("#envelope"), modalAmount: $("#modalAmount"), modalWish: $("#modalWish"), modalTitle: $("#modalTitle"),
};

function normalizePrizes(raw) {
  let list = Array.isArray(raw) ? raw : raw ? Object.values(raw) : [];
  list = list.map((p) => {
    const value = Math.max(0, Number(p?.value) || 0);
    let type = ["money", "none", "fun", "extra"].includes(p?.type) ? p.type : value > 0 ? "money" : "none";
    if (type === "money" && value === 0) type = "none";
    return { type, value: type === "money" ? value : 0, label: type === "fun" ? String(p?.label || "Việc vui").slice(0, 40) : "", weight: Math.max(0, Number(p?.weight) || 0) };
  });
  if (list.length < 2) list = DEFAULT_PRIZES.map((p) => ({ type: p.value > 0 ? "money" : "none", value: p.value, label: "", weight: p.weight }));
  if (!list.some((p) => p.type === "none")) list.push({ type: "none", value: 0, label: "", weight: 0 }); // ô dự phòng khi hết quỹ
  return list;
}

/* ====================== Âm thanh ====================== */
const Sound = (() => {
  let ctx, master, musicBus, on = localStorage.getItem("tetSound") !== "0";
  let mp3 = null, mp3Probed = false, timer = null, nextT = 0, step = 0;
  const SCALE = [261.63, 293.66, 329.63, 392.0, 440.0, 523.25, 587.33, 659.25, 783.99]; // ngũ cung C
  const MELODY = [5, 4, 3, 4, 5, 7, 5, -1, 3, 4, 5, 4, 3, 2, 0, -1, 2, 3, 5, 3, 2, 0, 2, -1, 3, 4, 5, 7, 8, 7, 5, -1];
  const BASS = [130.81, 130.81, 98.0, 98.0, 110.0, 110.0, 98.0, 98.0];

  function ensure() {
    if (!ctx) {
      ctx = new (window.AudioContext || window.webkitAudioContext)();
      master = ctx.createGain(); master.gain.value = 0.9; master.connect(ctx.destination);
      musicBus = ctx.createGain(); musicBus.gain.value = 0.16; musicBus.connect(master);
    }
    if (ctx.state === "suspended") ctx.resume();
  }
  function tone(freq, t, dur, { type = "triangle", gain = 0.3, dest = master } = {}) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(gain, t + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + dur + 0.05);
  }
  function schedule() {
    while (nextT < ctx.currentTime + 0.35) {
      const n = MELODY[step % MELODY.length];
      if (n >= 0) { tone(SCALE[n], nextT, 0.45, { gain: 0.5, dest: musicBus }); tone(SCALE[n] * 2, nextT, 0.25, { type: "sine", gain: 0.12, dest: musicBus }); }
      if (step % 4 === 0) tone(BASS[(step / 4) % BASS.length | 0], nextT, 0.9, { type: "sine", gain: 0.55, dest: musicBus });
      nextT += 0.27; step++;
    }
  }
  async function startMusic() {
    if (!on) return;
    ensure();
    if (!mp3Probed) {
      mp3Probed = true;
      try {
        const r = await fetch("tet-music.mp3", { method: "HEAD" });
        if (r.ok) { mp3 = new Audio("tet-music.mp3"); mp3.loop = true; mp3.volume = 0.5; }
      } catch (_) { /* dùng nhạc tổng hợp */ }
    }
    if (mp3) { mp3.play().catch(() => {}); return; }
    if (timer) return;
    nextT = ctx.currentTime + 0.1;
    timer = setInterval(schedule, 100);
  }
  function stopMusic() { if (mp3) mp3.pause(); clearInterval(timer); timer = null; }
  return {
    get on() { return on; },
    toggle() { on = !on; localStorage.setItem("tetSound", on ? "1" : "0"); on ? startMusic() : stopMusic(); return on; },
    start: startMusic,
    tick() {
      if (!on) return; ensure();
      const t = ctx.currentTime, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "square"; o.frequency.setValueAtTime(1900, t); o.frequency.exponentialRampToValueAtTime(700, t + 0.03);
      g.gain.setValueAtTime(0.09, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.06);
    },
    pop() { // tiếng nổ pháo nhỏ
      if (!on) return; ensure();
      const t = ctx.currentTime, len = ctx.sampleRate * 0.25, buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
      const s = ctx.createBufferSource(), g = ctx.createGain(); s.buffer = buf; g.gain.value = 0.22;
      s.connect(g); g.connect(master); s.start(t);
    },
    coin() {
      if (!on) return; ensure();
      const t = ctx.currentTime;
      tone(1568, t, 0.12, { type: "sine", gain: 0.18 }); tone(2093, t + 0.06, 0.18, { type: "sine", gain: 0.16 });
    },
    win() {
      if (!on) return; ensure();
      const t = ctx.currentTime;
      [523.25, 659.25, 783.99, 1046.5, 1318.5].forEach((f, i) => {
        tone(f, t + i * 0.09, 0.7, { type: "triangle", gain: 0.35 });
        tone(f * 2, t + i * 0.09, 0.4, { type: "sine", gain: 0.1 });
      });
    },
  };
})();

/* ====================== Canvas: nền, hoa rơi, pháo hoa ====================== */
const bgC = $("#bg"), petalC = $("#petals"), fxC = $("#fx");
const bgX = bgC.getContext("2d"), pX = petalC.getContext("2d"), fxX = fxC.getContext("2d");
let W = innerWidth, H = innerHeight;
let petalSpeed = parseFloat(localStorage.getItem("tetPetalSpeed") ?? "1");

function star(ctx, x, y, r) { // lấp lánh 4 cánh
  ctx.beginPath();
  ctx.moveTo(x, y - r); ctx.quadraticCurveTo(x, y, x + r, y); ctx.quadraticCurveTo(x, y, x, y + r);
  ctx.quadraticCurveTo(x, y, x - r, y); ctx.quadraticCurveTo(x, y, x, y - r); ctx.fill();
}

/* --- pháo hoa --- */
function makeFW(canvas, ctx, alpha = 1) {
  const rockets = [], sparks = [];
  const burst = (x, y, color, n = 46) => {
    const ring = Math.random() < 0.4;
    for (let i = 0; i < n; i++) {
      const a = (TWO_PI * i) / n + rand(0, 0.15), v = ring ? 3.2 : rand(1.2, 4);
      sparks.push({ x, y, px: x, py: y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: 1, decay: rand(0.011, 0.022), c: color, s: rand(1.3, 2.6) });
    }
    Sound.pop();
  };
  return {
    burst,
    launch(x, ty, color) { rockets.push({ x, y: canvas.height + 8, vy: -rand(9, 11), ty, c: color }); },
    get busy() { return rockets.length > 0 || sparks.length > 0; },
    step() {
      ctx.globalCompositeOperation = "lighter";
      for (let i = rockets.length - 1; i >= 0; i--) {
        const r = rockets[i]; r.y += r.vy; r.vy *= 0.985;
        sparks.push({ x: r.x, y: r.y, px: r.x, py: r.y + 6, vx: rand(-0.3, 0.3), vy: rand(0.2, 1), life: 0.7, decay: 0.06, c: "#ffd37a", s: 1.6 });
        if (r.y <= r.ty || r.vy > -2.2) { burst(r.x, r.y, r.c); rockets.splice(i, 1); }
      }
      ctx.lineCap = "round";
      for (let i = sparks.length - 1; i >= 0; i--) {
        const s = sparks[i]; s.px = s.x; s.py = s.y;
        s.vx *= 0.985; s.vy = s.vy * 0.985 + 0.045; s.x += s.vx; s.y += s.vy; s.life -= s.decay;
        if (s.life <= 0) { sparks.splice(i, 1); continue; }
        ctx.globalAlpha = Math.min(1, s.life * 1.2) * alpha; ctx.strokeStyle = s.c; ctx.lineWidth = s.s;
        ctx.beginPath(); ctx.moveTo(s.px, s.py); ctx.lineTo(s.x, s.y); ctx.stroke();
      }
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = "source-over";
    },
  };
}
const FW_COLORS = ["#ffd75e", "#ff5a4d", "#ff9ec0", "#ffffff", "#ffb02e", "#8fe9ff"];
const bgFW = makeFW(bgC, bgX, 0.55); // pháo hoa nền, mờ
const fxFW = makeFW(fxC, fxX, 1);    // pháo hoa chúc mừng

/* --- nền: sao lấp lánh + bụi vàng bokeh --- */
let stars = [], bokeh = [];
function initBg() {
  stars = Array.from({ length: Math.min(110, ((W * H) / 9000) | 0) }, () => ({ x: Math.random() * W, y: Math.random() * H, r: rand(0.5, 1.7), ph: rand(0, 6.28), sp: rand(0.6, 2) }));
  bokeh = Array.from({ length: 16 }, () => ({ x: Math.random() * W, y: Math.random() * H, r: rand(14, 46), vy: rand(0.08, 0.3), a: rand(0.05, 0.13), ph: rand(0, 6.28) }));
}
function drawBg(t) {
  bgX.clearRect(0, 0, W, H);
  bgX.fillStyle = "#fff3c4";
  for (const s of stars) {
    bgX.globalAlpha = 0.25 + 0.75 * Math.abs(Math.sin(t / 1000 * s.sp + s.ph));
    bgX.beginPath(); bgX.arc(s.x, s.y, s.r, 0, TWO_PI); bgX.fill();
  }
  for (const b of bokeh) {
    b.y -= b.vy; b.x += Math.sin(t / 2500 + b.ph) * 0.2;
    if (b.y < -b.r) { b.y = H + b.r; b.x = Math.random() * W; }
    const g = bgX.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r);
    g.addColorStop(0, `rgba(255,214,110,${b.a * 1.6})`); g.addColorStop(1, "rgba(255,214,110,0)");
    bgX.globalAlpha = 1; bgX.fillStyle = g; bgX.beginPath(); bgX.arc(b.x, b.y, b.r, 0, TWO_PI); bgX.fill();
  }
  bgX.globalAlpha = 1;
  bgFW.step();
}
let nextAmbient = 0;
function ambientFireworks(t) {
  if (t < nextAmbient || document.hidden) return;
  nextAmbient = t + rand(3200, 6500);
  bgFW.launch(rand(W * 0.1, W * 0.9), rand(H * 0.1, H * 0.4), FW_COLORS[(Math.random() * FW_COLORS.length) | 0]);
}

/* --- vệt lấp lánh theo ngón tay / chuột --- */
const trail = [];
let lastTrail = 0;
addEventListener("pointermove", (e) => {
  if (!fxOn || performance.now() - lastTrail < 28) return; lastTrail = performance.now();
  for (let i = 0; i < 2; i++) trail.push({ x: e.clientX + rand(-6, 6), y: e.clientY + rand(-6, 6), vx: rand(-0.6, 0.6), vy: rand(0.2, 1.2), life: 1, r: rand(3, 7) });
});
function drawFx() {
  if (!fxOn) return;
  const need = fxFW.busy || trail.length;
  if (!need && !drawFx.dirty) return;
  fxX.clearRect(0, 0, W, H); drawFx.dirty = need;
  fxFW.step();
  fxX.globalCompositeOperation = "lighter"; fxX.fillStyle = "#ffe9a0";
  for (let i = trail.length - 1; i >= 0; i--) {
    const p = trail[i]; p.x += p.vx; p.y += p.vy; p.life -= 0.035;
    if (p.life <= 0) { trail.splice(i, 1); continue; }
    fxX.globalAlpha = p.life; star(fxX, p.x, p.y, p.r * p.life);
  }
  fxX.globalAlpha = 1; fxX.globalCompositeOperation = "source-over";
}

/* --- cánh hoa đào / mai --- */
const COLORS = ["#ffb7c5", "#ff8fab", "#ffd0dc", "#ffd54a", "#fff0b3"];
const petals = [];
function newPetal(initial) {
  return {
    x: Math.random() * W, y: initial ? Math.random() * H : -20,
    s: 6 + Math.random() * 8, vy: 0.5 + Math.random() * 1.1, sway: 0.4 + Math.random() * 0.9,
    ph: Math.random() * 6.28, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.04,
    c: COLORS[(Math.random() * COLORS.length) | 0],
  };
}
for (let i = 0; i < 42; i++) petals.push(newPetal(true));
function drawPetals() {
  pX.clearRect(0, 0, W, H);
  for (const p of petals) {
    p.y += p.vy * petalSpeed; p.ph += 0.02 * petalSpeed; p.x += Math.sin(p.ph) * p.sway * petalSpeed; p.r += p.vr * petalSpeed;
    if (p.y > H + 20) Object.assign(p, newPetal(false));
    pX.save(); pX.translate(p.x, p.y); pX.rotate(p.r); pX.fillStyle = p.c; pX.globalAlpha = 0.85;
    const s = p.s;
    pX.beginPath(); pX.moveTo(0, -s);
    pX.bezierCurveTo(s * 0.9, -s * 0.6, s * 0.7, s * 0.6, 0, s);
    pX.bezierCurveTo(-s * 0.7, s * 0.6, -s * 0.9, -s * 0.6, 0, -s);
    pX.fill(); pX.restore();
  }
}

function resizeAll() {
  W = innerWidth; H = innerHeight;
  for (const c of [bgC, petalC, fxC]) { c.width = W; c.height = H; }
  initBg(); resizeWheel();
}

/* ====================== Vẽ vòng quay ====================== */
const wctx = els.canvas.getContext("2d");
let S = 440;
function resizeWheel() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  S = els.canvas.clientWidth || 440;
  els.canvas.width = els.canvas.height = Math.round(S * dpr);
  wctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener("resize", resizeAll);

const SEG_COLORS = {
  a: ["#7a0a12", "#b3121f", "#e5303a"], b: ["#5e060e", "#8c0f1a", "#c4161f"],
  gold: ["#b8801a", "#f3c14a", "#fff0a8"], fun: ["#0b4d3c", "#14795c", "#26b387"], extra: ["#2d1b69", "#5b34c2", "#8e66ff"], zero: ["#2b0508", "#4a0c12", "#6a1219"],
};


/* --- Hình con dê (Đinh Mùi) vẽ lên canvas: dựng từ SVG, tô màu theo nền ô --- */
const GOAT_BODY = `<path d="M42 36 C40 20 28 8 10 8 C22 14 28 24 34 40 Z"/><path d="M58 36 C60 20 72 8 90 8 C78 14 72 24 66 40 Z"/><path d="M38 24 C32 18 26 14 20 12 M62 24 C68 18 74 14 80 12" fill="none" stroke="#c98d1d" stroke-width="1.2" opacity=".7"/><path d="M36 50 C22 44 8 48 4 56 C14 62 28 60 38 56 Z"/><path d="M64 50 C78 44 92 48 96 56 C86 62 72 60 62 56 Z"/><path d="M34 36 C34 28 66 28 66 36 C68 52 62 66 57 74 C55 82 45 82 43 74 C38 66 32 52 34 36 Z"/><path d="M44 82 C42 88 46 96 50 98 C54 96 58 88 56 82 C53 85 47 85 44 82 Z"/>`;
const GOAT_EYES = `<path d="M39 47 C43 44 47 45 48 49 C44 51 41 51 39 47 Z"/><path d="M61 47 C57 44 53 45 52 49 C56 51 59 51 61 47 Z"/><ellipse cx="46" cy="72" rx="2" ry="3"/><ellipse cx="54" cy="72" rx="2" ry="3"/>`;
function goatImg(fill, eye) {
  const img = new Image();
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><g fill="${fill}" stroke="${fill}" stroke-width="1" stroke-linejoin="round">${GOAT_BODY}</g><g fill="${eye}">${GOAT_EYES}</g></svg>`
    .replace(/#c98d1d/g, eye);
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(svg);
  return img;
}
const GOAT_GOLD = goatImg("#ffd75e", "#7a0a12"), GOAT_DARK = goatImg("#8c0a12", "#ffd75e");
function drawGoat(ctx, img, x, y, size, alpha = 1) {
  if (!img.complete || !img.naturalWidth) return;
  ctx.save(); ctx.globalAlpha = alpha; ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = size * 0.12; ctx.drawImage(img, x - size / 2, y - size / 2, size, size); ctx.restore();
}

function drawWheel(time) {
  const n = prizes.length, seg = TWO_PI / n, c = S / 2, R = c - S * 0.012;
  const rimIn = R * 0.865, r2 = rimIn - S * 0.006;
  wctx.clearRect(0, 0, S, S);

  // Viền vàng kim loại
  let rimFill;
  if (wctx.createConicGradient) {
    rimFill = wctx.createConicGradient(time / 5000, c, c);
    [[0, "#fff3b0"], [0.15, "#c88a1c"], [0.3, "#ffe28a"], [0.5, "#9a6410"], [0.65, "#ffe9a0"], [0.82, "#c88a1c"], [1, "#fff3b0"]].forEach(([o, col]) => rimFill.addColorStop(o, col));
  } else {
    rimFill = wctx.createLinearGradient(0, 0, S, S); rimFill.addColorStop(0, "#fff0a8"); rimFill.addColorStop(0.5, "#b8801a"); rimFill.addColorStop(1, "#ffe08a");
  }
  wctx.beginPath(); wctx.arc(c, c, R, 0, TWO_PI); wctx.arc(c, c, rimIn, 0, TWO_PI, true); wctx.fillStyle = rimFill; wctx.fill();
  wctx.beginPath(); wctx.arc(c, c, rimIn, 0, TWO_PI); wctx.strokeStyle = "rgba(70,10,0,.7)"; wctx.lineWidth = 3; wctx.stroke();

  // Đèn LED chạy đuổi
  const leds = 28, ledR = (R + rimIn) / 2, bulb = S * 0.0125;
  const phase = ledMode === "spin" ? Math.floor(time / 55) : Math.floor(time / 120);
  for (let i = 0; i < leds; i++) {
    const a = (i / leds) * TWO_PI, x = c + Math.cos(a) * ledR, y = c + Math.sin(a) * ledR;
    const lit = ledMode === "win" ? (Math.floor(time / 170) + i) % 2 === 0 : (i + phase) % 3 === 0;
    if (lit) { wctx.fillStyle = "rgba(255,230,140,.28)"; wctx.beginPath(); wctx.arc(x, y, bulb * 2.4, 0, TWO_PI); wctx.fill(); }
    wctx.beginPath(); wctx.arc(x, y, bulb * (lit ? 1.15 : 0.9), 0, TWO_PI);
    wctx.fillStyle = lit ? "#fffbe0" : "#8a4f12"; wctx.fill();
  }

  // Các ô giải
  const glints = [];
  for (let i = 0; i < n; i++) {
    const a0 = rot + i * seg - Math.PI / 2, p = prizes[i], v = p.value;
    const kind = p.type === "none" ? "zero" : p.type === "fun" ? "fun" : p.type === "extra" ? "extra" : v >= 100000 ? "gold" : i % 2 ? "b" : "a";
    const cols = SEG_COLORS[kind];
    const g = wctx.createRadialGradient(c, c, r2 * 0.1, c, c, r2);
    g.addColorStop(0, cols[0]); g.addColorStop(0.6, cols[1]); g.addColorStop(1, cols[2]);
    wctx.beginPath(); wctx.moveTo(c, c); wctx.arc(c, c, r2, a0, a0 + seg); wctx.closePath();
    wctx.fillStyle = g; wctx.fill(); wctx.strokeStyle = "rgba(255,224,138,.55)"; wctx.lineWidth = 1.2; wctx.stroke();
    if (kind === "gold" || kind === "extra") glints.push(a0 + seg / 2, i);

    wctx.save(); wctx.translate(c, c); wctx.rotate(a0 + seg / 2); wctx.textBaseline = "middle"; wctx.textAlign = "right";
    const fs = Math.max(12, S * (n > 8 ? 0.05 : 0.06)), edge = r2 - S * 0.035;
    if (p.type === "none") {
      wctx.font = `800 ${fs * 0.8}px "Noto Serif Display", sans-serif`; wctx.fillStyle = "#ffe08a";
      wctx.fillText("🍀 May mắn", edge, 0);
    } else if (p.type === "money") {
      wctx.font = `800 ${fs * 1.1}px "Noto Serif Display", sans-serif`;
      wctx.lineWidth = 3; wctx.strokeStyle = kind === "gold" ? "rgba(255,255,255,.35)" : "rgba(0,0,0,.4)"; wctx.lineJoin = "round";
      const txt = shortLabel(v); wctx.strokeText(txt, edge, 0);
      wctx.fillStyle = kind === "gold" ? "#7a0a12" : "#ffe08a"; wctx.fillText(txt, edge, 0);
      wctx.save(); wctx.translate(r2 * 0.43, 0); wctx.rotate(Math.PI / 2); drawGoat(wctx, kind === "gold" ? GOAT_DARK : GOAT_GOLD, 0, 0, fs * 1.75, 0.92); wctx.restore();
    } else { // việc vui / quay thêm: tự co chữ cho vừa ô
      const txt = p.type === "extra" ? "✨ Quay thêm" : "🎁 " + p.label, avail = edge - S * 0.15;
      let size = fs * 0.95; wctx.font = `800 ${size}px "Noto Serif Display", serif`;
      while (wctx.measureText(txt).width > avail && size > 9) { size -= 1; wctx.font = `800 ${size}px "Noto Serif Display", serif`; }
      wctx.lineWidth = 3; wctx.strokeStyle = "rgba(0,0,0,.45)"; wctx.lineJoin = "round"; wctx.strokeText(txt, edge, 0);
      wctx.fillStyle = "#fff6d0"; wctx.fillText(txt, edge, 0);
    }
    wctx.restore();
  }

  // Đinh vàng ở các đường phân ô
  for (let i = 0; i < n; i++) {
    const a = rot + i * seg - Math.PI / 2, x = c + Math.cos(a) * (r2 - S * 0.004), y = c + Math.sin(a) * (r2 - S * 0.004);
    const sg = wctx.createRadialGradient(x - 1.5, y - 1.5, 0.5, x, y, S * 0.014);
    sg.addColorStop(0, "#fffbe0"); sg.addColorStop(1, "#b8801a");
    wctx.beginPath(); wctx.arc(x, y, S * 0.013, 0, TWO_PI); wctx.fillStyle = sg; wctx.fill();
  }

  // Lấp lánh trên ô vàng
  wctx.fillStyle = "#fff";
  for (let k = 0; k < glints.length; k += 2) {
    for (let j = 0; j < 2; j++) {
      const a = glints[k] + (j ? 0.12 : -0.1), rr = r2 * (j ? 0.78 : 0.58);
      const tw = Math.pow(Math.max(0, Math.sin(time / 260 + glints[k + 1] * 1.7 + j * 2.4)), 3);
      if (tw > 0.02) star(wctx, c + Math.cos(a) * rr, c + Math.sin(a) * rr, S * 0.028 * tw);
    }
  }

  // Tâm vòng
  const ringG = wctx.createRadialGradient(c - 5, c - 5, 2, c, c, S * 0.115);
  ringG.addColorStop(0, "#fff3b0"); ringG.addColorStop(0.7, "#c88a1c"); ringG.addColorStop(1, "#7a4a0c");
  wctx.beginPath(); wctx.arc(c, c, S * 0.115, 0, TWO_PI); wctx.fillStyle = ringG; wctx.fill();
  const hub = wctx.createRadialGradient(c - 6, c - 8, 2, c, c, S * 0.088);
  hub.addColorStop(0, "#ff6a5a"); hub.addColorStop(1, "#8c0a12");
  wctx.beginPath(); wctx.arc(c, c, S * 0.088, 0, TWO_PI); wctx.fillStyle = hub; wctx.fill();
  wctx.beginPath(); wctx.arc(c, c, S * 0.088, 0, TWO_PI); wctx.lineWidth = 2; wctx.strokeStyle = "rgba(255,230,140,.8)"; wctx.stroke();
  drawGoat(wctx, GOAT_GOLD, c, c + S * 0.004, S * 0.135);
  if (!spinning) { // vòng sáng lan tỏa nhắc người chơi bấm quay
    const t = (time % 2200) / 2200;
    wctx.beginPath(); wctx.arc(c, c, S * 0.115 + t * S * 0.08, 0, TWO_PI);
    wctx.strokeStyle = `rgba(255,230,140,${0.7 * (1 - t)})`; wctx.lineWidth = 3; wctx.stroke();
  }

  // Bóng kính phản chiếu
  const gl = wctx.createRadialGradient(c - R * 0.35, c - R * 0.45, 0, c - R * 0.2, c - R * 0.3, R * 0.95);
  gl.addColorStop(0, "rgba(255,255,255,.22)"); gl.addColorStop(0.5, "rgba(255,255,255,.04)"); gl.addColorStop(1, "rgba(255,255,255,0)");
  wctx.beginPath(); wctx.arc(c, c, r2, 0, TWO_PI); wctx.fillStyle = gl; wctx.fill();
}

const indexUnderPointer = () => {
  const seg = TWO_PI / prizes.length;
  return Math.floor((((-rot % TWO_PI) + TWO_PI) % TWO_PI) / seg) % prizes.length;
};
let lastIdx = 0, lastTick = 0;
function frame(time) {
  const idx = indexUnderPointer();
  if (idx !== lastIdx) {
    lastIdx = idx;
    if (spinning) {
      Sound.tick();
      if (time - lastTick > 70) buzz(8);
      lastTick = time;
      els.pointer.animate([{ transform: "rotate(0)" }, { transform: "rotate(-26deg)" }, { transform: "rotate(0)" }], { duration: 110 });
    }
  }
  drawWheel(time); drawPetals();
  if (fxOn) { drawBg(time); ambientFireworks(time); drawFx(); }
  requestAnimationFrame(frame);
}

function animateTo(index, duration = 6200) {
  return new Promise((resolve) => {
    const seg = TWO_PI / prizes.length;
    const target = -(index + 0.15 + Math.random() * 0.7) * seg;
    const delta = ((((target - rot) % TWO_PI) + TWO_PI) % TWO_PI) + TWO_PI * (5 + Math.floor(Math.random() * 3));
    const start = rot, t0 = performance.now();
    (function step(now) {
      const p = Math.min(1, (now - t0) / duration);
      const pull = p < 0.06 ? -Math.sin((p / 0.06) * Math.PI) * 0.12 : 0; // lấy đà ngược nhẹ
      rot = start + delta * (1 - Math.pow(1 - p, 4)) + pull;
      p < 1 ? requestAnimationFrame(step) : resolve();
    })(t0);
  });
}
function matchIndex(r) {
  if (!r) return -1;
  return prizes.findIndex((p) => p.type === r.type && (r.type === "money" ? p.value === r.prize : r.type === "fun" ? p.label === r.label : true));
}
function restOnResult(r) {
  const i = matchIndex(r);
  if (i >= 0) rot = -(i + 0.5) * (TWO_PI / prizes.length);
}

/* ====================== Đếm ngược Tết ====================== */
const TET = new Date(2027, 1, 6, 0, 0, 0); // Mùng 1 Tết Đinh Mùi: 06/02/2027
function tickCountdown() {
  const box = $("#countdown"), ms = TET - Date.now();
  if (ms <= 0) {
    if (ms > -3 * 864e5) { box.hidden = false; box.innerHTML = "🎆 <b>Chúc mừng năm mới Đinh Mùi!</b>"; } else box.hidden = true;
    return;
  }
  const d = Math.floor(ms / 864e5), h = Math.floor((ms % 864e5) / 36e5), m = Math.floor((ms % 36e5) / 6e4), s = Math.floor((ms % 6e4) / 1e3);
  const p = (x) => String(x).padStart(2, "0");
  box.hidden = false; box.innerHTML = `⏳ Còn <b>${d}</b> ngày <b>${p(h)}:${p(m)}:${p(s)}</b> nữa là Tết`;
}

/* ====================== Giao diện theo trạng thái ====================== */
function setGreeting(html, error = false) {
  els.greeting.innerHTML = html; els.greeting.classList.toggle("error", error);
}
function setSpinLabel(text, busy = false) { els.spin.textContent = text; els.spin.classList.toggle("busy", busy); }

const toArr = (x) => (Array.isArray(x) ? x.filter(Boolean) : x ? Object.values(x).filter(Boolean) : []);
function normInvite(raw) {
  if (!raw) return raw;
  const legacy = !raw.play; // link tạo từ phiên bản cũ (một lượt, không có nhánh play)
  const results = legacy
    ? raw.used && raw.prizeLabel ? [{ who: raw.name, type: Number(raw.prize) > 0 ? "money" : "none", prize: Number(raw.prize) || 0, label: raw.prizeLabel }] : []
    : toArr(raw.play.results);
  const players = toArr(raw.players);
  return {
    ...raw, legacy, results, players: players.length ? players : [raw.name], spins: Number(raw.spins) || 1,
    spinsLeft: legacy ? (raw.used ? 0 : 1) : Number(raw.play.spinsLeft) || 0,
    pending: legacy ? (raw.used && !raw.prizeLabel ? "legacy" : null) : raw.play.pending || null,
    expiresAt: Number(raw.expiresAt) || 0,
  };
}
const whoAt = (i) => invite.players[i] || (invite.players.length === 1 ? (i ? `${invite.players[0]} (lượt ${i + 1})` : invite.players[0]) : invite.spins > 1 ? `Lượt ${i + 1}` : invite.name);
const isExpired = () => !!invite && invite.expiresAt > 0 && Date.now() > invite.expiresAt;
const canSpin = () => !!invite && !invite.legacy && invite.spinsLeft > 0 && !invite.pending && !isExpired();

let shownN = 0;
const IC = (id) => `<svg class="ic"><use href="#ic-${id}"/></svg>`;
const RES_ICON = { money: IC("env"), fun: IC("gift"), extra: IC("star"), none: IC("clover") };
function renderResults(inv) {
  const rs = inv.results, total = rs.reduce((a, r) => a + (r.type === "money" ? Number(r.prize) || 0 : 0), 0), solo = rs.length === 1;
  const item = (r, i) => `<li class="rl${i >= shownN ? " fresh" : ""} t-${r.type || "money"}" style="--i:${i - shownN}">
    <span class="rl-ic">${RES_ICON[r.type] || RES_ICON.money}</span>
    <span class="rl-who"><b>${esc(r.who || "")}</b>${solo || /^Lượt\s/.test(r.who || "") ? "" : `<small>Lượt ${i + 1}</small>`}</span>
    <span class="rl-what">${esc(r.label)}</span></li>`;
  els.resultList.classList.toggle("solo", solo);
  els.resultList.innerHTML = rs.map(item).join("") +
    (total > 0 && rs.length > 1 ? `<li class="rl-total${rs.length > shownN ? " fresh" : ""}" style="--i:${rs.length - shownN}"><span>${IC("coin")}Tổng lộc nhận được</span><b>${fmt(total)}</b></li>` : "");
  shownN = rs.length;
}

function render() {
  syncBoard();
  els.resultCard.hidden = true; els.spin.disabled = true; setSpinLabel("🧧 QUAY NGAY"); $("#luckBadge").hidden = true;
  if (!isConfigured()) return setGreeting("⚙️ Chưa cấu hình Firebase. Hãy dán config vào <b style='font:700 1rem Lora'>firebase-config.js</b>.", true);
  if (!token) return setGreeting("Link không hợp lệ, vui lòng xin link mới từ chủ nhà 🧧", true);
  if (invite === undefined) return setGreeting("Đang tải lì xì của bạn...");
  if (invite === null) return setGreeting("Link không hợp lệ, vui lòng xin link mới từ chủ nhà 🧧", true);
  const inv = invite, last = inv.results[inv.results.length - 1];
  if (inv.results.length) {
    renderResults(inv);
    els.resultCard.hidden = false;
    if (!spinning) restOnResult(last);
  }
  if (inv.pending) { setSpinLabel("ĐANG XỬ LÝ"); return setGreeting("Lượt quay đang được xử lý. Nếu chờ lâu, hãy báo chủ nhà nhé!", true); }
  if (inv.spinsLeft === 0) { setSpinLabel("ĐÃ QUAY XONG"); return setGreeting(`Bạn đã quay lì xì rồi, <b>${esc(inv.name)}</b>!`); }
  if (inv.legacy) return setGreeting("Link này được tạo từ phiên bản cũ. Hãy xin link mới từ chủ nhà 🧧", true);
  if (isExpired()) { setSpinLabel("HẾT HẠN"); return setGreeting("⏰ Link đã hết hạn.<br />Hãy nhờ chủ nhà gửi link mới nhé!", true); }
  const idx = inv.results.length, total = idx + inv.spinsLeft;
  const exp = inv.expiresAt ? `<br /><small>⏳ Hết hạn lúc ${fmtTime(inv.expiresAt)}</small>` : "";
  setGreeting(total > 1
    ? `Đến lượt <b>${esc(whoAt(idx))}</b>!<br />Lượt ${idx + 1} / ${total} 🎊${exp}`
    : `Chào <b>${esc(inv.name)}</b>!<br />Chúc mừng năm mới 🎊${exp}`);
  setSpinLabel(needMg() ? "🎋 BẮT ĐẦU HỘI XUÂN" : "🧧 QUAY NGAY"); updateBadge();
  els.spin.disabled = false;
}

/* ---------- Bảng xếp hạng ---------- */
function syncBoard() {
  const box = $("#board"), show = boardOn && !!invite;
  box.hidden = !show;
  if (!show) { if (unsubBoard) { unsubBoard(); unsubBoard = null; } return; }
  if (unsubBoard || !db) return;
  unsubBoard = onValue(query(ref(db, "leaderboard"), orderByChild("prize"), limitToLast(10)), (snap) => {
    const rows = []; snap.forEach((ch) => { rows.push(ch.val()); }); rows.reverse();
    renderBoard(rows);
  });
}
function renderBoard(rows) {
  $("#boardList").innerHTML = rows.length
    ? rows.map((r, i) => `<li class="rk${i < 3 ? i + 1 : ""}" style="--i:${i * 0.05}s"><span class="rk">${i === 0 ? IC("crown").replace('class="ic"', 'class="ic crown"') : ""}<em>${i + 1}</em></span><span class="nm">${esc(r.name)}</span><span class="am">${fmt(r.prize)}</span></li>`).join("")
    : `<div class="board-empty">Chưa có ai trúng, hãy là người đầu tiên!</div>`;
}

/* ====================== Chọn giải & giao dịch ====================== */
function pickPrize(list, remaining, luck = 0, noExtra = false) {
  // may mắn (0–3) chỉ nghiêng nhẹ tỷ lệ: ô tiền ≥ 50K tăng tối đa x1.75, ô "may mắn" giảm tối đa 90%
  const adj = (p) => (p.type === "none" ? Math.max(0.1, 1 - 0.3 * luck) : p.type === "money" && p.value >= 50000 ? 1 + 0.25 * luck : 1);
  const all = list.map((p, i) => ({ ...p, i, weight: p.weight * adj(p) }));
  const eligible = all.filter((p) => p.weight > 0 && (p.type !== "money" || p.value <= remaining) && !(noExtra && p.type === "extra"));
  if (eligible.length) {
    let r = Math.random() * eligible.reduce((a, p) => a + p.weight, 0);
    for (const p of eligible) if ((r -= p.weight) < 0) return p;
    return eligible[eligible.length - 1];
  }
  const safe = all.filter((p) => p.type === "none");
  return safe[(Math.random() * safe.length) | 0];
}

let db, inviteRef, playRef, settingsRef;

async function spin() {
  if (spinning || !canSpin() || needMg()) return;
  spinning = true; els.spin.disabled = true; setSpinLabel("ĐANG XỬ LÝ...", true);
  Sound.start();
  const claimId = Math.random().toString(36).slice(2), idx = invite.results.length, who = whoAt(idx), luck = mg.luck || 0;
  let prize = null, claimed = false, recorded = false;
  try {
    // 1) Chiếm lượt (nguyên tử): trừ 1 lượt và đặt dấu "đang quay". Bấm 2 lần / F5 / 2 thiết bị đều không quay được lượt thứ hai.
    const claim = await runTransaction(playRef, (cur) => {
      if (cur === null) return cur;
      if (cur.pending || (Number(cur.spinsLeft) || 0) < 1) return; // abort
      if (invite.expiresAt && Date.now() > invite.expiresAt) return; // hết hạn
      return { ...cur, spinsLeft: Number(cur.spinsLeft) - 1, pending: claimId };
    });
    if (!claim.committed || claim.snapshot.val()?.pending !== claimId) {
      spinning = false; render(); return; // đã bị dùng ở nơi khác / hết hạn → listener cập nhật UI
    }
    claimed = true;

    // 2) Chọn giải theo tỷ lệ; ô tiền thì trừ quỹ nguyên tử, nếu quỹ vừa đổi thì chọn lại.
    const extras = invite.results.filter((r) => r.type === "extra").length;
    for (let attempt = 0; attempt < 6 && !prize; attempt++) {
      const s = (await get(settingsRef)).val() || {};
      const list = normalizePrizes(s.prizes);
      const remaining = Number(s.remainingBudget) || 0;
      const pick = pickPrize(list, remaining, luck, extras >= 2);
      if (pick.type !== "money") { prize = { ...pick, list }; break; }
      const tx = await runTransaction(ref(db, "settings/remainingBudget"), (cur) => {
        if (cur === null) return cur;
        if (typeof cur !== "number" || cur < pick.value) return; // abort: không đủ quỹ
        return cur - pick.value;
      });
      if (tx.committed && tx.snapshot.exists()) prize = { ...pick, list };
    }
    if (!prize) { // fallback an toàn
      const list = normalizePrizes((await get(ref(db, "settings/prizes"))).val());
      prize = { type: "none", value: 0, label: "", i: list.findIndex((p) => p.type === "none"), list };
    }

    // 3) Ghi kết quả (và cộng lượt nếu trúng "Quay thêm"), rồi quay đến đúng ô
    prizes = prize.list; lastIdx = indexUnderPointer();
    const res = { who, type: prize.type, prize: prize.type === "money" ? prize.value : 0, label: prizeText(prize), luck, ...(mg.title ? { fortune: mg.title } : {}), ...(mg.parts && mg.parts.length ? { games: mg.parts.map((p) => p.id) } : {}), at: Date.now() };
    const done = await runTransaction(playRef, (cur) => {
      if (!cur || cur.pending !== claimId) return;
      return { ...cur, results: [...toArr(cur.results), res], pending: null, spinsLeft: (Number(cur.spinsLeft) || 0) + (res.type === "extra" ? 1 : 0) };
    });
    if (!done.committed) throw new Error("Không ghi được kết quả");
    recorded = true;
    rawInvite = { ...rawInvite, play: done.snapshot.val() }; invite = normInvite(rawInvite);
    if (boardOn && res.prize > 0) push(ref(db, "leaderboard"), { name: who, prize: res.prize, label: res.label, at: res.at }).catch(() => {});
    setSpinLabel("ĐANG QUAY...", true); ledMode = "spin"; els.stage.classList.add("spinning");
    await animateTo(prize.i);
    spinning = false; ledMode = "idle"; els.stage.classList.remove("spinning");
    showResult(res);
  } catch (err) {
    console.error(err);
    // chưa chốt kết quả thì trả lại lượt
    if (claimed && !recorded) await runTransaction(playRef, (cur) => (cur && cur.pending === claimId ? { ...cur, spinsLeft: (Number(cur.spinsLeft) || 0) + 1, pending: null } : cur)).catch(() => {});
    spinning = false; ledMode = "idle"; els.stage.classList.remove("spinning");
    setGreeting("Có lỗi kết nối, vui lòng thử lại!", true);
    setTimeout(render, 2500);
  }
}

/* ====================== Kết quả: mở phong bao ====================== */
function countUp(res) {
  els.modalAmount.classList.toggle("txt", res.type !== "money" || String(res.label).length > 12);
  if (res.type !== "money" || !res.prize) { els.modalAmount.textContent = res.label; return; }
  const t0 = performance.now(), D = 1300;
  (function f(now) {
    const p = Math.min(1, (now - t0) / D);
    els.modalAmount.textContent = p < 1 ? fmt(Math.round(res.prize * (1 - Math.pow(1 - p, 3)))) : res.label;
    if (p < 1) requestAnimationFrame(f);
  })(t0);
}

const REVEAL_TITLES = { money: "Chúc mừng bạn nhận được", none: "Lộc may mắn đang chờ bạn", fun: "Nhiệm vụ vui dành cho bạn 🎁", extra: "Bạn được quay thêm một lượt! ✨" };
function openReveal(res, fresh) {
  els.envelope.classList.remove("open");
  els.envelope.dataset.tier = res.type === "money" ? (res.prize >= 200000 ? 3 : res.prize >= 50000 ? 2 : 1) : 0;
  els.modalBg.dataset.tier = els.envelope.dataset.tier;
  els.modalTitle.textContent = REVEAL_TITLES[res.type] || REVEAL_TITLES.money;
  $("#modalClose").textContent = !fresh ? "Đóng 🧧" : res.type === "extra" ? "Quay tiếp nào 🎡" : invite && invite.spinsLeft > 0 ? "Lượt tiếp theo ➜" : "Nhận lộc 🎉";
  els.modalAmount.textContent = ""; currentWish = invite?.wish ? invite.wish : WISHES[(Math.random() * WISHES.length) | 0];
  els.modalWish.textContent = "“" + currentWish + "”";
  els.modalBg.classList.add("open");
  setTimeout(() => { els.envelope.classList.add("open"); if (fresh) Sound.win(); }, 500);
  setTimeout(() => { countUp(res); if (fresh && res.type !== "none") celebrate(res); }, 1250);
}

function showResult(res) {
  openReveal(res, true);
  ledMode = "win"; setTimeout(() => { if (!spinning) ledMode = "idle"; }, 4000);
  render();
}

function celebrate(res) {
  const value = res.type === "money" ? res.prize : 0;
  const tier = value >= 200000 ? 3 : value >= 50000 ? 2 : 1;
  buzz([60, 40, 60, 40, 160]);
  if (fxOn) for (let i = 0; i < 3 + tier * 2; i++) {
    setTimeout(() => fxFW.launch(rand(W * 0.12, W * 0.88), rand(H * 0.1, H * 0.45), FW_COLORS[(Math.random() * FW_COLORS.length) | 0]), i * 260);
  }
  if (typeof confetti !== "function") return;
  const colors = ["#ffe08a", "#f5b83d", "#ff4d4d", "#ffffff", "#ffb7c5"];
  let shapes;
  try { shapes = [confetti.shapeFromText({ text: res.type === "fun" ? "🎁" : "🧧", scalar: 2 }), confetti.shapeFromText({ text: res.type === "extra" ? "✨" : "🌸", scalar: 2 }), "circle", "square"]; } catch (_) { shapes = undefined; }
  confetti({ particleCount: 90 + tier * 40, spread: 100, origin: { y: 0.6 }, colors, shapes, scalar: 1.6, zIndex: 70 });
  const end = Date.now() + 1400 + tier * 600;
  (function loop() {
    confetti({ particleCount: 4, angle: 60, spread: 60, origin: { x: 0, y: 0.7 }, colors, shapes, scalar: 1.4, zIndex: 70 });
    confetti({ particleCount: 4, angle: 120, spread: 60, origin: { x: 1, y: 0.7 }, colors, shapes, scalar: 1.4, zIndex: 70 });
    if (Date.now() < end) requestAnimationFrame(loop);
  })();
}

/* ====================== Ảnh chia sẻ kết quả ====================== */
function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.id); toast.id = setTimeout(() => t.classList.remove("show"), 2400);
}
function wrapLines(ctx, text, maxW) {
  const words = text.split(/\s+/), lines = []; let line = "";
  for (const w of words) {
    const test = line ? line + " " + w : w;
    if (ctx.measureText(test).width > maxW && line) { lines.push(line); line = w; } else line = test;
  }
  if (line) lines.push(line);
  return lines;
}
function drawLantern(ctx, x, y, s) {
  ctx.strokeStyle = "#f5b83d"; ctx.lineWidth = 3 * s; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, y); ctx.stroke();
  const g = ctx.createRadialGradient(x - 14 * s, y + 30 * s, 4, x, y + 50 * s, 60 * s);
  g.addColorStop(0, "#ff6a5a"); g.addColorStop(0.6, "#d4141d"); g.addColorStop(1, "#8c0a12");
  ctx.save(); ctx.shadowColor = "rgba(255,110,60,.7)"; ctx.shadowBlur = 40 * s;
  ctx.fillStyle = g; ctx.beginPath(); ctx.ellipse(x, y + 50 * s, 44 * s, 52 * s, 0, 0, TWO_PI); ctx.fill(); ctx.restore();
  ctx.fillStyle = "#f5b83d"; ctx.fillRect(x - 24 * s, y - 4 * s, 48 * s, 10 * s); ctx.fillRect(x - 24 * s, y + 96 * s, 48 * s, 10 * s);
  ctx.fillRect(x - 2 * s, y + 106 * s, 4 * s, 40 * s);
}
async function buildShareImage(name, label, text, type = "money") {
  try { await Promise.all(['800 100px "Noto Serif Display"', '400 100px "Great Vibes"', '500 40px "Lora"'].map((f) => document.fonts.load(f))); } catch (_) {}
  const Wd = 1080, Ht = 1350, cv = document.createElement("canvas"); cv.width = Wd; cv.height = Ht;
  const c = cv.getContext("2d");
  const bg = c.createRadialGradient(Wd / 2, 380, 60, Wd / 2, 500, 1100);
  bg.addColorStop(0, "#c4161f"); bg.addColorStop(0.55, "#7a0b14"); bg.addColorStop(1, "#2f0206");
  c.fillStyle = bg; c.fillRect(0, 0, Wd, Ht);
  // họa tiết + sao
  c.strokeStyle = "rgba(255,224,138,.07)"; c.lineWidth = 2;
  for (let x = 0; x < Wd + 60; x += 60) for (let y = 0; y < Ht + 60; y += 60) { c.beginPath(); c.arc(x, y, 26, 0, TWO_PI); c.stroke(); }
  c.fillStyle = "#fff3c4";
  for (let i = 0; i < 70; i++) { c.globalAlpha = rand(0.2, 0.8); star(c, rand(0, Wd), rand(0, Ht), rand(3, 10)); }
  c.globalAlpha = 1;
  // khung vàng
  c.strokeStyle = "#f5b83d"; c.lineWidth = 8; c.beginPath(); c.roundRect(36, 36, Wd - 72, Ht - 72, 36); c.stroke();
  c.strokeStyle = "rgba(255,224,138,.45)"; c.lineWidth = 2; c.beginPath(); c.roundRect(56, 56, Wd - 112, Ht - 112, 26); c.stroke();
  drawLantern(c, 150, 70, 1.1); drawLantern(c, Wd - 150, 70, 1.1); drawLantern(c, 270, 56, 0.7); drawLantern(c, Wd - 270, 56, 0.7);

  c.textAlign = "center"; c.textBaseline = "alphabetic";
  const gold = c.createLinearGradient(0, 0, Wd, 0);
  gold.addColorStop(0, "#d99a25"); gold.addColorStop(0.5, "#fff3b0"); gold.addColorStop(1, "#d99a25");
  c.shadowColor = "rgba(0,0,0,.45)"; c.shadowBlur = 14; c.shadowOffsetY = 4;
  c.fillStyle = gold; c.font = '900 92px "Noto Serif Display", serif'; c.fillText("LÌ XÌ TẾT 2027", Wd / 2, 330);
  c.shadowBlur = 0; c.shadowOffsetY = 0;
  c.fillStyle = "#ffe08a"; c.font = '500 34px "Lora", sans-serif'; c.fillText("XUÂN ĐINH MÙI · AN KHANG THỊNH VƯỢNG", Wd / 2, 385);

  c.fillStyle = "#fff4d6"; c.font = '500 44px "Lora", sans-serif'; c.fillText("Chúc mừng", Wd / 2, 480);
  let nameSize = 190; c.font = `400 ${nameSize}px "Great Vibes", cursive`;
  while (c.measureText(name).width > 880 && nameSize > 50) { nameSize -= 6; c.font = `400 ${nameSize}px "Great Vibes", cursive`; }
  c.fillStyle = "#ffe08a"; c.shadowColor = "rgba(255,200,80,.6)"; c.shadowBlur = 24; c.fillText(name, Wd / 2, 620); c.shadowBlur = 0;

  // thẻ lì xì
  const cx = 110, cy = 680, cw = Wd - 220, ch = 330;
  const card = c.createLinearGradient(0, cy, 0, cy + ch);
  card.addColorStop(0, "#fff6d0"); card.addColorStop(0.6, "#ffe08a"); card.addColorStop(1, "#f5b83d");
  c.shadowColor = "rgba(0,0,0,.5)"; c.shadowBlur = 40; c.shadowOffsetY = 14;
  c.fillStyle = card; c.beginPath(); c.roundRect(cx, cy, cw, ch, 36); c.fill(); c.shadowBlur = 0; c.shadowOffsetY = 0;
  c.strokeStyle = "#fff0b0"; c.lineWidth = 5; c.stroke();
  c.fillStyle = "#6b0a12"; c.font = '700 38px "Lora", sans-serif'; c.fillText({ money: "đã nhận được lì xì", none: "Lộc may mắn đang chờ bạn", fun: "nhận nhiệm vụ vui 🎁", extra: "được quay thêm một lượt ✨" }[type] || "đã nhận được lì xì", Wd / 2, cy + 85);
  let aSize = 170; c.font = `900 ${aSize}px "Noto Serif Display", serif`;
  while (c.measureText(label).width > cw - 80 && aSize > 90) { aSize -= 8; c.font = `900 ${aSize}px "Noto Serif Display", serif`; }
  c.fillStyle = "#a30f1a"; c.shadowColor = "rgba(255,255,255,.7)"; c.shadowOffsetY = 4;
  if (c.measureText(label).width > cw - 80) { // nhãn dài (việc vui): xuống dòng
    c.font = '800 70px "Noto Serif Display", serif';
    wrapLines(c, label, cw - 80).slice(0, 2).forEach((l, k) => c.fillText(l, Wd / 2, cy + 200 + k * 80));
  } else c.fillText(label, Wd / 2, cy + 235);
  c.shadowOffsetY = 0; c.shadowColor = "transparent";

  // lời chúc
  c.fillStyle = "#ffe9b0"; c.font = 'italic 500 40px "Lora", sans-serif';
  const lines = wrapLines(c, "“" + text + "”", 800).slice(0, 5);
  lines.forEach((l, i) => c.fillText(l, Wd / 2, 1105 + i * 58));

  c.fillStyle = "rgba(255,224,138,.8)"; c.font = '500 28px "Lora", sans-serif';
  c.fillText("🧧 " + location.host + location.pathname.replace(/index\.html$/, ""), Wd / 2, Ht - 80);
  return new Promise((res) => cv.toBlob(res, "image/png"));
}
async function shareResult() {
  const r = invite?.results?.[invite.results.length - 1];
  if (!r) return;
  const who = r.who || invite.name;
  toast("Đang tạo ảnh... 🎨");
  try {
    const blob = await buildShareImage(who, r.label, currentWish || invite.wish || WISHES[0], r.type);
    const file = new File([blob], "li-xi-tet-2027.png", { type: "image/png" });
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: "Lì xì Tết 2027", text: `${who}: ${r.label} - Lì xì Tết 2027! 🧧` }); return; }
      catch (e) { if (e.name === "AbortError") return; }
    }
    const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = "li-xi-tet-2027.png";
    document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
    toast("Đã lưu ảnh, hãy gửi cho mọi người nhé ✔");
  } catch (e) { console.error(e); toast("Không tạo được ảnh, thử lại nhé"); }
}

/* ====================== Trò chơi mở màn: mỗi lượt chơi 2–3 trò ngẫu nhiên ====================== */
const FORTUNES = [
  { tier: "Đại cát", luck: 1, text: "Xuân sang gặp quý nhân, tiền vào như nước, việc gì cũng thuận!" },
  { tier: "Đại cát", luck: 1, text: "Hoa mai nở rộ đúng giờ Tý, năm nay phát tài phát lộc!" },
  { tier: "Thượng cát", luck: 0, text: "Thần Tài gõ cửa, nhớ đừng ngủ quên không ra mở nhé!" },
  { tier: "Thượng cát", luck: 0, text: "Năm nay ăn đâu no đó, đi đâu cũng có người mời cơm." },
  { tier: "Thượng cát", luck: 0, text: "Quý nhân phù trợ, học hành thi cử đều đỗ cao." },
  { tier: "Thượng cát", luck: 0, text: "Gặp hạn thì có người đỡ, gặp lộc thì có người chia." },
  { tier: "Trung cát", luck: 0, text: "Chăm chỉ thêm một chút, lộc lá sẽ đến nhiều hơn mong đợi." },
  { tier: "Trung cát", luck: 0, text: "Cười nhiều thì giàu, buồn ít thì sống thọ." },
  { tier: "Trung cát", luck: 0, text: "Đi chậm mà chắc, năm nay chuyện gì cũng êm." },
  { tier: "Tiểu cát", luck: 0, text: "Lộc nhỏ mà vui, của ít lòng nhiều, quý hồ tình cảm." },
  { tier: "Tiểu cát", luck: 0, text: "Đầu năm có lộc, cuối năm có phước, cứ vui là được." },
  { tier: "Tiểu cát", luck: 0, text: "Ăn Tết thật no, ví tiền sẽ tự biết đường phình ra." },
];
const TIER_P = [["Đại cát", 0.15], ["Thượng cát", 0.3], ["Trung cát", 0.3], ["Tiểu cát", 0.25]];
function drawFortune() {
  let r = Math.random(), tier = "Tiểu cát";
  for (const [t, p] of TIER_P) { if ((r -= p) < 0) { tier = t; break; } }
  const pool = FORTUNES.filter((f) => f.tier === tier);
  return { ...pool[(Math.random() * pool.length) | 0], no: 1 + ((Math.random() * 60) | 0) };
}
const QUIZ = [
  { q: "Bánh chưng truyền thống được gói bằng loại lá nào?", a: "Lá dong", w: ["Lá chuối", "Lá sen", "Lá tre"] },
  { q: "Hoa nào là biểu tượng của Tết ở miền Nam?", a: "Hoa mai", w: ["Hoa đào", "Hoa cúc", "Hoa sen"] },
  { q: "Hoa nào là biểu tượng của Tết ở miền Bắc?", a: "Hoa đào", w: ["Hoa mai", "Hoa hồng", "Hoa lan"] },
  { q: "Năm 2027 là năm con gì theo âm lịch?", a: "Con Dê (Mùi)", w: ["Con Ngựa (Ngọ)", "Con Khỉ (Thân)", "Con Rắn (Tỵ)"] },
  { q: "Ông Công, Ông Táo về trời vào ngày nào?", a: "23 tháng Chạp", w: ["30 tháng Chạp", "Mùng 1 Tết", "15 tháng Giêng"] },
  { q: "Theo tích Ông Táo, con vật nào chở Ông Táo lên trời?", a: "Cá chép", w: ["Con hạc", "Con ngựa", "Con rồng"] },
  { q: "Tục \"xông đất\" đầu năm nhằm mục đích gì?", a: "Cầu may mắn cả năm", w: ["Quét dọn nhà cửa", "Đuổi ma quỷ", "Cúng tổ tiên"] },
  { q: "Bao lì xì ngày Tết thường có màu gì?", a: "Màu đỏ", w: ["Màu xanh", "Màu trắng", "Màu đen"] },
  { q: "Khoảnh khắc chuyển giao giữa năm cũ và năm mới gọi là gì?", a: "Giao thừa", w: ["Tất niên", "Khai xuân", "Rằm"] },
  { q: "Quả nào thường có trong mâm ngũ quả miền Bắc?", a: "Bưởi", w: ["Mãng cầu", "Dừa", "Đu đủ"] },
  { q: "\"Cầu – Dừa – Đủ – Xài\" là cách chơi chữ của mâm ngũ quả miền nào?", a: "Miền Nam", w: ["Miền Bắc", "Miền Trung", "Tây Bắc"] },
  { q: "Một năm âm lịch có bao nhiêu con giáp?", a: "12", w: ["10", "8", "14"] },
  { q: "Món dưa nào hay ăn kèm bánh chưng, thịt đông ngày Tết?", a: "Dưa hành", w: ["Dưa hấu", "Dưa leo", "Dưa lưới"] },
  { q: "Câu chúc \"An khang thịnh vượng\" có nghĩa là gì?", a: "Bình an và giàu có", w: ["Học giỏi chăm ngoan", "Đi xa an toàn", "Ăn ngon ngủ kỹ"] },
  { q: "Theo truyền thống, cây nêu ngày Tết dùng để làm gì?", a: "Xua đuổi ma quỷ", w: ["Treo đèn trang trí", "Phơi bánh chưng", "Đánh dấu ranh giới nhà"] },
  { q: "Tết Nguyên Đán là Tết vào dịp nào?", a: "Đầu năm âm lịch", w: ["Giữa năm dương lịch", "Cuối năm dương lịch", "Mùa gặt lúa"] },
];
const BAU = [["Bầu", "🎃"], ["Cua", "🦀"], ["Tôm", "🦐"], ["Cá", "🐟"], ["Gà", "🐓"], ["Nai", "🦌"]];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const starStr = (n, max) => "★".repeat(n) + "☆".repeat(max - n);
const shuffle = (a) => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = (Math.random() * (i + 1)) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

const MG_CAP = 4; // tổng may mắn tối đa
let mg = { done: false, luck: 0 }, mgFor = null;
const mgKey = () => "tetMg:" + token + ":" + (invite ? invite.results.length : 0);
const needMg = () => {
  if (!invite || !canSpin() || invite.minigames === false) return false;
  loadMg(); return !mg.done;
};
function loadMg() {
  const k = mgKey(); if (mgFor === k) return; mgFor = k;
  try { mg = JSON.parse(localStorage.getItem(mgKey())) || { done: false, luck: 0 }; } catch (_) { mg = { done: false, luck: 0 }; }
}
const saveMg = () => localStorage.setItem(mgKey(), JSON.stringify(mg));
const luckSoFar = () => (mg.parts || []).reduce((a, p) => a + (p.luck || 0), 0);
function calcLuck(parts) {
  let add = parts.reduce((a, p) => a + (p.luck || 0), 0);
  const mult = parts.reduce((m, p) => Math.max(m, p.mult || 1), 1);
  if (mult > 1) add = Math.max(add * mult, add + 1);
  return Math.min(MG_CAP, add);
}
const mgBg = $("#mgBg"), mgBox = $("#mgBox");

function updateBadge() {
  const b = $("#luckBadge");
  const show = mg.done && canSpin() && (mg.luck || mg.title);
  b.hidden = !show;
  if (show) b.innerHTML = `🍀 May mắn <b>${"✨".repeat(mg.luck) || "–"}</b>${mg.title ? ` · Quẻ <b>${mg.title}</b>` : ""}`;
}

/* --- cảm biến lắc điện thoại --- */
let motionHandler = null;
async function enableMotion(cb) {
  try {
    if (typeof DeviceMotionEvent !== "undefined" && typeof DeviceMotionEvent.requestPermission === "function") {
      if ((await DeviceMotionEvent.requestPermission()) !== "granted") return;
    }
    let last = null, lastT = 0;
    motionHandler = (e) => {
      const a = e.accelerationIncludingGravity; if (!a) return;
      const now = performance.now(), cur = { x: a.x || 0, y: a.y || 0, z: a.z || 0 };
      if (last && Math.abs(cur.x - last.x) + Math.abs(cur.y - last.y) + Math.abs(cur.z - last.z) > 25 && now - lastT > 150) { lastT = now; cb(); }
      last = cur;
    };
    addEventListener("devicemotion", motionHandler);
  } catch (_) { /* không hỗ trợ → dùng chạm */ }
}
function disableMotion() { if (motionHandler) { removeEventListener("devicemotion", motionHandler); motionHandler = null; } }

const TREE_SVG = `<svg viewBox="0 0 260 250" class="tree-svg" aria-hidden="true">
  <ellipse cx="130" cy="244" rx="70" ry="7" fill="rgba(0,0,0,.35)" />
  <g stroke="#5a2a10" fill="none" stroke-linecap="round">
    <path d="M122 246 C124 196 128 164 130 124" stroke-width="15" />
    <path d="M128 156 C100 146 80 124 58 92" stroke-width="8" /><path d="M130 140 C160 124 186 108 208 76" stroke-width="8" />
    <path d="M130 128 C128 98 131 72 128 42" stroke-width="7" /><path d="M126 120 C108 108 100 90 96 68" stroke-width="5" />
    <path d="M132 112 C150 100 160 84 164 66" stroke-width="5" />
  </g>
  <use href="#mai" x="30" y="66" width="44" height="44" /><use href="#mai" x="68" y="96" width="38" height="38" />
  <use href="#mai" x="18" y="104" width="32" height="32" /><use href="#mai" x="192" y="52" width="44" height="44" />
  <use href="#mai" x="168" y="86" width="38" height="38" /><use href="#mai" x="206" y="92" width="32" height="32" />
  <use href="#mai" x="104" y="8" width="42" height="42" /><use href="#mai" x="134" y="36" width="36" height="36" />
  <use href="#mai" x="80" y="42" width="34" height="34" /><use href="#mai" x="150" y="56" width="38" height="38" />
  <use href="#mai" x="46" y="44" width="30" height="30" /><use href="#mai" x="178" y="24" width="32" height="32" />
  <use href="#mai" x="96" y="112" width="30" height="30" /><use href="#mai" x="150" y="108" width="30" height="30" />
  <use href="#bud" x="58" y="74" width="14" height="14" /><use href="#bud" x="220" y="70" width="14" height="14" /><use href="#bud" x="126" y="4" width="14" height="14" />
</svg>`;

async function mgSwap(html) {
  if (mgBox.innerHTML.trim()) { mgBox.classList.add("swap-out"); await sleep(230); }
  mgBox.innerHTML = html; mgBox.classList.remove("swap-out"); mgBox.classList.add("swap-in");
  setTimeout(() => mgBox.classList.remove("swap-in"), 700);
}
function closeMg() { disableMotion(); mgBg.classList.remove("open"); }

/* --- khung chung của các trò --- */
const mgHead = (info, title, desc) => `<div class="mg-kicker">Trò ${info.i + 1} / ${info.n} · chơi càng giỏi càng may mắn</div>
  <div class="mg-luck">May mắn: <b>${"✨".repeat(Math.min(MG_CAP, luckSoFar())) || "–"}</b></div>
  <h2 class="mg-title">${title.replace(/^(.*?)\s*(\S+)$/, '<span class="gold-text">$1</span> <span class="mg-emo">$2</span>')}</h2><p class="mg-desc" id="mgDesc">${desc}</p>`;
const MG_SKIP = `<button class="btn-ghost mg-skip" id="mgSkip">Bỏ qua các trò còn lại</button>`;
function mgCtl() {
  const S = { aborted: false }; S.done = new Promise((r) => (S.resolve = r));
  S.bindSkip = () => { $("#mgSkip").onclick = () => { S.aborted = true; disableMotion(); S.resolve({ abort: true }); }; };
  return S;
}
function mgNext(S, info, btn, result) {
  btn.disabled = false; btn.textContent = info.i === info.n - 1 ? "🧧 Đi quay thôi!" : "Tiếp tục ➜";
  btn.onclick = () => S.resolve(result);
}
function spawnDrops(host, icons, n = 2, max = 60) {
  if (host.querySelectorAll(".drop").length >= max) return;
  for (let i = 0; i < n; i++) {
    const d = document.createElement("span"); d.className = "drop"; d.textContent = icons[(Math.random() * icons.length) | 0];
    d.style.cssText = `left:${rand(15, 85)}%;--dx:${rand(-50, 50)}px;--dy:${rand(180, 260)}px`;
    d.addEventListener("animationend", () => d.remove()); host.appendChild(d);
  }
}
function countdownLoop(S, ms, onTick) { // trả về hàm dừng
  const t0 = performance.now(); let stop = false;
  (function tick(now) {
    if (stop || S.aborted) return;
    const left = Math.max(0, ms - (now - t0)); onTick(left);
    if (left > 0) requestAnimationFrame(tick);
  })(t0);
  return () => { stop = true; };
}

/* ===== Trò: Lắc cây mai ===== */
async function gameTree(info) {
  const S = mgCtl();
  await mgSwap(`${mgHead(info, "Lắc cây mai 🌸", "Bấm <b>Bắt đầu</b>, rồi chạm thật nhanh vào cây (hoặc lắc điện thoại) để rụng thật nhiều lộc!")}
    <div class="mg-tree" id="mgTree">${TREE_SVG}</div>
    <div class="mg-meter"><i id="mgFill"></i><span id="mgCount">0</span></div>
    <div class="mg-time" id="mgTime">6.0s</div>
    <button class="btn mg-btn" id="mgNext">🌸 Bắt đầu</button>${MG_SKIP}`);
  S.bindSkip();
  const tree = $("#mgTree"), svg = tree.querySelector("svg"), fill = $("#mgFill"), cnt = $("#mgCount"), time = $("#mgTime"), btn = $("#mgNext");
  const DUR = 6000; let count = 0, running = false;
  function hit() {
    if (!running) return;
    count++; cnt.textContent = count; fill.style.width = Math.min(100, (count / 28) * 100) + "%";
    svg.animate([{ transform: "rotate(0)" }, { transform: `rotate(${count % 2 ? -3.5 : 3.5}deg)` }, { transform: "rotate(0)" }], { duration: 130 });
    Sound.coin(); buzz(10); spawnDrops(tree, ["🌸", "🌼", "🪙", "🧧", "🌸"]);
  }
  tree.addEventListener("pointerdown", (e) => { e.preventDefault(); hit(); });
  btn.onclick = async () => {
    btn.disabled = true; await enableMotion(hit);
    $("#mgDesc").textContent = "Nhanh tay lên! Chạm liên tục vào cây mai!";
    running = true; btn.textContent = "Chạm chạm chạm!";
    countdownLoop(S, DUR, (left) => (time.textContent = (left / 1000).toFixed(1) + "s"));
    await sleep(DUR); running = false; disableMotion(); if (S.aborted) return;
    time.textContent = "Hết giờ!";
    const st = count >= 24 ? 2 : count >= 12 ? 1 : 0;
    $("#mgDesc").innerHTML = `<b class="mg-stars">${starStr(st, 2)}</b><br />` + ["Hơi ít lộc, còn các trò khác nữa!", "Lộc rơi khá nhiều! Cộng 1 ✨", "Mai nở rộ cả cây! Cộng 2 ✨"][st];
    if (st) { fxOn && fxFW.launch(rand(W * 0.2, W * 0.8), rand(H * 0.15, H * 0.4), "#ffd75e"); Sound.win(); }
    mgNext(S, info, btn, { luck: st });
  };
  return S.done;
}

/* ===== Trò: Xin xăm ===== */
async function gameFortune(info) {
  const S = mgCtl();
  await mgSwap(`${mgHead(info, "Xin xăm đầu năm 🎋", "Lắc ống xăm 3 lần (chạm nút hoặc lắc điện thoại) để xin một quẻ may mắn.")}
    <div class="tube-wrap" id="tubeWrap">
      <div class="tube" id="tube">
        <i class="stk s1"></i><i class="stk s2"></i><i class="stk s3 pick"></i><i class="stk s4"></i><i class="stk s5"></i>
        <div class="tube-body"><span>求<br>簽</span></div>
      </div>
    </div>
    <div class="dots" id="dots"><i></i><i></i><i></i></div>
    <div id="fortuneBox"></div>
    <button class="btn mg-btn" id="mgNext">🎋 Lắc ống xăm</button>${MG_SKIP}`);
  S.bindSkip();
  const tube = $("#tube"), dots = [...$("#dots").children], btn = $("#mgNext");
  let n = 0, busy = false;
  async function shake() {
    if (busy || n >= 3 || S.aborted) return;
    n++; dots[n - 1].classList.add("on"); buzz(25);
    tube.animate([{ transform: "rotate(0)" }, { transform: "rotate(-16deg)" }, { transform: "rotate(14deg)" }, { transform: "rotate(-10deg)" }, { transform: "rotate(0)" }], { duration: 480 });
    for (let i = 0; i < 4; i++) setTimeout(Sound.tick, i * 90);
    if (n < 3) return;
    busy = true; disableMotion(); btn.disabled = true;
    await sleep(600); tube.classList.add("out"); Sound.coin(); await sleep(1000);
    if (S.aborted) return;
    const f = drawFortune();
    $("#tubeWrap").style.display = "none"; $("#dots").style.display = "none";
    $("#mgDesc").textContent = f.luck ? "Quẻ Đại cát! Cộng 1 ✨ may mắn" : "Quẻ của bạn đây!";
    $("#fortuneBox").innerHTML = `<div class="fortune tier-${f.luck ? "top" : "norm"}">
      <div class="f-no">Quẻ số ${f.no}</div><div class="f-tier gold-text">${f.tier}</div><p>${f.text}</p></div>`;
    Sound.win(); buzz([40, 30, 40]);
    if (fxOn) fxFW.launch(rand(W * 0.2, W * 0.8), rand(H * 0.15, H * 0.4), "#ff9ec0");
    mgNext(S, info, btn, { luck: f.luck, title: f.tier });
  }
  btn.onclick = shake; tube.onclick = shake; enableMotion(shake);
  return S.done;
}

/* ===== Trò: Chọn 1 trong 3 phong bao ===== */
async function gameEnvelopes(info) {
  const S = mgCtl();
  await mgSwap(`${mgHead(info, "Chọn một phong bao 🧧", "Ba phong bao, mỗi cái ẩn một điều bất ngờ. Chọn thật chuẩn nhé!")}
    <div class="env3">${[0, 1, 2].map((i) => `<button class="pe" data-i="${i}" style="--d:${i * 0.12}s"><span class="pe-face">🧧</span><span class="pe-res"></span></button>`).join("")}</div>
    <button class="btn mg-btn" id="mgNext" disabled>Hãy chọn một phong bao</button>${MG_SKIP}`);
  S.bindSkip();
  const outs = shuffle([
    { icon: "✨", text: "Nhân đôi may mắn ×2", luck: 0, mult: 2, say: "Nhân đôi toàn bộ may mắn của bạn! ✨✨" },
    { icon: "🌸", text: "Bội thu +2 ✨", luck: 2, say: "Bội thu! Cộng 2 ✨ may mắn" },
    { icon: "🍀", text: "Chúc may mắn", luck: 0, say: "Chúc may mắn, hẹn trò sau nhé!" },
  ]);
  const btns = [...mgBox.querySelectorAll(".pe")]; let picked = false;
  const show = (b, o, extra = "") => { b.classList.add("opened"); if (extra) b.classList.add(extra); b.querySelector(".pe-res").innerHTML = `<i>${o.icon}</i><em>${o.text}</em>`; };
  btns.forEach((b, i) => (b.onclick = async () => {
    if (picked || S.aborted) return; picked = true;
    show(b, outs[i], "chosen"); Sound.coin(); buzz(30);
    $("#mgDesc").textContent = outs[i].say;
    if (outs[i].luck || outs[i].mult) { Sound.win(); fxOn && fxFW.launch(rand(W * 0.2, W * 0.8), rand(H * 0.15, H * 0.4), "#ffd75e"); }
    await sleep(700); btns.forEach((o, j) => { if (j !== i) show(o, outs[j], "dim"); });
    mgNext(S, info, $("#mgNext"), { luck: outs[i].luck, mult: outs[i].mult });
  }));
  return S.done;
}

/* ===== Trò: Đố vui Tết ===== */
async function gameQuiz(info) {
  const S = mgCtl();
  await mgSwap(`${mgHead(info, "Đố vui ngày Tết ❓", "3 câu hỏi về Tết, mỗi câu có 12 giây. Đúng nhiều thì may mắn nhiều!")}
    <div class="qz"><div class="qz-top"><span id="qzNo">Câu 1/3</span><span id="qzT">12</span></div>
      <div class="qz-bar"><i id="qzBar"></i></div><div class="qz-q" id="qzQ"></div><div class="qz-opts" id="qzOpts"></div></div>
    <button class="btn mg-btn" id="mgNext" hidden></button>${MG_SKIP}`);
  S.bindSkip();
  const qs = shuffle(QUIZ).slice(0, 3), DUR = 12000; let right = 0;
  for (let k = 0; k < 3 && !S.aborted; k++) {
    const q = qs[k], opts = shuffle([q.a, ...q.w]), ai = opts.indexOf(q.a);
    $("#qzNo").textContent = `Câu ${k + 1}/3`; $("#qzQ").textContent = q.q;
    const box = $("#qzOpts"); box.innerHTML = opts.map((o, i) => `<button class="qo" data-i="${i}">${o}</button>`).join("");
    const bar = $("#qzBar"), tm = $("#qzT");
    const chosen = await new Promise((res) => {
      let settled = false;
      const stop = countdownLoop(S, DUR, (left) => { bar.style.width = (left / DUR) * 100 + "%"; tm.textContent = Math.ceil(left / 1000); if (left <= 0 && !settled) { settled = true; res(-1); } });
      box.querySelectorAll(".qo").forEach((b) => (b.onclick = () => { if (settled) return; settled = true; stop(); res(Number(b.dataset.i)); }));
    });
    if (S.aborted) return S.done;
    const bs = [...box.querySelectorAll(".qo")]; bs.forEach((b) => (b.disabled = true));
    bs[ai].classList.add("ok");
    if (chosen === ai) { right++; Sound.win(); buzz(30); } else { if (chosen >= 0) bs[chosen].classList.add("bad"); buzz([60, 40, 60]); }
    await sleep(1300);
  }
  if (S.aborted) return S.done;
  const luck = right >= 3 ? 2 : right >= 2 ? 1 : 0, btn = $("#mgNext"); btn.hidden = false;
  $("#qzOpts").innerHTML = ""; $("#qzQ").innerHTML = `Bạn trả lời đúng <b class="mg-stars">${right}/3</b> câu`;
  $("#mgDesc").textContent = luck === 2 ? "Siêu đỉnh! Cộng 2 ✨ may mắn" : luck === 1 ? "Giỏi lắm! Cộng 1 ✨ may mắn" : "Tiếc quá, lần sau sẽ tốt hơn!";
  if (luck) { Sound.win(); fxOn && fxFW.launch(rand(W * 0.2, W * 0.8), rand(H * 0.15, H * 0.4), "#8fe9ff"); }
  mgNext(S, info, btn, { luck });
  return S.done;
}

/* ===== Trò: Bầu cua tôm cá ===== */
async function gameBau(info) {
  const S = mgCtl();
  await mgSwap(`${mgHead(info, "Bầu cua tôm cá 🎲", "Chọn một linh vật, rồi lắc 3 xúc xắc. Càng nhiều con trùng, càng may mắn! (Không cược tiền)")}
    <div class="bc-grid">${BAU.map(([n, e], i) => `<button class="bc" data-i="${i}"><b>${e}</b><span>${n}</span></button>`).join("")}</div>
    <div class="dice"><div class="die">?</div><div class="die">?</div><div class="die">?</div></div>
    <button class="btn mg-btn" id="mgNext" disabled>Hãy chọn một linh vật</button>${MG_SKIP}`);
  S.bindSkip();
  const cells = [...mgBox.querySelectorAll(".bc")], dice = [...mgBox.querySelectorAll(".die")], btn = $("#mgNext");
  let pick = -1, rolled = false, rolling = false;
  cells.forEach((c, i) => (c.onclick = () => {
    if (rolled || rolling) return; pick = i; Sound.tick();
    cells.forEach((x) => x.classList.toggle("sel", x === c)); btn.disabled = false; btn.textContent = "🎲 Lắc xúc xắc";
  }));
  async function roll() {
    if (pick < 0 || rolled || rolling || S.aborted) return;
    rolling = true; disableMotion(); btn.disabled = true; $("#mgDesc").textContent = "Xúc xắc đang lăn...";
    dice.forEach((d) => d.classList.add("rolling"));
    const iv = setInterval(() => { dice.forEach((d) => (d.textContent = BAU[(Math.random() * 6) | 0][1])); Sound.tick(); buzz(8); }, 95);
    await sleep(1500); clearInterval(iv); if (S.aborted) return;
    const res = dice.map(() => (Math.random() * 6) | 0);
    dice.forEach((d, i) => { d.classList.remove("rolling"); d.textContent = BAU[res[i]][1]; d.classList.toggle("hit", res[i] === pick); });
    const m = res.filter((r) => r === pick).length, luck = m >= 2 ? 2 : m;
    rolled = true; rolling = false;
    $("#mgDesc").textContent = m ? `Trùng ${m}/3 con ${BAU[pick][0]}! Cộng ${luck} ✨ may mắn` : `Không trùng con nào, tiếc quá!`;
    if (m) { Sound.win(); buzz([40, 30, 40]); fxOn && fxFW.launch(rand(W * 0.2, W * 0.8), rand(H * 0.15, H * 0.4), "#ffd75e"); }
    mgNext(S, info, btn, { luck });
  }
  btn.onclick = roll; enableMotion(() => roll());
  return S.done;
}

/* ===== Trò: Đập heo đất ===== */
async function gamePig(info) {
  const S = mgCtl();
  await mgSwap(`${mgHead(info, "Đập heo đất 🐷", "Bấm <b>Bắt đầu</b>, rồi gõ thật nhanh vào chú heo để làm nứt và đập vỡ nó!")}
    <div class="pig-wrap" id="pigWrap"><div class="pig" id="pig">🐷
      <svg class="cracks" viewBox="0 0 100 100" aria-hidden="true">
        <path class="ck ck1" d="M52 20 L46 36 L56 46 L48 60" /><path class="ck ck2" d="M26 50 L40 54 L34 68 L48 72" /><path class="ck ck3" d="M76 44 L64 56 L72 66 L58 78" />
      </svg></div></div>
    <div class="mg-meter"><i id="mgFill"></i><span id="mgCount">0</span></div>
    <div class="mg-time" id="mgTime">6.0s</div>
    <button class="btn mg-btn" id="mgNext">🪙 Bắt đầu</button>${MG_SKIP}`);
  S.bindSkip();
  const wrap = $("#pigWrap"), pig = $("#pig"), fill = $("#mgFill"), cnt = $("#mgCount"), time = $("#mgTime"), btn = $("#mgNext");
  const DUR = 6000; let count = 0, running = false, broke = false;
  function hit() {
    if (!running) return;
    count++; cnt.textContent = count; fill.style.width = Math.min(100, (count / 36) * 100) + "%";
    pig.animate([{ transform: "scale(1)" }, { transform: `scale(1.12) rotate(${count % 2 ? -6 : 6}deg)` }, { transform: "scale(1)" }], { duration: 110 });
    pig.classList.toggle("c1", count >= 12); pig.classList.toggle("c2", count >= 24); pig.classList.toggle("c3", count >= 36);
    Sound.coin(); buzz(10); spawnDrops(wrap, ["🪙", "🪙", "💰"]);
    if (count >= 36 && !broke) { broke = true; spawnDrops(wrap, ["🪙", "💰", "🪙", "✨"], 24, 90); Sound.win(); }
  }
  wrap.addEventListener("pointerdown", (e) => { e.preventDefault(); hit(); });
  btn.onclick = async () => {
    btn.disabled = true; await enableMotion(hit);
    $("#mgDesc").textContent = "Gõ thật nhanh vào chú heo!";
    running = true; btn.textContent = "Gõ gõ gõ!";
    countdownLoop(S, DUR, (left) => (time.textContent = (left / 1000).toFixed(1) + "s"));
    await sleep(DUR); running = false; disableMotion(); if (S.aborted) return;
    time.textContent = "Hết giờ!";
    const luck = count >= 36 ? 2 : count >= 18 ? 1 : 0;
    $("#mgDesc").innerHTML = `<b class="mg-stars">${starStr(luck, 2)}</b><br />` + [`Heo mới nứt nhẹ thôi, ${count} cú gõ!`, "Heo nứt toác rồi! Cộng 1 ✨", "Heo vỡ tan, xu văng tung tóe! Cộng 2 ✨"][luck];
    if (luck) { fxOn && fxFW.launch(rand(W * 0.2, W * 0.8), rand(H * 0.15, H * 0.4), "#ffb02e"); if (!broke) Sound.win(); }
    mgNext(S, info, btn, { luck });
  };
  return S.done;
}

const GAMES = { tree: gameTree, fortune: gameFortune, envelopes: gameEnvelopes, quiz: gameQuiz, bau: gameBau, pig: gamePig };

/* --- điều phối: mỗi lượt rút ngẫu nhiên 2–3 trò, nhớ tiến độ để F5 không chơi lại --- */
async function runMg() {
  Sound.start(); mgBox.innerHTML = ""; mgBg.classList.add("open");
  if (!mg.plan) { mg.plan = shuffle(Object.keys(GAMES)).slice(0, Math.random() < 0.5 ? 2 : 3); mg.parts = []; saveMg(); }
  mg.parts = mg.parts || [];
  while (mg.parts.length < mg.plan.length) {
    const i = mg.parts.length, r = await GAMES[mg.plan[i]]({ i, n: mg.plan.length });
    if (r.abort) break;
    mg.parts.push({ id: mg.plan[i], ...r }); saveMg();
  }
  finishMg();
}
function finishMg() {
  const parts = mg.parts || [], f = parts.find((p) => p.title);
  mg = { ...mg, done: true, parts, luck: calcLuck(parts), title: f ? f.title : null };
  saveMg(); closeMg(); render();
  toast(mg.luck ? `Nhận ${"✨".repeat(mg.luck)} may mắn! Quay thôi 🧧` : "Quay thôi nào 🧧");
}

/* ====================== Khởi động ====================== */
function applyFx() { document.body.classList.toggle("nofx", !fxOn); }

function initUI() {
  $("#modalClose").onclick = () => els.modalBg.classList.remove("open");
  $("#reviewBtn").onclick = () => { Sound.start(); const r = invite?.results?.[invite.results.length - 1]; if (r) openReveal(r, false); };
  els.spin.onclick = () => (needMg() ? runMg() : spin());
  $("#shareBtn").onclick = shareResult; $("#shareBtn2").onclick = shareResult;

  const speed = $("#petalSpeed");
  speed.value = petalSpeed; $("#speedVal").textContent = petalSpeed.toFixed(1) + "x";
  speed.oninput = () => {
    petalSpeed = parseFloat(speed.value); $("#speedVal").textContent = petalSpeed.toFixed(1) + "x";
    localStorage.setItem("tetPetalSpeed", petalSpeed);
  };
  const fxT = $("#fxToggle"); fxT.checked = fxOn; applyFx();
  fxT.onchange = () => { fxOn = fxT.checked; localStorage.setItem("tetFx", fxOn ? "1" : "0"); applyFx(); };
  $("#gearBtn").onclick = () => $("#quickPanel").classList.toggle("open");
  const soundBtn = $("#soundBtn");
  const paint = () => (soundBtn.textContent = Sound.on ? "🔊" : "🔇");
  soundBtn.onclick = () => { Sound.toggle(); paint(); };
  paint();
  addEventListener("pointerdown", () => Sound.start(), { once: true }); // trình duyệt chỉ cho phát âm sau khi chạm lần đầu
}

function connect() {
  const app = initializeApp(firebaseConfig);
  db = getDatabase(app);
  settingsRef = ref(db, "settings");
  onValue(settingsRef, (snap) => {
    const s = snap.val() || {};
    boardOn = !!s.leaderboardOn;
    if (!spinning) { prizes = normalizePrizes(s.prizes); lastIdx = indexUnderPointer(); render(); } else syncBoard();
  });
  if (!token) return;
  const tok = token.replace(/[.#$\[\]\/]/g, "");
  inviteRef = ref(db, "invites/" + tok); playRef = ref(db, "invites/" + tok + "/play");
  onValue(inviteRef, (snap) => {
    rawInvite = snap.val(); invite = normInvite(rawInvite);
    if (!spinning) render();
  }, () => { invite = null; render(); });
}

initUI(); resizeAll(); render(); tickCountdown(); setInterval(tickCountdown, 1000);
requestAnimationFrame(frame);
if (isConfigured()) connect();
