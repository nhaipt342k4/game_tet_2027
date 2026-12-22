// Nền động nhẹ cho trang admin: sao lấp lánh, bụi vàng bokeh, cánh hoa rơi.
const cv = document.getElementById("amb");
if (cv && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
  const x = cv.getContext("2d"), TAU = Math.PI * 2, rand = (a, b) => a + Math.random() * (b - a);
  let W, H, stars = [], bokeh = [], petals = [];
  const COLORS = ["#ffb7c5", "#ff8fab", "#ffd0dc", "#ffd54a", "#fff0b3"];
  const mkPetal = (init) => ({ x: rand(0, W), y: init ? rand(0, H) : -20, s: rand(6, 13), vy: rand(0.4, 1.2), sw: rand(0.4, 1), ph: rand(0, 6.28), r: rand(0, 6.28), vr: rand(-0.02, 0.02), c: COLORS[(Math.random() * 5) | 0] });
  function resize() {
    W = cv.width = innerWidth; H = cv.height = innerHeight;
    stars = Array.from({ length: Math.min(100, (W * H) / 9000) | 0 }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(0.5, 1.6), ph: rand(0, 6.28), sp: rand(0.6, 2) }));
    bokeh = Array.from({ length: 14 }, () => ({ x: rand(0, W), y: rand(0, H), r: rand(14, 46), vy: rand(0.08, 0.3), a: rand(0.05, 0.12), ph: rand(0, 6.28) }));
    petals = Array.from({ length: 30 }, () => mkPetal(true));
  }
  addEventListener("resize", resize); resize();
  (function frame(t) {
    x.clearRect(0, 0, W, H);
    x.fillStyle = "#fff3c4";
    for (const s of stars) { x.globalAlpha = 0.25 + 0.75 * Math.abs(Math.sin((t / 1000) * s.sp + s.ph)); x.beginPath(); x.arc(s.x, s.y, s.r, 0, TAU); x.fill(); }
    for (const b of bokeh) {
      b.y -= b.vy; b.x += Math.sin(t / 2500 + b.ph) * 0.2; if (b.y < -b.r) { b.y = H + b.r; b.x = rand(0, W); }
      const g = x.createRadialGradient(b.x, b.y, 0, b.x, b.y, b.r); g.addColorStop(0, `rgba(255,214,110,${b.a * 1.6})`); g.addColorStop(1, "rgba(255,214,110,0)");
      x.globalAlpha = 1; x.fillStyle = g; x.beginPath(); x.arc(b.x, b.y, b.r, 0, TAU); x.fill();
    }
    for (const p of petals) {
      p.y += p.vy; p.ph += 0.02; p.x += Math.sin(p.ph) * p.sw; p.r += p.vr; if (p.y > H + 20) Object.assign(p, mkPetal(false));
      x.save(); x.translate(p.x, p.y); x.rotate(p.r); x.fillStyle = p.c; x.globalAlpha = 0.8; const s = p.s;
      x.beginPath(); x.moveTo(0, -s); x.bezierCurveTo(s * 0.9, -s * 0.6, s * 0.7, s * 0.6, 0, s); x.bezierCurveTo(-s * 0.7, s * 0.6, -s * 0.9, -s * 0.6, 0, -s); x.fill(); x.restore();
    }
    x.globalAlpha = 1; requestAnimationFrame(frame);
  })(0);
}
