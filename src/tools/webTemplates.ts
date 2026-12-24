// Starter projects for the HTML / CSS / JS Web Playground.

export type WebTemplate = {
  id: string;
  name: string;
  icon: string;
  blurb: string;
  html: string;
  css: string;
  js: string;
};

export const WEB_TEMPLATES: WebTemplate[] = [
  {
    id: "orbit",
    name: "Orbit Telemetry HUD",
    icon: "🛰️",
    blurb: "Interactive orbital canvas, live controls & glass HUD",
    html: `<canvas id="space"></canvas>
<main class="hud">
  <header class="top">
    <div class="badge"><span class="pulse"></span> TELEMETRY // LIVE</div>
    <div class="clock" id="clock">00:00:00</div>
  </header>

  <section class="hero">
    <p class="eyebrow">HARVEYCODES WEB STUDIO</p>
    <h1>Design. Code. <span>Ship live.</span></h1>
    <p class="sub">Edit HTML, CSS, or JavaScript on the left — every keystroke updates this interactive canvas instantly.</p>

    <div class="controls">
      <div class="mode-group" role="group" aria-label="Simulation mode">
        <button class="pill active" data-mode="orbit">Orbit</button>
        <button class="pill" data-mode="warp">Warp</button>
        <button class="pill" data-mode="pulse">Pulse</button>
      </div>
      <label class="slider">
        <span>Velocity <strong id="speed-val">1.0×</strong></span>
        <input id="speed" type="range" min="0.2" max="3" step="0.1" value="1" />
      </label>
    </div>
  </section>

  <section class="cards">
    <article class="metric">
      <span class="label">NODES ACTIVE</span>
      <strong id="nodes">96</strong>
    </article>
    <article class="metric">
      <span class="label">SIGNAL SYNC</span>
      <strong id="sync">99.8%</strong>
    </article>
    <article class="metric">
      <span class="label">POINTER FIELD</span>
      <strong id="coords">000, 000</strong>
    </article>
  </section>
</main>`,
    css: `:root {
  --bg: #070b14;
  --glass: rgba(15, 23, 42, 0.58);
  --border: rgba(148, 163, 184, 0.2);
  --text: #f1f5f9;
  --muted: #94a3b8;
  --cyan: #22d3ee;
  --violet: #8b5cf6;
}

* { box-sizing: border-box; margin: 0; }

body {
  min-height: 100vh;
  background: radial-gradient(circle at 20% 20%, rgba(139, 92, 246, 0.22), transparent 45%),
              radial-gradient(circle at 80% 80%, rgba(34, 211, 238, 0.18), transparent 45%),
              var(--bg);
  color: var(--text);
  font: 15px/1.5 system-ui, -apple-system, sans-serif;
  overflow: hidden;
}

#space {
  position: fixed;
  inset: 0;
  z-index: 0;
  width: 100%;
  height: 100%;
  pointer-events: none;
}

.hud {
  position: relative;
  z-index: 2;
  min-height: 100vh;
  display: flex;
  flex-direction: column;
  justify-content: space-between;
  padding: 24px 28px;
  gap: 20px;
}

.top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.badge, .clock {
  white-space: nowrap;
  font: 600 11px/1 ui-monospace, "SF Mono", monospace;
  letter-spacing: 0.12em;
  padding: 8px 12px;
  border-radius: 999px;
  background: var(--glass);
  border: 1px solid var(--border);
  backdrop-filter: blur(14px);
}

.badge { display: inline-flex; align-items: center; gap: 8px; color: var(--cyan); }
.pulse {
  width: 7px; height: 7px; border-radius: 50%;
  background: #34d399;
  box-shadow: 0 0 10px #34d399;
  animation: beat 1.6s ease-in-out infinite;
}
@keyframes beat { 50% { opacity: 0.35; transform: scale(0.85); } }

.hero { max-width: 540px; }
.eyebrow {
  font: 700 11px/1 ui-monospace, monospace;
  letter-spacing: 0.2em;
  color: var(--cyan);
  margin-bottom: 10px;
}
h1 {
  font-size: clamp(32px, 6vw, 52px);
  line-height: 1.05;
  letter-spacing: -0.03em;
  margin-bottom: 12px;
}
h1 span {
  background: linear-gradient(90deg, var(--cyan), #a78bfa);
  -webkit-background-clip: text;
  color: transparent;
}
.sub { color: var(--muted); max-width: 44ch; margin-bottom: 20px; }

.controls {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 14px;
}
.mode-group {
  display: inline-flex;
  padding: 4px;
  border-radius: 12px;
  background: var(--glass);
  border: 1px solid var(--border);
  backdrop-filter: blur(12px);
}
.pill {
  border: 0;
  background: transparent;
  color: var(--muted);
  font: 600 13px/1 inherit;
  padding: 8px 14px;
  border-radius: 8px;
  cursor: pointer;
  transition: 0.18s;
}
.pill.active {
  background: linear-gradient(135deg, var(--violet), #6366f1);
  color: #fff;
  box-shadow: 0 4px 16px rgba(139, 92, 246, 0.45);
}

.slider {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font: 600 11px/1 ui-monospace, monospace;
  color: var(--muted);
  padding: 8px 14px;
  border-radius: 12px;
  background: var(--glass);
  border: 1px solid var(--border);
  backdrop-filter: blur(12px);
}
.slider strong { color: var(--text); }
.slider input { accent-color: var(--cyan); width: 140px; }

.cards {
  display: grid;
  grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
  gap: 12px;
}
.metric {
  padding: 14px 16px;
  border-radius: 14px;
  background: var(--glass);
  border: 1px solid var(--border);
  backdrop-filter: blur(14px);
  display: flex;
  flex-direction: column;
  gap: 6px;
}
.label { font: 600 10px/1 ui-monospace, monospace; letter-spacing: 0.14em; color: var(--muted); }
.metric strong { font: 700 22px/1 ui-monospace, monospace; color: var(--text); }`,
    js: `const canvas = document.getElementById("space");
const ctx = canvas.getContext("2d");
const clockEl = document.getElementById("clock");
const coordsEl = document.getElementById("coords");
const speedInput = document.getElementById("speed");
const speedVal = document.getElementById("speed-val");

let mode = "orbit";
let speed = 1;
const pointer = { x: 0, y: 0, active: false };

const nodes = Array.from({ length: 96 }, (_, i) => ({
  angle: (i / 96) * Math.PI * 2,
  radius: 80 + Math.random() * 240,
  speed: (0.002 + Math.random() * 0.006) * (i % 2 ? 1 : -1),
  size: 1.2 + Math.random() * 2.2,
  hue: i % 3 === 0 ? 190 : 258,
}));

function resize() {
  canvas.width = innerWidth * devicePixelRatio;
  canvas.height = innerHeight * devicePixelRatio;
  ctx.setTransform(devicePixelRatio, 0, 0, devicePixelRatio, 0, 0);
}
resize();
addEventListener("resize", resize);

addEventListener("pointermove", (e) => {
  pointer.x = e.clientX;
  pointer.y = e.clientY;
  pointer.active = true;
  coordsEl.textContent = \`\${String(Math.round(e.clientX)).padStart(3, "0")}, \${String(Math.round(e.clientY)).padStart(3, "0")}\`;
});

document.querySelectorAll(".pill").forEach((btn) => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".pill").forEach((b) => b.classList.remove("active"));
    btn.classList.add("active");
    mode = btn.dataset.mode;
    console.log("Switched simulation mode →", mode);
  });
});

speedInput.addEventListener("input", () => {
  speed = Number(speedInput.value);
  speedVal.textContent = speed.toFixed(1) + "×";
});

function tick(t) {
  clockEl.textContent = new Date().toLocaleTimeString([], { hour12: false });
  const cx = pointer.active ? innerWidth * 0.55 + (pointer.x - innerWidth / 2) * 0.12 : innerWidth * 0.6;
  const cy = pointer.active ? innerHeight * 0.5 + (pointer.y - innerHeight / 2) * 0.12 : innerHeight * 0.5;

  ctx.fillStyle = "rgba(7, 11, 20, 0.24)";
  ctx.fillRect(0, 0, innerWidth, innerHeight);

  // Orbital rings
  for (const r of [110, 190, 270]) {
    ctx.beginPath();
    ctx.arc(cx, cy, r, 0, Math.PI * 2);
    ctx.strokeStyle = "rgba(148, 163, 184, 0.08)";
    ctx.stroke();
  }

  for (const n of nodes) {
    n.angle += n.speed * speed * (mode === "warp" ? 2.6 : 1);
    const wave = mode === "pulse" ? Math.sin(t * 0.004 + n.radius * 0.04) * 28 : 0;
    const r = n.radius + wave;
    const x = cx + Math.cos(n.angle) * r;
    const y = cy + Math.sin(n.angle) * r * (mode === "warp" ? 0.52 : 0.78);

    ctx.beginPath();
    ctx.arc(x, y, n.size, 0, Math.PI * 2);
    ctx.fillStyle = \`hsla(\${n.hue}, 92%, 70%, 0.9)\`;
    ctx.fill();
  }
  requestAnimationFrame(tick);
}

console.log("Orbit Telemetry HUD online");
requestAnimationFrame(tick);`,
  },
  {
    id: "constellation",
    name: "Interactive Constellation",
    icon: "✨",
    blurb: "Mouse-reactive particle mesh with glowing links",
    html: `<canvas id="c"></canvas>
<div class="hint">Move your mouse or click to spawn a burst ✨</div>`,
    css: `* { margin: 0; box-sizing: border-box; }
body { background: #090d16; overflow: hidden; font-family: system-ui, sans-serif; }
canvas { display: block; width: 100vw; height: 100vh; }
.hint {
  position: fixed; bottom: 18px; left: 50%; transform: translateX(-50%);
  padding: 8px 16px; border-radius: 999px; font-size: 13px; color: #cbd5e1;
  background: rgba(15, 23, 42, 0.75); border: 1px solid rgba(148, 163, 184, 0.22);
  backdrop-filter: blur(10px); pointer-events: none;
}`,
    js: `const canvas = document.getElementById("c");
const ctx = canvas.getContext("2d");
const pts = [];
const mouse = { x: -999, y: -999 };

function resize() {
  canvas.width = innerWidth;
  canvas.height = innerHeight;
}
resize();
addEventListener("resize", resize);

for (let i = 0; i < 70; i++) {
  pts.push({
    x: Math.random() * innerWidth,
    y: Math.random() * innerHeight,
    vx: (Math.random() - 0.5) * 1.1,
    vy: (Math.random() - 0.5) * 1.1,
  });
}

addEventListener("pointermove", (e) => { mouse.x = e.clientX; mouse.y = e.clientY; });
addEventListener("click", (e) => {
  for (let i = 0; i < 8; i++) {
    const a = (i / 8) * Math.PI * 2;
    pts.push({ x: e.clientX, y: e.clientY, vx: Math.cos(a) * 2.2, vy: Math.sin(a) * 2.2 });
  }
  if (pts.length > 140) pts.splice(0, pts.length - 140);
  console.log("Spawned burst! Total particles:", pts.length);
});

function loop() {
  ctx.fillStyle = "#090d16";
  ctx.fillRect(0, 0, canvas.width, canvas.height);

  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    p.x += p.vx;
    p.y += p.vy;
    if (p.x < 0 || p.x > canvas.width) p.vx *= -1;
    if (p.y < 0 || p.y > canvas.height) p.vy *= -1;

    for (let j = i + 1; j < pts.length; j++) {
      const q = pts[j];
      const d = Math.hypot(p.x - q.x, p.y - q.y);
      if (d < 120) {
        ctx.strokeStyle = \`rgba(124, 92, 255, \${(1 - d / 120) * 0.55})\`;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      }
    }

    const md = Math.hypot(p.x - mouse.x, p.y - mouse.y);
    if (md < 150) {
      ctx.strokeStyle = \`rgba(34, 211, 238, \${(1 - md / 150) * 0.85})\`;
      ctx.beginPath();
      ctx.moveTo(p.x, p.y);
      ctx.lineTo(mouse.x, mouse.y);
      ctx.stroke();
    }

    ctx.fillStyle = "#e2e8f0";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 2, 0, Math.PI * 2);
    ctx.fill();
  }
  requestAnimationFrame(loop);
}
loop();`,
  },
  {
    id: "bento",
    name: "Responsive Bento Grid",
    icon: "🍱",
    blurb: "Modern CSS Grid showcase — try the Phone/Tablet buttons",
    html: `<div class="wrap">
  <header>
    <h1>My Portfolio</h1>
    <button id="accent-btn">Switch Accent</button>
  </header>
  <div class="bento">
    <section class="card wide">
      <span class="tag">FEATURED</span>
      <h2>Building fast web apps</h2>
      <p>Try resizing the viewport with the Desktop / Tablet / Phone buttons above to see this CSS Grid adapt.</p>
    </section>
    <section class="card">
      <span class="tag">PROJECTS</span>
      <strong class="big">12</strong>
      <p>Apps shipped this semester</p>
    </section>
    <section class="card">
      <span class="tag">STACK</span>
      <ul><li>HTML &amp; CSS Grid</li><li>JavaScript</li><li>Python &amp; Pygame</li></ul>
    </section>
    <section class="card wide">
      <span class="tag">INTERACTIVE</span>
      <h2>Click counter: <span id="count">0</span></h2>
      <button id="inc">+1 Click</button>
    </section>
  </div>
</div>`,
    css: `:root { --accent: #7c5cff; }
* { box-sizing: border-box; margin: 0; }
body { background: #0f172a; color: #f8fafc; font: 15px/1.5 system-ui, sans-serif; padding: 24px; }
.wrap { max-width: 820px; margin: 0 auto; }
header { display: flex; justify-content: space-between; align-items: center; margin-bottom: 18px; }
button {
  background: var(--accent); color: #fff; border: 0; padding: 9px 14px;
  border-radius: 10px; font: 600 13px inherit; cursor: pointer;
}
.bento { display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 14px; }
.card {
  background: #1e293b; border: 1px solid rgba(255,255,255,0.08); border-radius: 16px;
  padding: 20px; display: flex; flex-direction: column; gap: 10px;
}
.card.wide { grid-column: span 2; }
@media (max-width: 560px) { .card.wide { grid-column: span 1; } }
.tag { font: 700 11px ui-monospace, monospace; letter-spacing: 0.12em; color: var(--accent); }
.big { font-size: 44px; line-height: 1; }
ul { padding-left: 18px; color: #cbd5e1; }
p { color: #94a3b8; }`,
    js: `const colours = ["#7c5cff", "#06b6d4", "#10b981", "#f43f5e", "#f59e0b"];
let ci = 0, count = 0;

document.getElementById("accent-btn").addEventListener("click", () => {
  ci = (ci + 1) % colours.length;
  document.documentElement.style.setProperty("--accent", colours[ci]);
  console.log("Accent colour:", colours[ci]);
});

document.getElementById("inc").addEventListener("click", () => {
  document.getElementById("count").textContent = String(++count);
});`,
  },
  {
    id: "quiz",
    name: "Interactive Quiz App",
    icon: "🧠",
    blurb: "Beginner-friendly DOM & JavaScript state example",
    html: `<main class="quiz">
  <p class="step" id="step"></p>
  <h1 id="question"></h1>
  <div id="choices" class="choices"></div>
  <p id="feedback" class="feedback"></p>
</main>`,
    css: `* { box-sizing: border-box; margin: 0; }
body { min-height: 100vh; display: grid; place-items: center; background: #111827; color: #f9fafb; font: 16px/1.5 system-ui, sans-serif; padding: 20px; }
.quiz { width: min(460px, 100%); background: #1f2937; padding: 28px; border-radius: 18px; border: 1px solid #374151; display: flex; flex-direction: column; gap: 16px; }
.step { font: 600 12px ui-monospace, monospace; color: #38bdf8; letter-spacing: 0.1em; }
h1 { font-size: 22px; }
.choices { display: grid; gap: 10px; }
button { text-align: left; padding: 12px 14px; border-radius: 10px; border: 1px solid #4b5563; background: #111827; color: #f9fafb; font: inherit; cursor: pointer; }
button:hover { border-color: #8b5cf6; }
.feedback { min-height: 24px; color: #a7f3d0; font-weight: 600; }`,
    js: `const questions = [
  { q: "Which HTML tag creates a hyperlink?", a: ["<a>", "<link>", "<href>"], ok: 0 },
  { q: "Which CSS property arranges items in columns?", a: ["grid-template-columns", "text-align", "z-index"], ok: 0 },
  { q: "What does const x = [1, 2, 3].length equal?", a: ["2", "3", "4"], ok: 1 },
];
let idx = 0, score = 0;

function render() {
  if (idx >= questions.length) {
    document.getElementById("step").textContent = "COMPLETE";
    document.getElementById("question").textContent = \`You scored \${score} / \${questions.length}!\`;
    document.getElementById("choices").innerHTML = '<button onclick="location.reload()">Try again</button>';
    return;
  }
  const cur = questions[idx];
  document.getElementById("step").textContent = \`QUESTION \${idx + 1} OF \${questions.length}\`;
  document.getElementById("question").textContent = cur.q;
  const box = document.getElementById("choices");
  box.innerHTML = "";
  cur.a.forEach((label, i) => {
    const btn = document.createElement("button");
    btn.textContent = label;
    btn.onclick = () => {
      if (i === cur.ok) { score++; document.getElementById("feedback").textContent = "✓ Correct!"; }
      else { document.getElementById("feedback").textContent = \`✗ Answer: \${cur.a[cur.ok]}\`; }
      idx++;
      setTimeout(render, 650);
    };
    box.append(btn);
  });
}
render();`,
  },
  {
    id: "blank",
    name: "Blank HTML5 Starter",
    icon: "📄",
    blurb: "Clean minimal slate to build from scratch",
    html: `<main>
  <h1>Hello, web!</h1>
  <p>Edit index.html, style.css, and script.js to build anything.</p>
</main>`,
    css: `body {
  font-family: system-ui, sans-serif;
  padding: 32px;
  background: #0f172a;
  color: #f8fafc;
}`,
    js: `console.log("Ready!");`,
  },
];
