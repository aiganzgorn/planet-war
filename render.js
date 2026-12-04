/* Drawing only: reads world state, never changes it. */
(function (root) {
  /* every planet throws its own projectile: each one reads at a glance */
  function drawShot(ctx, s, x, y, mine) {
    const R = s.r || 5;
    const ang = Math.atan2(s.vy, s.vx);
    ctx.save();
    ctx.translate(x, y);
    switch (s.kind) {
      case 'water': {
        ctx.rotate(ang);
        ctx.fillStyle = 'rgba(120,215,255,.28)';
        ctx.beginPath();
        ctx.ellipse(-R * 1.6, 0, R * 2.4, R * 0.9, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#bfefff';
        ctx.beginPath();
        ctx.ellipse(0, 0, R * 1.25, R, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ffffff';
        ctx.beginPath();
        ctx.arc(R * 0.3, -R * 0.3, R * 0.4, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'rocky': {
        ctx.rotate(ang * 0.25);
        ctx.fillStyle = '#6d6a63';
        ctx.beginPath();
        for (let i = 0; i < 5; i++) {
          const a = (i / 5) * Math.PI * 2;
          const rr = R * (i % 2 ? 1.25 : 0.85);
          i ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#918d84';
        ctx.beginPath();
        ctx.arc(-R * 0.25, -R * 0.25, R * 0.42, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'gas': {
        ctx.fillStyle = mine ? 'rgba(180,150,255,.30)' : 'rgba(255,150,150,.28)';
        ctx.beginPath();
        ctx.arc(0, 0, R * 1.5, 0, Math.PI * 2);
        ctx.arc(-R * 0.7, R * 0.4, R * 0.9, 0, Math.PI * 2);
        ctx.arc(R * 0.6, -R * 0.5, R * 0.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = mine ? 'rgba(220,205,255,.55)' : 'rgba(255,205,205,.5)';
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.7, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      case 'ice': {
        ctx.rotate(ang);
        ctx.fillStyle = 'rgba(200,240,255,.35)';
        ctx.beginPath();
        ctx.moveTo(R * 2.6, 0); ctx.lineTo(-R, R * 0.7); ctx.lineTo(-R, -R * 0.7);
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#eafaff';
        ctx.beginPath();
        ctx.moveTo(R * 1.6, 0); ctx.lineTo(-R * 0.6, R * 0.8); ctx.lineTo(-R * 0.2, 0); ctx.lineTo(-R * 0.6, -R * 0.8);
        ctx.closePath();
        ctx.fill();
        break;
      }
      case 'lava': {
        ctx.rotate(ang * 0.2);
        ctx.fillStyle = 'rgba(255,140,60,.30)';
        ctx.beginPath();
        ctx.arc(0, 0, R * 1.7, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#ff8a3a';
        ctx.beginPath();
        for (let i = 0; i < 6; i++) {
          const a = (i / 6) * Math.PI * 2;
          const rr = R * (i % 2 ? 1.2 : 0.8);
          i ? ctx.lineTo(Math.cos(a) * rr, Math.sin(a) * rr) : ctx.moveTo(Math.cos(a) * rr, Math.sin(a) * rr);
        }
        ctx.closePath();
        ctx.fill();
        ctx.fillStyle = '#ffd08a';
        ctx.beginPath();
        ctx.arc(0, 0, R * 0.35, 0, Math.PI * 2);
        ctx.fill();
        break;
      }
      default: { // bubbly
        ctx.strokeStyle = mine ? 'rgba(190,240,255,.85)' : 'rgba(255,200,210,.85)';
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = mine ? 'rgba(150,220,255,.22)' : 'rgba(255,160,180,.22)';
        ctx.beginPath();
        ctx.arc(0, 0, R, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = 'rgba(255,255,255,.75)';
        ctx.beginPath();
        ctx.arc(-R * 0.35, -R * 0.35, R * 0.3, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    ctx.restore();
    }

  function stars(seed, count, w, h) {
    const rng = Sim.mulberry32(seed);
    const list = [];
    for (let i = 0; i < count; i++) list.push({ x: rng() * w, y: rng() * h, r: 0.4 + rng() * 1.4, a: 0.25 + rng() * 0.6, d: 0.3 + rng() * 0.7 });
    return list;
  }

  function createRenderer(canvas) {
    const ctx = canvas.getContext('2d');
    let vw = 0, vh = 0, dpr = 1, zoom = 1;
    let lastMarkers = 0;          /* how many off-screen arrows the last frame drew (debug) */
    const sky = stars(7, 420, 4000, 4000);
    const cam = { x: 0, y: 0 };

    function resize() {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      vw = canvas.clientWidth; vh = canvas.clientHeight;
      /* a phone screen is small, so the world is drawn smaller there: otherwise the planets
         are huge and there is no room to see the enemy or the shots coming */
      zoom = Math.max(0.42, Math.min(1, Math.min(vw / 1150, vh / 800)));
      canvas.width = Math.round(vw * dpr);
      canvas.height = Math.round(vh * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    }

    function follow(target, dt) {
      const k = 1 - Math.exp(-6 * dt);
      cam.x += (target.x - cam.x) * k;
      cam.y += (target.y - cam.y) * k;
    }

    function snap(target) { cam.x = target.x; cam.y = target.y; }

    /* world units are zoomed: sx/sy give coordinates in the scaled drawing space */
    function sx(x) { return x - cam.x + vw / (2 * zoom); }
    function sy(y) { return y - cam.y + vh / (2 * zoom); }
    const viewW = () => vw / zoom, viewH = () => vh / zoom;

    function drawSky(world) {
      ctx.fillStyle = '#05070f';
      ctx.fillRect(0, 0, vw, vh);
      for (const s of sky) {
        /* parallax: far stars barely move. The camera offset is scaled by zoom too, otherwise
           on a phone (where the world is drawn small) stars rush past the planets */
        let x = (s.x - cam.x * s.d * zoom) % 4000;
        let y = (s.y - cam.y * s.d * zoom) % 4000;
        if (x < 0) x += 4000;
        if (y < 0) y += 4000;
        if (x > vw + 4 || y > vh + 4) continue;
        ctx.globalAlpha = s.a * (0.86 + 0.14 * Math.sin(world.t * 0.9 * s.d + s.x));
        ctx.fillStyle = '#cfe2ff';
        ctx.beginPath();
        ctx.arc(x, y, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    }

    /* the world ends here; without a visible line it feels like an invisible wall */
    function drawBorder(world) {
      const x0 = sx(0), y0 = sy(0);
      const w = world.cfg.world.w, h = world.cfg.world.h;
      ctx.strokeStyle = 'rgba(110,170,255,.10)';
      ctx.lineWidth = 10 / zoom;
      ctx.strokeRect(x0, y0, w, h);
      ctx.strokeStyle = 'rgba(130,190,255,.42)';
      ctx.lineWidth = 1.5 / zoom;
      ctx.strokeRect(x0, y0, w, h);
    }

    function drawAsteroids(list) {
      for (const a of list) {
        const x = sx(a.x), y = sy(a.y);
        if (x < -80 || y < -80 || x > viewW() + 80 || y > viewH() + 80) continue;
        ctx.fillStyle = '#4a4f5c';
        ctx.beginPath();
        ctx.arc(x, y, a.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#5f6675';
        ctx.beginPath();
        ctx.arc(x - a.r * 0.25, y - a.r * 0.2, a.r * 0.55, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#33373f';
        ctx.beginPath();
        ctx.arc(x + a.r * 0.35, y + a.r * 0.3, a.r * 0.28, 0, Math.PI * 2);
        ctx.fill();
        if (a.hp < 2) {
          ctx.strokeStyle = 'rgba(255,180,120,.7)';
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(x - a.r * 0.5, y - a.r * 0.6);
          ctx.lineTo(x + a.r * 0.1, y + a.r * 0.3);
          ctx.stroke();
        }
      }
    }

    function drawShots(list, owner) {
      for (const s of list) {
        const x = sx(s.x), y = sy(s.y);
        if (x < -30 || y < -30 || x > viewW() + 30 || y > viewH() + 30) continue;
        drawShot(ctx, s, x, y, s.owner === owner);
      }
    }

    /* only the player's own reach is shown: enemy circles were clutter */
    function drawRanges(world) {
      if (!world.player.alive) return;
      ctx.setLineDash([6, 7]);
      ctx.lineWidth = 1.2;
      ctx.strokeStyle = 'rgba(110,200,255,.30)';
      ctx.beginPath();
      ctx.arc(sx(world.player.x), sy(world.player.y), world.player.cfg.range, 0, Math.PI * 2);
      ctx.stroke();
      ctx.setLineDash([]);
    }

    function drawPlanet(p, sprite, accent, isPlayer) {
      const x = sx(p.x), y = sy(p.y), R = p.cfg.radius;
      if (sprite && sprite.canvas) {
        const d = R * 2 * (sprite.size / sprite.disc);
        ctx.drawImage(sprite.canvas, x - d / 2, y - d / 2, d, d);
      } else {
        ctx.fillStyle = accent;
        ctx.beginPath();
        ctx.arc(x, y, R, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = isPlayer ? 'rgba(120,220,255,.55)' : 'rgba(255,120,120,.5)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(x, y, R + 3, 0, Math.PI * 2);
      ctx.stroke();

      /* health bar */
      const w = R * 2.2, h = 5, top = y - R - 16;
      ctx.fillStyle = 'rgba(0,0,0,.45)';
      ctx.fillRect(x - w / 2, top, w, h);
      ctx.fillStyle = isPlayer ? '#5fd0a0' : '#ef6a6a';
      ctx.fillRect(x - w / 2, top, w * (p.hp / p.cfg.hp), h);
    }

    /* a planet you cannot see still has to be findable */
    /* markers live in screen pixels, so they must not use sx/sy (those are zoomed) */
    function drawMarkers(enemies) {
      const m = 30;
      lastMarkers = 0;
      for (const e of enemies) {
        if (!e.alive) continue;
        const x = (e.x - cam.x) * zoom + vw / 2, y = (e.y - cam.y) * zoom + vh / 2;
        /* a planet that is still (even partly) on screen needs no arrow */
        const r = e.cfg.radius * zoom;
        if (x + r > 0 && x - r < vw && y + r > 0 && y - r < vh) continue;
        lastMarkers++;
        const dx = x - vw / 2, dy = y - vh / 2;
        const a = Math.atan2(dy, dx);
        const t = Math.min((vw / 2 - m) / Math.max(0.001, Math.abs(Math.cos(a))), (vh / 2 - m) / Math.max(0.001, Math.abs(Math.sin(a))));
        const px = vw / 2 + Math.cos(a) * t, py = vh / 2 + Math.sin(a) * t;
        ctx.fillStyle = 'rgba(255,110,110,.85)';
        ctx.beginPath();
        ctx.arc(px, py, 5, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = 'rgba(255,120,120,.45)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(px, py, 11, 0, Math.PI * 2);
        ctx.stroke();
      }
    }

    /* a planet that runs out of health blows up: flash, shell, debris.
       A shot that lands or burns out gets the same shape, small and tinted by its kind. */
    const TINT = {
      water: [130, 195, 255], gas: [205, 175, 255], rocky: [215, 205, 185],
      ice: [190, 240, 255], lava: [255, 160, 80], bubbly: [255, 150, 205],
      ram: [255, 210, 150], asteroid: [225, 215, 195],
    };
    function drawFx(list) {
      for (const f of list) {
        const k = Math.min(1, f.t / f.dur);
        const x = sx(f.x), y = sy(f.y), R = f.r;
        const [tr, tg, tb] = TINT[f.kind] || [255, 175, 90];
        const small = R < 18;
        if (k < 0.4) {
          const a = 1 - k / 0.4;
          const g = ctx.createRadialGradient(x, y, 0, x, y, R * 2.8);
          g.addColorStop(0, `rgba(255,250,240,${0.95 * a})`);
          g.addColorStop(0.4, `rgba(${tr},${tg},${tb},${0.6 * a})`);
          g.addColorStop(1, `rgba(${tr},${tg},${tb},0)`);
          ctx.fillStyle = g;
          ctx.beginPath();
          ctx.arc(x, y, R * 2.8, 0, Math.PI * 2);
          ctx.fill();
        }
        const shell = R * (1 + 2.4 * k);
        ctx.strokeStyle = `rgba(${tr},${tg},${tb},${0.85 * (1 - k)})`;
        ctx.lineWidth = Math.max(1, (1 - k) * R * 0.38);
        ctx.beginPath();
        ctx.arc(x, y, shell, 0, Math.PI * 2);
        ctx.stroke();
        const shards = small ? 5 : 16;
        for (let i = 0; i < shards; i++) {
          const a = i * 2.39996 + (i % 3) * 0.4;
          const sp = R * (1.1 + ((i * 37) % 11) / 11 * 2.1);
          const px = x + Math.cos(a) * sp * k * 1.5;
          const py = y + Math.sin(a) * sp * k * 1.5;
          ctx.fillStyle = `rgba(${tr},${tg},${tb},${0.9 * (1 - k)})`;
          ctx.beginPath();
          ctx.arc(px, py, Math.max(0.8, R * 0.13 * (1 - k)), 0, Math.PI * 2);
          ctx.fill();
        }
      }
    }

    function draw(world, sprites, fx) {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawSky(world);
      ctx.setTransform(dpr * zoom, 0, 0, dpr * zoom, 0, 0);
      drawBorder(world);
      drawAsteroids(world.asteroids);
      drawRanges(world);
      drawShots(world.shots, world.player);
      for (const e of world.enemies) if (e.alive) drawPlanet(e, sprites.get(e), '#b874d8', false);
      if (world.player.alive) drawPlanet(world.player, sprites.get(world.player), '#5aa0e0', true);
      if (fx) drawFx(fx);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawMarkers(world.enemies);
    }

    return { resize, follow, snap, draw, cam, get vw() { return vw; }, get vh() { return vh; }, get zoom() { return zoom; }, get markers() { return lastMarkers; } };
  }

  /* a small canvas with one projectile, drawn by the same code as in battle */
  function shotThumb(kind, size = 30, r) {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    const c = document.createElement('canvas');
    c.width = c.height = Math.round(size * dpr);
    c.style.width = c.style.height = size + 'px';
    const g = c.getContext('2d');
    g.scale(dpr, dpr);
    drawShot(g, { kind, r: r || size * 0.24, vx: 1, vy: 0 }, size / 2, size / 2, true);
    return c;
  }

  root.Render = { createRenderer, shotThumb };
})(typeof self !== 'undefined' ? self : globalThis);
