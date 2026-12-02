/* All tunable numbers live here. Gameplay code reads them, never hardcodes. */
const CFG = {
  world: { w: 2000, h: 1400 },

  /* Six planets. `unlockLevel` = the level that must be cleared before it can be played;
     0 means it is yours from the first battle. */
  types: {
    water: {
      label: 'Водная', note: 'ровная во всём', unlockLevel: 0, enemyFrom: 1,
      shotLabel: 'водяные капли',
      look: { type: 'ocean', c1: '#2e6fa8', c2: '#5f8f3f', det: 1.1 },
      stats: { radius: 44, hp: 120, armor: 1, accel: 700, maxSpeed: 280, drag: 2.5, range: 520, reload: 0.45, damage: 7, speed: 480, spread: 0.008, shotR: 5 },
    },
    rocky: {
      label: 'Каменистая', note: 'тяжёлые камни, долгая перезарядка', unlockLevel: 0, enemyFrom: 1,
      shotLabel: 'камни',
      look: { type: 'rocky', c1: '#8a6a5a', c2: '#b8764a', det: 1.1 },
      stats: { radius: 46, hp: 170, armor: 3, accel: 620, maxSpeed: 250, drag: 2.6, range: 540, reload: 1.0, damage: 14, speed: 620, spread: 0.006, shotR: 7 },
    },
    gas: {
      label: 'Газовая', note: 'ливень сгустков, но вблизи', unlockLevel: 0, enemyFrom: 1,
      shotLabel: 'газовые облака',
      look: { type: 'gas', c1: '#8f6fbf', c2: '#d09a54', det: 1.2 },
      stats: { radius: 48, hp: 100, armor: 1, accel: 820, maxSpeed: 320, drag: 2.4, range: 360, reload: 0.18, damage: 4, speed: 120, spread: 0.012, shotR: 30, life: 7 },
    },
    ice: {
      label: 'Ледяная', note: 'снаряд-пуля: не догонишь', unlockLevel: 5, enemyFrom: 5,
      shotLabel: 'ледяные глыбы',
      look: { type: 'ice', c1: '#6d9dc0', c2: '#bfe6f2', det: 1.1 },
      stats: { radius: 44, hp: 110, armor: 2, accel: 760, maxSpeed: 300, drag: 2.5, range: 560, reload: 0.7, damage: 9, speed: 900, spread: 0.007, shotR: 5 },
    },
    lava: {
      label: 'Лавовая', note: 'страшный урон, хрупкий корпус', unlockLevel: 10, enemyFrom: 10,
      shotLabel: 'куски лавы',
      look: { type: 'lava', c1: '#7a2a18', c2: '#ff9a3c', det: 1.1 },
      stats: { radius: 46, hp: 95, armor: 1, accel: 700, maxSpeed: 290, drag: 2.5, range: 480, reload: 0.9, damage: 22, speed: 430, spread: 0.010, shotR: 6 },
    },
    bubbly: {
      label: 'Пупырчатая', note: 'бьёт дальше всех', unlockLevel: 15, enemyFrom: 15,
      shotLabel: 'пузыри',
      look: { type: 'bubbly', c1: '#c45a9a', c2: '#78cfa0', det: 1.1 },
      stats: { radius: 45, hp: 130, armor: 2, accel: 680, maxSpeed: 270, drag: 2.6, range: 780, reload: 0.34, damage: 7, speed: 150, spread: 0.014, shotR: 6, life: 6 },
    },
  },

  /* Upgrades: index = level of that upgrade. Numbers are added to the type's stats. */
  upgrades: {
    atmos: { label: 'Атмосфера', note: '+2 защиты', armor: [0, 2, 4, 6] },
    rings: { label: 'Кольца', note: '+2 урона', damage: [0, 2, 4, 6] },
    size: { label: 'Размер', note: '+60 здоровья, тело крупнее', hp: [0, 60, 120, 180], radius: [0, 3, 6, 9] },
    moon: { label: 'Луна', note: 'снаряд круче закладывает дугу', spread: [0, 0.02, 0.045, 0.07] },
    caps: { label: 'Полярные шапки', note: '+10% скорострельности', reloadMul: [1, 0.9, 0.8, 0.7] },
    clouds: { label: 'Облака', note: '+4 размера снаряда', shotR: [0, 4, 8, 12] },
  },
  maxUpgrade: 3,

  enemy: {
    /* an enemy planet is a normal planet of this type: same projectiles, same range.
       Only how it moves and how it thinks stays AI-simple. Types cycle by index. */
    types: ['gas', 'rocky', 'water'],
    /* a level draws its enemy types at random from the pool unlocked by that level;
       ensure = the guaranteed ones */
    ensure: [
      { from: 5, type: 'ice', count: 1 },
      { from: 10, type: 'lava', count: 1 },
      { from: 15, type: 'bubbly', count: 2 },
    ],
    /* movement comes from the planet type; only hull and AI timing live here */
    radius: 50, hp: 110, armor: 2,
    /* upper bound for armour from upgrades: past this every low-damage planet does 1 per shot */
    armorCap: 4,
    hold: 0.7, // the AI closes in until this fraction of its range is left
    jinkEvery: 0.7, // seconds between dodge directions once in combat
  },

  /* Asteroids come in three sizes: the bigger the rock, the more shots it eats and the harder it
     hits. Tier is picked by radius, so what you see is what you get. */
  asteroid: {
    radius: [16, 34],
    drift: 30,
    tiers: [
      { upTo: 22, hp: 3, damage: 16 },   // small — as before
      { upTo: 28, hp: 5, damage: 24 },   // medium
      { upTo: 99, hp: 8, damage: 34 },   // large
    ],
  },

  /* ramming is brutal: a quarter of the hull each, then immune for a moment */
  ram: { share: 0.25, cooldown: 0.9 },

  shot: {
    speed: 520, life: 3.5, radius: 5,
    /* отклонение: how hard a shot can steer. spread × turnGain = max turn rate, rad/s */
    turnGain: 22,
  },

  /* Each level is one fight. `up` = the same upgrades the player gets, handed to the enemy.
     `hp` / `range` / `reload` / `shot` override the enemy base after upgrades are applied. */
  levels: [
    /* early levels are gentle on purpose: gas clouds are slow and weak, so they teach dodging */
    { name: 'Уровень 1', asteroids: 8, enemies: [{ hp: 90 }] },
    { name: 'Уровень 2', asteroids: 11, enemies: [{ hp: 110 }, { hp: 90 }] },
    { name: 'Уровень 3', asteroids: 14, enemies: [{ hp: 140 }, { hp: 110 }] },

    { name: 'Уровень 4', asteroids: 14, enemies: [{ up: { atmos: 1 }, hp: 130 }, { up: { rings: 1 }, hp: 110 }] },
    { name: 'Уровень 5', asteroids: 15, enemies: [{ up: { atmos: 1, rings: 1 }, hp: 140 }, { up: { size: 1 }, hp: 120 }, { up: { moon: 1 }, hp: 110 }] },
    { name: 'Уровень 6', asteroids: 15, enemies: [{ up: { atmos: 2, rings: 1 }, hp: 150 }, { up: { atmos: 1, rings: 2 }, hp: 130 }] },
    { name: 'Уровень 7', asteroids: 16, enemies: [{ up: { atmos: 2, rings: 2 }, hp: 160 }, { up: { atmos: 1 }, hp: 120 }, { up: { moon: 1, rings: 1 }, hp: 110 }] },
    { name: 'Уровень 8', asteroids: 16, enemies: [{ up: { atmos: 3, rings: 1 }, hp: 170 }, { up: { atmos: 1, rings: 2 }, hp: 140 }, { up: { size: 1 }, hp: 130 }] },
    { name: 'Уровень 9', asteroids: 17, enemies: [{ up: { atmos: 3, rings: 2 }, hp: 180 }, { up: { atmos: 2, rings: 2 }, hp: 160 }, { up: { moon: 2 }, hp: 130 }] },
    {
      name: 'Уровень 10', asteroids: 17,
      enemies: [{ up: { atmos: 3, rings: 3 }, hp: 200 }, { up: { atmos: 2, rings: 2, size: 1 }, hp: 170 }, { up: { atmos: 1, rings: 1 }, hp: 140 }, { up: { size: 2 }, hp: 130 }],
    },
    {
      name: 'Уровень 11', asteroids: 18,
      enemies: [{ up: { atmos: 3, rings: 3, size: 1 }, hp: 220 }, { up: { atmos: 3, rings: 2 }, hp: 180 }, { up: { atmos: 2, rings: 2, moon: 1 }, hp: 150 }],
    },
    {
      name: 'Уровень 12', asteroids: 18,
      enemies: [{ up: { atmos: 3, rings: 3, size: 2 }, hp: 240 }, { up: { atmos: 2, rings: 2 }, hp: 180 }, { up: { atmos: 2, rings: 1 }, hp: 150 }, { up: { size: 2 }, hp: 130 }],
    },
    {
      name: 'Уровень 13', asteroids: 19,
      enemies: [{ up: { atmos: 3, rings: 3, size: 2, moon: 1 }, hp: 260 }, { up: { atmos: 3, rings: 2, size: 1 }, hp: 200 }, { up: { atmos: 2, rings: 2 }, hp: 160 }, { up: { moon: 2, rings: 1 }, hp: 130 }],
    },
    {
      name: 'Уровень 14', asteroids: 20,
      enemies: [{ up: { atmos: 3, rings: 3, size: 3 }, hp: 280 }, { up: { atmos: 3, rings: 3, size: 1 }, hp: 220 }, { up: { atmos: 2, rings: 2, size: 2 }, hp: 180 }, { up: { atmos: 1, rings: 1, size: 1 }, hp: 150 }],
    },
    {
      name: 'Уровень 15', asteroids: 18,
      enemies: [
        { up: { atmos: 3, rings: 3, size: 3, moon: 2 }, hp: 320, range: 560 },
        { up: { atmos: 3, rings: 3, size: 2 }, hp: 260 },
        { up: { atmos: 3, rings: 2, size: 2 }, hp: 210, range: 540 },
        { up: { atmos: 2, rings: 2, size: 1 }, hp: 170 },
        { up: { atmos: 1, rings: 1 }, hp: 140 },
      ],
    },
  ],
};

if (typeof module !== 'undefined') module.exports = CFG;
