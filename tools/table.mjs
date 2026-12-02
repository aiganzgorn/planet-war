/* Prints the balance tables from config.js as markdown.
   Docs must not drift from the code, so docs/planets.md is built from this output:
     node tools/table.mjs > ../docs/planets-tables.md
   (Node 18+, no dependencies.) */
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const CFG = require('../config.js');
const Sim = require('../sim.js');

const row = cells => '| ' + cells.join(' | ') + ' |';
const head = cells => row(cells) + '\n' + row(cells.map(() => '---'));

console.log('### Планеты и снаряды\n');
console.log(head(['Планета', 'Снаряд', 'Здоровье', 'Защита', 'Урон', 'Дальность',
  'Перезарядка, с', 'Скорость снаряда', 'Размер снаряда', 'Отклонение', 'DPS', 'Открывается']));
for (const [key, t] of Object.entries(CFG.types)) {
  const s = Sim.playerStats(CFG, key, {});
  console.log(row([
    t.label, t.shotLabel, s.hp, s.armor, s.shot.damage, s.range,
    s.reload, s.shot.speed, s.shot.shotR, s.shot.spread, Math.round(s.shot.damage / s.reload * 10) / 10,
    t.unlockWins ? `${t.unlockWins} побед` : 'сразу',
  ]));
}

console.log('\nDPS — это урон в секунду без учёта брони цели. Реальный урон попадания:\n');
console.log('```\nурон = max(1, урон снаряда − защита цели)\nповорот снаряда = отклонение × ' + CFG.shot.turnGain + ' рад/с\n```\n');

console.log('### Улучшения\n');
console.log(head(['Улучшение', 'Что даёт', '1 ступень', '2 ступень', '3 ступень']));
const fmt = (u, lvl) => {
  const out = [];
  if (u.armor) out.push(`+${u.armor[lvl]} защиты`);
  if (u.damage) out.push(`+${u.damage[lvl]} урона`);
  if (u.hp) out.push(`+${u.hp[lvl]} здоровья`);
  if (u.spread) out.push(`+${u.spread[lvl]} отклонения`);
  if (u.accelMul) out.push(`−${Math.round((1 - u.accelMul[lvl]) * 100)}% ускорения`);
  if (u.radius) out.push(`+${u.radius[lvl]} радиуса`);
  if (u.reloadMul) out.push(`перезарядка −${Math.round((1 - u.reloadMul[lvl]) * 100)}%`);
  if (u.shotR) out.push(`+${u.shotR[lvl]} к размеру снаряда`);
  return out.join(', ');
};
for (const u of Object.values(CFG.upgrades)) {
  console.log(row([u.label, u.note, fmt(u, 1), fmt(u, 2), fmt(u, 3)]));
}

console.log('\n### Уровни\n');
console.log(head(['Уровень', 'Врагов', 'Астероидов', 'Из каких планет', 'Здоровье', 'Защита']));
for (const lv of CFG.levels) {
  const n = CFG.levels.indexOf(lv) + 1;
  const pool = Object.entries(CFG.types).filter(([, t]) => (t.enemyFrom || 99) <= n).map(([, t]) => t.label);
  const forced = (CFG.enemy.ensure || []).filter(r => n >= r.from).map(r => `${r.count}× ${CFG.types[r.type].label}`);
  const mix = `любые из: ${pool.join(', ')}${forced.length ? `; обязательно: ${forced.join(', ')}` : ''}`;
  const e = lv.enemies.map(x => x.hp ?? CFG.enemy.hp);
  const a = lv.enemies.map(x => x.armor ?? CFG.enemy.armor);
  console.log(row([lv.name, lv.enemies.length, lv.asteroids, mix, e.join(' / '), a.join(' / ')]));
}

console.log('\n### Мир\n');
console.log(head(['Параметр', 'Значение']));
console.log(row(['Размер мира', `${CFG.world.w} × ${CFG.world.h}`]));
const tiers = CFG.asteroid.tiers
  .map(t => `до ${t.upTo} радиуса: ${t.hp} попадания, ${t.damage} урона`)
  .join('; ');
console.log(row(['Астероиды', `${CFG.asteroid.radius[0]}–${CFG.asteroid.radius[1]} радиус; ${tiers}`]));
console.log(row(['Время жизни снаряда', `${CFG.shot.life} с`]));
console.log(row(['ИИ', `вне своей дальности идёт на половине скорости; внутри — рывки в стороны каждые ${CFG.enemy.jinkEvery} с на полной скорости, стреляет по перезарядке, держится около ${Math.round(CFG.enemy.hold * 100)}% дальности`]));
