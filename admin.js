import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { initDatePick } from "./datepick.js?v=1";
import { initBulk, showQr } from "./bulk.js?v=1";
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

const toArr = (x) => (Array.isArray(x) ? x.filter(Boolean) : x ? Object.values(x).filter(Boolean) : []);
const TYPES = { money: "💰 Tiền", fun: "🎁 Việc vui", extra: "✨ Quay thêm", none: "🍀 May mắn" };
function normPrize(p) {
  const value = Math.max(0, Number(p?.value) || 0);
  let type = TYPES[p?.type] ? p.type : value > 0 ? "money" : "none";
  if (type === "money" && value === 0) type = "none";
  return { type, value: type === "money" ? value : 0, label: type === "fun" ? String(p?.label || "") : "", weight: Math.max(0, Number(p?.weight) || 0) };
}
const fmtTime = (ms) => new Date(ms).toLocaleString("vi-VN", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" });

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
let db, invites = {}, prizeDraft = DEFAULT_PRIZES.map(normPrize), lastLink = "";
let started = false, prizesDirty = false;

function start() {
  if (started) return; started = true;

  onValue(ref(db, "settings"), (snap) => {
    const s = snap.val() || {};
    setStat("#sTotal", fmt(s.totalBudget)); setStat("#sSpent", fmt((s.totalBudget || 0) - (s.remainingBudget || 0))); setStat("#sRemain", fmt(s.remainingBudget));
    if (!prizesDirty) {
      const list = Array.isArray(s.prizes) ? s.prizes : s.prizes ? Object.values(s.prizes) : null;
      if (list) prizeDraft = list.map(normPrize);
      renderPrizes();
    }
    $("#boardToggle").checked = !!s.leaderboardOn;
  });
  onValue(ref(db, "leaderboard"), (snap) => { const n = snap.size; $("#boardCount").textContent = n ? n + " lượt trong bảng" : "Bảng đang trống"; });
  onValue(ref(db, "invites"), (snap) => { invites = snap.val() || {}; renderRows(); }, denied);

  renderPrizes();
  initDatePick($("#inviteExp"));
  initBulk({ db, ref, update, linkFor, makeToken, copy, toast, esc, fmtTime });
  $("#createBtn").onclick = createInvite;
  $("#addPerson").onclick = addPerson;
  $("#inviteName").addEventListener("input", updSpinHint); $("#inviteSpins").addEventListener("input", updSpinHint);
  $("#inviteName").addEventListener("keydown", (e) => e.key === "Enter" && createInvite());
  $("#copyBtn").onclick = () => copy(lastLink);
  $("#budgetBtn").onclick = setBudget;
  const addPrize = (p) => { if (prizeDraft.length >= 12) return toast("Tối đa 12 ô"); prizesDirty = true; prizeDraft.push(p); renderPrizes(); };
  $("#addPrize").onclick = () => addPrize({ type: "money", value: 10000, label: "", weight: 5 });
  $("#addFun").onclick = () => addPrize({ type: "fun", value: 0, label: "Hôn mẹ một cái", weight: 4 });
  $("#addExtra").onclick = () => addPrize({ type: "extra", value: 0, label: "", weight: 3 });
  $("#boardToggle").onchange = (e) => update(ref(db, "settings"), { leaderboardOn: e.target.checked }).then(() => toast(e.target.checked ? "Đã bật bảng xếp hạng" : "Đã tắt bảng xếp hạng"));
  $("#boardClear").onclick = async () => { if (confirm("Xóa toàn bộ bảng xếp hạng?")) { await remove(ref(db, "leaderboard")); toast("Đã xóa bảng"); } };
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

/* ---------- Nhập tên nhiều người cho một link ---------- */
function collectNames() {
  const all = [$("#inviteName").value, ...[...document.querySelectorAll("#extraNames input")].map((i) => i.value)];
  return all.flatMap((s) => s.split(",")).map((s) => s.trim().slice(0, 30)).filter(Boolean).slice(0, 10);
}
function updSpinHint() {
  const n = collectNames().length, sp = Math.floor(Number($("#inviteSpins").value)) || 0, h = $("#spinHint");
  const extra = document.querySelectorAll("#extraNames input").length;
  $("#inviteSpins").placeholder = n > 1 ? String(n) : "tự động";
  if (!n) return (h.textContent = "");
  h.textContent = sp && sp < n ? `⚠ ${n} người nhưng chỉ ${sp} lượt: ${n - sp} người sẽ không được quay` : sp > n ? `${n} người, ${sp} lượt (người đầu quay thêm lượt dư)` : `${n} người · ${n} lượt`;
  h.style.color = sp && sp < n ? "#ffb3a0" : "";
  if (!extra && n === 1 && !sp) h.textContent = "";
}
function addPerson() {
  const box = $("#extraNames"), count = box.children.length + 2;
  if (box.children.length >= 9) return toast("Tối đa 10 người mỗi link");
  const row = document.createElement("div"); row.className = "extra-row";
  row.innerHTML = `<input type="text" maxlength="30" placeholder="Tên người thứ ${count}" /><button type="button" class="btn-ghost x" title="Bỏ người này">✕</button>`;
  row.querySelector("button").onclick = () => { row.remove(); [...box.children].forEach((r, i) => (r.querySelector("input").placeholder = "Tên người thứ " + (i + 2))); updSpinHint(); };
  row.querySelector("input").addEventListener("input", updSpinHint);
  row.querySelector("input").addEventListener("keydown", (e) => e.key === "Enter" && createInvite());
  box.appendChild(row); row.querySelector("input").focus(); updSpinHint();
}

async function createInvite() {
  const names = collectNames();
  if (!names.length) return toast("Nhập tên người nhận trước nhé");
  const spins = Math.min(20, Math.max(1, Math.floor(Number($("#inviteSpins").value)) || names.length));
  const expVal = $("#inviteExp").value, expiresAt = expVal ? new Date(expVal).getTime() : 0;
  if (expVal && !(expiresAt > Date.now())) return toast("Hạn sử dụng phải ở tương lai");
  const wish = $("#inviteWish").value.trim().slice(0, 200);
  const token = makeToken(), name = names.join(", ");
  const btn = $("#createBtn"); btn.disabled = true;
  try {
  await set(ref(db, "invites/" + token), {
    name, players: names, spins, createdAt: Date.now(), play: { spinsLeft: spins },
    ...(wish ? { wish } : {}), ...($("#inviteMg").checked ? {} : { minigames: false }), ...(expiresAt ? { expiresAt } : {}),
  });
  lastLink = linkFor(token);
  $("#linkText").textContent = name + (spins > 1 ? ` (${spins} lượt)` : "") + " → " + lastLink;
  $("#linkBox").classList.add("show"); $("#inviteName").value = ""; $("#extraNames").innerHTML = ""; updSpinHint(); $("#inviteWish").value = ""; $("#inviteSpins").value = ""; $("#inviteExp").value = "";
  copy(lastLink);
  } catch (e) {
    console.error(e);
    alert("Không tạo được link.\nLỗi: " + (e && (e.code || e.message) || e) + "\n\nNếu là PERMISSION_DENIED: hãy đăng nhập lại và kiểm tra Rules đã Publish đúng file database.rules.json.");
  } finally { btn.disabled = false; }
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
    const opts = Object.entries(TYPES).map(([k, t]) => `<option value="${k}"${k === p.type ? " selected" : ""}>${t}</option>`).join("");
    const field = p.type === "money" ? `<input type="number" min="1000" step="1000" value="${p.value}" aria-label="Số tiền" />`
      : p.type === "fun" ? `<input type="text" maxlength="40" value="${esc(p.label)}" placeholder="Việc vui, vd: Hát một bài" aria-label="Việc vui" />`
      : `<input type="text" value="${p.type === "extra" ? "Được quay thêm 1 lượt" : "Chúc may mắn (ô dự phòng)"}" disabled />`;
    row.innerHTML = `<select aria-label="Loại ô">${opts}</select>${field}
      <input type="number" min="0" step="0.5" value="${p.weight}" aria-label="Tỷ lệ" />
      <span class="hint">${sum ? ((p.weight / sum) * 100).toFixed(1) : 0}%</span>
      <button class="btn danger small">✕</button>`;
    const sel = row.querySelector("select"), [f, wi] = row.querySelectorAll("input");
    sel.onchange = () => { prizesDirty = true; const t = sel.value; Object.assign(p, { type: t, value: t === "money" ? 10000 : 0, label: t === "fun" ? "Hôn mẹ một cái" : "" }); renderPrizes(); };
    if (!f.disabled) f.oninput = () => { prizesDirty = true; if (p.type === "money") p.value = Math.max(0, Math.floor(Number(f.value) || 0)); else p.label = f.value.slice(0, 40); };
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
  const list = prizeDraft.map((p) => ({ type: p.type, value: p.type === "money" ? p.value : 0, weight: p.weight, ...(p.type === "fun" ? { label: p.label.trim() } : {}) }));
  if (list.length < 2) return toast("Cần ít nhất 2 ô");
  if (list.some((p) => p.type === "money" && p.value < 1000)) return toast("Ô tiền cần từ 1.000đ trở lên");
  if (list.some((p) => p.type === "fun" && !p.label)) return toast("Hãy nhập nội dung cho ô Việc vui");
  if (!list.some((p) => p.type === "none")) { if (list.length >= 12) return toast("Cần 1 ô May mắn làm dự phòng, hãy xóa bớt 1 ô"); list.push({ type: "none", value: 0, weight: 0 }); }
  if (!list.some((p) => p.weight > 0)) return toast("Ít nhất 1 ô phải có tỷ lệ > 0");
  await update(ref(db, "settings"), { prizes: list });
  prizesDirty = false; prizeDraft = list.map(normPrize); renderPrizes(); toast("Đã lưu tỷ lệ ✔");
}

/* ---------- Lịch sử ---------- */
function viewOf(token, v) {
  const legacy = !v.play;
  const results = legacy ? (v.used && v.prizeLabel ? [{ who: v.name, label: v.prizeLabel, at: v.usedAt, fortune: v.fortune, luck: v.luck }] : []) : toArr(v.play.results);
  const spinsLeft = legacy ? (v.used ? 0 : 1) : Number(v.play.spinsLeft) || 0;
  const pending = legacy ? !!(v.used && !v.prizeLabel) : !!v.play.pending;
  const done = spinsLeft === 0 && !pending;
  const expired = !!v.expiresAt && Date.now() > v.expiresAt && spinsLeft > 0 && !pending;
  const lastAt = results.reduce((m, r) => Math.max(m, Number(r.at) || 0), 0) || v.createdAt || 0;
  return { token, v, legacy, results, spinsLeft, pending, done, expired, lastAt, total: results.length + spinsLeft + (pending ? 1 : 0) };
}
function renderRows() {
  const items = Object.entries(invites).map(([t, v]) => viewOf(t, v)).sort((a, b) => b.lastAt - a.lastAt);
  const tb = $("#rows"); tb.innerHTML = "";
  if (!items.length) { tb.innerHTML = `<tr><td colspan="6" class="hint">Chưa có link nào.</td></tr>`; return; }
  for (const it of items) {
    const { v } = it;
    const status = it.pending ? ["pending", "Đang xử lý"] : it.done ? ["used", "Đã quay xong"] : it.expired ? ["pending", "Hết hạn"] : it.results.length ? ["used", "Đang quay"] : ["new", "Chưa quay"];
    const res = it.results.length
      ? it.results.map((r) => `<div>${r.who && it.total > 1 ? `<span class="hint">${esc(r.who)}:</span> ` : ""}${esc(r.label)}${r.fortune || r.luck || r.games ? ` <span title="Quẻ ${esc(r.fortune || "–")} · may mắn ${Number(r.luck) || 0} · trò: ${esc(toArr(r.games).join(", ") || "–")}">🎋</span>` : ""}</div>`).join("")
      : "–";
    const tr = document.createElement("tr");
    tr.innerHTML = `<td>${esc(v.name)}${v.wish ? ` <span title="${esc(v.wish)}">💌</span>` : ""}</td>
      <td>${res}</td>
      <td>${it.results.length}/${it.total}</td>
      <td>${it.results.length ? fmtTime(it.lastAt) : "–"}${v.expiresAt ? `<div class="hint" style="margin:0">hạn ${fmtTime(v.expiresAt)}</div>` : ""}</td>
      <td><span class="badge ${status[0]}">${status[1]}</span></td>
      <td style="white-space:nowrap"></td>`;
    const cell = tr.lastElementChild;
    if (!it.done && !it.legacy) {
      const c = document.createElement("button"); c.className = "btn small"; c.textContent = "Copy link";
      c.onclick = () => copy(linkFor(it.token)); cell.appendChild(c);
      const q = document.createElement("button"); q.className = "btn small"; q.style.marginLeft = "6px"; q.textContent = "QR"; q.title = "Hiện mã QR";
      q.onclick = () => { try { showQr(v.name, linkFor(it.token)); } catch (e) { toast(e.message); } }; cell.appendChild(q);
    }
    const d = document.createElement("button"); d.className = "btn danger small"; d.style.marginLeft = "6px"; d.textContent = "Xóa";
    d.onclick = async () => { if (confirm("Xóa link của " + v.name + "? Link sẽ không còn dùng được.")) await remove(ref(db, "invites/" + it.token)); };
    cell.appendChild(d);
    tb.appendChild(tr);
  }
}
async function clearHistory() {
  const used = Object.entries(invites).filter(([t, v]) => viewOf(t, v).done).map(([t]) => t);
  if (!used.length) return toast("Chưa có link nào quay xong để xóa");
  if (!confirm(`Xóa ${used.length} link đã quay xong? Link tương ứng sẽ không còn hợp lệ. (Số dư quỹ không đổi)`)) return;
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
