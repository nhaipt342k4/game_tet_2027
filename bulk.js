// Tạo link hàng loạt + mã QR cho trang admin.
// Mã QR được tạo ngay trên trình duyệt (thư viện qrcode-generator), không gửi link ra dịch vụ nào bên ngoài.
const $ = (s) => document.querySelector(s);

/* ---------- QR ---------- */
export function qrCanvas(text, px = 320) {
  if (typeof qrcode !== "function") throw new Error("Chưa tải được thư viện QR (kiểm tra mạng rồi F5).");
  const qr = qrcode(0, "M"); qr.addData(text); qr.make();
  const n = qr.getModuleCount(), quiet = 3, cell = Math.max(2, Math.floor(px / (n + quiet * 2)));
  const size = cell * (n + quiet * 2), c = document.createElement("canvas"); c.width = c.height = size;
  const x = c.getContext("2d"); x.fillStyle = "#fff"; x.fillRect(0, 0, size, size); x.fillStyle = "#5a0710";
  for (let r = 0; r < n; r++) for (let k = 0; k < n; k++) if (qr.isDark(r, k)) x.fillRect((k + quiet) * cell, (r + quiet) * cell, cell, cell);
  return c;
}
export const qrUrl = (text, px) => qrCanvas(text, px).toDataURL("image/png");

function download(name, href) { const a = document.createElement("a"); a.href = href; a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
const slug = (s) => String(s).normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/đ/gi, "d").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").slice(0, 30) || "link";

/* ---------- Hộp xem QR của một link ---------- */
export function showQr(name, link) {
  let m = $("#qrModal");
  if (!m) {
    m = document.createElement("div"); m.id = "qrModal"; m.className = "qr-modal";
    m.innerHTML = `<div class="qr-card glass"><h3 id="qrName"></h3><img id="qrImg" alt="QR" /><div class="hint" id="qrLink"></div>
      <div class="row" style="justify-content:center;margin-top:10px"><button class="btn small" id="qrDl">⬇ Tải PNG</button><button class="btn small" id="qrClose">Đóng</button></div></div>`;
    document.body.appendChild(m); m.onclick = (e) => { if (e.target === m) m.classList.remove("open"); };
    $("#qrClose").onclick = () => m.classList.remove("open");
  }
  const url = qrUrl(link, 640);
  $("#qrName").textContent = name; $("#qrImg").src = url; $("#qrLink").textContent = link;
  $("#qrDl").onclick = () => download("qr-" + slug(name) + ".png", url);
  requestAnimationFrame(() => m.classList.add("open"));
}

/* ---------- Tạo hàng loạt ---------- */
export function initBulk({ db, ref, update, linkFor, makeToken, copy, toast, esc, fmtTime }) {
  let batch = [];

  // mỗi dòng = 1 link. "Bống, Na, Tí" = 3 bé dùng chung 1 link. "Ông nội | 3" = 3 lượt cho link đó.
  function parse(text) {
    return text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
      const [namesPart, spinPart] = line.split("|");
      const names = namesPart.split(",").map((s) => s.trim().slice(0, 30)).filter(Boolean).slice(0, 10);
      const spins = Math.min(20, Math.max(1, Math.floor(Number(spinPart)) || names.length));
      return names.length ? { names, spins } : null;
    }).filter(Boolean);
  }
  const countHint = () => { const n = parse($("#bulkNames").value).length; $("#bulkCount").textContent = n ? `${n} link sẽ được tạo` : ""; };
  $("#bulkNames").addEventListener("input", countHint);

  $("#bulkBtn").onclick = async () => {
    const rows = parse($("#bulkNames").value);
    if (!rows.length) return toast("Nhập ít nhất một tên (mỗi dòng một link)");
    if (rows.length > 100) return toast("Tối đa 100 link mỗi lần");
    const expVal = $("#inviteExp").value, expiresAt = expVal ? new Date(expVal).getTime() : 0;
    if (expVal && !(expiresAt > Date.now())) return toast("Hạn sử dụng phải ở tương lai");
    const mgOn = $("#inviteMg").checked, now = Date.now(), patch = {}, out = [];
    for (const r of rows) {
      const token = makeToken(), name = r.names.join(", ");
      patch[token] = { name, players: r.names, spins: r.spins, createdAt: now, play: { spinsLeft: r.spins }, ...(mgOn ? {} : { minigames: false }), ...(expiresAt ? { expiresAt } : {}) };
      out.push({ name, spins: r.spins, token, link: linkFor(token), expiresAt });
    }
    const btn = $("#bulkBtn"); btn.disabled = true;
    try {
      await update(ref(db, "invites"), patch); // ghi một lần: hoặc tạo hết hoặc không tạo gì
      batch = out; $("#bulkNames").value = ""; countHint(); renderOut();
      toast(`Đã tạo ${out.length} link ✔`);
    } catch (e) {
      console.error(e); alert("Không tạo được link hàng loạt.\nLỗi: " + (e.code || e.message || e));
    } finally { btn.disabled = false; }
  };

  function renderOut() {
    const box = $("#bulkOut"); box.hidden = !batch.length; if (!batch.length) return;
    const list = $("#bulkList"); list.innerHTML = "";
    batch.forEach((b) => {
      let img = ""; try { img = qrUrl(b.link, 220); } catch (e) { img = ""; }
      const li = document.createElement("div"); li.className = "bulk-item";
      li.innerHTML = `${img ? `<img src="${img}" alt="QR ${esc(b.name)}" />` : `<div class="qr-miss">QR</div>`}
        <div class="bulk-info"><b>${esc(b.name)}</b>${b.spins > 1 ? ` <span class="hint">(${b.spins} lượt)</span>` : ""}<div class="bulk-link">${esc(b.link)}</div>
        <div class="row" style="margin-top:6px"><button class="btn small" data-a="copy">Copy link</button><button class="btn small" data-a="png">⬇ QR</button></div></div>`;
      li.querySelector('[data-a="copy"]').onclick = () => copy(b.link);
      li.querySelector('[data-a="png"]').onclick = () => download("qr-" + slug(b.name) + ".png", qrUrl(b.link, 640));
      list.appendChild(li);
    });
    $("#bulkTitle").textContent = `✅ Đã tạo ${batch.length} link`;
  }

  $("#bulkCopyAll").onclick = async () => {
    if (!batch.length) return;
    const text = batch.map((b) => `${b.name}\t${b.link}`).join("\n");
    try { await navigator.clipboard.writeText(text); toast("Đã copy tất cả (Tên ⇥ Link) ✔"); } catch { prompt("Copy danh sách:", text); }
  };
  $("#bulkCsv").onclick = () => {
    if (!batch.length) return;
    const q = (s) => '"' + String(s).replace(/"/g, '""') + '"';
    const lines = [["Tên", "Số lượt", "Hết hạn", "Link"].map(q).join(",")];
    for (const b of batch) lines.push([b.name, b.spins, b.expiresAt ? fmtTime(b.expiresAt) : "", b.link].map(q).join(","));
    const blob = new Blob(["\ufeff" + lines.join("\r\n")], { type: "text/csv;charset=utf-8" });
    download("link-li-xi-" + new Date().toISOString().slice(0, 10) + ".csv", URL.createObjectURL(blob));
  };
  $("#bulkPrint").onclick = () => {
    if (!batch.length) return;
    let cards = "";
    try {
      cards = batch.map((b) => `<div class="card"><div class="top">🧧 Lì Xì Tết 2027</div><h2>${esc(b.name)}</h2><img src="${qrUrl(b.link, 420)}" /><p>Quét mã để quay nhận lộc${b.spins > 1 ? ` · ${b.spins} lượt` : ""}</p>${b.expiresAt ? `<small>Hạn: ${esc(fmtTime(b.expiresAt))}</small>` : ""}</div>`).join("");
    } catch (e) { return alert(e.message); }
    const w = window.open("", "_blank"); if (!w) return toast("Trình duyệt chặn cửa sổ in, hãy cho phép popup");
    w.document.write(`<!DOCTYPE html><html lang="vi"><head><meta charset="utf-8"><title>Thẻ QR lì xì</title><style>
      @page{margin:10mm} body{margin:0;font-family:Georgia,serif;display:grid;grid-template-columns:repeat(3,1fr);gap:8mm}
      .card{break-inside:avoid;border:2px solid #b8801a;border-radius:14px;padding:10px;text-align:center;background:linear-gradient(#fff8e1,#fff);color:#7a0a12}
      .top{font-weight:700;letter-spacing:.05em;font-size:12px;color:#b8801a} h2{margin:6px 0;font-size:20px} img{width:100%;max-width:190px}
      p{margin:4px 0;font-size:13px} small{color:#666}</style></head><body>${cards}<script>onload=()=>setTimeout(()=>print(),400)<\/script></body></html>`);
    w.document.close();
  };
}
