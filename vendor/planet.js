/* ---------- utils ---------- */
const TAU = Math.PI * 2;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const nf = v => Math.round(v * 10) / 10;
const hsl = (h, s, l) => `hsl(${((h % 360) + 360) % 360},${clamp(s, 0, 100).toFixed(0)}%,${clamp(l, 0, 100).toFixed(0)}%)`;

function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function hashSeed(s) {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
function hexToHsl(hex) {
  const n = parseInt(hex.slice(1), 16);
  const r = ((n >> 16) & 255) / 255, g = ((n >> 8) & 255) / 255, b = (n & 255) / 255;
  const mx = Math.max(r, g, b), mn = Math.min(r, g, b), d = mx - mn;
  let h = 0;
  if (d) {
    if (mx === r) h = ((g - b) / d) % 6;
    else if (mx === g) h = (b - r) / d + 2;
    else h = (r - g) / d + 4;
  }
  h *= 60;
  const l = (mx + mn) / 2;
  const s = d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1));
  return { h, s: s * 100, l: l * 100 };
}

/* ---------- geometry ---------- */
function smoothClosed(p) {
  const n = p.length;
  let d = `M${nf(p[0][0])} ${nf(p[0][1])}`;
  for (let i = 0; i < n; i++) {
    const p0 = p[(i - 1 + n) % n], p1 = p[i], p2 = p[(i + 1) % n], p3 = p[(i + 2) % n];
    const c1x = p1[0] + (p2[0] - p0[0]) / 6, c1y = p1[1] + (p2[1] - p0[1]) / 6;
    const c2x = p2[0] - (p3[0] - p1[0]) / 6, c2y = p2[1] - (p3[1] - p1[1]) / 6;
    d += `C${nf(c1x)} ${nf(c1y)} ${nf(c2x)} ${nf(c2y)} ${nf(p2[0])} ${nf(p2[1])}`;
  }
  return d + 'Z';
}
function blobPath(cx, cy, rx, ry, R, wob = 0.25, n = 13) {
  const a1 = R() * TAU, a2 = R() * TAU, a3 = R() * TAU;
  const k1 = 1 + R() * 2, k2 = 3 + R() * 3, k3 = 5 + R() * 4;
  const pts = [];
  for (let i = 0; i < n; i++) {
    const t = (i / n) * TAU;
    const f = 1 + wob * (Math.sin(t * k1 + a1) * 0.5 + Math.sin(t * k2 + a2) * 0.3 + Math.sin(t * k3 + a3) * 0.2);
    pts.push([cx + Math.cos(t) * rx * f, cy + Math.sin(t) * ry * f]);
  }
  return smoothClosed(pts);
}
function wavy(x0, x1, y, amp, R, steps = 7, phase = 0) {
  let d = `M ${nf(x0)} ${nf(y)}`;
  const seg = (x1 - x0) / steps;
  const ph = R() * 6 + phase;
  for (let i = 1; i <= steps; i++) {
    const mx = x0 + seg * (i - 0.5), x = x0 + seg * i;
    const my = y + Math.sin(i * 1.7 + ph) * amp + (R() - 0.5) * amp;
    const yy = y + Math.sin((i - 0.4) * 1.7 + ph) * amp + (R() - 0.5) * amp * 0.6;
    d += ` Q ${nf(mx)} ${nf(my)} ${nf(x)} ${nf(yy)}`;
  }
  return d;
}
function poleCap(cx, cy, r, dir, R, grow = 1) {
  let out = '';
  // the cap boundary is drawn as an ellipse so it arcs across the sphere instead of cutting it with a straight line
  for (const [k0, op] of [[0.72, 0.2], [0.8, 0.15], [0.88, 0.12]]) {
    const k = 1 - (1 - k0) * grow;
    const ry = 0.62;
    const d = blobPath(cx, cy + dir * r * (k + ry), r * (1.04 + k * 0.1), r * ry, R, 0.08, 17);
    out += `<path d="${d}" fill="#eef7ff" opacity="${op}"/>`;
  }
  return out;
}

/* ---------- surface features ---------- */
/* Features live on a seamless lon/lat map (radians) and are projected onto the
   sphere every frame, so rotation is exact instead of a sliding picture. */
function proj(P, lon, lat) {
  const a = lon + P.spin;
  const cl = Math.cos(lat);
  return { x: P.cx + P.r * cl * Math.sin(a), y: P.cy - P.r * Math.sin(lat), z: cl * Math.cos(a) };
}
function sphBlob(P, lon, lat, w, h, R, wob, attrs) {
  const q = proj(P, lon, lat);
  const z = Math.max(q.z, 0);
  const fade = q.z < 0 ? Math.max(0, 1 + q.z / 0.1) : 1;
  // random draws always happen, otherwise the stream shifts between frames and features jump
  const d = blobPath(q.x, q.y, P.r * w * (0.12 + 0.88 * z) * fade, P.r * h * (0.7 + 0.3 * z) * fade, R, wob);
  return fade === 0 ? '' : `<path d="${d}" ${attrs}/>`;
}
function sphDot(P, lon, lat, w, attrs) {
  const q = proj(P, lon, lat);
  const z = Math.max(q.z, 0);
  const fade = q.z < 0 ? Math.max(0, 1 + q.z / 0.1) : 1;
  return fade === 0 ? ''
    : `<ellipse cx="${nf(q.x)}" cy="${nf(q.y)}" rx="${nf(P.r * w * (0.12 + 0.88 * z) * fade)}" ry="${nf(P.r * w * (0.7 + 0.3 * z) * fade)}" ${attrs}/>`;
}
function sphLine(P, pts) {
  let d = '', pen = false;
  for (let i = 0; i < pts.length; i++) {
    const q = proj(P, pts[i][0], pts[i][1]);
    if (q.z <= 0.02) { pen = false; continue; }
    d += (pen ? ' L' : ' M') + nf(q.x) + ' ' + nf(q.y);
    pen = true;
  }
  return d;
}
const latOf = R => (R() * 2 - 1) * 1.02;

function oceanFeats(P, o, a, p) {
  const R = P.R;
  const n0 = Math.max(1, Math.round((2 + R() * 3) * p.det));
  const deep = hsl(o.h, o.s * 0.85, Math.max(6, o.l - 28));
  let s = '';
  for (let i = 0; i < 3; i++) {
    s += sphBlob(P, R() * TAU, latOf(R) * 0.9, 0.09 + R() * 0.13, 0.07 + R() * 0.11, R, 0.3, `fill="${deep}" opacity=".14"`);
  }
  const masses = [];
  for (let i = 0; i < n0; i++) {
    const lon = R() * TAU, lat = latOf(R);
    const w = (0.13 + R() * 0.15) * (i === 0 ? 1.9 : 1);
    masses.push([lon, lat, w]);
    const lh = a.h + (R() * 20 - 10);
    s += sphBlob(P, lon, lat, w * 1.5, w * (0.85 + R() * 0.45), R, 0.26, `fill="${hsl(o.h, 58, 54)}" opacity=".26"`);
    const lobes = 3 + Math.floor(R() * 3 * p.det);
    for (let k = 0; k < lobes; k++) {
      const oa = R() * TAU, od = w * 0.5 * Math.sqrt(R());
      s += sphBlob(P, lon + Math.cos(oa) * od, lat + Math.sin(oa) * od * 0.8, w * (0.5 + R() * 0.5), w * (0.4 + R() * 0.4), R, 0.4, `fill="${hsl(lh, 34, 36)}"`);
    }
    s += sphBlob(P, lon, lat + w * 0.12, w * 0.9, w * (0.4 + R() * 0.3), R, 0.55, `fill="${hsl(lh + 7, 38, 45)}" opacity=".7"`);
  }
  const ni = Math.round((7 + R() * 8) * p.det);
  for (let i = 0; i < ni; i++) {
    const m = masses[Math.floor(R() * masses.length)];
    const oa = R() * TAU, od = m[2] * (1.5 + R() * 1.2);
    s += sphBlob(P, m[0] + Math.cos(oa) * od, m[1] + Math.sin(oa) * od * 0.8, 0.014 + R() * 0.03, 0.012 + R() * 0.024, R, 0.4, `fill="${hsl(a.h, 24, 34)}" opacity=".85"`);
  }
  if (p.caps) {
    /* a number (not just true) grows the caps: the upgrade has to be visible */
    const grow = typeof p.caps === 'number' ? Math.max(0.4, p.caps) : 1;
    s += poleCap(P.cx, P.cy, P.r, -1, R, grow);
    if (R() > 0.3 || grow > 1) s += poleCap(P.cx, P.cy, P.r, 1, R, grow);
  }
  if (p.clouds) {
    const C = { ...P, spin: P.loop ? P.spin + P.u * TAU : P.spin * 1.25 + 0.6 };
    const amount = typeof p.clouds === 'number' ? Math.max(0.4, p.clouds) : 1;
    const nc = Math.round((2 + R() * 3) * p.det * amount);
    for (let i = 0; i < nc; i++) {
      const dense = Math.min(1.9, amount);
      s += sphBlob(C, R() * TAU, latOf(R) * 0.95, 0.18 + R() * 0.24, 0.025 + R() * 0.035, R, 0.5, `fill="#fff" opacity="${((0.09 + R() * 0.11) * dense).toFixed(2)}"`);
    }
  }
  return s;
}

function gasFeats(P, o, a, p) {
  const R = P.R, cx = P.cx, cy = P.cy, r = P.r;
  const x0 = cx - r * 1.12, x1 = cx + r * 1.12;
  let s = '';
  // bands are latitude stripes, so their own rotation is invisible by nature —
  // the flow reads as a slow drift of the ruffled edges plus travelling eddies
  const bandPhase = P.loop ? P.u * TAU * 3 : P.spin * 2.2;
  const n = Math.max(6, Math.round((15 + R() * 8) * p.det));
  for (let i = 0; i < n; i++) {
    const t = (i + 0.5) / n;
    const y = cy - r * 0.98 + t * r * 1.96;
    const w = r * (0.05 + R() * 0.1) * (1 - Math.abs(t - 0.5) * 0.7);
    const l = 42 + Math.sin(t * 6.3 + R() * 2) * 12 + R() * 7;
    const hh = R() > 0.87 ? a.h : o.h;
    const col = hsl(hh + (R() * 14 - 7), o.s * 0.78, l);
    const ph = bandPhase + i * 0.7;
    s += `<path d="${wavy(x0, x1, y, r * 0.022, R, 9, ph)}" fill="none" stroke="${col}" stroke-width="${nf(w)}" stroke-opacity="${(0.35 + R() * 0.45).toFixed(2)}" stroke-linecap="round"/>`;
  }
  const yb = cy + (R() * 0.5 - 0.25) * r;
  s += `<path d="${wavy(x0, x1, yb, r * 0.02, R, 9, bandPhase + 2.1)}" fill="none" stroke="${hsl(a.h, a.s * 0.55, 80)}" stroke-width="${nf(r * 0.03)}" stroke-opacity=".45"/>`;
  const nsp = R() > 0.12 ? 3 + Math.round(R() * 3) : 0;
  for (let i = 0; i < nsp; i++) {
    const lon = R() * TAU, lat = latOf(R) * 0.75;
    const q = proj(P, lon, lat);
    const z = Math.max(q.z, 0);
    const fade = q.z < 0 ? Math.max(0, 1 + q.z / 0.1) : 1;
    const rx = r * (0.09 + R() * 0.15) * (0.12 + 0.88 * z) * fade;
    const ry = rx * (0.35 + 0.2 * R());
    const rot = -6 - R() * 12;
    if (fade === 0) continue;
    s += `<g transform="rotate(${nf(rot)} ${nf(q.x)} ${nf(q.y)})">
      <ellipse cx="${nf(q.x)}" cy="${nf(q.y)}" rx="${nf(rx)}" ry="${nf(ry)}" fill="${hsl(a.h, a.s * 0.75, 46)}" opacity=".8"/>
      <ellipse cx="${nf(q.x)}" cy="${nf(q.y)}" rx="${nf(rx * 0.55)}" ry="${nf(ry * 0.5)}" fill="${hsl(a.h, a.s * 0.5, 74)}" opacity=".65"/>
    </g>`;
  }
  return s;
}

function rockyFeats(P, o, a, C, p) {
  const R = P.R;
  let s = '';
  for (let i = 0; i < 4; i++) {
    const col = R() > 0.5 ? hsl(o.h, o.s * 0.9, 34) : hsl(o.h, o.s * 0.8, 58);
    s += sphBlob(P, R() * TAU, latOf(R), 0.3 + R() * 0.32, 0.25 + R() * 0.28, R, 0.32, `fill="${col}" opacity=".3"`);
  }
  const nsp = Math.round(170 * p.det);
  for (let i = 0; i < nsp; i++) {
    const w = (0.4 + R() * 1.3) / P.r;
    s += sphDot(P, R() * TAU, latOf(R) * 1.05, w, `fill="${R() > 0.5 ? '#000' : '#fff'}" opacity="${(0.06 + R() * 0.16).toFixed(2)}"`);
  }
  const ncr = Math.round(16 * p.det);
  for (let i = 0; i < ncr; i++) {
    const lon = R() * TAU, lat = latOf(R) * 0.98;
    const cr = 0.03 + R() * 0.07;
    const q = proj(P, lon, lat);
    const z = Math.max(q.z, 0);
    const fade = q.z < 0 ? Math.max(0, 1 + q.z / 0.1) : 1;
    const crx = P.r * cr * (0.12 + 0.88 * z) * fade, cry = P.r * cr * (0.7 + 0.3 * z) * fade;
    if (fade === 0) continue;
    s += `<g><ellipse cx="${nf(q.x)}" cy="${nf(q.y)}" rx="${nf(crx * 1.18)}" ry="${nf(cry * 1.18)}" fill="none" stroke="${hsl(o.h, o.s * 0.7, 74)}" stroke-opacity=".22" stroke-width="${nf(Math.max(0.5, P.r * cr * 0.14))}"/>
      <ellipse cx="${nf(q.x)}" cy="${nf(q.y)}" rx="${nf(crx)}" ry="${nf(cry)}" fill="${C.deep}" opacity=".3"/>
      <ellipse cx="${nf(q.x + crx * 0.2)}" cy="${nf(q.y + cry * 0.2)}" rx="${nf(crx * 0.66)}" ry="${nf(cry * 0.66)}" fill="${hsl(o.h, o.s * 0.5, 74)}" opacity=".3"/></g>`;
  }
  return s;
}

function bubblyFeats(P, o, a, p) {
  const R = P.R;
  let s = '';
  for (let i = 0; i < 5; i++) {
    s += sphBlob(P, R() * TAU, latOf(R), 0.25 + R() * 0.28, 0.2 + R() * 0.24, R, 0.3, `fill="${hsl(o.h, o.s * 0.8, R() > 0.5 ? 38 : 64)}" opacity=".22"`);
  }
  const n = Math.max(8, Math.round((26 + R() * 12) * p.det));
  for (let i = 0; i < n; i++) {
    const lon = R() * TAU, lat = latOf(R) * 0.95;
    const br = 0.05 + R() * 0.08;
    const hh = R() > 0.75 ? a.h : o.h + (R() * 20 - 10);
    const q = proj(P, lon, lat);
    const z = Math.max(q.z, 0);
    const fade = q.z < 0 ? Math.max(0, 1 + q.z / 0.1) : 1;
    const rx = P.r * br * (0.12 + 0.88 * z) * fade, ry = P.r * br * (0.7 + 0.3 * z) * fade;
    if (fade === 0) continue;
    s += `<g><ellipse cx="${nf(q.x + rx * 0.14)}" cy="${nf(q.y + ry * 0.14)}" rx="${nf(rx)}" ry="${nf(ry)}" fill="${hsl(hh, o.s * 0.8, 22)}" opacity=".45"/>
      <ellipse cx="${nf(q.x)}" cy="${nf(q.y)}" rx="${nf(rx)}" ry="${nf(ry)}" fill="${hsl(hh, o.s * 0.9, 57)}"/>
      <ellipse cx="${nf(q.x - rx * 0.3)}" cy="${nf(q.y - ry * 0.3)}" rx="${nf(rx * 0.5)}" ry="${nf(ry * 0.5)}" fill="#fff" opacity=".24"/></g>`;
  }
  return s;
}

function iceFeats(P, o, a, p) {
  const R = P.R;
  let s = '';
  for (let i = 0; i < 5; i++) {
    s += sphBlob(P, R() * TAU, latOf(R), 0.25 + R() * 0.28, 0.18 + R() * 0.24, R, 0.3, `fill="${hsl(o.h, 40, 86)}" opacity=".55"`);
  }
  const n = Math.round(4 * p.det);
  for (let i = 0; i < n; i++) {
    const pts = [];
    let lon = R() * TAU, lat = latOf(R) * 0.85;
    const steps = 9;
    for (let k = 0; k < steps; k++) {
      pts.push([lon, lat]);
      lon += 0.14 + R() * 0.12;
      lat += (R() - 0.5) * 0.16;
    }
    const d = sphLine(P, pts);
    const sw = nf(0.9 + R() * 1.3);
    if (d) s += `<path d="${d}" fill="none" stroke="${hsl(a.h, a.s * 0.9, 45)}" stroke-opacity=".5" stroke-width="${sw}"/>`;
  }
  return s;
}

function lavaFeats(P, o, a, p) {
  const R = P.R, r = P.r;
  let s = '';
  const n = Math.round(5 * p.det);
  for (let i = 0; i < n; i++) {
    const pts = [];
    let lon = R() * TAU, lat = latOf(R) * 0.85;
    const steps = 6 + Math.floor(R() * 6);
    for (let k = 0; k < steps; k++) {
      pts.push([lon, lat]);
      lon += (R() - 0.5) * 0.3 + 0.1;
      lat += (R() - 0.5) * 0.26;
    }
    const d = sphLine(P, pts);
    if (!d) continue;
    s += `<path d="${d}" fill="none" stroke="${hsl(a.h, 100, 48)}" stroke-opacity=".28" stroke-width="${nf(r * 0.05)}" stroke-linecap="round" stroke-linejoin="round"/>`;
    s += `<path d="${d}" fill="none" stroke="${hsl(a.h + 8, 100, 70)}" stroke-opacity=".9" stroke-width="${nf(r * 0.014 + 0.5)}" stroke-linecap="round" stroke-linejoin="round"/>`;
  }
  const nrocks = Math.round(9 * p.det);
  for (let i = 0; i < nrocks; i++) {
    s += sphBlob(P, R() * TAU, latOf(R) * 0.95, 0.1 + R() * 0.15, 0.08 + R() * 0.11, R, 0.35, 'fill="#0b0503" opacity=".5"');
  }
  return s;
}

/* ---------- rings & moon ---------- */
function ringMarkup(R, cx, cy, r, ring, k, t = 0, looped = false, u = 0) {
  let s = '';
  let rx = r * 1.29;
  let guard = 0;
  while (rx < r * 1.98 && guard++ < 44) {
    const w = r * (0.025 + R() * 0.075);
    const col = hsl(ring.h + (R() * 26 - 13), 24 + R() * 26, 54 + R() * 32);
    const baseOp = 0.14 + R() * 0.46;
    const shimmer = 0.72 + 0.28 * Math.sin((looped ? u * TAU : t * 1.4) + R() * TAU + rx * 1.6);
    s += `<ellipse cx="${nf(cx)}" cy="${nf(cy)}" rx="${nf(rx)}" ry="${nf(rx * k)}" fill="none" stroke="${col}" stroke-opacity="${Math.min(1, baseOp * shimmer).toFixed(2)}" stroke-width="${nf(w)}"/>`;
    rx += w * 0.8 + R() * r * 0.024;
  }
  return s;
}

function moonMarkup(id, x, y, mr, o, R) {
  const craters = 4 + Math.floor(R() * 4);
  let c = '';
  for (let i = 0; i < craters; i++) {
    const a = R() * TAU, d = Math.sqrt(R()) * mr * 0.75;
    const cr = mr * (0.1 + R() * 0.16);
    c += `<circle cx="${nf(x + Math.cos(a) * d)}" cy="${nf(y + Math.sin(a) * d)}" r="${nf(cr)}" fill="${hsl(o.h, 6, 34)}" opacity=".33"/>
      <circle cx="${nf(x + Math.cos(a) * d + cr * 0.25)}" cy="${nf(y + Math.sin(a) * d + cr * 0.25)}" r="${nf(cr * 0.6)}" fill="${hsl(o.h, 6, 80)}" opacity=".3"/>`;
  }
  return `<clipPath id="${id}-mclip"><circle cx="${nf(x)}" cy="${nf(y)}" r="${nf(mr)}"/></clipPath>
  <circle cx="${nf(x)}" cy="${nf(y)}" r="${nf(mr)}" fill="url(#${id}-mbody)"/>
  <g clip-path="url(#${id}-mclip)">${c}</g>
  <circle cx="${nf(x)}" cy="${nf(y)}" r="${nf(mr)}" fill="url(#${id}-mshade)"/>`;
}

/* ---------- planet ---------- */
/* ids must be unique per call: several planets on one page would otherwise share
   gradients and clip paths, and the smaller planet gets the bigger one's mask */
let planetUid = 0;

function renderPlanet(p, t = 0) {
  const S = p.size;
  const R = mulberry32(hashSeed(p.seed));
  const cx = S / 2, cy = S / 2;
  const id = 'pp' + (planetUid++).toString(36);

  const o = hexToHsl(p.c1), a = hexToHsl(p.c2);
  const oSat = clamp(o.s, 14, 88);
  const mid = clamp(o.l, 26, 66);
  const C = {
    light: hsl(o.h, oSat, Math.min(90, mid + 19)),
    mid: hsl(o.h, oSat, mid),
    dark: hsl(o.h, oSat * 0.95, Math.max(8, mid - 22)),
    deep: hsl(o.h, oSat * 0.9, Math.max(5, mid - 32)),
    atmo: hsl(o.h, Math.min(92, oSat + 18), 66),
  };

  /* fit the whole composition (rings, moon, glow) inside the canvas */
  const ringK = p.ringTilt;
  const moonAng = ((p.moonAngle + t * (p.moonSpeed || 0)) * Math.PI) / 180;
  const moonOrbitK = 1.86;
  let extent = 1.26;
  if (p.rings) extent = Math.max(extent, 2.0);
  if (p.moon) extent = Math.max(extent, moonOrbitK + p.moonSize * 1.95);

  const r = ((S / 2 - S * 0.012) / extent) * p.scale;

  const looped = p.loopT > 0;
  const u = looped ? t / p.loopT : 0;
  const spin = ((p.spin || 0) + (p.spinSpeed || 0) * t) * Math.PI / 180;
  const P = { R, cx, cy, r, spin, time: t, loop: looped, u };

  let feats = '';
  if (p.type === 'ocean') feats = oceanFeats(P, o, a, p);
  else if (p.type === 'gas') feats = gasFeats(P, o, a, p);
  else if (p.type === 'rocky') feats = rockyFeats(P, o, a, C, p);
  else if (p.type === 'bubbly') feats = bubblyFeats(P, o, a, p);
  else if (p.type === 'ice') feats = iceFeats(P, o, a, p);
  else if (p.type === 'lava') feats = lavaFeats(P, o, a, p);

  const blur = p.type === 'gas' ? r * 0.02 : p.type === 'ocean' ? r * 0.006 : p.type === 'bubbly' ? r * 0.004 : 0;

  let rings = '';
  if (p.rings) {
    const rr = mulberry32((hashSeed(p.seed) + 5150) >>> 0);
    rings = ringMarkup(rr, cx, cy, r, hexToHsl(p.ringColor), ringK, t, looped, u);
  }

  let moonBack = '', moonFront = '';
  if (p.moon) {
    const mr = r * p.moonSize;
    const mx = cx + Math.cos(moonAng) * r * moonOrbitK;
    const my = cy + Math.sin(moonAng) * r * moonOrbitK * 0.42;
    const m = moonMarkup(id, mx, my, mr, o, R);
    if (Math.sin(moonAng) < 0) moonBack = m; else moonFront = m;
  }

  const axis = `rotate(${nf(p.axisTilt)} ${cx} ${cy})`;
  const front = p.rings
    ? `<clipPath id="${id}-front"><rect x="${nf(cx - S)}" y="${nf(cy)}" width="${nf(S * 2)}" height="${nf(S)}"/></clipPath>`
    : '';

  const glowOp = p.glow * 0.62 * (1 + 0.38 * Math.sin(looped ? u * TAU * 2 : t * 0.85));

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${S}" height="${S}" viewBox="0 0 ${S} ${S}">
  <defs>
    <radialGradient id="${id}-body" cx="0.38" cy="0.32" r="0.75">
      <stop offset="0" stop-color="${C.light}"/>
      <stop offset="0.5" stop-color="${C.mid}"/>
      <stop offset="1" stop-color="${C.dark}"/>
    </radialGradient>
    <radialGradient id="${id}-shade" cx="0.34" cy="0.28" r="0.8">
      <stop offset="0.45" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#02040c" stop-opacity="0.62"/>
    </radialGradient>
    <radialGradient id="${id}-glow" cx="0.5" cy="0.5" r="0.5">
      <stop offset="0.6" stop-color="${C.atmo}" stop-opacity="0"/>
      <stop offset="0.79" stop-color="${C.atmo}" stop-opacity="${glowOp.toFixed(2)}"/>
      <stop offset="1" stop-color="${C.atmo}" stop-opacity="0"/>
    </radialGradient>
    <radialGradient id="${id}-mbody" cx="0.38" cy="0.32" r="0.75">
      <stop offset="0" stop-color="${hsl(o.h, 8, 78)}"/>
      <stop offset="0.55" stop-color="${hsl(o.h, 8, 58)}"/>
      <stop offset="1" stop-color="${hsl(o.h, 8, 34)}"/>
    </radialGradient>
    <radialGradient id="${id}-mshade" cx="0.34" cy="0.28" r="0.8">
      <stop offset="0.45" stop-color="#000" stop-opacity="0"/>
      <stop offset="1" stop-color="#02040c" stop-opacity="0.6"/>
    </radialGradient>
    <clipPath id="${id}-clip"><circle cx="${cx}" cy="${cy}" r="${nf(r)}"/></clipPath>
    ${blur ? `<filter id="${id}-soft" filterUnits="userSpaceOnUse" x="0" y="0" width="${S}" height="${S}"><feGaussianBlur stdDeviation="${nf(blur)}"/></filter>` : ''}
    ${front}
  </defs>
  <circle cx="${cx}" cy="${cy}" r="${nf(r * 1.24)}" fill="url(#${id}-glow)"/>
  ${moonBack}
  ${p.rings ? `<g transform="${axis}">${rings}</g>` : ''}
  <circle cx="${cx}" cy="${cy}" r="${nf(r)}" fill="url(#${id}-body)"/>
  <g clip-path="url(#${id}-clip)"><g transform="${axis}">${blur ? `<g filter="url(#${id}-soft)">${feats}</g>` : feats}</g></g>
  <circle cx="${cx}" cy="${cy}" r="${nf(r)}" fill="url(#${id}-shade)"/>
  <circle cx="${cx}" cy="${cy}" r="${nf(r - 0.5)}" fill="none" stroke="${C.atmo}" stroke-opacity=".35" stroke-width="${nf(r * 0.014)}"/>
  ${p.rings ? `<g transform="${axis}"><g clip-path="url(#${id}-front)">${rings}</g></g>` : ''}
  ${moonFront}
</svg>`;
}

/* ---------- presets & params ---------- */
const TYPES = {
  ocean: ['#2f6fb0', '#4f7a3a'],
  gas: ['#7a5bb0', '#e2a06a'],
  rocky: ['#8a8478', '#5f5a52'],
  bubbly: ['#c45a9a', '#78cfa0'],
  ice: ['#b9d8e6', '#4f93b0'],
  lava: ['#4a2a22', '#ff7a2a'],
};

const DEFAULTS = {
  seed: 'planet', type: 'ocean', c1: '#2f6fb0', c2: '#4f7a3a',
  size: 512, scale: 1, det: 1, axisTilt: 0, glow: 0.3,
  rings: false, ringTilt: 0.3, ringColor: '#cfc3a8',
  moon: false, moonAngle: 35, moonSize: 0.16,
  caps: true, clouds: true,
  spin: 0, spinSpeed: 6, moonSpeed: 4,
};

const hex2 = n => Math.round(clamp(n, 0, 255)).toString(16).padStart(2, '0');
function hslHex(h, s, l) {
  s = clamp(s, 0, 100) / 100; l = clamp(l, 0, 100) / 100;
  const k = n => (n + h / 30) % 12;
  const a = s * Math.min(l, 1 - l);
  const f = n => l - a * Math.max(-1, Math.min(k(n) - 3, Math.min(9 - k(n), 1)));
  return '#' + hex2(f(0) * 255) + hex2(f(8) * 255) + hex2(f(4) * 255);
}

// locked holds UI element ids ('tilt' is p.axisTilt); size is never randomized.
function randomParams(base = DEFAULTS, locked = new Set()) {
  const p = { ...base };
  const rnd = (a, b) => a + Math.random() * (b - a);
  const pick = arr => arr[Math.floor(Math.random() * arr.length)];

  p.type = locked.has('type') ? p.type : pick(Object.keys(TYPES));
  const o = hexToHsl(TYPES[p.type][0]);
  if (!locked.has('c1')) p.c1 = hslHex(o.h + rnd(-22, 22), o.s + rnd(-12, 14), o.l + rnd(-8, 10));
  if (!locked.has('c2')) p.c2 = hslHex(o.h + (Math.random() < 0.5 ? -1 : 1) * rnd(80, 240), rnd(22, 62), rnd(28, 56));

  if (!locked.has('seed')) p.seed = Math.random().toString(36).slice(2, 8);
  if (!locked.has('scale')) p.scale = rnd(0.55, 1);
  if (!locked.has('det')) p.det = rnd(0.5, 1.6);
  if (!locked.has('tilt')) p.axisTilt = rnd(-45, 45);
  if (!locked.has('glow')) p.glow = rnd(0, 0.8);
  if (!locked.has('rings')) p.rings = Math.random() < 0.5;
  if (!locked.has('ringTilt')) p.ringTilt = rnd(0.12, 0.52);
  if (!locked.has('ringColor')) p.ringColor = hslHex(rnd(0, 360), rnd(6, 30), rnd(60, 88));
  if (!locked.has('moon')) p.moon = Math.random() < 0.45;
  if (!locked.has('moonAngle')) p.moonAngle = rnd(0, 359);
  if (!locked.has('moonSize')) p.moonSize = rnd(0.08, 0.26);
  if (!locked.has('caps')) p.caps = Math.random() < 0.7;
  if (!locked.has('clouds')) p.clouds = Math.random() < 0.7;
  return p;
}

if (typeof module !== 'undefined') module.exports = { renderPlanet, randomParams, TYPES, DEFAULTS };
