// Bộ chọn ngày giờ theo phong cách Tết, thay cho ô datetime-local mặc định của trình duyệt.
// Dùng: <input type="hidden" id="x"> → giá trị dạng "YYYY-MM-DDTHH:mm" (như datetime-local), "" = chưa chọn.
const pad = (n) => String(n).padStart(2, "0");
const toStr = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
const MONTHS = ["Tháng 1", "Tháng 2", "Tháng 3", "Tháng 4", "Tháng 5", "Tháng 6", "Tháng 7", "Tháng 8", "Tháng 9", "Tháng 10", "Tháng 11", "Tháng 12"];
const DOW = ["T2", "T3", "T4", "T5", "T6", "T7", "CN"];

export function initDatePick(input) {
  let value = "";
  const wrap = document.createElement("span"); wrap.className = "dp";
  const btn = document.createElement("button"); btn.type = "button"; btn.className = "dp-btn";
  wrap.appendChild(btn); input.insertAdjacentElement("afterend", wrap);
  const pop = document.createElement("div"); pop.className = "dp-pop"; pop.hidden = true; document.body.appendChild(pop);

  // cho phép code ngoài đọc/ghi input.value như bình thường
  Object.defineProperty(input, "value", { get: () => value, set: (v) => { value = v || ""; paintBtn(); }, configurable: true });

  let view = new Date(), sel = null, open = false;
  const paintBtn = () => {
    const d = value ? new Date(value) : null;
    btn.innerHTML = d && !isNaN(d)
      ? `<span>${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} · ${pad(d.getHours())}:${pad(d.getMinutes())}</span><i>📅</i>`
      : `<span class="dp-empty">Không giới hạn</span><i>📅</i>`;
  };
  const commit = (d) => { value = d ? toStr(d) : ""; sel = d; paintBtn(); };

  function render() {
    const y = view.getFullYear(), m = view.getMonth();
    const first = (new Date(y, m, 1).getDay() + 6) % 7, days = new Date(y, m + 1, 0).getDate();
    const today = new Date(), cur = sel || new Date(today.getFullYear(), today.getMonth(), today.getDate(), 23, 59);
    let cells = "";
    for (let i = 0; i < first; i++) cells += `<span></span>`;
    for (let d = 1; d <= days; d++) {
      const dt = new Date(y, m, d), isToday = dt.toDateString() === today.toDateString();
      const isSel = sel && dt.toDateString() === sel.toDateString();
      const past = dt < new Date(today.getFullYear(), today.getMonth(), today.getDate());
      cells += `<button type="button" class="dp-d${isToday ? " today" : ""}${isSel ? " sel" : ""}${past ? " past" : ""}" data-d="${d}">${d}</button>`;
    }
    const opt = (n, v) => Array.from({ length: n }, (_, i) => `<option value="${i}"${i === v ? " selected" : ""}>${pad(i)}</option>`).join("");
    pop.innerHTML = `
      <div class="dp-head"><button type="button" class="dp-nav" data-nav="-1">‹</button><b>${MONTHS[m]} ${y}</b><button type="button" class="dp-nav" data-nav="1">›</button></div>
      <div class="dp-grid dp-dow">${DOW.map((x) => `<span>${x}</span>`).join("")}</div>
      <div class="dp-grid">${cells}</div>
      <div class="dp-time">🕒 <select id="dpH">${opt(24, cur.getHours())}</select> : <select id="dpM">${opt(60, cur.getMinutes())}</select></div>
      <div class="dp-quick">
        <button type="button" data-q="1">+1 ngày</button><button type="button" data-q="3">+3 ngày</button><button type="button" data-q="7">+7 ngày</button><button type="button" data-q="tet">Mùng 1 Tết</button>
      </div>
      <div class="dp-foot"><button type="button" class="dp-clear">Xóa hạn</button><button type="button" class="dp-ok">Xong</button></div>`;
  }
  function place() {
    const r = btn.getBoundingClientRect(), w = pop.offsetWidth, h = pop.offsetHeight;
    let left = Math.min(Math.max(8, r.left), innerWidth - w - 8);
    let top = r.bottom + 8; if (top + h > innerHeight - 8) top = Math.max(8, r.top - h - 8);
    pop.style.left = left + "px"; pop.style.top = top + "px";
  }
  const timeNow = () => { const h = pop.querySelector("#dpH"), mi = pop.querySelector("#dpM"); return [Number(h.value), Number(mi.value)]; };
  function openPop() {
    const d = value ? new Date(value) : null; sel = d && !isNaN(d) ? d : null; view = new Date(sel || Date.now());
    view.setDate(1); render(); pop.hidden = false; open = true; place(); requestAnimationFrame(() => pop.classList.add("show"));
  }
  function closePop() { open = false; pop.classList.remove("show"); setTimeout(() => { if (!open) pop.hidden = true; }, 160); }

  btn.onclick = () => (open ? closePop() : openPop());
  pop.addEventListener("click", (e) => {
    const t = e.target.closest("button"); if (!t) return;
    if (t.dataset.nav) { view.setMonth(view.getMonth() + Number(t.dataset.nav)); const [h, mi] = timeNow(); const keep = sel; render(); pop.querySelector("#dpH").value = h; pop.querySelector("#dpM").value = mi; sel = keep; return place(); }
    if (t.dataset.d) { const [h, mi] = timeNow(); commit(new Date(view.getFullYear(), view.getMonth(), Number(t.dataset.d), h, mi)); render(); pop.querySelector("#dpH").value = h; pop.querySelector("#dpM").value = mi; return; }
    if (t.dataset.q) {
      const d = t.dataset.q === "tet" ? new Date(2027, 1, 6, 0, 0) : new Date(Date.now() + Number(t.dataset.q) * 864e5);
      commit(d); view = new Date(d); view.setDate(1); render(); return place();
    }
    if (t.classList.contains("dp-clear")) { commit(null); return closePop(); }
    if (t.classList.contains("dp-ok")) return closePop();
  });
  pop.addEventListener("change", () => { if (sel) { const [h, mi] = timeNow(); const d = new Date(sel); d.setHours(h, mi, 0, 0); commit(d); } });
  document.addEventListener("pointerdown", (e) => { if (open && !pop.contains(e.target) && !wrap.contains(e.target)) closePop(); });
  addEventListener("resize", () => open && place());
  addEventListener("scroll", () => open && place(), true);
  paintBtn();
}
