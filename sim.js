/* Pure simulation: no DOM, no canvas. Runs in the browser and in Node tests. */
(function (root) {
  const TAU = Math.PI * 2;
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);

  function mulberry32(a) {
    return function () {
      a |= 0; a = (a + 0x6D2B79F5) | 0;
      let t = Math.imul(a ^ (a >>> 15), 1 | a);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }

  function applyUpgrades(cfg, s, up) {
    for (const k in (up || {})) {
      const lvl = Math.min(up[k] | 0, cfg.maxUpgrade);
      const u = cfg.upgrades[k];
      if (!u || lvl <= 0) continue;
      if (u.armor) s.armor += u.armor[lvl];
      if (u.damage) s.shot.damage += u.damage[lvl];
      if (u.hp) s.hp += u.hp[lvl];
      if (u.spread) s.shot.spread += u.spread[lvl];
      if (u.accelMul) s.accel *= u.accelMul[lvl];
      if (u.radius) s.radius += u.radius[lvl];
      if (u.reloadMul) s.reload *= u.reloadMul[lvl];
      if (u.shotR) s.shot.shotR += u.shotR[lvl];
    }
    return s;
  }

  /* an enemy planet is a normal planet of its type: same projectile, same range, same armour.
     Only movement stays AI-simple. Level overrides and upgrades come after. */
  function enemyStats(cfg, o = {}) {
    const b = cfg.enemy;
    const t = cfg.types[o.type] || cfg.types[b.types[0]];
    const st = t.stats;
    const s = {
      type: o.type, up: o.up || {},
      radius: b.radius, hp: b.hp, armor: st.armor,
      accel: st.accel, maxSpeed: st.maxSpeed, drag: st.drag, hold: b.hold,
      range: st.range, reload: st.reload,
      shot: {
        speed: st.speed || cfg.shot.speed, damage: st.damage, spread: st.spread,
        shotR: st.shotR, kind: t.shotKind || o.type, life: st.life || cfg.shot.life,
      },
    };
    applyUpgrades(cfg, s, o.up);
    if (o.hp != null) s.hp = o.hp;
    if (o.armor != null) s.armor = o.armor;
    if (o.range != null) s.range = o.range;
    if (o.reload != null) s.reload = o.reload;
    if (o.shot) s.shot = { ...s.shot, ...o.shot };
    if (b.armorCap) s.armor = Math.min(s.armor, b.armorCap);
    return s;
  }

  /* the player's planet: its type, plus the upgrades picked between levels */
  function playerStats(cfg, type, up) {
    const t = cfg.types[type] || cfg.types[Object.keys(cfg.types)[0]];
    const st = t.stats;
    const s = {
      radius: st.radius, hp: st.hp, armor: st.armor, accel: st.accel,
      maxSpeed: st.maxSpeed, drag: st.drag, range: st.range, reload: st.reload,
      shot: { speed: st.speed || cfg.shot.speed, damage: st.damage, spread: st.spread, shotR: st.shotR, kind: t.shotKind || type, life: st.life || cfg.shot.life },
    };
    applyUpgrades(cfg, s, up);
    return s;
  }

  /* the size of a rock decides how tough it is: one table, used at spawn and on impact */
  function asteroidTier(cfg, r) {
    const tiers = cfg.asteroid.tiers;
    return tiers.find(t => r <= t.upTo) || tiers[tiers.length - 1];
  }

  /* an enemy lineup is drawn at random from the kinds this level allows, then the promised ones
     are forced in: ice from level 5, lava from 10, two bubbly on the last level */
  function enemyLineup(cfg, level, rng) {
    const n = cfg.levels.indexOf(level) + 1;
    const pool = Object.entries(cfg.types)
      .filter(([, t]) => (t.enemyFrom || 99) <= n)
      .map(([k]) => k);
    const pick = pool.length ? pool : ['rocky'];
    const types = level.enemies.map(e => e.type || pick[Math.floor(rng() * pick.length)]);
    /* force the promised kinds without overwriting one promise with another */
    const need = {};
    for (const rule of cfg.enemy.ensure || []) {
      if (n >= rule.from) need[rule.type] = Math.max(need[rule.type] || 0, rule.count);
    }
    const have = {};
    for (const t of types) have[t] = (have[t] || 0) + 1;
    for (const [type, count] of Object.entries(need)) {
      let deficit = count - (have[type] || 0);
      for (let k = 0; deficit > 0 && k < types.length; k++) {
        const t = types[k];
        const spare = (have[t] || 0) - (need[t] || 0);
        if (t !== type && spare > 0) { have[t]--; have[type] = (have[type] || 0) + 1; types[k] = type; deficit--; }
      }
    }
    /* the promised planets must not always sit in the same slot: shuffle the lineup */
    for (let i = types.length - 1; i > 0; i--) {
      const j = Math.floor(rng() * (i + 1));
      [types[i], types[j]] = [types[j], types[i]];
    }
    return types;
  }

  function makePlanet(cfg, x, y) {
    return { cfg, x, y, vx: 0, vy: 0, hp: cfg.hp, cool: 0, alive: true };
  }

  function createWorld(level, cfg, seed = 1, stats) {
    const rng = mulberry32(seed);
    const w = { cfg, level, t: 0, status: 'play', rng, shots: [], asteroids: [], bursts: [] };
    w.player = makePlanet(stats || cfg.player, cfg.world.w * 0.2, cfg.world.h * 0.5);
    const types = enemyLineup(cfg, level, rng);
    w.enemies = level.enemies.map((e, i) => {
      const stats = enemyStats(cfg, { ...e, type: types[i] });
      const y = cfg.world.h * (0.25 + 0.5 * (level.enemies.length === 1 ? 0.5 : i / (level.enemies.length - 1)));
      return makePlanet(stats, cfg.world.w * 0.8, y);
    });
    const bodies = [w.player, ...w.enemies];
    for (let i = 0; i < level.asteroids; i++) {
      let x, y, tries = 0;
      do {
        x = 40 + rng() * (cfg.world.w - 80);
        y = 40 + rng() * (cfg.world.h - 80);
      } while (tries++ < 40 && bodies.some(p => Math.hypot(p.x - x, p.y - y) < p.cfg.radius + 160));
      const r = cfg.asteroid.radius[0] + rng() * (cfg.asteroid.radius[1] - cfg.asteroid.radius[0]);
      const a = rng() * TAU, v = cfg.asteroid.drift * (0.4 + rng() * 0.8);
      const tier = asteroidTier(cfg, r);
      w.asteroids.push({ x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, r, hp: tier.hp, dmg: tier.damage });
    }
    return w;
  }

  function damageTo(shot, target) {
    return Math.max(1, shot.damage - target.cfg.armor);
  }

  function thrust(body, ax, ay, dt, limit) {
    const c = body.cfg;
    const top = limit || c.maxSpeed;
    body.vx += ax * c.accel * dt;
    body.vy += ay * c.accel * dt;
    const k = Math.exp(-c.drag * dt);
    body.vx *= k; body.vy *= k;
    const sp = Math.hypot(body.vx, body.vy);
    if (sp > top) { body.vx *= top / sp; body.vy *= top / sp; }
    body.x += body.vx * dt;
    body.y += body.vy * dt;
    const r = c.radius;
    if (body.x < r) { body.x = r; body.vx = Math.abs(body.vx) * 0.3; }
    if (body.x > c.worldW - r) { body.x = c.worldW - r; body.vx = -Math.abs(body.vx) * 0.3; }
    if (body.y < r) { body.y = r; body.vy = Math.abs(body.vy) * 0.3; }
    if (body.y > c.worldH - r) { body.y = c.worldH - r; body.vy = -Math.abs(body.vy) * 0.3; }
  }

  function nearestTarget(w, from) {
    let best = null, bd = Infinity;
    for (const e of w.enemies) {
      if (!e.alive) continue;
      const d = dist(from, e);
      if (d < bd) { bd = d; best = e; }
    }
    return { target: best, d: bd };
  }

  function shoot(w, shooter, target) {
    const c = shooter.cfg;
    if (shooter.cool > 0 || !target) return false;
    if (dist(shooter, target) > c.range) return false;
    const a = Math.atan2(target.y - shooter.y, target.x - shooter.x);
    /* spawn outside the hull *and* outside the projectile, or a big gas cloud covers its own planet */
    const out = c.radius + (c.shot.shotR || 0) * 0.6;
    w.shots.push({
      x: shooter.x + Math.cos(a) * out,
      y: shooter.y + Math.sin(a) * out,
      vx: Math.cos(a) * c.shot.speed,
      vy: Math.sin(a) * c.shot.speed,
      damage: c.shot.damage,
      kind: c.shot.kind,
      r: c.shot.shotR || w.cfg.shot.radius,
      turn: c.shot.spread * w.cfg.shot.turnGain, // rad/s: bigger spread = tighter chase
      owner: shooter,
      life: c.shot.life || w.cfg.shot.life,
    });
    shooter.cool = c.reload;
    return true;
  }

  function hurt(planet, amount) {
    planet.hp = Math.max(0, planet.hp - amount);
    if (planet.hp === 0) planet.alive = false;
  }

  function step(w, dt, input) {
    if (w.status !== 'play') return w;
    dt = Math.min(dt, 0.05);
    w.t += dt;
    const { player, enemies, asteroids, shots, cfg } = w;
    const P = player.cfg;
    P.worldW = cfg.world.w; P.worldH = cfg.world.h;
    for (const e of enemies) { e.cfg.worldW = cfg.world.w; e.cfg.worldH = cfg.world.h; }

    /* player */
    let ix = input.x || 0, iy = input.y || 0;
    const il = Math.hypot(ix, iy);
    if (il > 0) { ix /= il; iy /= il; }
    thrust(player, ix, iy, dt);
    player.cool = Math.max(0, player.cool - dt);
    player.ramCool = Math.max(0, (player.ramCool || 0) - dt);
    if (input.fire) {
      const { target } = nearestTarget(w, player);
      shoot(w, player, target);
    }

    /* enemies: crawl in, hold at range, shoot */
    for (const e of enemies) {
      if (!e.alive) continue;
      e.cool = Math.max(0, e.cool - dt);
      e.ramCool = Math.max(0, (e.ramCool || 0) - dt);
      const d = dist(e, player);
      const want = e.cfg.range * e.cfg.hold;
      let ax = d > want ? (player.x - e.x) / d : 0;
      let ay = d > want ? (player.y - e.y) / d : 0;
      if (d <= want) {
        /* in combat it jinks: a new random acceleration now and then, biased sideways
           against whatever shot is closest, so it is not a sitting target */
        e.jinkT = (e.jinkT || 0) - dt;
        if (e.jinkT <= 0) {
          e.jinkT = w.cfg.enemy.jinkEvery * (0.6 + w.rng() * 0.9);
          let near = null, nd = Infinity;
          for (const s of shots) {
            if (s.owner === e) continue;
            const dd = dist(s, e);
            if (dd < nd && dd < e.cfg.range) { nd = dd; near = s; }
          }
          if (near) {
            const away = Math.atan2(e.y - near.y, e.x - near.x);
            e.jink = away + (w.rng() < 0.5 ? 1 : -1) * (Math.PI / 2) * (0.75 + w.rng() * 0.5);
          } else {
            e.jink = w.rng() * TAU;
          }
          e.jinkSide = w.rng() < 0.5 ? 1 : -1;
        }
        /* dodge, but keep the fighting distance: too close and it backs off a little */
        /* d can be 0 if the bodies ever sit exactly on top of each other: never divide by it */
        const inv = d > 0 ? 1 / d : 0;
        const nx = (player.x - e.x) * inv, ny = (player.y - e.y) * inv;
        const back = d < want * 0.8 ? -0.9 : 0;
        ax = Math.cos(e.jink) * e.jinkSide + nx * back;
        ay = Math.sin(e.jink) * e.jinkSide + ny * back;
      }
      /* flow around allies: a gentle sideways push instead of ramming them */
      for (const o of enemies) {
        if (o === e || !o.alive) continue;
        const dd = dist(e, o);
        const keep = (e.cfg.radius + o.cfg.radius) * 2.2;
        if (dd > 0 && dd < keep) {
          const k = (keep - dd) / keep;
          ax += ((e.x - o.x) / dd) * k * 2.2;
          ay += ((e.y - o.y) / dd) * k * 2.2;
        }
      }
      const mag = Math.hypot(ax, ay);
      if (mag > 1) { ax /= mag; ay /= mag; }
      /* outside its firing range it has not "seen" the player yet and crawls at half speed */
      const seen = d <= e.cfg.range;
      thrust(e, ax, ay, dt, seen ? e.cfg.maxSpeed : e.cfg.maxSpeed * 0.5);
      shoot(w, e, player);
    }

    /* planets must not overlap */
    for (let i = 0; i < enemies.length; i++) {
      /* allies never hurt each other, they only refuse to overlap */
      for (let j = i + 1; j < enemies.length; j++) separate(w, enemies[i], enemies[j], false);
      separate(w, player, enemies[i]);
    }

    /* shots */
    for (let i = shots.length - 1; i >= 0; i--) {
      const s = shots[i];
      steer(w, s, dt);
      s.x += s.vx * dt; s.y += s.vy * dt;
      s.life -= dt;
      /* an invisible projectile is not worth simulating: it dies exactly at the arena border */
      if (s.x < 0 || s.y < 0 || s.x > cfg.world.w || s.y > cfg.world.h) {
        shots.splice(i, 1);
        continue;
      }
      let dead = s.life <= 0, hit = false;
      for (const p of [player, ...enemies]) {
        if (dead) break;
        if (p === s.owner || !p.alive) continue;
        if (dist(s, p) < p.cfg.radius) {
          hurt(p, damageTo(s, p));
          dead = hit = true;
        }
      }
      for (const a of asteroids) {
        if (dead) break;
        if (dist(s, a) < a.r) {
          a.hp--;
          dead = hit = true;
          if (a.hp <= 0) asteroids.splice(asteroids.indexOf(a), 1);
        }
      }
      if (dead) {
        /* a tiny pop on impact, a fainter one when the shot simply burns out */
        /* a huge gas cloud still pops small: the puff is about the hit, not the picture */
        w.bursts.push({ x: s.x, y: s.y, r: Math.min(16, Math.max(4, (s.r || 6) * (hit ? 1.2 : 0.8))), kind: s.kind, hit });
        shots.splice(i, 1);
      }
    }

    /* asteroids drift, bounce, and smash into planets */
    for (let i = asteroids.length - 1; i >= 0; i--) {
      const a = asteroids[i];
      a.x += a.vx * dt; a.y += a.vy * dt;
      if (a.x < a.r || a.x > cfg.world.w - a.r) { a.vx *= -1; a.x = clamp(a.x, a.r, cfg.world.w - a.r); }
      if (a.y < a.r || a.y > cfg.world.h - a.r) { a.vy *= -1; a.y = clamp(a.y, a.r, cfg.world.h - a.r); }
      for (const p of [player, ...enemies]) {
        if (!p.alive) continue;
        if (dist(a, p) < a.r + p.cfg.radius * 0.9) {
          hurt(p, Math.max(1, (a.dmg || asteroidTier(cfg, a.r).damage) - p.cfg.armor));
          const ang = Math.atan2(a.y - p.y, a.x - p.x);
          w.bursts.push({
            x: p.x + Math.cos(ang) * p.cfg.radius * 0.92,
            y: p.y + Math.sin(ang) * p.cfg.radius * 0.92,
            r: Math.min(30, 10 + a.r * 0.6), kind: 'asteroid', hit: true, dur: 0.38,
          });
          asteroids.splice(i, 1);
          break;
        }
      }
    }

    if (!player.alive) w.status = 'lose';
    else if (enemies.every(e => !e.alive)) w.status = 'win';
    return w;
  }

  /* a shot turns toward its nearest target, but no faster than its turn rate allows */
  function steer(w, s, dt) {
    if (!s.turn) return;
    const foes = s.owner === w.player ? w.enemies : [w.player];
    let best = null, bd = Infinity;
    for (const f of foes) {
      if (!f.alive) continue;
      const d = dist(s, f);
      if (d < bd) { bd = d; best = f; }
    }
    if (!best) return;
    const want = Math.atan2(best.y - s.y, best.x - s.x);
    const a = Math.atan2(s.vy, s.vx);
    const diff = ((want - a + Math.PI * 3) % TAU) - Math.PI;
    const na = a + clamp(diff, -s.turn * dt, s.turn * dt);
    const sp = Math.hypot(s.vx, s.vy);
    s.vx = Math.cos(na) * sp;
    s.vy = Math.sin(na) * sp;
  }

  function separate(w, a, b, hurt = true) {
    if (!a.alive || !b.alive) return;
    const d = dist(a, b);
    const min = a.cfg.radius + b.cfg.radius;
    if (d >= min || d === 0) return;
    /* a collision hurts both sides: 25% of their own maximum health, then a cooldown
       so grinding against each other does not delete a planet in a second */
    if (hurt) {
      const ram = w.cfg.ram;
      const bump = !(a.ramCool > 0) || !(b.ramCool > 0);
      if (!(a.ramCool > 0)) { a.hp = Math.max(0, a.hp - Math.max(a.cfg.hp, 1) * ram.share); a.ramCool = ram.cooldown; if (a.hp === 0) a.alive = false; }
      if (!(b.ramCool > 0)) { b.hp = Math.max(0, b.hp - Math.max(b.cfg.hp, 1) * ram.share); b.ramCool = ram.cooldown; if (b.hp === 0) b.alive = false; }
      /* a ram is a real hit: show it where the hulls touch */
      if (bump) w.bursts.push({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, r: 26, kind: 'ram', hit: true, dur: 0.42 });
      if (!a.alive || !b.alive) return;
    }
    const nx = (b.x - a.x) / d, ny = (b.y - a.y) / d;
    const push = (min - d) / 2;
    a.x -= nx * push; a.y -= ny * push;
    b.x += nx * push; b.y += ny * push;
    const rel = (b.vx - a.vx) * nx + (b.vy - a.vy) * ny;
    if (rel < 0) {
      a.vx += nx * rel * 0.5; a.vy += ny * rel * 0.5;
      b.vx -= nx * rel * 0.5; b.vy -= ny * rel * 0.5;
    }
  }

  const api = { createWorld, step, shoot, steer, damageTo, makePlanet, playerStats, enemyStats, applyUpgrades, asteroidTier, enemyLineup, mulberry32 };
  root.Sim = api;
  if (typeof module !== 'undefined') module.exports = api;
})(typeof self !== 'undefined' ? self : globalThis);
