/* Browser shell: screens, save, input, the loop. */
(function () {
  const canvas = document.getElementById('game');
  const R = Render.createRenderer(canvas);
  const input = { x: 0, y: 0, fire: false };
  const keys = new Set();

  /* an enemy planet looks like its type, so the projectile it throws matches what you see */
  const ENEMY_LOOKS = {
    rocky: { seed: 'enemy-ash', c1: '#8a6a5a', c2: '#b8764a', det: 1.1 },
    gas: { seed: 'enemy-wind', c1: '#8f6fbf', c2: '#d09a54', det: 1.2 },
    ice: { seed: 'enemy-frost', c1: '#6d9dc0', c2: '#bfe6f2', det: 1.1 },
    lava: { seed: 'enemy-ember', c1: '#7a2a18', c2: '#ff9a3c', det: 1.1 },
    water: { seed: 'enemy-tide', c1: '#2e6fa8', c2: '#5f8f3f', det: 1.1 },
    bubbly: { seed: 'enemy-foam', c1: '#c45a9a', c2: '#78cfa0', det: 1.1 },
  };

  /* every run starts from zero, except one number: total victories, which unlock planets.
     file:// pages do get localStorage in Chrome; if it is blocked the game still runs, just forgets. */
  const BEST_KEY = 'planet-war.best';
  const readBest = () => {
    try { return Math.max(0, parseInt(localStorage.getItem(BEST_KEY), 10) || 0); } catch (e) { return 0; }
  };
  const writeBest = n => {
    try { localStorage.setItem(BEST_KEY, String(n)); } catch (e) { /* no storage, no unlocks */ }
  };
  const AUTO_KEY = 'planet-war.autofire';
  const isTouch = ('ontouchstart' in window) || (navigator.maxTouchPoints | 0) > 0;
  const readAuto = () => {
    try {
      const v = localStorage.getItem(AUTO_KEY);
      if (v === null) return isTouch;      /* on a phone the finger drives, so shoot by default */
      return v === '1';
    } catch (e) { return isTouch; }
  };
  const writeAuto = on => {
    try { localStorage.setItem(AUTO_KEY, on ? '1' : '0'); } catch (e) { /* a setting nobody keeps */ }
  };

  const state = { type: 'water', up: { atmos: 0, rings: 0, size: 0, moon: 0, caps: 0, clouds: 0 }, unlocked: 1, best: readBest(), records: {} };
  let debug = false;
  let autofire = readAuto();
  /* once the first fight starts, the planet is locked until the run ends */
  let runActive = false;
  let runDone = false;          // the fifteenth level is cleared: this run is over

  function freshRun() {
    state.up = { atmos: 0, rings: 0, size: 0, moon: 0, caps: 0, clouds: 0 };
    state.records = {};          /* best result per level, this run only */
    pendingUpgrade = false;
    state.unlocked = 1;
    runActive = false;
    runDone = false;
    world = null;
  }

  let world = null, levelIndex = 0, sprites = new Map(), lastT = 0, resultShown = false;
  let levelTime = 0;            /* seconds of actual play in this battle, pauses excluded */
  /* a victory the player has not spent on an upgrade yet: leaving to the menu must not skip it */
  let pendingUpgrade = false;
  let screen = 'menu';
  let resultAction = () => {};

  const $ = id => document.getElementById(id);
  const ui = $('ui');

  function show(name) {
    /* "Начать" means continue when a run is already going; a new planet only between runs */
    if (name === 'start') name = runActive ? 'levels' : 'setup';
    if (name === 'setup' && runActive) name = 'levels';
    screen = name;
    ui.style.display = name ? 'grid' : 'none';
    document.querySelectorAll('#ui .card').forEach(c => c.classList.toggle('on', c.dataset.s === name));
    document.body.classList.toggle('playing', !name);
    if (name === 'setup') renderTypes();
    if (name === 'levels') renderLevels();
    if (name === 'menu') renderMenu();
    if (name === 'settings') renderSettings();
    if (name === 'upgrade') renderUpgrades();
    if (name === 'help') renderHelp();
  }

  /* ---------- screens ---------- */
  function planetImage(key) {
    const look = { ...DEFAULTS, ...CFG.types[key].look, size: 200, scale: 1, rings: false, moon: false, caps: false, clouds: false };
    return renderPlanet({ ...look, seed: 'pick-' + key }, 0);
  }

  function renderTypes() {
    const box = $('typeCards');
    box.innerHTML = '';
    for (const [key, t] of Object.entries(CFG.types)) {
      const s = Sim.playerStats(CFG, key, {});
      const open = state.best >= t.unlockLevel;
      const el = document.createElement('div');
      el.className = 'pick' + (state.type === key && open ? ' sel' : '') + (open ? '' : ' locked');
      el.innerHTML = `<div class="prev${open ? '' : ' dim'}">${planetImage(key)}</div>
        <div class="t">${open ? t.label : '🔒 ' + t.label}</div>
        <div class="n">${open ? t.note : `откроется после ${t.unlockLevel} уровня`}</div>
        <div class="st">${open ? typeLines(s) : `пройдено уровней: ${state.best} из ${t.unlockLevel}`}</div>`;
      if (open) el.onclick = () => { state.type = key; renderTypes(); };
      box.appendChild(el);
    }
    const sub = document.querySelector('[data-s=setup] p.sub');
    if (sub) sub.textContent = `Тип задаёт базовые характеристики. Улучшения добавляются после побед. Пройдено уровней: ${state.best} из ${CFG.levels.length}.`;
  }

  /* which upgrades a level's enemies carry, e.g. "атмосфера 3 · кольца 2" */
  function enemyUpgradeNote(level) {
    const best = {};
    for (const e of level.enemies) {
      for (const [k, v] of Object.entries(e.up || {})) best[k] = Math.max(best[k] || 0, v);
    }
    const parts = Object.entries(best).map(([k, v]) => `${CFG.upgrades[k].label.toLowerCase()} ${v}`);
    return parts.length ? 'усилены: ' + parts.join(' · ') : '';
  }

  /* the planet you are flying right now, with everything you have bought for it.
     Baked to a canvas so the body keeps its size and the rings are not what defines it. */
  let levelThumbSeq = 0;
  async function drawLevelPlanet() {
    const slot = $('lvlPlanet');
    if (!slot) return;
    const mine = ++levelThumbSeq;
    const look = upgradeLook(state.up, CFG.types[state.type].look);
    const baked = await bakePlanet(look, 420);
    if (!baked || mine !== levelThumbSeq) return;
    const body = 26;                                  // body radius on screen, in CSS pixels
    const d = Math.round(body * 2 * (baked.size / baked.disc));
    const c = document.createElement('canvas');
    c.width = c.height = d;
    c.style.width = c.style.height = d + 'px';
    c.getContext('2d').drawImage(baked.canvas, 0, 0, d, d);
    slot.innerHTML = '';
    slot.appendChild(c);
  }

  function renderLevels() {
    const box = $('levelCards');
    box.innerHTML = '';
    drawLevelPlanet();
    const s = Sim.playerStats(CFG, state.type, state.up);
    $('levelSub').textContent = `${CFG.types[state.type].label.toLowerCase()} · здоровье ${s.hp} · защита ${s.armor} · урон ${s.shot.damage}`
      + ` · улучшения: ${Object.entries(state.up).map(([k, v]) => `${CFG.upgrades[k].label} ${v}`).join(', ')}`;
    CFG.levels.forEach((lv, i) => {
      const open = i + 1 <= state.unlocked;
      const el = document.createElement('div');
      const rec = state.records[i];
      const rank = rankOf(rec);
      el.className = 'pick' + (open ? '' : ' locked') + (rank ? ' frame-' + rank : '');
      el.innerHTML = `<div class="t">${lv.name}${open ? '' : ' 🔒'}</div>
        <div class="n">${open ? `${lv.enemies.length} ${lv.enemies.length === 1 ? 'враг' : lv.enemies.length < 5 ? 'врага' : 'врагов'}<br>${lv.asteroids} астероидов` : 'закрыт'}</div>
        ${open ? `<div class="st">${enemyUpgradeNote(lv)}</div>` : ''}
        ${rec ? `<div class="st rec">пройден · ${pct(rec.hp)} · ${clock(rec.time)}</div>` : ''}`;
      if (open) el.onclick = () => startLevel(i);
      box.appendChild(el);
    });
  }

  /* the preview is the player's own planet, just with this upgrade applied */
  function preview(key, next) {
    const look = { ...DEFAULTS, ...CFG.types[state.type].look, size: 180, scale: 1, rings: false, moon: false, caps: false, clouds: false };
    if (key === 'atmos') return renderPlanet({ ...look, glow: 0.3 + next * 0.24 }, 0);
    if (key === 'rings') return renderPlanet({ ...look, rings: true, ringColor: CFG.types[state.type].look.c2, ringTilt: 0.28 }, 0);
    if (key === 'size') return renderPlanet({ ...look, scale: 1 + next * 0.11 }, 0);
    if (key === 'moon') return renderPlanet({ ...look, moon: true, moonSize: 0.15 + next * 0.03, moonAngle: 210 }, 0);
    if (key === 'caps') return renderPlanet({ ...look, caps: 1 + 0.7 * next }, 0);
    if (key === 'clouds') return renderPlanet({ ...look, clouds: 1 + 1.2 * next }, 0);
    return renderPlanet(look, 0);
  }

  function renderUpgrades() {
    const box = $('upCards');
    box.innerHTML = '';
    let any = false;
    for (const [key, u] of Object.entries(CFG.upgrades)) {
      const lvl = state.up[key] | 0;
      if (lvl >= CFG.maxUpgrade) continue;
      any = true;
      const el = document.createElement('div');
      el.className = 'pick';
      el.innerHTML = `<div class="prev">${preview(key, lvl + 1)}</div>
        <div class="t">${u.label} <span class="up">→ ${lvl + 1}</span></div><div class="n">${u.note}</div>
        <div class="dots">${'●'.repeat(lvl)}${'○'.repeat(CFG.maxUpgrade - lvl)}</div>`;
      el.onclick = () => {
        state.up[key] = lvl + 1;
        pendingUpgrade = false;
        renderLevels();
        show('levels');
      };
      box.appendChild(el);
    }
    if (!any) {
      const el = document.createElement('div');
      el.className = 'pick';
      el.style.cursor = 'default';
      el.innerHTML = '<div class="t">Всё прокачано</div><div class="n">Дальше — только побеждать</div>';
      box.appendChild(el);
    }
    const skip = $('skipUp');
    if (skip) { skip.hidden = any; skip.textContent = 'К уровням'; }
  }

  /* words instead of numbers, so the help reads like a game and not a spreadsheet */
  const say = (v, buckets) => {
    for (const [max, word] of buckets) if (v < max) return word;
    return buckets[buckets.length - 1][1];
  };
  const WORDING = {
    hp: v => say(v, [[105, 'мало'], [130, 'среднее'], [165, 'высокое'], [1e9, 'очень высокое']]),
    armor: v => say(v, [[2, 'малая'], [4, 'средняя'], [1e9, 'высокая']]),
    damage: v => say(v, [[6, 'малый'], [10, 'средний'], [15, 'высокий'], [1e9, 'очень высокий']]),
    range: v => say(v, [[420, 'малая'], [560, 'средняя'], [700, 'большая'], [1e9, 'очень большая']]),
    speed: v => say(v, [[350, 'медленный'], [500, 'средний'], [650, 'быстрый'], [1e9, 'очень быстрый']]),
    reload: v => say(v, [[0.3, 'очень быстрая'], [0.5, 'быстрая'], [0.75, 'средняя'], [1.0, 'долгая'], [1e9, 'очень долгая']]),
    shotR: v => say(v, [[6, 'мелкий'], [9, 'средний'], [1e9, 'крупный']]),
  };

  /* the same words in the help and on the planet cards; DEBUG swaps them for numbers */
  const v = (word, num, unit = '') => debug ? `<b>${num}${unit}</b>` : word;
  function typeLines(s) {
    return `здоровье ${v(WORDING.hp(s.hp), s.hp)} · защита ${v(WORDING.armor(s.armor), s.armor)} · урон ${v(WORDING.damage(s.shot.damage), s.shot.damage)}` +
      `<br>дальность ${v(WORDING.range(s.range), s.range)} · перезарядка ${v(WORDING.reload(s.reload), s.reload, ' с')}`;
  }

  function renderHelp() {
    const box = $('helpBody');
    box.innerHTML = '';
    for (const [key, t] of Object.entries(CFG.types)) {
      const s = Sim.playerStats(CFG, key, {});
      const open = state.best >= t.unlockLevel;
      const el = document.createElement('div');
      el.className = 'row-p';
      el.innerHTML = `<div class="ph${open ? '' : ' dim'}">${planetImage(key)}</div>
        <div class="info">
          <div class="nm">${t.label} <i>— ${t.shotLabel}</i></div>
          <div class="ln">${typeLines(s)}</div>
          <div class="ln"><span class="proj"></span>снаряд: ${v(WORDING.speed(s.shot.speed), s.shot.speed)} · ${v(WORDING.shotR(s.shot.shotR), s.shot.shotR)}</div>
          ${open ? '' : `<div class="lock">🔒 откроется после ${t.unlockLevel} уровня (пройдено ${state.best})</div>`}
        </div>`;
      /* the thumb scales with the real projectile, so a gas cloud looks bigger than a droplet */
      /* scaled by the real size, but capped so the big gas cloud still fits its box */
      const pr = Math.min(s.shot.shotR * 1.4, 9.5);
      el.querySelector('.proj').appendChild(Render.shotThumb(s.shot.kind, 40, pr));
      box.appendChild(el);
    }
  }

  /* ---------- level flow ---------- */
  /* rasterise one SVG into a canvas: the generator needs a size, a scale and its defaults */
  function raster(look, px) {
    return new Promise(resolve => {
      const svg = renderPlanet({ ...DEFAULTS, ...look, size: px, scale: 1 }, 0);
      const img = new Image();
      img.onload = () => {
        const c = document.createElement('canvas');
        c.width = c.height = px;
        const g = c.getContext('2d', { willReadFrequently: true });
        g.drawImage(img, 0, 0, px, px);
        resolve({ canvas: c, ctx: g });
      };
      img.onerror = () => resolve(null);
      img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
    });
  }

  /* upgrades must be visible on the planet itself, not only in numbers */
  function upgradeLook(up, base) {
    const u = up || {};
    const L = { ...base };
    if (u.atmos) L.glow = 0.3 + 0.24 * u.atmos;
    if (u.rings) { L.rings = true; L.ringTilt = 0.26; L.ringColor = base.c2 || '#cfc3a8'; }
    if (u.moon) { L.moon = true; L.moonSize = 0.15 + 0.035 * u.moon; L.moonAngle = 205; }
    if (u.caps) L.caps = 1 + 0.7 * u.caps;
    if (u.clouds) L.clouds = 1 + 1.2 * u.clouds;
    return L;
  }

  async function bakePlanet(look, px) {
    /* One bake, body measurement from the centre row: the planet body is one contiguous opaque
       run through the middle. Rings and the moon sit apart from it, and the composition is scaled
       around the body instead of the body being shrunk to fit the rings. */
    /* keep whatever the upgrades made of caps and clouds: forcing true here flattened them */
    const shot = await raster({ ...look, caps: look.caps || false, clouds: look.clouds || false }, px);
    if (!shot) return null;
    const row = shot.ctx.getImageData(0, Math.floor(px / 2), px, 1).data;
    const mid = Math.floor(px / 2);
    let a = mid, b = mid;
    while (a > 0 && row[(a - 1) * 4 + 3] > 235) a--;
    while (b < px - 1 && row[(b + 1) * 4 + 3] > 235) b++;
    const disc = Math.max(2, b - a + 1);
    return { canvas: shot.canvas, size: px, disc };
  }

  async function startLevel(i) {
    runActive = true;
    levelIndex = Math.max(0, Math.min(i, CFG.levels.length - 1));
    const level = CFG.levels[levelIndex];
    const stats = Sim.playerStats(CFG, state.type, state.up);
    /* a fresh draw every time the level is entered: the enemy lineup is never known in advance */
    world = Sim.createWorld(level, CFG, (Math.random() * 2 ** 31) | 0, stats);
    sprites = new Map();
    const playerLook = upgradeLook(state.up, { ...CFG.types[state.type].look, seed: 'player-' + state.type });
    const jobs = [[world.player, playerLook],
      ...world.enemies.map(e => [e, upgradeLook(e.cfg.up, {
        ...ENEMY_LOOKS[e.cfg.type], seed: 'enemy-' + e.cfg.type + '-' + e.cfg.hp,
      })])];
    for (const [planet, look] of jobs) {
      const sprite = await bakePlanet(look, Math.round(planet.cfg.radius * 7.5));
      if (sprite) sprites.set(planet, sprite);
    }
    resultShown = false;
    deathT = 0;
    levelTime = 0;
    fx.length = 0;
    $('levelName').textContent = level.name;
    R.resize();
    R.snap(world.player);
    show(null);
    lastT = performance.now();
  }

  /* a clearer level is marked by how much health was left: gold = untouched, silver = half, bronze = barely made it */
  function rankOf(rec) {
    if (!rec) return '';
    if (rec.hp >= 0.999) return 'gold';
    return rec.hp >= 0.5 ? 'silver' : 'bronze';
  }
  const clock = sec => `${Math.floor(sec / 60)}:${String(Math.floor(sec % 60)).padStart(2, '0')}`;
  const pct = frac => `${Math.round(frac * 100)}%`;

  function endLevel(win) {
    resultShown = true;
    /* a replay of a cleared level gives no upgrade, only a chance at a better frame */
    let firstClear = false, better = false, run = null;
    if (win) {
      state.unlocked = Math.max(state.unlocked, Math.min(levelIndex + 2, CFG.levels.length));
      state.best = Math.max(state.best, levelIndex + 1);
      writeBest(state.best);
      const hp = world.player.hp / Math.max(1, world.player.cfg.hp);
      run = { hp, time: levelTime };
      const prev = state.records[levelIndex];
      firstClear = !prev;
      better = !prev || hp > prev.hp + 1e-9 || (Math.abs(hp - prev.hp) < 1e-9 && levelTime < prev.time);
      if (better) state.records[levelIndex] = { hp, time: levelTime };
    }
    const last = levelIndex === CFG.levels.length - 1;
    const btn = $('resBtn');
    const btn2 = $('resBtn2');
    btn2.hidden = win;
    $('resMenu').hidden = !win;
    if (win && last) {
      /* the campaign is over: the run cannot be continued, only a new one started */
      runDone = true;
      runActive = false;
      $('resTitle').textContent = 'Кампания пройдена';
      $('resText').textContent = `Все ${CFG.levels.length} уровней пройдены. Дальше — только новая игра с другой планетой.`;
      btn.textContent = 'В меню';
      resultAction = () => show('menu');
      $('resMenu').hidden = true;
    } else if (win) {
      const rec = state.records[levelIndex];
      const line = `${pct(rec.hp)} здоровья · ${clock(rec.time)}`;
      if (!firstClear) {
        const mine = `${pct(run.hp)} здоровья · ${clock(run.time)}`;
        $('resTitle').textContent = 'Уровень пройден заново';
        $('resText').textContent = (better ? `Новая лучшая рамка: ${line}. ` : `Сейчас: ${mine}. Лучшее: ${pct(rec.hp)} · ${clock(rec.time)}. `)
          + 'За повторное прохождение улучшение не даётся.';
        btn.textContent = 'К уровням';
        resultAction = () => show('levels');
      } else {
        $('resTitle').textContent = 'Планета врага уничтожена';
        $('resText').textContent = `${line} · рамка ${rankOf(rec) === 'gold' ? 'золотая' : rankOf(rec) === 'silver' ? 'серебряная' : 'бронзовая'}`;
        btn.textContent = 'Улучшение';
        pendingUpgrade = true;
        resultAction = () => show('upgrade');   /* the flag clears only when an upgrade is picked */
      }
    } else {
      /* defeat ends the run: a new planet, from the first level */
      $('resTitle').textContent = 'Игра окончена';
      $('resText').textContent = `Твоя планета уничтожена на ${levelIndex + 1}-м уровне. Забег начинается заново.`;
      btn.textContent = 'Начать заново';
      resultAction = () => { freshRun(); show('setup'); };
      btn2.textContent = 'Выйти';
      btn2.hidden = false;
      btn2.onclick = () => { freshRun(); show('menu'); };
    }
    const canUpgrade = Object.entries(state.up).some(([k, v]) => (v | 0) < CFG.maxUpgrade);
    if (win && !last && firstClear && !canUpgrade) {
      btn.textContent = 'К уровням';
      pendingUpgrade = false;
      resultAction = () => show('levels');
    }
    show('result');
  }

  $('resBtn').addEventListener('click', () => resultAction());
  /* Начать: mid-run it continues (the planet is locked), otherwise it asks for a planet */
  function renderSettings() {
    const b = $('debugBtn');
    b.textContent = debug ? 'вкл' : 'выкл';
    b.classList.toggle('on', debug);
    const a = $('autoBtn');
    a.textContent = autofire ? 'вкл' : 'выкл';
    a.classList.toggle('on', autofire);
  }
  $('autoBtn').addEventListener('click', () => {
    autofire = !autofire;
    writeAuto(autofire);
    renderSettings();
  });
  $('debugBtn').addEventListener('click', () => { debug = !debug; renderSettings(); renderHelp(); renderTypes(); });
  $('resetBtn').addEventListener('click', () => {
    try { localStorage.removeItem(BEST_KEY); } catch (e) { /* nothing to clear */ }
    state.best = 0;
    freshRun();
    renderSettings();
    $('resetBtn').textContent = 'Сброшено';
    setTimeout(() => { $('resetBtn').textContent = 'Сбросить'; }, 1400);
  });
  document.querySelectorAll('#ui [data-go]').forEach(el => {
    el.addEventListener('click', () => show(el.dataset.go));
  });
  /* Выход is a stub for now: nothing to close until the game is launched from a shell */

  /* Меню: continue the run in progress, or start a fresh one with a new planet */
  function renderMenu() {
    const start = $('menuStart');
    const fresh = $('menuNew');
    if (runActive && !runDone) {
      start.textContent = 'Продолжить';
      start.dataset.go = '';
      fresh.hidden = false;
    } else {
      start.textContent = runDone ? 'Новая игра' : 'Начать';
      start.dataset.go = '';
      fresh.hidden = true;
    }
  }

  $('menuStart').addEventListener('click', () => {
    if (runActive && !runDone) show(pendingUpgrade ? 'upgrade' : 'levels');
    else { freshRun(); show('setup'); }
  });
  $('menuNew').addEventListener('click', () => { freshRun(); show('setup'); });

  /* ---------- input ---------- */
  /* a floating stick: the ring appears where the finger lands, the knob follows it */
  const stickEl = $('stick');
  const knobEl = stickEl.firstElementChild;
  const stick = { id: null, ox: 0, oy: 0, x: 0, y: 0 };   /* x/y are already normalised to -1..1 */
  const STICK_R = 52;
  const clamp1 = v => Math.max(-1, Math.min(1, v));

  function stickMove(cx, cy) {
    let dx = (cx - stick.ox) * 1.0, dy = (cy - stick.oy);
    const len = Math.hypot(dx, dy);
    if (len > STICK_R) { dx = dx / len * STICK_R; dy = dy / len * STICK_R; }
    stick.x = clamp1(dx / STICK_R); stick.y = clamp1(dy / STICK_R);
    knobEl.style.transform = `translate(${dx}px,${dy}px)`;
  }
  function stickEnd() {
    stick.id = null; stick.x = stick.y = 0;
    stickEl.classList.remove('on');
    knobEl.style.transform = '';
  }

  const canvasEl = $('game');
  canvasEl.addEventListener('pointerdown', e => {
    if (screen !== null || stick.id !== null) return;
    stick.id = e.pointerId;
    stick.ox = e.clientX; stick.oy = e.clientY;
    stickEl.style.left = e.clientX + 'px';
    stickEl.style.top = e.clientY + 'px';
    stickEl.classList.add('on');
    knobEl.style.transform = '';
    stick.x = stick.y = 0;
    try { canvasEl.setPointerCapture?.(e.pointerId); } catch (_) { /* a synthetic pointer cannot be captured */ }
    e.preventDefault();
  });
  canvasEl.addEventListener('pointermove', e => {
    if (e.pointerId !== stick.id) return;
    stickMove(e.clientX, e.clientY);
    e.preventDefault();
  });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
    canvasEl.addEventListener(ev, e => { if (e.pointerId === stick.id) stickEnd(); });
  }
  addEventListener('blur', stickEnd);

  /* the fire button lives on the phone only; holding it is the same as holding space */
  const fireEl = $('fire');
  for (const ev of ['pointerdown']) fireEl.addEventListener(ev, e => { keys.add('fire'); e.preventDefault(); });
  for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) fireEl.addEventListener(ev, () => keys.delete('fire'));

  function readInput() {
    const pad = stick.id !== null;
    input.x = pad ? stick.x : (keys.has('right') ? 1 : 0) - (keys.has('left') ? 1 : 0);
    input.y = pad ? stick.y : (keys.has('down') ? 1 : 0) - (keys.has('up') ? 1 : 0);
    input.fire = keys.has('fire') || autofire;   /* autofire never overrides the manual button */
  }

  const MAP = {
    KeyW: 'up', ArrowUp: 'up', KeyS: 'down', ArrowDown: 'down',
    KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right',
    Space: 'fire',
  };

  addEventListener('keydown', e => {
    if (e.code === 'Escape' && screen === null) { keys.clear(); show('menu'); return; }
    const k = MAP[e.code];
    if (!k) return;
    if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
    keys.add(k);
  });
  addEventListener('keyup', e => {
    const k = MAP[e.code];
    if (k) keys.delete(k);
  });
  addEventListener('blur', () => keys.clear());
  addEventListener('resize', () => R.resize());

  /* effects and the short pause before the result card, so the explosion is actually seen */
  const fx = [];
  let deathT = 0;

  function watchDeaths() {
    const all = [world.player, ...world.enemies];
    for (const p of all) {
      if (p.alive || p.seenDead) continue;
      p.seenDead = true;
      fx.push({ x: p.x, y: p.y, r: p.cfg.radius, t: 0, dur: 1.15 });
    }
  }

  /* one step of everything. Both the browser loop and the headless `advance` go through
     it, so what a test sees is what a player sees. */
  function tick(dt) {
    if (!world) return;
    const playing = screen === null && world.status === 'play';
    if (playing) { readInput(); Sim.step(world, dt, input); levelTime += dt; }
    watchDeaths();
    /* micro explosions from shots live in the simulation, the renderer just draws them */
    if (world.bursts.length) {
      for (const b of world.bursts) fx.push({ x: b.x, y: b.y, r: b.r, t: 0, dur: b.dur || (b.hit ? 0.26 : 0.18), kind: b.kind });
      world.bursts.length = 0;
    }
    for (let i = fx.length - 1; i >= 0; i--) {
      fx[i].t += dt;
      if (fx[i].t > fx[i].dur) fx.splice(i, 1);
    }
    R.follow(world.player, dt);
    R.draw(world, sprites, fx);
    /* the explosion gets a moment on screen before the card covers it */
    if (screen === null && world.status !== 'play' && !resultShown) {
      deathT += dt;
      if (deathT > 1.25) endLevel(world.status === 'win');
    }
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - lastT) / 1000 || 0);
    lastT = now;
    tick(dt);
    requestAnimationFrame(frame);
  }

  /* tiny debug hook: lets a headless probe read state and fast-forward without a build step */
  window.PlanetWar = {
    get world() { return world; }, get sprites() { return sprites; }, get state() { return state; },
    get renderer() { return R; },
    startLevel, show, keys, get autofire() { return autofire; },
    advance(sec, dt = 1 / 60) {
      for (let i = 0; i < Math.round(sec / dt); i++) tick(dt);
      return world ? world.status : 'none';
    },
  };

  if (isTouch) {
    document.body.classList.add('touch');
    $('fire').classList.add('on');
  }
  R.resize();
  show('menu');
  requestAnimationFrame(frame);
})();
