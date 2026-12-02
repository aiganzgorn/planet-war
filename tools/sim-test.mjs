/* Headless checks for the pure simulation. Run: node tools/sim-test.mjs */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const CFG = require('../config.js');
const Sim = require('../sim.js');

let fails = 0;
const ok = (cond, name, extra = '') => {
  if (!cond) { fails++; console.log('FAIL', name, extra); }
  else console.log('ok  ', name);
};

const level = { name: 'test', asteroids: 0, enemies: [{ hp: 100, armor: 2 }] };

/* deterministic world, no spread unless a test wants it */
function stats(patch = {}) {
  const s = Sim.playerStats(CFG, 'water', {});
  s.shot.spread = 0;               // no steering unless a test asks for it
  Object.assign(s, patch);
  if (patch.damage) s.shot.damage = patch.damage;
  return s;
}

function world(patch = {}) {
  const cfg = JSON.parse(JSON.stringify(CFG));
  /* enemies shoot the type's own spread; tests want straight lines */
  for (const t of Object.values(cfg.types)) t.stats.spread = 0;
  Object.assign(cfg, patch);
  return Sim.createWorld(level, cfg, 42, stats());
}

/* 1. a hit takes damage minus armour, never less than one */
{
  const w = world();
  const e = w.enemies[0];
  e.x = w.player.x + 200; e.y = w.player.y;
  Sim.step(w, 1 / 60, { x: 0, y: 0, fire: true });
  /* the enemy fires back in the same step, so count only the player's shot */
  const mine = w.shots.filter(s => s.owner === w.player).length;
  ok(mine === 1, 'fire spawns one shot', `player shots=${mine}`);
  const before = e.hp;
  const keep = w.shots.filter(s => s.owner === w.player);
  w.shots.length = 0; w.shots.push(...keep);
  for (let i = 0; i < 120 && w.shots.length; i++) Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
  ok(e.hp === before - (stats().shot.damage - 2), 'damage = shot - armour', `hp ${before} -> ${e.hp}`);
}

/* 2. armour never eats a whole shot */
{
  const w = world();
  const e = w.enemies[0];
  e.cfg.armor = 99;
  ok(Sim.damageTo({ damage: 8 }, e) === 1, 'minimum damage is 1');
}

/* 3. out of range means no shot at all */
{
  const w = world();
  w.enemies[0].x = w.player.x + w.player.cfg.range + 50;
  w.enemies[0].y = w.player.y;
  Sim.step(w, 1 / 60, { x: 0, y: 0, fire: true });
  ok(w.shots.length === 0, 'no shot beyond range', `shots=${w.shots.length}`);
}

/* 4. reload gates the rate of fire */
{
  const w = world();
  const e = w.enemies[0];
  e.x = w.player.x + 200; e.y = w.player.y;
  const mine = () => w.shots.filter(s => s.owner === w.player).length;
  let fired = 0;
  for (let i = 0; i < 30; i++) {   // half a second at 60 fps
    const before = mine();
    Sim.step(w, 1 / 60, { x: 0, y: 0, fire: true });
    if (mine() > before) fired++;
  }
  ok(fired <= Math.ceil(0.5 / stats().reload) + 1, 'reload limits fire rate', `fired=${fired}`);
}

/* 5. an asteroid dies after its hit budget */
{
  const w = world();
  w.asteroids.push({ x: w.player.x + 120, y: w.player.y, vx: 0, vy: 0, r: 20, hp: 2 });
  const a = w.asteroids[0];
  for (let n = 0; n < 2; n++) {
    w.shots.push({ x: a.x - 10, y: a.y, vx: 900, vy: 0, damage: 5, owner: w.player, life: 1 });
    Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
  }
  ok(w.asteroids.length === 0, 'asteroid breaks after its hits', `left=${w.asteroids.length}`);
}

/* 6. asteroid collision hurts the planet and destroys the asteroid */
{
  const w = world();
  const p = w.player;
  const hp = p.hp;
  w.asteroids.push({ x: p.x, y: p.y, vx: 0, vy: 0, r: 18, hp: 3 });
  Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
  ok(w.asteroids.length === 0, 'collision removes asteroid');
  const tier = Sim.asteroidTier(CFG, 18);
  ok(p.hp === hp - Math.max(1, tier.damage - p.cfg.armor), 'collision damages planet', `hp ${hp} -> ${p.hp}`);
}

/* 6b. bigger rocks: more hits to break and more damage on impact */
{
  const small = Sim.asteroidTier(CFG, CFG.asteroid.radius[0]);
  const big = Sim.asteroidTier(CFG, CFG.asteroid.radius[1]);
  ok(big.hp > small.hp, 'a big asteroid survives more hits', `${small.hp} vs ${big.hp}`);
  ok(big.damage > small.damage, 'a big asteroid hits harder', `${small.damage} vs ${big.damage}`);
  ok(small.hp === 3 && small.damage === 16, 'the smallest rock is as tough as before', `${small.hp}/${small.damage}`);
}

/* 7. win and lose states */
{
  const w = world();
  w.enemies[0].hp = 1;
  w.enemies[0].x = w.player.x + 100;
  Sim.step(w, 1 / 60, { x: 0, y: 0, fire: true });
  for (let i = 0; i < 120 && w.status === 'play'; i++) Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
  ok(w.status === 'win', 'killing the last enemy wins', w.status);

  const l = world();
  l.player.hp = 1;
  l.asteroids.push({ x: l.player.x, y: l.player.y, vx: 0, vy: 0, r: 18, hp: 3 });
  Sim.step(l, 1 / 60, { x: 0, y: 0, fire: false });
  ok(l.status === 'lose', 'dying loses', l.status);
}

/* 8. movement respects the world bounds */
{
  const w = world();
  for (let i = 0; i < 600; i++) Sim.step(w, 1 / 60, { x: -1, y: -1, fire: false });
  const r = w.player.cfg.radius;
  ok(w.player.x >= r - 0.01 && w.player.y >= r - 0.01, 'player stays inside the world',
    `pos ${w.player.x.toFixed(1)},${w.player.y.toFixed(1)}`);
}

/* 9. the enemy closes the distance instead of sitting still */
{
  const w = world();
  const e = w.enemies[0];
  const d0 = Math.hypot(e.x - w.player.x, e.y - w.player.y);
  for (let i = 0; i < 180; i++) Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
  const d1 = Math.hypot(e.x - w.player.x, e.y - w.player.y);
  ok(d1 < d0 - 20, 'enemy approaches the player', `${d0.toFixed(0)} -> ${d1.toFixed(0)}`);
}

/* 10. upgrades add to the type's stats */
{
  const base = Sim.playerStats(CFG, 'water', {});
  const up = Sim.playerStats(CFG, 'water', { atmos: 3, rings: 3, size: 3, moon: 3 });
  ok(up.armor === base.armor + 6, 'atmosphere adds armour', `${base.armor} -> ${up.armor}`);
  ok(up.shot.damage === base.shot.damage + 6, 'rings add damage', `${base.shot.damage} -> ${up.shot.damage}`);
  ok(up.hp === base.hp + CFG.upgrades.size.hp[3], 'size adds health', `${base.hp} -> ${up.hp}`);
  ok(up.radius === base.radius + CFG.upgrades.size.radius[3], 'size adds radius', `${base.radius} -> ${up.radius}`);
  const capped = Sim.playerStats(CFG, 'water', { caps: 3 });
  ok(capped.reload < base.reload - 0.05, 'caps speed up reloading', `${base.reload} -> ${capped.reload.toFixed(3)}`);
  const cloudy = Sim.playerStats(CFG, 'water', { clouds: 3 });
  ok(cloudy.shot.shotR === base.shot.shotR + CFG.upgrades.clouds.shotR[3], 'clouds make the projectile bigger',
    `${base.shot.shotR} -> ${cloudy.shot.shotR}`);
  ok(up.accel === base.accel, 'a bigger body does not slow you down', `${base.accel} -> ${up.accel}`);
  ok(Math.abs(up.shot.spread - (base.shot.spread + CFG.upgrades.moon.spread[3])) < 1e-9,
    'moon adds spread', `${base.shot.spread} -> ${up.shot.spread}`);
  const top = Sim.playerStats(CFG, 'water', { atmos: 99 });   // clamped to maxUpgrade
  ok(top.armor === base.armor + 6, 'upgrade level is clamped');
}

/* 11. a shot steers toward its target, no faster than its turn rate */
{
  const w = world();
  const e = w.enemies[0];
  e.x = w.player.x + 300; e.y = w.player.y;
  const s = { x: w.player.x, y: w.player.y - 40, vx: 0, vy: -400, damage: 5, owner: w.player, life: 3, turn: 1 };
  w.shots.push(s);
  for (let i = 0; i < 30; i++) Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
  ok(s.vx > 20, 'shot curves toward the enemy', `vx=${s.vx.toFixed(1)}`);

  const w2 = world();
  w2.enemies[0].x = w2.player.x + 300; w2.enemies[0].y = w2.player.y;
  const straight = { x: w2.player.x, y: w2.player.y - 40, vx: 0, vy: -400, damage: 5, owner: w2.player, life: 3, turn: 0 };
  w2.shots.push(straight);
  for (let i = 0; i < 30; i++) Sim.step(w2, 1 / 60, { x: 0, y: 0, fire: false });
  ok(Math.abs(straight.vx) < 0.001, 'zero spread flies straight', `vx=${straight.vx}`);
}

/* 12. ramming hurts both sides, hard, and not twice in a row */
{
  const w = world();
  const e = w.enemies[0];
  e.cfg.reload = 99;                 // silence the gun: this test is about ramming only
  e.cool = 99;
  e.x = w.player.x + 10; e.y = w.player.y;
  const php = w.player.hp, ehp = e.hp;
  for (let i = 0; i < 6; i++) Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
  const pLoss = php - w.player.hp, eLoss = ehp - e.hp;
  ok(pLoss >= w.player.cfg.hp * CFG.ram.share - 0.01, 'ram hurts the player by a quarter',
    `-${pLoss.toFixed(1)} of ${w.player.cfg.hp}`);
  ok(eLoss >= e.cfg.hp * CFG.ram.share - 0.01, 'ram hurts the enemy by a quarter',
    `-${eLoss.toFixed(1)} of ${e.cfg.hp}`);

  const after = w.player.hp;
  e.cool = 99;
  for (let i = 0; i < 10; i++) { e.cool = 99; Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false }); }
  ok(w.player.hp === after, 'ram damage waits for its cooldown', `${after} -> ${w.player.hp}`);
}

/* 13. allies never hurt each other: they flow around instead of ramming */
{
  /* no asteroids: they hit everyone, and this test is about allies bumping into each other */
  const lvl = { name: 'test', asteroids: 0, enemies: CFG.levels[14].enemies };
  const w = Sim.createWorld(lvl, CFG, 3, Sim.playerStats(CFG, 'water', {}));
  /* no shooting either: stray enemy shots could legitimately clip an ally */
  w.enemies.forEach(e => { e.cfg.reload = 999; e.cool = 999; });
  let touched = false, hurtFarAway = false;
  const prev = w.enemies.map(e => e.hp);
  for (let i = 0; i < 60 * 12; i++) {
    Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
    for (let a = 0; a < w.enemies.length; a++) {
      const e = w.enemies[a];
      /* health may only drop from touching the player, never from bumping an ally */
      if (e.hp < prev[a]) {
        const reach = e.cfg.radius + w.player.cfg.radius + 0.5;
        if (Math.hypot(e.x - w.player.x, e.y - w.player.y) > reach) hurtFarAway = true;
      }
      prev[a] = e.hp;
      for (let b = a + 1; b < w.enemies.length; b++) {
        const o = w.enemies[b];
        if (Math.hypot(e.x - o.x, e.y - o.y) < e.cfg.radius + o.cfg.radius - 0.5) touched = true;
      }
    }
  }
  ok(!touched, 'allies never overlap');
  ok(!hurtFarAway, 'allies take no ram damage from each other');
}

/* 14. an enemy in combat does not stand still: it jinks to dodge */
{
  const w = world();
  const e = w.enemies[0];
  e.x = w.player.x + e.cfg.range * 0.6;
  e.y = w.player.y;
  let path = 0;
  for (let i = 0; i < 60 * 3; i++) {
    const x = e.x, y = e.y;
    Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
    path += Math.hypot(e.x - x, e.y - y);
  }
  /* a standing enemy covers 0; a jinking one covers at least its own top speed in 3 s */
  ok(path > e.cfg.maxSpeed, 'enemies move in combat instead of standing still',
    `path=${Math.round(path)} px, top speed ${e.cfg.maxSpeed}`);
}

/* 15. campaign composition: later levels must bring the promised planet kinds */
{
  /* lineups are random now, so the promise must hold for every draw */
  const missing = [];
  CFG.levels.forEach((lv, i) => {
    for (let seed = 1; seed <= 30; seed++) {
      const t = Sim.enemyLineup(CFG, lv, Sim.mulberry32(seed));
      if (i >= 4 && !t.includes('ice')) missing.push(`L${i + 1}: ice (seed ${seed})`);
      if (i >= 9 && !t.includes('lava')) missing.push(`L${i + 1}: lava (seed ${seed})`);
      if (i === CFG.levels.length - 1 && t.filter(x => x === 'bubbly').length < 2) missing.push(`L15: 2x bubbly (seed ${seed})`);
    }
  });
  ok(missing.length === 0, 'levels 5+ bring ice, 10+ lava, 15 two bubbly', missing.slice(0, 3).join(', '));
}

/* 16. shot lifecycle: micro bursts on impact, nothing outside the arena, gas clouds linger */
{
  const w = world();
  const e = w.enemies[0];
  e.x = w.player.x + 120; e.y = w.player.y;
  const s = { x: e.x - 40, y: e.y, vx: 400, vy: 0, damage: 5, owner: w.player, life: 3, turn: 0, r: 5, kind: 'water' };
  w.shots.push(s);
  Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
  ok(w.bursts.length === 1, 'a hit leaves one burst', `${w.bursts.length}`);
  ok(w.bursts[0].r <= 16, 'the burst stays small even for big projectiles', `r=${w.bursts[0].r}`);
  ok(w.bursts[0].hit === true, 'the burst knows it was a hit');

  const w2 = world();
  w2.shots.push({ x: -30, y: 100, vx: -400, vy: 0, damage: 5, owner: w2.player, life: 3, turn: 0, r: 5, kind: 'water' });
  Sim.step(w2, 1 / 60, { x: 0, y: 0, fire: false });
  ok(w2.shots.length === 0, 'a shot past the arena border is gone at once');
  ok(w2.bursts.length === 0, 'nothing bursts where nobody can see it');

  ok((Sim.playerStats(CFG, 'gas', {}).shot.life || CFG.shot.life) === CFG.types.gas.stats.life,
    'the gas cloud lives longer than a normal shot', `${CFG.types.gas.stats.life} vs ${CFG.shot.life}`);
}

/* 17. collisions are visible: a ram and an asteroid smash each leave their own flash */
{
  const w = world();
  const e = w.enemies[0];
  e.x = w.player.x + w.player.cfg.radius + e.cfg.radius - 6;
  e.y = w.player.y;
  w.asteroids.length = 0;
  Sim.step(w, 1 / 60, { x: 0, y: 0, fire: false });
  const ram = w.bursts.find(b => b.kind === 'ram');
  ok(!!ram, 'a planet ram leaves a flash', `${w.bursts.map(b => b.kind).join(',')}`);

  const w2 = world();
  w2.enemies.forEach(x => { x.x = 2000; });
  w2.asteroids.length = 0;
  w2.asteroids.push({ x: w2.player.x + w2.player.cfg.radius + 10, y: w2.player.y, vx: 0, vy: 0, r: 24, hp: 3 });
  Sim.step(w2, 1 / 60, { x: 0, y: 0, fire: false });
  const rock = w2.bursts.find(b => b.kind === 'asteroid');
  ok(!!rock, 'an asteroid smash leaves a flash', `${w2.bursts.map(b => b.kind).join(',')}`);
}

/* 18a. every projectile must be able to cross its own range before burning out */
{
  const bad = [];
  for (const [k, t] of Object.entries(CFG.types)) {
    const st = t.stats;
    const reach = st.speed * (st.life || CFG.shot.life);
    if (reach < st.range) bad.push(`${k}: reach ${Math.round(reach)} < range ${st.range}`);
  }
  ok(bad.length === 0, 'a shot can travel its full range', bad.join('; '));
  ok(CFG.types.bubbly.stats.speed > CFG.types.gas.stats.speed &&
     CFG.types.bubbly.stats.speed < CFG.types.gas.stats.speed * 2,
    'bubbles are only a little faster than gas clouds',
    `${CFG.types.bubbly.stats.speed} vs ${CFG.types.gas.stats.speed}`);
}

/* 18. the three starter planets are playable before any level is cleared */
{
  const locked = Object.entries(CFG.types)
    .filter(([k, t]) => ['water', 'rocky', 'gas'].includes(k) && t.unlockLevel > 0)
    .map(([k]) => k);
  ok(locked.length === 0, 'starter planets need no progress to unlock', locked.join(','));
  ok(CFG.types.ice.unlockLevel === 5 && CFG.types.lava.unlockLevel === 10 && CFG.types.bubbly.unlockLevel === 15,
    'ice/lava/bubbly open after levels 5/10/15');
}

console.log(fails ? `\n${fails} FAILED` : '\nall checks passed');
process.exit(fails ? 1 : 0);
