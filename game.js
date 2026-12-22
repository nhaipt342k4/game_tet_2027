import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getDatabase, ref, onValue, get, runTransaction, update } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { firebaseConfig, isConfigured } from "./firebase-config.js?v=3";

const $ = (s) => document.querySelector(s);
const fmt = (n) => Number(n).toLocaleString("vi-VN") + "đ";
const shortLabel = (n) => (n === 0 ? "May mắn" : n >= 1e6 ? n / 1e6 + "tr" : n >= 1000 ? n / 1000 + "K" : String(n));
const labelOf = (n) => (n === 0 ? "Chúc may mắn" : fmt(n));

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
let prizes = DEFAULT_PRIZES.slice();
let invite; // undefined = đang tải, null = không tồn tại
let rot = 0;
let spinning = false;
let pointerKick = 0;

const els = {
  greeting: $("#greeting"), spin: $("#spinBtn"), pointer: $("#pointer"), canvas: $("#wheel"),
  resultCard: $("#resultCard"), resultAmount: $("#resultAmount"),
  modalBg: $("#modalBg"), modalAmount: $("#modalAmount"), modalWish: $("#modalWish"), modalTitle: $("#modalTitle"),
};

function normalizePrizes(raw) {
  let list = Array.isArray(raw) ? raw : raw ? Object.values(raw) : [];
  list = list
    .map((p) => ({ value: Math.max(0, Number(p?.value) || 0), weight: Math.max(0, Number(p?.weight) || 0) }))
    .filter((p) => Number.isFinite(p.value));
  if (list.length < 2) list = DEFAULT_PRIZES.slice();
  if (!list.some((p) => p.value === 0)) list.push({ value: 0, weight: 0 }); // ô dự phòng khi hết quỹ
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
  function stopMusic() {
    if (mp3) mp3.pause();
    clearInterval(timer); timer = null;
  }
  return {
    get on() { return on; },
    toggle() {
      on = !on; localStorage.setItem("tetSound", on ? "1" : "0");
      on ? startMusic() : stopMusic();
      return on;
    },
    start: startMusic,
    tick() {
      if (!on) return; ensure();
      const t = ctx.currentTime;
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = "square"; o.frequency.setValueAtTime(1900, t); o.frequency.exponentialRampToValueAtTime(700, t + 0.03);
      g.gain.setValueAtTime(0.09, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.06);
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

/* ====================== Hoa đào / mai rơi ====================== */
const petalCanvas = $("#petals"), pctx = petalCanvas.getContext("2d");
let petalSpeed = parseFloat(localStorage.getItem("tetPetalSpeed") ?? "1");
const COLORS = ["#ffb7c5", "#ff8fab", "#ffd0dc", "#ffd54a", "#fff0b3"];
const petals = [];
function resizePetals() { petalCanvas.width = innerWidth; petalCanvas.height = innerHeight; }
function newPetal(initial) {
  return {
    x: Math.random() * innerWidth, y: initial ? Math.random() * innerHeight : -20,
    s: 6 + Math.random() * 8, vy: 0.5 + Math.random() * 1.1, sway: 0.4 + Math.random() * 0.9,
    ph: Math.random() * 6.28, r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.04,
    c: COLORS[(Math.random() * COLORS.length) | 0],
  };
}
resizePetals(); addEventListener("resize", resizePetals);
for (let i = 0; i < 42; i++) petals.push(newPetal(true));
function drawPetals() {
  pctx.clearRect(0, 0, petalCanvas.width, petalCanvas.height);
  for (const p of petals) {
    p.y += p.vy * petalSpeed; p.ph += 0.02 * petalSpeed; p.x += Math.sin(p.ph) * p.sway * petalSpeed; p.r += p.vr * petalSpeed;
    if (p.y > innerHeight + 20) Object.assign(p, newPetal(false));
    pctx.save(); pctx.translate(p.x, p.y); pctx.rotate(p.r); pctx.fillStyle = p.c; pctx.globalAlpha = 0.85;
    const s = p.s;
    pctx.beginPath(); pctx.moveTo(0, -s);
    pctx.bezierCurveTo(s * 0.9, -s * 0.6, s * 0.7, s * 0.6, 0, s);
    pctx.bezierCurveTo(-s * 0.7, s * 0.6, -s * 0.9, -s * 0.6, 0, -s);
    pctx.fill(); pctx.restore();
  }
}

/* ====================== Vẽ vòng quay ====================== */
const wctx = els.canvas.getContext("2d");
let S = 440;
function resizeWheel() {
  const dpr = Math.min(devicePixelRatio || 1, 2);
  S = els.canvas.clientWidth;
  els.canvas.width = els.canvas.height = Math.round(S * dpr);
  wctx.setTransform(dpr, 0, 0, dpr, 0, 0);
}
addEventListener("resize", resizeWheel);

function drawWheel(time) {
  const n = prizes.length, seg = (Math.PI * 2) / n, c = S / 2, R = c - 3;
  wctx.clearRect(0, 0, S, S);

  // Viền vàng + đèn LED chạy đuổi
  const ring = wctx.createLinearGradient(0, 0, S, S);
  ring.addColorStop(0, "#fff0a8"); ring.addColorStop(0.5, "#b8801a"); ring.addColorStop(1, "#ffe08a");
  wctx.beginPath(); wctx.arc(c, c, R, 0, Math.PI * 2); wctx.fillStyle = ring; wctx.fill();
  const leds = 28, phase = Math.floor(time / 110);
  for (let i = 0; i < leds; i++) {
    const a = (i / leds) * Math.PI * 2, x = c + Math.cos(a) * R * 0.955, y = c + Math.sin(a) * R * 0.955;
    const lit = (i + phase) % 3 === 0;
    wctx.beginPath(); wctx.arc(x, y, S * 0.012 + (lit ? 1.2 : 0), 0, 7);
    wctx.fillStyle = lit ? "#fffbe0" : "#a8661a";
    if (lit) { wctx.shadowColor = "#fff2a0"; wctx.shadowBlur = 12; }
    wctx.fill(); wctx.shadowBlur = 0;
  }

  // Các ô giải
  const r2 = R * 0.9;
  for (let i = 0; i < n; i++) {
    const a0 = rot + i * seg - Math.PI / 2;
    wctx.beginPath(); wctx.moveTo(c, c); wctx.arc(c, c, r2, a0, a0 + seg); wctx.closePath();
    const zero = prizes[i].value === 0;
    wctx.fillStyle = zero ? "#5a1a1f" : i % 2 ? "#c4161f" : "#8c0f1a";
    wctx.fill(); wctx.strokeStyle = "rgba(255,224,138,.7)"; wctx.lineWidth = 1.5; wctx.stroke();

    wctx.save(); wctx.translate(c, c); wctx.rotate(a0 + seg / 2); wctx.textAlign = "right"; wctx.textBaseline = "middle";
    wctx.fillStyle = "#ffe08a"; wctx.shadowColor = "rgba(0,0,0,.6)"; wctx.shadowBlur = 3;
    wctx.font = `900 ${Math.max(12, S * (n > 8 ? 0.05 : 0.06))}px "Be Vietnam Pro", sans-serif`;
    wctx.fillText(shortLabel(prizes[i].value), r2 - S * 0.04, 0);
    wctx.restore();
  }

  // Tâm vòng
  const hub = wctx.createRadialGradient(c - 6, c - 6, 2, c, c, S * 0.085);
  hub.addColorStop(0, "#fff7cf"); hub.addColorStop(1, "#b8801a");
  wctx.beginPath(); wctx.arc(c, c, S * 0.085, 0, 7); wctx.fillStyle = hub; wctx.fill();
  wctx.fillStyle = "#8c0f1a"; wctx.font = `900 ${S * 0.04}px "Playfair Display", serif`;
  wctx.textAlign = "center"; wctx.textBaseline = "middle"; wctx.fillText("LỘC", c, c + 1);
}

const TWO_PI = Math.PI * 2;
const indexUnderPointer = () => {
  const seg = TWO_PI / prizes.length;
  return Math.floor((((-rot % TWO_PI) + TWO_PI) % TWO_PI) / seg) % prizes.length;
};
let lastIdx = 0;
function frame(time) {
  const idx = indexUnderPointer();
  if (idx !== lastIdx) {
    lastIdx = idx;
    if (spinning) { Sound.tick(); els.pointer.animate([{ transform: "rotate(0)" }, { transform: "rotate(-24deg)" }, { transform: "rotate(0)" }], { duration: 110 }); }
  }
  drawWheel(time); drawPetals();
  requestAnimationFrame(frame);
}

function animateTo(index, duration = 6000) {
  return new Promise((resolve) => {
    const seg = TWO_PI / prizes.length;
    const target = -(index + 0.15 + Math.random() * 0.7) * seg;
    const delta = ((((target - rot) % TWO_PI) + TWO_PI) % TWO_PI) + TWO_PI * (5 + Math.floor(Math.random() * 3));
    const start = rot, t0 = performance.now();
    (function step(now) {
      const p = Math.min(1, (now - t0) / duration);
      rot = start + delta * (1 - Math.pow(1 - p, 4));
      p < 1 ? requestAnimationFrame(step) : resolve();
    })(t0);
  });
}
function restOn(value) {
  const i = prizes.findIndex((p) => p.value === value);
  if (i >= 0) rot = -(i + 0.5) * (TWO_PI / prizes.length);
}

/* ====================== Giao diện theo trạng thái ====================== */
function setGreeting(html, error = false) {
  els.greeting.innerHTML = html; els.greeting.classList.toggle("error", error);
}
const esc = (s) => String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));

function render() {
  els.resultCard.hidden = true; els.spin.disabled = true;
  if (!isConfigured()) return setGreeting("⚙️ Chưa cấu hình Firebase. Hãy dán config vào <b>firebase-config.js</b>.", true);
  if (!token) return setGreeting("Link không hợp lệ, vui lòng xin link mới từ chủ nhà 🧧", true);
  if (invite === undefined) return setGreeting("Đang tải lì xì của bạn...");
  if (invite === null) return setGreeting("Link không hợp lệ, vui lòng xin link mới từ chủ nhà 🧧", true);
  if (invite.used) {
    if (invite.prizeLabel) {
      setGreeting(`Bạn đã quay lì xì rồi, <b>${esc(invite.name)}</b>!`);
      els.resultAmount.textContent = invite.prizeLabel; els.resultCard.hidden = false;
      if (!spinning) restOn(Number(invite.prize) || 0);
    } else setGreeting("Lượt quay của bạn đang được xử lý. Nếu chờ lâu, hãy báo chủ nhà nhé!", true);
    return;
  }
  setGreeting(`Chào <b>${esc(invite.name)}</b>! Chúc mừng năm mới 🎊`);
  els.spin.disabled = false;
}

/* ====================== Chọn giải & giao dịch ====================== */
function pickPrize(list, remaining) {
  const eligible = list.map((p, i) => ({ ...p, i })).filter((p) => p.value <= remaining && p.weight > 0);
  if (eligible.length) {
    let r = Math.random() * eligible.reduce((a, p) => a + p.weight, 0);
    for (const p of eligible) if ((r -= p.weight) < 0) return p;
    return eligible[eligible.length - 1];
  }
  const zeros = list.map((p, i) => ({ ...p, i })).filter((p) => p.value === 0);
  return zeros[(Math.random() * zeros.length) | 0];
}

let db, inviteRef, settingsRef;

async function spin() {
  if (spinning || !invite || invite.used) return;
  spinning = true; els.spin.disabled = true;
  Sound.start();
  const claimId = Math.random().toString(36).slice(2);
  let prize = null;
  try {
    // 1) Chiếm lượt quay (nguyên tử): used false → true. F5 / bấm 2 lần / 2 thiết bị đều không quay lại được.
    const claim = await runTransaction(inviteRef, (cur) => {
      if (cur === null) return cur;
      if (cur.used) return; // abort
      return { ...cur, used: true, usedAt: Date.now(), claim: claimId };
    });
    if (!claim.committed || claim.snapshot.val()?.claim !== claimId) {
      spinning = false; return; // đã bị dùng ở nơi khác → listener sẽ cập nhật UI
    }

    // 2) Chọn giải theo tỷ lệ, trừ quỹ nguyên tử; nếu quỹ vừa đổi thì chọn lại.
    for (let attempt = 0; attempt < 6 && !prize; attempt++) {
      const s = (await get(settingsRef)).val() || {};
      const list = normalizePrizes(s.prizes);
      const remaining = Number(s.remainingBudget) || 0;
      const pick = pickPrize(list, remaining);
      if (pick.value === 0) { prize = { ...pick, list }; break; }
      const tx = await runTransaction(ref(db, "settings/remainingBudget"), (cur) => {
        if (cur === null) return cur;
        if (typeof cur !== "number" || cur < pick.value) return; // abort: không đủ quỹ
        return cur - pick.value;
      });
      if (tx.committed && tx.snapshot.exists()) prize = { ...pick, list };
    }
    if (!prize) { // fallback an toàn
      const list = normalizePrizes((await get(ref(db, "settings/prizes"))).val());
      const z = list.findIndex((p) => p.value === 0);
      prize = { value: 0, i: z, list };
    }

    // 3) Ghi kết quả và quay đến đúng ô
    prizes = prize.list; lastIdx = indexUnderPointer();
    const label = labelOf(prize.value);
    await update(inviteRef, { prize: prize.value, prizeLabel: label, status: "done" });
    await animateTo(prize.i);
    spinning = false;
    showResult(prize.value, label);
  } catch (err) {
    console.error(err);
    // chưa chốt giải thì trả lại lượt
    if (!prize) await runTransaction(inviteRef, (cur) => (cur && cur.claim === claimId && !cur.prizeLabel ? { ...cur, used: false, usedAt: null, claim: null } : cur)).catch(() => {});
    spinning = false;
    setGreeting("Có lỗi kết nối, vui lòng thử lại!", true);
    setTimeout(render, 2500);
  }
}

function showResult(value, label) {
  Sound.win();
  els.modalTitle.textContent = value ? "Chúc mừng bạn nhận được" : "Lộc may mắn đang chờ bạn";
  els.modalAmount.textContent = label;
  els.modalWish.textContent = "“" + WISHES[(Math.random() * WISHES.length) | 0] + "”";
  els.modalBg.classList.add("open");
  if (value) fireConfetti();
  render();
}
function fireConfetti() {
  if (typeof confetti !== "function") return;
  const colors = ["#ffe08a", "#f5b83d", "#ff4d4d", "#ffffff", "#ffb7c5"];
  const end = Date.now() + 2200;
  confetti({ particleCount: 140, spread: 90, origin: { y: 0.6 }, colors });
  (function loop() {
    confetti({ particleCount: 5, angle: 60, spread: 60, origin: { x: 0, y: 0.7 }, colors });
    confetti({ particleCount: 5, angle: 120, spread: 60, origin: { x: 1, y: 0.7 }, colors });
    if (Date.now() < end) requestAnimationFrame(loop);
  })();
}

/* ====================== Khởi động ====================== */
function initUI() {
  $("#modalClose").onclick = () => els.modalBg.classList.remove("open");
  $("#reviewBtn").onclick = () => {
    els.modalTitle.textContent = "Lộc của bạn";
    els.modalAmount.textContent = invite?.prizeLabel || "";
    els.modalWish.textContent = "“" + WISHES[(Math.random() * WISHES.length) | 0] + "”";
    els.modalBg.classList.add("open"); Sound.start();
  };
  els.spin.onclick = spin;

  const speed = $("#petalSpeed");
  speed.value = petalSpeed; $("#speedVal").textContent = petalSpeed.toFixed(1) + "x";
  speed.oninput = () => {
    petalSpeed = parseFloat(speed.value); $("#speedVal").textContent = petalSpeed.toFixed(1) + "x";
    localStorage.setItem("tetPetalSpeed", petalSpeed);
  };
  $("#gearBtn").onclick = () => $("#quickPanel").classList.toggle("open");
  const soundBtn = $("#soundBtn");
  const paint = () => (soundBtn.textContent = Sound.on ? "🔊" : "🔇");
  soundBtn.onclick = () => { Sound.toggle(); paint(); };
  paint();
  // Trình duyệt chỉ cho phát âm sau khi người dùng chạm lần đầu
  addEventListener("pointerdown", () => Sound.start(), { once: true });
}

function connect() {
  const app = initializeApp(firebaseConfig);
  db = getDatabase(app);
  settingsRef = ref(db, "settings");
  onValue(settingsRef, (snap) => {
    const s = snap.val() || {};
    if (!spinning) { prizes = normalizePrizes(s.prizes); lastIdx = indexUnderPointer(); }
  });
  if (!token) return;
  inviteRef = ref(db, "invites/" + token.replace(/[.#$\[\]\/]/g, ""));
  onValue(inviteRef, (snap) => {
    invite = snap.val();
    if (!spinning) render();
  }, () => { invite = null; render(); });
}

initUI(); resizeWheel(); render();
requestAnimationFrame(frame);
if (isConfigured()) connect();
