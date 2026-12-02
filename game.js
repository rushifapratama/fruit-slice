// Fruit Slice Frenzy — a tiny browser game built by an AI agent from one prompt.
// Slice the fruit flying across the screen, dodge the bombs, 60 seconds on
// the clock. Mouse, touch, or a finger: drag across a fruit to slice it.
// Combo: slice 3+ fruit in one swipe for bonus points. A bomb costs a life;
// three lives and the round is over.
//
// No dependencies, no build step: open index.html (or `node main.ts serve`)
// and play. Canvas 2D + a tiny WebAudio synth for the slice pop.

'use strict';

(() => {
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  // Logical playfield; the canvas scales to the window with CSS.
  const W = 720;
  const H = 1280;
  canvas.width = W;
  canvas.height = H;

  const GAME_TIME = 60;
  const GRAVITY = 1500; // px/s^2
  const FRUIT_TYPES = [
    { name: 'watermelon', color: '#2fae4e', dark: '#1d7a33', light: '#8be28b', r: 52, score: 10 },
    { name: 'orange', color: '#ff8c1a', dark: '#d96a00', light: '#ffc46b', r: 46, score: 10 },
    { name: 'lemon', color: '#ffd91a', dark: '#d9ae00', light: '#fff06b', r: 42, score: 10 },
    { name: 'apple', color: '#e53238', dark: '#a91f24', light: '#ff7a6b', r: 44, score: 10 },
    { name: 'kiwi', color: '#7a5a33', dark: '#5a3f1f', light: '#b98d54', r: 40, score: 10 },
    { name: 'plum', color: '#8e44ad', dark: '#6a2a85', light: '#c48be0', r: 42, score: 10 },
  ];
  const BOMB_R = 46;

  const state = {
    mode: 'start', // 'start' | 'playing' | 'over'
    score: 0,
    best: Number(localStorage.getItem('fruit-slice-best') || 0),
    lives: 3,
    timeLeft: GAME_TIME,
    fruits: [],
    halves: [],
    particles: [],
    popups: [],
    trail: [],
    combo: 0,
    comboTimer: 0,
    shake: 0,
    flash: 0,
    spawnTimer: 0,
    elapsed: 0,
    slicedThisSwipe: 0,
  };

  // ---- tiny synth ---------------------------------------------------------
  let audio = null;
  function ac() {
    if (!audio) {
      try { audio = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audio = null; }
    }
    if (audio && audio.state === 'suspended') audio.resume();
    return audio;
  }
  function blip(freq0, freq1, dur, type, vol) {
    const a = ac();
    if (!a) return;
    const o = a.createOscillator();
    const g = a.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq0, a.currentTime);
    o.frequency.exponentialRampToValueAtTime(Math.max(1, freq1), a.currentTime + dur);
    g.gain.setValueAtTime(vol, a.currentTime);
    g.gain.exponentialRampToValueAtTime(0.001, a.currentTime + dur);
    o.connect(g).connect(a.destination);
    o.start();
    o.stop(a.currentTime + dur);
  }
  const sfxSlice = () => blip(900, 180, 0.12, 'sine', 0.25);
  const sfxCombo = () => { blip(660, 990, 0.1, 'triangle', 0.2); setTimeout(() => blip(990, 1320, 0.12, 'triangle', 0.2), 60); };
  const sfxBomb = () => blip(220, 40, 0.5, 'sawtooth', 0.35);

  // ---- spawning -----------------------------------------------------------
  function spawnFruit() {
    const bombChance = state.elapsed > 8 ? 0.13 : 0.05;
    if (Math.random() < bombChance) {
      state.fruits.push({
        kind: 'bomb', x: 80 + Math.random() * (W - 160), y: H + 60,
        vx: (Math.random() - 0.5) * 260, vy: -(1250 + Math.random() * 350),
        rot: 0, vr: (Math.random() - 0.5) * 6, r: BOMB_R, dead: false,
      });
      return;
    }
    const t = FRUIT_TYPES[(Math.random() * FRUIT_TYPES.length) | 0];
    state.fruits.push({
      kind: 'fruit', type: t, x: 80 + Math.random() * (W - 160), y: H + 60,
      vx: (Math.random() - 0.5) * 280, vy: -(1250 + Math.random() * 350),
      rot: Math.random() * Math.PI * 2, vr: (Math.random() - 0.5) * 5,
      r: t.r, dead: false,
    });
  }

  // ---- slicing ------------------------------------------------------------
  function sliceFruit(f, nx, ny) {
    f.dead = true;
    const t = f.type;
    state.score += t.score;
    state.slicedThisSwipe += 1;
    state.combo += 1;
    state.comboTimer = 0.35;
    // Two halves fly apart along the slice normal.
    for (const side of [-1, 1]) {
      state.halves.push({
        type: t, x: f.x, y: f.y, vx: f.vx + nx * side * 260, vy: f.vy * 0.4 - 120,
        rot: f.rot, vr: side * 7, side, life: 0.9, r: t.r,
      });
    }
    // Juice burst.
    for (let i = 0; i < 16; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 120 + Math.random() * 320;
      state.particles.push({
        x: f.x, y: f.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 80,
        r: 3 + Math.random() * 6, color: t.light, life: 0.55 + Math.random() * 0.3,
      });
    }
    addPopup(f.x, f.y - 30, '+' + t.score, '#ffffff');
    if (state.combo >= 3) {
      state.score += 5;
      addPopup(f.x, f.y - 70, 'COMBO x' + state.combo + '  +5', '#ffe14d');
      sfxCombo();
    } else {
      sfxSlice();
    }
  }

  function hitBomb(f) {
    f.dead = true;
    state.lives -= 1;
    state.shake = 14;
    state.flash = 0.5;
    state.combo = 0;
    for (let i = 0; i < 26; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 150 + Math.random() * 420;
      state.particles.push({
        x: f.x, y: f.y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        r: 4 + Math.random() * 8, color: i % 2 ? '#ff5a2a' : '#3a3a3a', life: 0.6 + Math.random() * 0.4,
      });
    }
    addPopup(f.x, f.y - 30, 'BOOM! -1 life', '#ff5a2a');
    sfxBomb();
    if (state.lives <= 0) endGame();
  }

  function addPopup(x, y, text, color) {
    state.popups.push({ x, y, text, color, life: 0.9 });
  }

  // Segment (x1,y1)-(x2,y2) vs circle test.
  function segHitsCircle(x1, y1, x2, y2, cx, cy, r) {
    const dx = x2 - x1, dy = y2 - y1;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((cx - x1) * dx + (cy - y1) * dy) / len2;
    t = Math.max(0, Math.min(1, t));
    const px = x1 + t * dx, py = y1 + t * dy;
    return (px - cx) * (px - cx) + (py - cy) * (py - cy) <= r * r;
  }

  function swipe(x1, y1, x2, y2) {
    if (state.mode !== 'playing') return;
    const dx = x2 - x1, dy = y2 - y1;
    const len = Math.hypot(dx, dy) || 1;
    const nx = -dy / len, ny = dx / len; // slice normal
    for (const f of state.fruits) {
      if (f.dead) continue;
      if (segHitsCircle(x1, y1, x2, y2, f.x, f.y, f.r + 14)) {
        if (f.kind === 'bomb') hitBomb(f);
        else sliceFruit(f, nx, ny);
      }
    }
  }

  // ---- input --------------------------------------------------------------
  let pointerDown = false;
  let lastX = 0, lastY = 0;
  function toGame(e) {
    const rect = canvas.getBoundingClientRect();
    return {
      x: (e.clientX - rect.left) * (W / rect.width),
      y: (e.clientY - rect.top) * (H / rect.height),
    };
  }
  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    ac();
    const p = toGame(e);
    pointerDown = true;
    lastX = p.x; lastY = p.y;
    state.trail.push({ x: p.x, y: p.y, life: 0.25 });
    state.slicedThisSwipe = 0;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!pointerDown) return;
    e.preventDefault();
    const p = toGame(e);
    swipe(lastX, lastY, p.x, p.y);
    state.trail.push({ x: p.x, y: p.y, life: 0.25 });
    lastX = p.x; lastY = p.y;
  });
  const endPointer = () => { pointerDown = false; state.combo = 0; };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', endPointer);

  // ---- flow ----------------------------------------------------------------
  const startOverlay = document.getElementById('start-screen');
  const overOverlay = document.getElementById('game-over');
  const finalScoreEl = document.getElementById('final-score');
  const bestScoreEl = document.getElementById('best-score');

  function startGame() {
    state.mode = 'playing';
    state.score = 0;
    state.lives = 3;
    state.timeLeft = GAME_TIME;
    state.elapsed = 0;
    state.fruits = [];
    state.halves = [];
    state.particles = [];
    state.popups = [];
    state.trail = [];
    state.combo = 0;
    state.spawnTimer = 0;
    startOverlay.classList.add('hidden');
    overOverlay.classList.add('hidden');
  }

  function endGame() {
    state.mode = 'over';
    if (state.score > state.best) {
      state.best = state.score;
      localStorage.setItem('fruit-slice-best', String(state.best));
    }
    finalScoreEl.textContent = String(state.score);
    bestScoreEl.textContent = String(state.best);
    overOverlay.classList.remove('hidden');
  }

  startOverlay.addEventListener('click', startGame);
  overOverlay.addEventListener('click', startGame);
  document.addEventListener('keydown', (e) => {
    if (e.code === 'Space' || e.code === 'Enter') {
      if (state.mode !== 'playing') startGame();
    }
  });

  // ---- update --------------------------------------------------------------
  function update(dt) {
    if (state.mode === 'playing') {
      state.elapsed += dt;
      state.timeLeft -= dt;
      if (state.timeLeft <= 0) {
        state.timeLeft = 0;
        endGame();
      }
      state.spawnTimer -= dt;
      if (state.spawnTimer <= 0) {
        spawnFruit();
        if (Math.random() < 0.3) spawnFruit();
        state.spawnTimer = Math.max(0.32, 0.68 - state.elapsed * 0.004);
      }
      if (state.comboTimer > 0) {
        state.comboTimer -= dt;
        if (state.comboTimer <= 0) state.combo = 0;
      }
    }
    for (const f of state.fruits) {
      f.vy += GRAVITY * dt;
      f.x += f.vx * dt;
      f.y += f.vy * dt;
      f.rot += f.vr * dt;
    }
    state.fruits = state.fruits.filter((f) => !f.dead && f.y < H + 140);
    for (const h of state.halves) {
      h.vy += GRAVITY * dt;
      h.x += h.vx * dt;
      h.y += h.vy * dt;
      h.rot += h.vr * dt;
      h.life -= dt;
    }
    state.halves = state.halves.filter((h) => h.life > 0 && h.y < H + 120);
    for (const p of state.particles) {
      p.vy += GRAVITY * 0.6 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
    }
    state.particles = state.particles.filter((p) => p.life > 0);
    for (const p of state.popups) {
      p.y -= 46 * dt;
      p.life -= dt;
    }
    state.popups = state.popups.filter((p) => p.life > 0);
    for (const t of state.trail) t.life -= dt;
    state.trail = state.trail.filter((t) => t.life > 0);
    if (state.shake > 0) state.shake = Math.max(0, state.shake - dt * 40);
    if (state.flash > 0) state.flash = Math.max(0, state.flash - dt * 1.6);
  }

  // ---- draw ----------------------------------------------------------------
  function drawFruitBody(t, x, y, r, rot) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(rot);
    const g = ctx.createRadialGradient(-r * 0.3, -r * 0.35, r * 0.1, 0, 0, r);
    g.addColorStop(0, t.light);
    g.addColorStop(0.55, t.color);
    g.addColorStop(1, t.dark);
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, r, 0, Math.PI * 2);
    ctx.fill();
    // stripes for watermelon
    if (t.name === 'watermelon') {
      ctx.strokeStyle = 'rgba(20,90,35,0.55)';
      ctx.lineWidth = 5;
      for (const off of [-r * 0.45, 0, r * 0.45]) {
        ctx.beginPath();
        ctx.moveTo(off, -r * 0.8);
        ctx.quadraticCurveTo(off + r * 0.25, 0, off, r * 0.8);
        ctx.stroke();
      }
    }
    // leaf
    ctx.fillStyle = '#3fae5a';
    ctx.beginPath();
    ctx.ellipse(r * 0.15, -r * 0.95, r * 0.28, r * 0.13, -0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2a7a3e';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.85);
    ctx.lineTo(0, -r * 1.05);
    ctx.stroke();
    // shine
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    ctx.beginPath();
    ctx.ellipse(-r * 0.35, -r * 0.4, r * 0.22, r * 0.13, -0.6, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawHalf(h) {
    ctx.save();
    ctx.translate(h.x, h.y);
    ctx.rotate(h.rot);
    ctx.globalAlpha = Math.max(0, Math.min(1, h.life / 0.5));
    const t = h.type;
    ctx.fillStyle = t.color;
    ctx.beginPath();
    ctx.arc(0, 0, h.r, h.side > 0 ? -Math.PI / 2 : Math.PI / 2, h.side > 0 ? Math.PI / 2 : Math.PI * 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = t.light;
    ctx.beginPath();
    ctx.arc(0, 0, h.r * 0.82, h.side > 0 ? -Math.PI / 2 : Math.PI / 2, h.side > 0 ? Math.PI / 2 : Math.PI * 1.5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  function drawBomb(f) {
    ctx.save();
    ctx.translate(f.x, f.y);
    ctx.rotate(f.rot);
    const g = ctx.createRadialGradient(-12, -14, 4, 0, 0, f.r);
    g.addColorStop(0, '#6a6a6a');
    g.addColorStop(0.6, '#232323');
    g.addColorStop(1, '#000000');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, f.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.4)';
    ctx.beginPath();
    ctx.ellipse(-14, -16, 10, 6, -0.6, 0, Math.PI * 2);
    ctx.fill();
    // fuse + spark
    ctx.strokeStyle = '#c9a86a';
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(0, -f.r + 4);
    ctx.quadraticCurveTo(14, -f.r - 16, 26, -f.r - 10);
    ctx.stroke();
    const s = 6 + Math.random() * 6;
    ctx.fillStyle = '#ffd23e';
    ctx.beginPath();
    ctx.arc(26, -f.r - 10, s, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ff7a1a';
    ctx.beginPath();
    ctx.arc(26, -f.r - 10, s * 0.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function draw() {
    ctx.save();
    if (state.shake > 0) {
      ctx.translate((Math.random() - 0.5) * state.shake, (Math.random() - 0.5) * state.shake);
    }
    // Background: warm gradient + soft blobs.
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#1d2b53');
    bg.addColorStop(0.55, '#3b2a63');
    bg.addColorStop(1, '#7a2a5e');
    ctx.fillStyle = bg;
    ctx.fillRect(-20, -20, W + 40, H + 40);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (const [bx, by, br] of [[120, 220, 90], [600, 420, 120], [200, 900, 110], [560, 1050, 90]]) {
      ctx.beginPath();
      ctx.arc(bx, by, br, 0, Math.PI * 2);
      ctx.fill();
    }

    for (const f of state.fruits) {
      if (f.kind === 'bomb') drawBomb(f);
      else drawFruitBody(f.type, f.x, f.y, f.r, f.rot);
    }
    for (const h of state.halves) drawHalf(h);
    for (const p of state.particles) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 0.4));
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // Blade trail.
    if (state.trail.length > 1) {
      ctx.lineCap = 'round';
      for (let i = 1; i < state.trail.length; i++) {
        const a = state.trail[i];
        const b = state.trail[i - 1];
        const alpha = Math.max(0, a.life / 0.25);
        ctx.strokeStyle = `rgba(180,230,255,${alpha * 0.9})`;
        ctx.lineWidth = 4 + alpha * 14;
        ctx.beginPath();
        ctx.moveTo(b.x, b.y);
        ctx.lineTo(a.x, a.y);
        ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(state.trail[0].x, state.trail[0].y);
      for (const t of state.trail) ctx.lineTo(t.x, t.y);
      ctx.stroke();
    }

    // Score popups.
    ctx.textAlign = 'center';
    for (const p of state.popups) {
      ctx.globalAlpha = Math.max(0, Math.min(1, p.life / 0.5));
      ctx.font = 'bold 40px system-ui, sans-serif';
      ctx.lineWidth = 6;
      ctx.strokeStyle = 'rgba(0,0,0,0.55)';
      ctx.strokeText(p.text, p.x, p.y);
      ctx.fillStyle = p.color;
      ctx.fillText(p.text, p.x, p.y);
    }
    ctx.globalAlpha = 1;

    // HUD.
    ctx.textAlign = 'left';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.lineWidth = 7;
    ctx.strokeStyle = 'rgba(0,0,0,0.5)';
    ctx.strokeText('🍉 ' + state.score, 24, 64);
    ctx.fillStyle = '#ffffff';
    ctx.fillText('🍉 ' + state.score, 24, 64);
    ctx.textAlign = 'center';
    const t = Math.ceil(state.timeLeft);
    ctx.strokeText('⏱ ' + t + 's', W / 2, 64);
    ctx.fillStyle = t <= 10 ? '#ff5a5a' : '#ffffff';
    ctx.fillText('⏱ ' + t + 's', W / 2, 64);
    ctx.textAlign = 'right';
    ctx.fillText('❤️'.repeat(Math.max(0, state.lives)) + '🖤'.repeat(Math.max(0, 3 - state.lives)), W - 24, 64);
    if (state.combo >= 2) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 52px system-ui, sans-serif';
      ctx.strokeText('COMBO x' + state.combo, W / 2, 150);
      ctx.fillStyle = '#ffe14d';
      ctx.fillText('COMBO x' + state.combo, W / 2, 150);
    }

    if (state.flash > 0) {
      ctx.fillStyle = `rgba(255,40,20,${state.flash * 0.45})`;
      ctx.fillRect(-20, -20, W + 40, H + 40);
    }
    ctx.restore();
  }

  // ---- main loop ------------------------------------------------------------
  let last = performance.now();
  function frame(now) {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    update(dt);
    draw();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  // Expose a little state for the play-test harness.
  window.__fruitSlice = state;
})();
