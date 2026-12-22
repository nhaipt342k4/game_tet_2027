import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getDatabase, ref, onValue, set, update, remove } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig, isConfigured } from "./firebase-config.js?v=4";

const $ = (s) => document.querySelector(s);
const fmt = (n) => Number(n || 0).toLocaleString("vi-VN") + "đ";
const esc = (s) => String(s).replace(/[&<>"']/g, (m) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
const DEFAULT_PRIZES = [
  { value: 5000, weight: 25 }, { value: 10000, weight: 25 }, { value: 20000, weight: 20 }, { value: 50000, weight: 14 },
  { value: 100000, weight: 8 }, { value: 200000, weight: 3 }, { value: 500000, weight: 1 }, { value: 0, weight: 4 },
];

function toast(msg) {
  const t = $("#toast"); t.textContent = msg; t.classList.add("show");
  clearTimeout(toast.id); toast.id = setTimeout(() => t.classList.remove("show"), 2200);
}

/* ---------- Đăng nhập (Firebase Authentication) ---------- */
let auth;
let firstAuth = true;
function showApp(on) {
  const g = $("#gate"), app = $("#app");
  if (on) {
    g.classList.add("leaving"); setTimeout(() => (g.style.display = "none"), firstAuth ? 0 : 560);
    app.hidden = false; app.classList.add("enter");
  } else {
    g.style.display = "grid"; app.hidden = true;
    requestAnimationFrame(() => requestAnimationFrame(() => g.classList.remove("hold", "leaving")));
  }
  firstAuth = false;
}
const syncFilled = () => document.querySelectorAll(".field").forEach((f) => f.classList.toggle("filled", !!f.querySelector("input").value));
["input", "change", "animationstart"].forEach((ev) => document.addEventListener(ev, syncFilled, true));
[100, 400, 900, 1800].forEach((ms) => setTimeout(syncFilled, ms));
const AUTH_ERR = {
  "auth/invalid-credential": "Sai email hoặc mật khẩu",
  "auth/wrong-password": "Sai email hoặc mật khẩu",
  "auth/user-not-found": "Sai email hoặc mật khẩu",
  "auth/invalid-email": "Email không hợp lệ",
  "auth/too-many-requests": "Thử sai quá nhiều lần, hãy đợi vài phút rồi thử lại",
  "auth/network-request-failed": "Lỗi mạng, hãy thử lại",
  "auth/configuration-not-found": "Dự án Firebase chưa bật Authentication (Build → Authentication → Get started)",
  "auth/operation-not-allowed": "Chưa bật Email/Password trong Firebase Authentication",
};
async function login() {
  const email = $("#email").value.trim(), pw = $("#password").value;
  if (!email || !pw) { shake(); return ($("#loginErr").textContent = "Nhập email và mật khẩu"); }
  $("#loginBtn").disabled = true; $("#loginBtn").classList.add("loading"); $("#loginErr").textContent = "";
  try { await signInWithEmailAndPassword(auth, email, pw); }
  catch (e) { shake(); $("#loginErr").textContent = AUTH_ERR[e.code] || "Lỗi đăng nhập: " + e.code; $("#password").value = ""; $("#password").focus(); }
  finally { $("#loginBtn").disabled = false; $("#loginBtn").classList.remove("loading"); }
}
async function denied() { // đăng nhập được nhưng không phải tài khoản chủ nhà
  sessionStorage.setItem("tetDenied", "1"); await signOut(auth); location.reload();
}
$("#loginForm").addEventListener("submit", (e) => { e.preventDefault(); login(); });
$("#togglePw").onclick = () => { const p = $("#password"); const show = p.type === "password"; p.type = show ? "text" : "password"; $("#togglePw").textContent = show ? "🙈" : "👁"; };
const shake = () => { const b = $(".login"); b.classList.remove("shake"); void b.offsetWidth; b.classList.add("shake"); };
$("#logoutBtn").onclick = async () => { await signOut(auth); location.reload(); };

/* ---------- Chính ---------- */
let db, invites = {}, prizeDraft = DEFAULT_PRIZES.map((p) => ({ ...p })), lastLink = "";
let started = false, prizesDirty = false;

function start() {
  if (started) return; started = true;

  onValue(ref(db, "settings"), (snap) => {
    const s = snap.val() || {};
    setStat("#sTotal", fmt(s.totalBudget)); setStat("#sSpent", fmt((s.totalBudget || 0) - (s.remainingBudget || 0))); setStat("#sRemain", fmt(s.remainingBudget));
    if (!prizesDirty) {
      const list = Array.isArray(s.prizes) ? s.prizes : s.prizes ? Object.values(s.prizes) : null;
      if (list) prizeDraft = list.map((p) => ({ value: Number(p.value) || 0, weight: Number(p.weight) || 0 }));
      renderPrizes();
    }
  });
  onValue(ref(db, "invites"), (snap) => { invites = snap.val() || {}; renderRows(); }, denied);

  renderPrizes();
  $("#createBtn").onclick = createInvite;
  $("#inviteName").addEventListener("keydown", (e) => e.key === "Enter" && createInvite());
  $("#copyBtn").onclick = () => copy(lastLink);
  $("#budgetBtn").onclick = setBudget;
  $("#addPrize").onclick = () => { if (prizeDraft.length >= 12) return toast("Tối đa 12 ô"); prizesDirty = true; prizeDraft.push({ value: 10000, weight: 5 }); renderPrizes(); };
  $("#savePrizes").onclick = savePrizes;
  $("#clearBtn").onclick = clearHistory;
}

function setStat(sel, text) {
  const el = $(sel);
  if (el.textContent === text) return;
  el.textContent = text; el.classList.add("bump"); setTimeout(() => el.classList.remove("bump"), 300);
}

const linkFor = (token) => new URL("index.html", location.href).href + "?token=" + token;
function makeToken() {
  const a = new Uint8Array(12); crypto.getRandomValues(a);
  return [...a].map((b) => (b % 36).toString(36)).join("") + Date.now().toString(36);
}
async function copy(text) {
  try { await navigator.clipboard.writeText(text); toast("Đã copy link ✔"); }
  catch { prompt("Copy link này:", text); }
}

async function createInvite() {
  const name = $("#inviteName").value.trim();
  if (!name) return toast("Nhập tên người nhận trước nhé");
  const wish = $("#inviteWish").value.trim().slice(0, 200);
  const token = makeToken();
  await set(ref(db, "invites/" + token), { name, used: false, prize: 0, prizeLabel: "", usedAt: null, createdAt: Date.now(), ...(wish ? { wish } : {}), ...($("#inviteMg").checked ? {} : { minigames: false }) });
  lastLink = linkFor(token);
  $("#linkText").textContent = name + " → " + lastLink;
  $("#linkBox").classList.add("show"); $("#inviteName").value = ""; $("#inviteWish").value = "";
  copy(lastLink);
}

async function setBudget() {
  const v = Math.floor(Number($("#budgetInput").value));
  if (!(v >= 0) || $("#budgetInput").value === "") return toast("Nhập số tiền hợp lệ");
  if (!confirm("Đặt quỹ mới = " + fmt(v) + " ? (Tổng quỹ và Số dư đều đặt lại)")) return;
  await update(ref(db, "settings"), { totalBudget: v, remainingBudget: v });
  $("#budgetInput").value = ""; toast("Đã thiết lập quỹ mới");
}

/* ---------- Ô giải ---------- */
function renderPrizes() {
  const box = $("#prizeRows"); box.innerHTML = "";
  const sum = prizeDraft.reduce((a, p) => a + p.weight, 0);
  prizeDraft.forEach((p, i) => {
    const row = document.createElement("div"); row.className = "prize-row";
    row.innerHTML = `<input type="number" min="0" step="1000" value="${p.value}" aria-label="Giá trị" />
      <input type="number" min="0" step="0.5" value="${p.weight}" aria-label="Tỷ lệ" />
      <span class="hint">${sum ? ((p.weight / sum) * 100).toFixed(1) : 0}%</span>
      <button class="btn danger small">✕</button>`;
    const [vi, wi] = row.querySelectorAll("input");
    vi.oninput = () => { prizesDirty = true; p.value = Math.max(0, Math.floor(Number(vi.value) || 0)); };
    wi.oninput = () => { prizesDirty = true; p.weight = Math.max(0, Number(wi.value) || 0); updateSum(); };
    wi.onchange = renderPrizes;
    row.querySelector("button").onclick = () => {
      if (prizeDraft.length <= 2) return toast("Cần ít nhất 2 ô");
      prizesDirty = true; prizeDraft.splice(i, 1); renderPrizes();
    };
    box.appendChild(row);
  });
  updateSum();
}
function updateSum() {
  const sum = prizeDraft.reduce((a, p) => a + p.weight, 0);
  $("#prizeSum").textContent = "Tổng tỷ lệ nhập: " + +sum.toFixed(2) + (sum === 100 ? " ✔" : " (sẽ được chuẩn hoá về 100%)");
}
async function savePrizes() {
  const list = prizeDraft.map((p) => ({ value: p.value, weight: p.weight }));
  if (list.length < 2) return toast("Cần ít nhất 2 ô");
  if (!list.some((p) => p.value === 0)) { if (list.length >= 12) return toast("Cần 1 ô giá trị 0 (Chúc may mắn) làm dự phòng"); list.push({ value: 0, weight: 0 }); }
  if (!list.some((p) => p.weight > 0)) return toast("Ít nhất 1 ô phải có tỷ lệ > 0");
  await update(ref(db, "settings"), { prizes: list });
  prizesDirty = false; prizeDraft = list; renderPrizes(); toast("Đã lưu tỷ lệ ✔");
}

/* ---------- Lịch sử ---------- */
function renderRows() {
  const items = Object.entries(invites)
    .map(([token, v]) => ({ token, ...v }))
    .sort((a, b) => (b.usedAt || b.createdAt || 0) - (a.usedAt || a.createdAt || 0));
  const tb = $("#rows"); tb.innerHTML = "";
  if (!items.length) { tb.innerHTML = `<tr><td colspan="5" class="hint">Chưa có link nào.</td></tr>`; return; }
  for (const it of items) {
    const status = !it.used ? ["new", "Chưa quay"] : it.prizeLabel ? ["used", "Đã quay"] : ["pending", "Đang xử lý"];
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${esc(it.name)}${it.wish ? ` <span title="${esc(it.wish)}">💌</span>` : ""}</td>
      <td>${it.prizeLabel ? esc(it.prizeLabel) : "–"}${it.fortune || it.luck ? ` <span title="Quẻ ${esc(it.fortune || "–")} · may mắn ${Number(it.luck) || 0}">🎋</span>` : ""}</td>
      <td>${it.usedAt ? new Date(it.usedAt).toLocaleString("vi-VN") : "–"}</td>
      <td><span class="badge ${status[0]}">${status[1]}</span></td>
      <td style="white-space:nowrap"></td>`;
    const cell = tr.lastElementChild;
    if (!it.used) {
      const c = document.createElement("button"); c.className = "btn small"; c.textContent = "Copy link";
      c.onclick = () => copy(linkFor(it.token)); cell.appendChild(c);
    }
    const d = document.createElement("button"); d.className = "btn danger small"; d.style.marginLeft = "6px"; d.textContent = "Xóa";
    d.onclick = async () => { if (confirm("Xóa lượt của " + it.name + "? Link sẽ không còn dùng được.")) await remove(ref(db, "invites/" + it.token)); };
    cell.appendChild(d);
    tb.appendChild(tr);
  }
}
async function clearHistory() {
  const used = Object.keys(invites).filter((t) => invites[t].used);
  if (!used.length) return toast("Chưa có lượt quay nào để xóa");
  if (!confirm(`Xóa ${used.length} lượt đã quay? Link tương ứng sẽ không còn hợp lệ. (Số dư quỹ không đổi)`)) return;
  const patch = {}; used.forEach((t) => (patch[t] = null));
  await update(ref(db, "invites"), patch); toast("Đã xóa lịch sử");
}

/* ---------- Khởi động (đặt cuối file để mọi biến đã khởi tạo) ---------- */
if (!isConfigured()) {
  $("#loginErr").textContent = "Chưa cấu hình Firebase: hãy dán config vào firebase-config.js";
  $("#gate").classList.remove("hold");
} else {
  const app = initializeApp(firebaseConfig);
  auth = getAuth(app); db = getDatabase(app);
  if (sessionStorage.getItem("tetDenied")) { sessionStorage.removeItem("tetDenied"); $("#loginErr").textContent = "Tài khoản này không có quyền quản trị"; }
  onAuthStateChanged(auth, (user) => {
    if (user) { $("#userEmail").textContent = user.email; showApp(true); start(); }
    else if (started) location.reload();
    else showApp(false);
  });
}
