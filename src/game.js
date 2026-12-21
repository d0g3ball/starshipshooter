(() => {
  'use strict';

  const W = 540;
  const H = 900;
  const canvas = document.getElementById('game');
  const ctx = canvas.getContext('2d');

  function resize() {
    const scale = Math.min(window.innerWidth / W, window.innerHeight / H);
    canvas.width = W;
    canvas.height = H;
    canvas.style.width = Math.round(W * scale) + 'px';
    canvas.style.height = Math.round(H * scale) + 'px';
  }
  window.addEventListener('resize', resize);
  resize();

  const keys = Object.create(null);
  window.addEventListener('keydown', (e) => {
    const tag = e.target && e.target.tagName;
    const typing = tag === 'INPUT' || tag === 'TEXTAREA';
    if (!typing && ['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Space'].includes(e.code)) e.preventDefault();
    if (typing) {
      if (e.code === 'Enter') {
        e.preventDefault();
        if (e.target.id === 'bpName') saveName();
        else redeemCheat();
      } else if (e.code === 'Escape') { e.preventDefault(); e.target.blur(); }
      return;
    }
    keys[e.code] = true;
    if (e.code === 'KeyP' || e.code === 'Escape') {
      if (state === 'playing') pauseGame();
      else if (state === 'paused') resumeGame();
      return;
    }
    if ((e.code === 'Enter' || e.code === 'KeyR') && (state === 'title' || state === 'gameover')) startGame();
    else if (e.code === 'Enter' && state === 'shop') continueAfterShop();
  });
  window.addEventListener('keyup', (e) => { keys[e.code] = false; });

  // ---------- Touch / pointer controls ----------
  let touchMode = false;
  let activePointer = null;
  let lastPX = 0, lastPY = 0;
  let dragDX = 0, dragDY = 0;

  function canvasScale() {
    const r = canvas.getBoundingClientRect();
    return { sx: W / (r.width || 1), sy: H / (r.height || 1) };
  }

  canvas.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (e.pointerType === 'touch') touchMode = true;
    if (state === 'title' || state === 'gameover') {
      startGame();
      activePointer = e.pointerId;
      lastPX = e.clientX; lastPY = e.clientY;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
      return;
    }
    if (activePointer === null) {
      activePointer = e.pointerId;
      lastPX = e.clientX; lastPY = e.clientY;
      try { canvas.setPointerCapture(e.pointerId); } catch (_) {}
    }
  });

  canvas.addEventListener('pointermove', (e) => {
    if (e.pointerId !== activePointer) return;
    e.preventDefault();
    const { sx, sy } = canvasScale();
    const dx = (e.clientX - lastPX) * sx;
    const dy = (e.clientY - lastPY) * sy;
    lastPX = e.clientX; lastPY = e.clientY;
    const touch = e.pointerType === 'touch';
    dragDX += dx * (touch ? 1.25 : 1);
    dragDY += dy * (touch ? 1.25 : 1);
  });

  function endPointer(e) {
    if (e.pointerId === activePointer) activePointer = null;
  }
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('pointerleave', endPointer);
  canvas.addEventListener('contextmenu', (e) => e.preventDefault());

  const rand = (a, b) => a + Math.random() * (b - a);
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

  // ---------- Audio (tiny WebAudio synth, no assets) ----------
  let audioCtx = null;
  function beep(freq, dur, type = 'square', vol = 0.04, slide = 0) {
    try {
      if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
      const o = audioCtx.createOscillator();
      const g = audioCtx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, audioCtx.currentTime);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(40, freq + slide), audioCtx.currentTime + dur);
      g.gain.setValueAtTime(vol, audioCtx.currentTime);
      g.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + dur);
      o.connect(g); g.connect(audioCtx.destination);
      o.start(); o.stop(audioCtx.currentTime + dur);
    } catch (_) {}
  }

  // ---------- Game state ----------
  let state = 'title';
  let time = 0;
  let shake = 0;
  let flashMsg = '';
  let flashTimer = 0;
  let player = null, boss = null;
  let bullets = [], enemyBullets = [], enemies = [], powerups = [], particles = [];
  let stars = [];
  let level = 1, kills = 0, killsNeeded = 25, bossActive = false;
  let wave = 0, waveSizes = [8, 8, 9], waveSpawnLeft = 0, waveSpawnCd = 0, waveBreak = 0;
  let credits = 0, upgrades = {}, pendingNextLevel = false;
  let score = 0;

  // ---------- Leaderboard / player name ----------
  const LB_KEY = 'starshipshooter_leaderboard';
  const NAME_KEY = 'starshipshooter_name';
  let playerName = 'PILOT';
  let leaderboard = [];
  let lastEntry = null;

  try {
    const savedName = localStorage.getItem(NAME_KEY);
    if (savedName) playerName = savedName;
    const savedLb = JSON.parse(localStorage.getItem(LB_KEY) || '[]');
    if (Array.isArray(savedLb)) {
      leaderboard = savedLb
        .filter((e) => e && typeof e.name === 'string' && typeof e.score === 'number')
        .sort((a, b) => b.score - a.score)
        .slice(0, 10);
    }
  } catch (_) {}

  const boardPanel = document.getElementById('boardPanel');
  const bpList = document.getElementById('bpList');
  const bpName = document.getElementById('bpName');
  const bpSave = document.getElementById('bpSave');
  const bpHint = document.getElementById('bpHint');

  function persistLeaderboard() {
    try { localStorage.setItem(LB_KEY, JSON.stringify(leaderboard)); } catch (_) {}
  }

  function renderLeaderboard() {
    bpList.innerHTML = '';
    if (!leaderboard.length) {
      const empty = document.createElement('div');
      empty.className = 'bp-empty';
      empty.textContent = 'No scores yet — be the first ace!';
      bpList.appendChild(empty);
      return;
    }
    leaderboard.slice(0, 5).forEach((entry, i) => {
      const row = document.createElement('div');
      row.className = 'bp-row' + (lastEntry === entry ? ' me' : '');
      const rank = document.createElement('span');
      rank.className = 'rank';
      rank.textContent = '#' + (i + 1);
      const nm = document.createElement('span');
      nm.className = 'nm';
      nm.textContent = entry.name;
      const sc = document.createElement('span');
      sc.className = 'sc';
      sc.textContent = entry.score.toLocaleString();
      const lv = document.createElement('span');
      lv.className = 'rank';
      lv.textContent = 'L' + entry.level;
      row.appendChild(rank);
      row.appendChild(nm);
      row.appendChild(lv);
      row.appendChild(sc);
      bpList.appendChild(row);
    });
  }

  function saveName() {
    const v = bpName.value.trim().slice(0, 12);
    playerName = v || 'PILOT';
    try { localStorage.setItem(NAME_KEY, playerName); } catch (_) {}
    if (lastEntry && leaderboard.includes(lastEntry)) {
      lastEntry.name = playerName;
      persistLeaderboard();
    }
    renderLeaderboard();
    bpName.blur();
  }

  function recordScore() {
    if (score <= 0) return;
    const entry = { name: playerName, score, level, date: Date.now() };
    leaderboard.push(entry);
    leaderboard.sort((a, b) => b.score - a.score);
    leaderboard = leaderboard.slice(0, 10);
    lastEntry = entry;
    persistLeaderboard();
    renderLeaderboard();
  }

  bpSave.addEventListener('click', saveName);
  bpName.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') { e.preventDefault(); e.stopPropagation(); saveName(); }
  });
  bpName.value = playerName === 'PILOT' ? '' : playerName;
  renderLeaderboard();

  const MAX_UPGRADE_LEVEL = 4;
  const SHOP_ITEMS = [
    { id: 'hull', name: 'MAX HULL +25', desc: 'Increases hull capacity and repairs 25', base: 40, inc: 25 },
    { id: 'damage', name: 'WEAPON DAMAGE +15%', desc: 'Boosts all weapon damage', base: 45, inc: 30 },
    { id: 'rate', name: 'FIRE RATE +10%', desc: 'Fires faster with every weapon', base: 45, inc: 30 },
    { id: 'speed', name: 'ENGINE BOOST +8%', desc: 'Increases movement speed', base: 35, inc: 20 },
    { id: 'shield', name: 'SHIELD CAPACITY +30', desc: 'Upgrades and fully recharges shield', base: 55, inc: 35 },
    { id: 'repair', name: 'FIELD REPAIR', desc: 'Restores 40 hull immediately', base: 20, inc: 10 },
  ];

  const shopEl = document.getElementById('shop');
  const shopCreditsEl = document.getElementById('shopCredits');
  const shopItemsEl = document.getElementById('shopItems');
  const shopSubEl = document.getElementById('shopSub');
  const continueBtn = document.getElementById('continueBtn');
  continueBtn.addEventListener('click', continueAfterShop);

  // ---------- Pause menu ----------
  let cheatUsed = false;
  const pauseBtn = document.getElementById('pauseBtn');
  const pauseEl = document.getElementById('pauseMenu');
  const resumeBtn = document.getElementById('resumeBtn');
  const endBtn = document.getElementById('endBtn');
  const cheatInput = document.getElementById('cheatInput');
  const redeemBtn = document.getElementById('redeemBtn');
  const cheatMsg = document.getElementById('cheatMsg');

  function pauseGame() {
    if (state !== 'playing') return;
    state = 'paused';
    pauseEl.classList.remove('hidden');
    cheatMsg.textContent = '';
    cheatInput.value = '';
  }

  function resumeGame() {
    if (state !== 'paused') return;
    state = 'playing';
    pauseEl.classList.add('hidden');
    dragDX = 0; dragDY = 0;
  }

  function endGame() {
    if (state !== 'paused') return;
    state = 'title';
    pauseEl.classList.add('hidden');
    shopEl.classList.add('hidden');
    pendingNextLevel = false;
    fireCdReset();
  }

  function fireCdReset() {
    if (player) { player.fireCd = 0; player.weapons = { rapid: 0, spread: 0, laser: 0 }; }
  }

  function redeemCheat() {
    if (state !== 'paused') return;
    const code = cheatInput.value.trim().toLowerCase();
    if (code !== 'iwuzhere') {
      cheatMsg.style.color = '#ff8f8f';
      cheatMsg.textContent = 'Invalid code';
      return;
    }
    if (cheatUsed) {
      cheatMsg.style.color = '#ffd23f';
      cheatMsg.textContent = 'Already redeemed this run';
      return;
    }
    cheatUsed = true;
    credits += 1000;
    cheatMsg.style.color = '#7fe8ff';
    cheatMsg.textContent = '+1000 CR added!';
    cheatInput.value = '';
    beep(880, 0.1, 'sine', 0.05, 300);
    beep(1320, 0.15, 'sine', 0.05, 200);
  }

  pauseBtn.addEventListener('click', (e) => { e.preventDefault(); pauseGame(); });
  resumeBtn.addEventListener('click', resumeGame);
  endBtn.addEventListener('click', endGame);
  redeemBtn.addEventListener('click', redeemCheat);

  function upgradeCost(item) {
    return item.base + (upgrades[item.id] || 0) * item.inc;
  }

  const POWERUPS = [
    { id: 'rapid', label: 'R', color: '#ffd23f', name: 'RAPID FIRE' },
    { id: 'spread', label: 'V', color: '#ff7b3f', name: 'SPREAD SHOT' },
    { id: 'laser', label: 'L', color: '#3ff2ff', name: 'LASER' },
    { id: 'health', label: '+', color: '#4dff6b', name: 'REPAIR' },
    { id: 'shield', label: 'S', color: '#8f7bff', name: 'SHIELD' },
  ];

  function makeStars() {
    stars = [];
    for (let i = 0; i < 140; i++) {
      stars.push({
        x: Math.random() * W,
        y: Math.random() * H,
        z: Math.random() * 0.8 + 0.2,
      });
    }
  }
  makeStars();

  function startGame() {
    level = 1;
    credits = 0;
    score = 0;
    lastEntry = null;
    cheatUsed = false;
    upgrades = { hull: 0, damage: 0, rate: 0, speed: 0, shield: 0, repair: 0 };
    pendingNextLevel = false;
    shopEl.classList.add('hidden');
    pauseEl.classList.add('hidden');
    startLevel(true);
    state = 'playing';
    beep(440, 0.08, 'square', 0.05);
    beep(660, 0.12, 'square', 0.05);
  }

  function startLevel(fresh) {
    kills = 0;
    killsNeeded = 25;
    bossActive = false;
    boss = null;
    bullets = [];
    enemyBullets = [];
    enemies = [];
    powerups = [];
    particles = [];
    wave = 0;
    waveSpawnLeft = 0;
    waveBreak = 0;
    pendingNextLevel = false;

    if (fresh || !player) {
      player = {
        x: W / 2, y: H - 110, w: 42, h: 48,
        hp: 100, maxHp: 100,
        shield: 0, shieldMax: 100,
        fireCd: 0,
        invuln: 1.2,
        weapons: { rapid: 0, spread: 0, laser: 0 },
        alive: true,
      };
    } else {
      // carry over some health, clear temp effects
      player.maxHp = 100 + (upgrades.hull || 0) * 25;
      player.shieldMax = 100 + (upgrades.shield || 0) * 30;
      player.hp = Math.min(player.maxHp, player.hp + 30);
      player.invuln = 1.5;
      player.x = W / 2;
      player.y = H - 110;
    }
    startNextWave();
  }

  function startNextWave() {
    shopEl.classList.add('hidden');
    state = 'playing';
    waveBreak = 0;
    wave++;
    if (wave <= waveSizes.length) {
      waveSpawnLeft = waveSizes[wave - 1];
      waveSpawnCd = 0.6;
      flashMsg = 'WAVE ' + wave + ' / ' + (waveSizes.length + 1);
      flashTimer = 1.4;
      beep(520, 0.1, 'square', 0.04);
    } else {
      spawnBoss();
    }
  }

  function openShop(bossCleared) {
    state = 'shop';
    pendingNextLevel = !!bossCleared;
    shopSubEl.textContent = 'Boss defeated! Prepare for Level ' + (level + 1);
    updateShop();
    shopEl.classList.remove('hidden');
    beep(700, 0.1, 'sine', 0.04, 200);
  }

  function updateShop() {
    shopCreditsEl.textContent = 'CREDITS: ' + credits;
    shopItemsEl.innerHTML = '';
    for (const item of SHOP_ITEMS) {
      const cost = upgradeCost(item);
      const owned = upgrades[item.id] || 0;
      const row = document.createElement('div');
      row.className = 'shop-item';
      const info = document.createElement('div');
      info.className = 'info';
      const name = document.createElement('div');
      name.className = 'name';
      name.textContent = item.name;
      const desc = document.createElement('div');
      desc.className = 'desc';
      desc.textContent = item.desc;
      const lvl = document.createElement('div');
      lvl.className = 'lvl';
      lvl.textContent = item.id === 'repair'
        ? 'Used ' + owned + ' / ' + MAX_UPGRADE_LEVEL
        : 'Owned: Lv ' + owned + ' / ' + MAX_UPGRADE_LEVEL;
      info.appendChild(name);
      info.appendChild(desc);
      info.appendChild(lvl);
      const btn = document.createElement('button');
      const maxed = owned >= MAX_UPGRADE_LEVEL;
      btn.textContent = maxed ? 'MAX' : cost + ' cr';
      btn.disabled = maxed || credits < cost;
      btn.addEventListener('click', () => buyUpgrade(item));
      row.appendChild(info);
      row.appendChild(btn);
      shopItemsEl.appendChild(row);
    }
  }

  function buyUpgrade(item) {
    if (state !== 'shop') return;
    if ((upgrades[item.id] || 0) >= MAX_UPGRADE_LEVEL) return;
    const cost = upgradeCost(item);
    if (credits < cost) return;
    credits -= cost;
    upgrades[item.id] = (upgrades[item.id] || 0) + 1;
    const p = player;
    if (item.id === 'hull') {
      p.maxHp = 100 + upgrades.hull * 25;
      p.hp = Math.min(p.maxHp, p.hp + 25);
    } else if (item.id === 'shield') {
      p.shieldMax = 100 + upgrades.shield * 30;
      p.shield = p.shieldMax;
      p.shieldT = 9999;
    } else if (item.id === 'repair') {
      p.hp = Math.min(p.maxHp, p.hp + 40);
    }
    beep(880, 0.08, 'sine', 0.05, 200);
    updateShop();
  }

  function continueAfterShop() {
    if (state !== 'shop') return;
    shopEl.classList.add('hidden');
    if (pendingNextLevel) {
      pendingNextLevel = false;
      level++;
      startLevel(false);
      flashMsg = 'LEVEL ' + level;
      flashTimer = 1.6;
    } else {
      startNextWave();
    }
  }

  // ---------- Spawning ----------
  function spawnEnemy() {
    const diff = (level - 1);
    const shooterChance = Math.min(0.55, 0.18 + diff * 0.08);
    const isShooter = Math.random() < shooterChance;
    const x = rand(50, W - 50);
    const enemy = {
      x, y: -60,
      w: isShooter ? 38 : 34,
      h: isShooter ? 40 : 36,
      type: isShooter ? 'shooter' : 'basic',
      hp: isShooter ? 4 + diff : 3 + Math.floor(diff * 0.7),
      maxHp: isShooter ? 4 + diff : 3 + Math.floor(diff * 0.7),
      speed: (isShooter ? 95 : 130) + diff * 14 + rand(-10, 20),
      shootCd: rand(0.8, 2.0),
      phase: rand(0, Math.PI * 2),
      drift: isShooter ? rand(-50, 50) : rand(-30, 30),
      flash: 0,
    };
    enemies.push(enemy);
  }

  function spawnBoss() {
    const diff = level - 1;
    bossActive = true;
    boss = {
      x: W / 2,
      y: -120,
      targetY: 125,
      w: 210,
      h: 130,
      hp: Math.round(120 + diff * 70),
      maxHp: Math.round(120 + diff * 70),
      t: 0,
      dir: 1,
      fanCd: 1.2,
      aimCd: 1.8,
      burstCd: 4.0,
      entering: true,
      flash: 0,
      phase: 1,
    };
    flashMsg = 'WARNING: BOSS INCOMING';
    flashTimer = 2.2;
    beep(180, 0.5, 'sawtooth', 0.06, -80);
  }

  // ---------- Particles ----------
  function explosion(x, y, color, count, power = 1) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const s = rand(40, 260) * power;
      particles.push({
        x, y,
        vx: Math.cos(a) * s,
        vy: Math.sin(a) * s,
        life: rand(0.25, 0.7),
        maxLife: 0.7,
        size: rand(1.5, 4.5) * power,
        color,
      });
    }
  }

  // ---------- Firing ----------
  function playerFire() {
    const p = player;
    const w = p.weapons;
    const cd = 0.16 / (1 + (upgrades.rate || 0) * 0.10) / (1 + w.rapid * 0.18);
    const dmg = 1 + (upgrades.damage || 0) * 0.15;

    if (w.laser > 0) {
      const beamDmg = 1.6 * dmg * (1 + (w.laser - 1) * 0.25);
      const pierce = 3 + w.laser;
      if (w.spread > 0) {
        const n = Math.min(10, 2 + w.spread);
        for (let i = 0; i < n; i++) {
          const a = (i - (n - 1) / 2) * 0.16;
          bullets.push({
            x: p.x, y: p.y - 22,
            vx: Math.sin(a) * 900, vy: -Math.cos(a) * 900,
            w: 6, h: 46, dmg: beamDmg, pierce, color: '#3ff2ff', kind: 'laser',
          });
        }
      } else {
        const n = Math.min(6, w.laser);
        for (let i = 0; i < n; i++) {
          const off = (i - (n - 1) / 2) * 18;
          bullets.push({
            x: p.x + off, y: p.y - 26, vx: 0, vy: -1050,
            w: 6, h: 46, dmg: beamDmg, pierce, color: '#3ff2ff', kind: 'laser',
          });
        }
      }
      beep(900, 0.05, 'sawtooth', 0.025, -300);
    } else if (w.spread > 0) {
      const n = Math.min(10, 2 + w.spread);
      const spreadDmg = dmg * 0.85;
      for (let i = 0; i < n; i++) {
        const a = (i - (n - 1) / 2) * 0.16;
        bullets.push({
          x: p.x, y: p.y - 22,
          vx: Math.sin(a) * 760, vy: -Math.cos(a) * 760,
          w: 5, h: 16, dmg: spreadDmg, pierce: 0, color: '#ffb03f', kind: 'shot',
        });
      }
      beep(620, 0.04, 'square', 0.02, -120);
    } else {
      bullets.push({
        x: p.x, y: p.y - 26, vx: 0, vy: -820,
        w: 5, h: 20, dmg, pierce: 0, color: '#ffe45e', kind: 'shot',
      });
      beep(700, 0.04, 'square', 0.018, -150);
    }
    p.fireCd = cd;
  }

  function enemyFire(e) {
    const dx = player.x - e.x;
    const dy = player.y - e.y;
    const d = Math.hypot(dx, dy) || 1;
    const speed = 230 + level * 18;
    const shots = level >= 3 ? [-0.18, 0, 0.18] : [0];
    for (const a of shots) {
      const ang = Math.atan2(dy, dx) + a;
      enemyBullets.push({
        x: e.x, y: e.y + 16,
        vx: Math.cos(ang) * speed,
        vy: Math.sin(ang) * speed,
        r: 5, dmg: 12, color: '#ff5a6e',
      });
    }
  }

  function bossFireFan() {
    const b = boss;
    const count = b.phase === 2 ? 7 : 5;
    const spread = b.phase === 2 ? 0.9 : 0.65;
    for (let i = 0; i < count; i++) {
      const a = Math.PI / 2 + (i - (count - 1) / 2) * (spread / (count - 1));
      enemyBullets.push({
        x: b.x, y: b.y + 40,
        vx: Math.cos(a) * (240 + level * 12),
        vy: Math.sin(a) * (240 + level * 12),
        r: 6, dmg: 14, color: '#ff7a3f',
      });
    }
    beep(240, 0.12, 'sawtooth', 0.03, -60);
  }

  function bossFireAimed() {
    const b = boss;
    const dx = player.x - b.x;
    const dy = player.y - b.y;
    const base = Math.atan2(dy, dx);
    const speed = 330 + level * 15;
    for (let i = -1; i <= 1; i++) {
      const a = base + i * 0.2;
      enemyBullets.push({
        x: b.x, y: b.y + 30,
        vx: Math.cos(a) * speed,
        vy: Math.sin(a) * speed,
        r: 5, dmg: 14, color: '#ff4fa3',
      });
    }
    beep(380, 0.08, 'square', 0.03, -100);
  }

  function bossRadialBurst() {
    const b = boss;
    const n = 16;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2;
      enemyBullets.push({
        x: b.x, y: b.y,
        vx: Math.cos(a) * (200 + level * 10),
        vy: Math.sin(a) * (200 + level * 10),
        r: 5, dmg: 12, color: '#ffd23f',
      });
    }
    beep(150, 0.3, 'sawtooth', 0.04, 100);
  }

  // ---------- Loot ----------
  function maybeDropPowerup(x, y) {
    const chance = 0.22;
    if (Math.random() > chance) return;
    // weighted: health/shield a little rarer
    const pool = ['rapid', 'rapid', 'spread', 'spread', 'laser', 'laser', 'health', 'shield'];
    const id = pool[Math.floor(Math.random() * pool.length)];
    const def = POWERUPS.find((p) => p.id === id);
    powerups.push({
      x, y, r: 16, vy: 95, id: def.id, label: def.label,
      color: def.color, name: def.name, t: 0,
    });
  }

  const WEAPON_CAPS = { rapid: 4, spread: 4, laser: 4 };

  function applyPowerup(p) {
    const def = POWERUPS.find((d) => d.id === p.id);
    const w = player.weapons;
    if (p.id === 'health') {
      player.hp = Math.min(player.maxHp, player.hp + 30);
      flashMsg = 'HULL REPAIRED';
    } else if (p.id === 'shield') {
      player.shield = player.shieldMax;
      player.shieldT = 14;
      flashMsg = 'SHIELD ONLINE';
    } else if (WEAPON_CAPS[p.id] !== undefined) {
      if (w[p.id] >= WEAPON_CAPS[p.id]) {
        flashMsg = def.name + ' MAX';
      } else {
        w[p.id]++;
        flashMsg = def.name + ' x' + w[p.id];
      }
    }
    flashTimer = 1.0;
    beep(880, 0.1, 'sine', 0.05, 300);
    beep(1200, 0.12, 'sine', 0.04, 200);
  }

  // ---------- Damage ----------
  function hurtPlayer(dmg) {
    const p = player;
    if (p.invuln > 0 || !p.alive) return;
    if (p.shield > 0) {
      p.shield = Math.max(0, p.shield - dmg * 1.6);
      p.shieldT = Math.max(p.shieldT, 2);
      p.invuln = 0.25;
      explosion(p.x, p.y, '#8f7bff', 8, 0.7);
      beep(300, 0.1, 'sine', 0.04, -100);
      return;
    }
    // A hit strips one weapon stack before touching the hull
    const w = p.weapons;
    const totalStacks = w.rapid + w.spread + w.laser;
    if (totalStacks > 0) {
      let pick = Math.floor(Math.random() * totalStacks);
      for (const key of ['rapid', 'spread', 'laser']) {
        if (pick < w[key]) { w[key]--; break; }
        pick -= w[key];
      }
      p.invuln = 0.75;
      shake = Math.min(14, shake + 6);
      explosion(p.x, p.y, '#ffb03f', 14, 0.9);
      beep(260, 0.14, 'square', 0.045, -90);
      flashMsg = 'POWER-UP LOST!';
      flashTimer = 0.8;
      return;
    }
    p.hp -= dmg;
    p.invuln = 0.75;
    shake = Math.min(18, shake + 9);
    explosion(p.x, p.y, '#ff5a6e', 12, 0.8);
    beep(180, 0.18, 'sawtooth', 0.05, -80);
    if (p.hp <= 0) {
      p.hp = 0;
      p.alive = false;
      explosion(p.x, p.y, '#ffb03f', 60, 1.8);
      explosion(p.x, p.y, '#ffffff', 30, 1.4);
      shake = 26;
      beep(120, 0.7, 'sawtooth', 0.07, -90);
      state = 'gameover';
      recordScore();
    }
  }

  // ---------- Update ----------
  function update(dt) {
    time += dt;
    // stars always scroll (flying up feel)
    for (const s of stars) {
      s.y += (60 + s.z * 280) * dt;
      if (s.y > H) { s.y = -4; s.x = Math.random() * W; }
    }
    if (state !== 'playing') { updateParticles(dt); return; }

    if (flashTimer > 0) flashTimer -= dt;
    if (shake > 0) shake = Math.max(0, shake - 40 * dt);

    const p = player;
    // Movement
    let mx = 0, my = 0;
    if (keys.ArrowLeft || keys.KeyA) mx -= 1;
    if (keys.ArrowRight || keys.KeyD) mx += 1;
    if (keys.ArrowUp || keys.KeyW) my -= 1;
    if (keys.ArrowDown || keys.KeyS) my += 1;
    if (mx && my) { mx *= 0.7071; my *= 0.7071; }
    const spd = 390 * (1 + (upgrades.speed || 0) * 0.08);
    let nx = p.x + mx * spd * dt + dragDX;
    let ny = p.y + my * spd * dt + dragDY;
    dragDX = 0; dragDY = 0;
    p.x = clamp(nx, p.w / 2, W - p.w / 2);
    p.y = clamp(ny, p.h / 2 + 30, H - p.h / 2 - 10);

    if (p.invuln > 0) p.invuln -= dt;
    if (p.shield > 0) {
      p.shieldT -= dt;
      if (p.shieldT <= 0) p.shield = 0;
    }
    p.fireCd -= dt;
    if ((keys.Space || touchMode) && p.fireCd <= 0) playerFire();

    // Waves
    if (!bossActive && wave <= waveSizes.length) {
      if (waveBreak > 0) {
        waveBreak -= dt;
        if (waveBreak <= 0) startNextWave();
      } else if (waveSpawnLeft > 0) {
        waveSpawnCd -= dt;
        if (waveSpawnCd <= 0 && enemies.length < 5) {
          spawnEnemy();
          waveSpawnLeft--;
          const base = Math.max(0.38, 0.9 - (level - 1) * 0.07);
          waveSpawnCd = rand(base * 0.6, base * 1.3);
        }
      } else if (enemies.length === 0) {
        credits += 25 + level * 5;
        score += 250 * level;
        flashMsg = 'WAVE ' + wave + ' CLEAR';
        flashTimer = 1.0;
        waveBreak = 1.1;
      }
    }

    // Player bullets
    for (let i = bullets.length - 1; i >= 0; i--) {
      const b = bullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y < -60 || b.y > H + 60 || b.x < -40 || b.x > W + 40) {
        bullets.splice(i, 1); continue;
      }
      // vs enemies
      let hit = false;
      for (let j = enemies.length - 1; j >= 0; j--) {
        const e = enemies[j];
        if (Math.abs(b.x - e.x) < e.w / 2 + b.w / 2 && Math.abs(b.y - e.y) < e.h / 2 + b.h / 2) {
          e.hp -= b.dmg;
          e.flash = 0.08;
          explosion(b.x, b.y, b.color, 4, 0.5);
          if (e.hp <= 0) {
            explosion(e.x, e.y, '#ff9d3f', 26, 1.2);
            explosion(e.x, e.y, '#ffe45e', 14, 1.0);
            beep(200, 0.2, 'sawtooth', 0.045, -120);
            maybeDropPowerup(e.x, e.y);
            enemies.splice(j, 1);
            kills++;
            credits += 10 + level * 2;
            score += 100 * level;
          }
          if (b.kind === 'laser' && b.pierce > 0) b.pierce--;
          else { hit = true; break; }
        }
      }
      if (hit) { bullets.splice(i, 1); continue; }
      // vs boss
      if (boss && !boss.entering) {
        const bs = boss;
        if (
          Math.abs(b.x - bs.x) < bs.w / 2 - 10 &&
          b.y > bs.y - bs.h / 2 && b.y < bs.y + bs.h / 2
        ) {
          bs.hp -= b.dmg;
          bs.flash = 0.06;
          explosion(b.x, b.y, b.color, 4, 0.5);
          if (bs.hp <= 0) {
            killBoss();
            if (b.kind !== 'laser') bullets.splice(i, 1);
            continue;
          }
          if (b.kind === 'laser' && b.pierce > 0) b.pierce--;
          else { bullets.splice(i, 1); continue; }
        }
      }
    }

    // Enemies
    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.phase += dt;
      if (e.flash > 0) e.flash -= dt;
      e.y += e.speed * dt;
      e.x += Math.sin(e.phase * 2.2) * e.drift * dt;
      e.x = clamp(e.x, e.w / 2, W - e.w / 2);

      if (e.type === 'shooter') {
        e.shootCd -= dt;
        if (e.y > 40 && e.shootCd <= 0) {
          enemyFire(e);
          e.shootCd = Math.max(0.6, rand(1.0, 2.2) - level * 0.08);
        }
      }

      // collide player
      if (
        Math.abs(e.x - p.x) < (e.w + p.w) / 2 - 6 &&
        Math.abs(e.y - p.y) < (e.h + p.h) / 2 - 6
      ) {
        hurtPlayer(22);
        explosion(e.x, e.y, '#ff9d3f', 20, 1.1);
        enemies.splice(i, 1);
        continue;
      }
      if (e.y > H + 60) enemies.splice(i, 1);
    }

    // Boss
    if (boss) updateBoss(dt);

    // Enemy bullets
    for (let i = enemyBullets.length - 1; i >= 0; i--) {
      const b = enemyBullets[i];
      b.x += b.vx * dt; b.y += b.vy * dt;
      if (b.y > H + 30 || b.y < -60 || b.x < -40 || b.x > W + 40) {
        enemyBullets.splice(i, 1); continue;
      }
      if (!p.alive) continue;
      if (Math.hypot(b.x - p.x, b.y - p.y) < b.r + 16) {
        hurtPlayer(b.dmg);
        enemyBullets.splice(i, 1);
      }
    }

    // Powerups
    for (let i = powerups.length - 1; i >= 0; i--) {
      const pu = powerups[i];
      pu.t += dt;
      pu.y += pu.vy * dt;
      if (pu.y > H + 40) { powerups.splice(i, 1); continue; }
      if (Math.hypot(pu.x - p.x, pu.y - p.y) < pu.r + 20) {
        applyPowerup(pu);
        explosion(pu.x, pu.y, pu.color, 12, 0.8);
        powerups.splice(i, 1);
      }
    }

    updateParticles(dt);
  }

  function updateBoss(dt) {
    const b = boss;
    if (b.flash > 0) b.flash -= dt;
    b.t += dt;
    if (b.entering) {
      b.y += 90 * dt;
      if (b.y >= b.targetY) { b.y = b.targetY; b.entering = false; }
      return;
    }
    b.phase = b.hp < b.maxHp * 0.5 ? 2 : 1;

    const speedX = 80 + level * 12 + (b.phase === 2 ? 55 : 0);
    b.x += b.dir * speedX * dt;
    if (b.x > W - b.w / 2) { b.x = W - b.w / 2; b.dir = -1; }
    if (b.x < b.w / 2) { b.x = b.w / 2; b.dir = 1; }
    b.y = b.targetY + Math.sin(b.t * 1.4) * 14;

    b.fanCd -= dt;
    b.aimCd -= dt;
    b.burstCd -= dt;
    if (b.fanCd <= 0) {
      bossFireFan();
      b.fanCd = Math.max(0.55, 1.25 - level * 0.07) * (b.phase === 2 ? 0.75 : 1);
    }
    if (b.aimCd <= 0) {
      bossFireAimed();
      b.aimCd = Math.max(0.8, 1.8 - level * 0.08) * (b.phase === 2 ? 0.7 : 1);
    }
    if (b.burstCd <= 0) {
      bossRadialBurst();
      b.burstCd = b.phase === 2 ? 2.6 : 4.2;
    }

    // body collision
    const p = player;
    if (Math.abs(b.x - p.x) < b.w / 2 && Math.abs(b.y - p.y) < b.h / 2 + 10) {
      hurtPlayer(25);
    }
  }

  function killBoss() {
    const b = boss;
    explosion(b.x, b.y, '#ff9d3f', 80, 2.2);
    explosion(b.x, b.y, '#ffe45e', 60, 1.6);
    explosion(b.x, b.y, '#ffffff', 40, 1.3);
    shake = 30;
    beep(100, 0.8, 'sawtooth', 0.08, -80);
    beep(500, 0.5, 'square', 0.05, -400);
    boss = null;
    bossActive = false;
    enemyBullets = [];
    credits += 100 + level * 30;
    score += 2000 * level;
    flashMsg = 'BOSS DESTROYED!';
    flashTimer = 1.6;
    // sweep remaining enemy bullets so the shop opens cleanly
    enemyBullets = [];
    openShop(true);
  }

  function updateParticles(dt) {
    for (let i = particles.length - 1; i >= 0; i--) {
      const q = particles[i];
      q.x += q.vx * dt; q.y += q.vy * dt;
      q.vx *= 0.96; q.vy *= 0.96;
      q.life -= dt;
      if (q.life <= 0) particles.splice(i, 1);
    }
  }

  // ---------- Drawing ----------
  function drawPlayerJet(x, y, blink) {
    ctx.save();
    ctx.translate(x, y);
    if (blink) ctx.globalAlpha = 0.45;
    // engine flame
    const fl = 14 + Math.sin(time * 40) * 5;
    const grad = ctx.createLinearGradient(0, 20, 0, 20 + fl);
    grad.addColorStop(0, 'rgba(120,200,255,0.95)');
    grad.addColorStop(1, 'rgba(120,200,255,0)');
    ctx.fillStyle = grad;
    ctx.beginPath();
    ctx.moveTo(-7, 20); ctx.lineTo(7, 20); ctx.lineTo(0, 20 + fl); ctx.closePath();
    ctx.fill();
    // wings
    ctx.fillStyle = '#2b6cff';
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(21, 14);
    ctx.lineTo(10, 20);
    ctx.lineTo(0, 12);
    ctx.lineTo(-10, 20);
    ctx.lineTo(-21, 14);
    ctx.closePath();
    ctx.fill();
    // fuselage
    ctx.fillStyle = '#9fc4ff';
    ctx.beginPath();
    ctx.moveTo(0, -26);
    ctx.lineTo(8, 6);
    ctx.lineTo(6, 22);
    ctx.lineTo(-6, 22);
    ctx.lineTo(-8, 6);
    ctx.closePath();
    ctx.fill();
    // cockpit
    ctx.fillStyle = '#0b1738';
    ctx.beginPath();
    ctx.ellipse(0, -6, 4.5, 9, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#5fe0ff';
    ctx.beginPath();
    ctx.ellipse(0, -8, 2.4, 5, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  function drawEnemy(e) {
    ctx.save();
    ctx.translate(e.x, e.y);
    const c = e.type === 'shooter' ? '#ff5a6e' : '#c86bff';
    const dark = e.type === 'shooter' ? '#8f2438' : '#5c2a8f';
    // engine glow (top, because flying down)
    ctx.fillStyle = 'rgba(255,180,90,0.7)';
    ctx.beginPath();
    ctx.moveTo(-6, -e.h / 2); ctx.lineTo(6, -e.h / 2); ctx.lineTo(0, -e.h / 2 - 12 - Math.sin(time * 30 + e.phase) * 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = e.flash > 0 ? '#ffffff' : dark;
    ctx.beginPath();
    ctx.moveTo(0, e.h / 2);
    ctx.lineTo(e.w / 2, -e.h / 4);
    ctx.lineTo(e.w / 4, -e.h / 2);
    ctx.lineTo(-e.w / 4, -e.h / 2);
    ctx.lineTo(-e.w / 2, -e.h / 4);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = e.flash > 0 ? '#ffffff' : c;
    ctx.beginPath();
    ctx.moveTo(0, e.h / 2 - 4);
    ctx.lineTo(7, -e.h / 2 + 8);
    ctx.lineTo(-7, -e.h / 2 + 8);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = '#1b0a2a';
    ctx.beginPath();
    ctx.ellipse(0, 4, 4, 8, 0, 0, Math.PI * 2);
    ctx.fill();
    // hp pip
    if (e.hp < e.maxHp) {
      ctx.fillStyle = 'rgba(0,0,0,0.5)';
      ctx.fillRect(-e.w / 2, -e.h / 2 - 12, e.w, 4);
      ctx.fillStyle = '#4dff6b';
      ctx.fillRect(-e.w / 2, -e.h / 2 - 12, e.w * (e.hp / e.maxHp), 4);
    }
    ctx.restore();
  }

  function drawBoss() {
    const b = boss;
    ctx.save();
    ctx.translate(b.x, b.y);
    if (b.flash > 0) ctx.globalAlpha = 0.85;
    // engines
    ctx.fillStyle = 'rgba(255,120,60,0.75)';
    for (const ex of [-70, 0, 70]) {
      ctx.beginPath();
      ctx.moveTo(ex - 12, -40);
      ctx.lineTo(ex + 12, -40);
      ctx.lineTo(ex, -40 - 22 - Math.sin(time * 25 + ex) * 6);
      ctx.closePath();
      ctx.fill();
    }
    // hull
    const hullColor = b.phase === 2 ? '#7a1f3d' : '#3a2a6e';
    ctx.fillStyle = hullColor;
    ctx.beginPath();
    ctx.moveTo(0, 62);
    ctx.lineTo(105, 10);
    ctx.lineTo(85, -45);
    ctx.lineTo(35, -55);
    ctx.lineTo(0, -35);
    ctx.lineTo(-35, -55);
    ctx.lineTo(-85, -45);
    ctx.lineTo(-105, 10);
    ctx.closePath();
    ctx.fill();
    ctx.fillStyle = b.phase === 2 ? '#ff4f7a' : '#7b6bff';
    ctx.beginPath();
    ctx.moveTo(0, 55);
    ctx.lineTo(60, 12);
    ctx.lineTo(48, -30);
    ctx.lineTo(0, -15);
    ctx.lineTo(-48, -30);
    ctx.lineTo(-60, 12);
    ctx.closePath();
    ctx.fill();
    // core
    ctx.fillStyle = b.phase === 2 ? '#ffe45e' : '#3ff2ff';
    ctx.beginPath();
    ctx.arc(0, 8, 18 + Math.sin(time * 6) * 2, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.6)';
    ctx.beginPath();
    ctx.arc(-5, 2, 6, 0, Math.PI * 2);
    ctx.fill();
    // side cannons
    ctx.fillStyle = '#1b1233';
    for (const sx of [-75, 75]) {
      ctx.fillRect(sx - 10, 12, 20, 34);
      ctx.fillStyle = '#ffb03f';
      ctx.fillRect(sx - 6, 44, 12, 6);
      ctx.fillStyle = '#1b1233';
    }
    ctx.restore();
  }

  function drawHUD() {
    const p = player;
    if (!p) return;
    // top bar bg
    ctx.fillStyle = 'rgba(5,8,22,0.72)';
    ctx.fillRect(0, 0, W, 60);

    // Health
    ctx.fillStyle = '#7fa4ff';
    ctx.font = 'bold 12px system-ui, sans-serif';
    ctx.textAlign = 'left';
    ctx.fillText('HULL', 14, 18);
    ctx.fillStyle = 'rgba(255,255,255,0.14)';
    ctx.fillRect(14, 24, 150, 12);
    const hpFrac = clamp(p.hp / p.maxHp, 0, 1);
    ctx.fillStyle = hpFrac > 0.5 ? '#4dff6b' : hpFrac > 0.25 ? '#ffd23f' : '#ff4f5e';
    ctx.fillRect(14, 24, 150 * hpFrac, 12);
    ctx.strokeStyle = 'rgba(255,255,255,0.25)';
    ctx.lineWidth = 1;
    ctx.strokeRect(14, 24, 150, 12);

    // Shield
    if (p.shield > 0) {
      ctx.fillStyle = '#b7a8ff';
      ctx.fillText('SHIELD', 14, 52 + 0);
      ctx.fillStyle = 'rgba(255,255,255,0.14)';
      ctx.fillRect(14, 56, 150, 6);
      ctx.fillStyle = '#8f7bff';
      ctx.fillRect(14, 56, 150 * clamp(p.shield / p.shieldMax, 0, 1), 6);
    }

    // Level / kills
    ctx.textAlign = 'center';
    ctx.fillStyle = '#e8ecff';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillStyle = '#e8ecff';
    ctx.fillText('LEVEL ' + level + '  •  ' + credits + ' CR', W / 2, 17);
    ctx.font = 'bold 14px system-ui, sans-serif';
    ctx.fillStyle = '#ffd23f';
    ctx.fillText('SCORE ' + score.toLocaleString(), W / 2, 33);
    ctx.font = 'bold 11px system-ui, sans-serif';
    ctx.fillStyle = bossActive ? '#ff8f5e' : '#9fb2e0';
    const totalWaves = waveSizes.length + 1;
    const killText = bossActive
      ? 'BOSS FIGHT'
      : 'WAVE ' + Math.min(wave, totalWaves) + '/' + totalWaves + '  •  KILLS ' + kills + '/25';
    ctx.fillText(killText, W / 2, 48);

    // Powerup timers (right)
    ctx.textAlign = 'right';
    ctx.font = 'bold 11px system-ui, sans-serif';
    let ty = 17;
    const w = p.weapons;
    if (w.rapid > 0) { ctx.fillStyle = '#ffd23f'; ctx.fillText('RAPID x' + w.rapid, W - 14, ty); ty += 14; }
    if (w.spread > 0) { ctx.fillStyle = '#ff9d3f'; ctx.fillText('SPREAD x' + w.spread, W - 14, ty); ty += 14; }
    if (w.laser > 0) { ctx.fillStyle = '#3ff2ff'; ctx.fillText('LASER x' + w.laser, W - 14, ty); ty += 14; }
    if (w.rapid + w.spread + w.laser > 0) {
      ctx.fillStyle = '#9fb2e0';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.fillText('HIT = -1 STACK', W - 14, ty);
      ty += 12;
    }

    // Boss HP bar
    if (boss && !boss.entering) {
      const bw = 380;
      const bx = (W - bw) / 2;
      const by = 74;
      ctx.fillStyle = 'rgba(5,8,22,0.75)';
      ctx.fillRect(bx - 4, by - 4, bw + 8, 24);
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(bx, by, bw, 16);
      const frac = clamp(boss.hp / boss.maxHp, 0, 1);
      const g = ctx.createLinearGradient(bx, 0, bx + bw, 0);
      g.addColorStop(0, '#ff4f5e');
      g.addColorStop(1, '#ffb03f');
      ctx.fillStyle = g;
      ctx.fillRect(bx, by, bw * frac, 16);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 10px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText('BOSS', W / 2, by + 12);
    }
  }

  function drawShield() {
    const p = player;
    if (p.shield <= 0) return;
    const frac = clamp(p.shield / p.shieldMax, 0, 1);
    ctx.save();
    ctx.strokeStyle = `rgba(143,123,255,${0.35 + frac * 0.5})`;
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(p.x, p.y, 34 + Math.sin(time * 5) * 2, 0, Math.PI * 2);
    ctx.stroke();
    ctx.fillStyle = `rgba(143,123,255,${0.08 + frac * 0.08})`;
    ctx.fill();
    ctx.restore();
  }

  function drawPowerup(pu) {
    ctx.save();
    ctx.translate(pu.x, pu.y);
    const pulse = 1 + Math.sin(pu.t * 6) * 0.08;
    ctx.scale(pulse, pulse);
    ctx.shadowColor = pu.color;
    ctx.shadowBlur = 16;
    ctx.fillStyle = 'rgba(8,12,28,0.9)';
    ctx.beginPath();
    ctx.arc(0, 0, pu.r, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = pu.color;
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.fillStyle = pu.color;
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(pu.label, 0, 1);
    ctx.restore();
  }

  function render() {
    ctx.save();
    if (shake > 0) {
      ctx.translate(rand(-shake, shake) * 0.5, rand(-shake, shake) * 0.5);
    }

    // background
    const bg = ctx.createLinearGradient(0, 0, 0, H);
    bg.addColorStop(0, '#070a1c');
    bg.addColorStop(0.6, '#05060f');
    bg.addColorStop(1, '#0a0716');
    ctx.fillStyle = bg;
    ctx.fillRect(-20, -20, W + 40, H + 40);

    // stars
    for (const s of stars) {
      const a = 0.25 + s.z * 0.65;
      ctx.fillStyle = `rgba(190,215,255,${a})`;
      const sz = s.z * 2.2;
      ctx.fillRect(s.x, s.y, sz, sz * (1 + s.z * 1.5));
    }

    // particles
    for (const q of particles) {
      const a = clamp(q.life / q.maxLife, 0, 1);
      ctx.globalAlpha = a;
      ctx.fillStyle = q.color;
      ctx.beginPath();
      ctx.arc(q.x, q.y, q.size * a, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    // powerups
    for (const pu of powerups) drawPowerup(pu);

    // enemies
    for (const e of enemies) drawEnemy(e);
    if (boss) drawBoss();

    // player bullets
    for (const b of bullets) {
      ctx.save();
      if (b.kind === 'laser') {
        ctx.shadowColor = '#3ff2ff';
        ctx.shadowBlur = 14;
        const g = ctx.createLinearGradient(0, b.y - b.h / 2, 0, b.y + b.h / 2);
        g.addColorStop(0, 'rgba(63,242,255,0)');
        g.addColorStop(0.5, '#bffcff');
        g.addColorStop(1, '#3ff2ff');
        ctx.fillStyle = g;
        ctx.fillRect(b.x - b.w / 2, b.y - b.h / 2, b.w, b.h);
      } else {
        ctx.shadowColor = b.color;
        ctx.shadowBlur = 10;
        ctx.fillStyle = b.color;
        ctx.beginPath();
        ctx.ellipse(b.x, b.y, b.w / 2, b.h / 2, Math.atan2(b.vy, b.vx) + Math.PI / 2, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.restore();
    }

    // enemy bullets
    for (const b of enemyBullets) {
      ctx.save();
      ctx.shadowColor = b.color;
      ctx.shadowBlur = 12;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.beginPath();
      ctx.arc(b.x - b.r * 0.25, b.y - b.r * 0.25, b.r * 0.4, 0, Math.PI * 2);
      ctx.fill();
      ctx.restore();
    }

    // player
    if (player && player.alive && state !== 'title') {
      drawShield();
      const blink = player.invuln > 0 && Math.floor(time * 20) % 2 === 0;
      drawPlayerJet(player.x, player.y, blink);
    }

    // HUD
    if (state !== 'title') drawHUD();

    // center flash message
    if (flashTimer > 0 && flashMsg) {
      ctx.save();
      ctx.globalAlpha = clamp(flashTimer * 2, 0, 1);
      ctx.textAlign = 'center';
      ctx.font = 'bold 28px system-ui, sans-serif';
      ctx.fillStyle = '#ffffff';
      ctx.shadowColor = '#3ff2ff';
      ctx.shadowBlur = 18;
      ctx.fillText(flashMsg, W / 2, H * 0.32);
      ctx.restore();
    }

    // Overlays
    if (state === 'title') drawTitle();
    if (state === 'gameover') drawGameOver();

    ctx.restore();
  }

  function drawTitle() {
    ctx.save();
    ctx.fillStyle = 'rgba(4,6,16,0.72)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#3ff2ff';
    ctx.shadowColor = '#3ff2ff';
    ctx.shadowBlur = 24;
    ctx.font = 'bold 46px system-ui, sans-serif';
    ctx.fillText('STARSHIP', W / 2, H * 0.16);
    ctx.fillStyle = '#ffd23f';
    ctx.shadowColor = '#ff7b3f';
    ctx.fillText('SHOOTER', W / 2, H * 0.16 + 52);
    ctx.shadowBlur = 0;
    ctx.fillStyle = '#cfd9ff';
    ctx.font = 'bold 15px system-ui, sans-serif';
    ctx.fillText('Arrows / WASD — Move    SPACE — Fire', W / 2, H * 0.34);
    ctx.fillText('ESC / P — Pause', W / 2, H * 0.34 + 24);
    ctx.fillStyle = '#9fb2e0';
    ctx.font = '13px system-ui, sans-serif';
    ctx.fillText('Clear enemy waves, defeat the boss, then upgrade in the shop.', W / 2, H * 0.34 + 52);
    ctx.fillText('Stack power-ups — each hit knocks one stack off.', W / 2, H * 0.34 + 72);
    if (window.matchMedia && window.matchMedia('(pointer: coarse)').matches) {
      ctx.fillStyle = '#7fe8ff';
      ctx.font = 'bold 13px system-ui, sans-serif';
      ctx.fillText('Touch & drag to steer — auto-fire enabled', W / 2, H * 0.34 + 96);
    }
    ctx.restore();
  }

  function drawGameOver() {
    ctx.save();
    ctx.fillStyle = 'rgba(8,2,8,0.65)';
    ctx.fillRect(0, 0, W, H);
    ctx.textAlign = 'center';
    ctx.fillStyle = '#ff4f5e';
    ctx.shadowColor = '#ff4f5e';
    ctx.shadowBlur = 20;
    ctx.font = 'bold 40px system-ui, sans-serif';
    ctx.fillText('GAME OVER', W / 2, H * 0.09);
    ctx.shadowBlur = 0;
    const callout = 'BETTER LUCK, ' + playerName.toUpperCase() + '!';
    const fitSize = Math.min(26, Math.floor(500 / Math.max(1, callout.length * 0.62)));
    ctx.fillStyle = '#3ff2ff';
    ctx.font = 'bold ' + fitSize + 'px system-ui, sans-serif';
    ctx.fillText(callout, W / 2, H * 0.09 + 44);
    ctx.fillStyle = '#cfd9ff';
    ctx.font = 'bold 16px system-ui, sans-serif';
    ctx.fillText('Score ' + score.toLocaleString() + '  •  Level ' + level, W / 2, H * 0.09 + 76);
    ctx.restore();
  }

  // ---------- Main loop ----------
  let last = performance.now();
  let lastBtnVis = '';
  let lastPanelState = '';
  function loop(now) {
    let dt = (now - last) / 1000;
    last = now;
    if (dt > 0.05) dt = 0.05;
    const vis = state === 'playing' ? 'flex' : 'none';
    if (vis !== lastBtnVis) {
      lastBtnVis = vis;
      pauseBtn.style.display = vis;
    }
    if (state !== 'paused' && !pauseEl.classList.contains('hidden')) {
      pauseEl.classList.add('hidden');
    }
    if (state !== lastPanelState) {
      lastPanelState = state;
      const coarse = window.matchMedia && window.matchMedia('(pointer: coarse)').matches;
      if (state === 'title' || state === 'gameover') {
        boardPanel.classList.remove('hidden');
        boardPanel.style.top = state === 'title' ? '56%' : '28%';
        bpHint.textContent = state === 'title'
          ? (coarse ? 'TAP TO START' : 'PRESS ENTER / R TO START')
          : (coarse ? 'TAP TO RETRY' : 'PRESS ENTER / R TO RETRY');
      } else {
        boardPanel.classList.add('hidden');
      }
    }
    update(dt);
    render();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();