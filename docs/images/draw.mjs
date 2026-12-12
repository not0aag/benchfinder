// Draws the README pictures into docs/images/. No dependencies:
//   node docs/images/draw.mjs
//
// The state diagram is read from the transitions migration and checked against
// packages/domain, so it can't drift from what Postgres enforces. Marker colours
// come from the map screen. The zoom
// figure runs the same grid rule as compute_bench_min_zoom() on made-up points.

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const root = join(here, '..', '..');

const BG = '#16171b';
const PANEL = '#202126';
const EDGE = '#34363d';
const TEXT = '#e6e6e6';
const MUTED = '#9a9ca3';
const FONT = "Inter, -apple-system, 'Segoe UI', Helvetica, Arial, sans-serif";
const MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";

// Marker colours, read from the bench-circles layer of the map screen.
function markerColours() {
  const tsx = readFileSync(join(root, 'apps/mobile/src/features/map/MapScreen.tsx'), 'utf8');
  const start = tsx.indexOf("'circle-color'");
  const block = tsx.slice(start, tsx.indexOf('}}', start));
  const out = {};
  for (const m of block.matchAll(/'(\w+)',\s*'(#[0-9a-fA-F]{6})'/g)) out[m[1]] = m[2];
  for (const s of ['unconfirmed', 'community', 'confirmed', 'verified', 'disputed']) {
    if (!out[s]) throw new Error(`no marker colour for ${s} in MapScreen.tsx`);
  }
  return out;
}
const STATE_COLOR = markerColours();

const esc = (s) => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const r1 = (n) => Math.round(n * 10) / 10;

function svg(width, height, label, body) {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="${width}" height="${height}" role="img" aria-label="${esc(label)}">
<rect width="${width}" height="${height}" fill="${BG}"/>
${body}
</svg>
`;
}

function text(
  x,
  y,
  s,
  { size = 16, fill = TEXT, weight = 400, anchor = 'start', mono = false } = {},
) {
  const family = mono ? MONO : FONT;
  return `<text x="${r1(x)}" y="${r1(y)}" font-family="${family}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;
}

function marker(x, y, color, r = 7) {
  return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r}" fill="${color}" stroke="#ffffff" stroke-width="${r * 0.3}"/>`;
}

// mulberry32: small seeded generator so the pictures are the same on every run.
function rng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function gauss(rand) {
  const u = Math.max(rand(), 1e-12);
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rand());
}

// ---------------------------------------------------------------- transitions

function transitionsFromSql() {
  const sql = readFileSync(
    join(root, 'supabase/migrations/20260728120400_transitions.sql'),
    'utf8',
  );
  const out = {};
  for (const m of sql.matchAll(/when '(\w+)'\s+then p_to in \(([^)]*)\)/g)) {
    out[m[1]] = [...m[2].matchAll(/'(\w+)'/g)].map((x) => x[1]);
  }
  return out;
}

function transitionsFromDomain() {
  const ts = readFileSync(join(root, 'packages/domain/src/verificationState.ts'), 'utf8');
  const block = ts.slice(ts.indexOf('ALLOWED_TRANSITIONS'));
  const out = {};
  for (const m of block.matchAll(/(\w+): \[([^\]]*)\]/g)) {
    out[m[1]] = [...m[2].matchAll(/'(\w+)'/g)].map((x) => x[1]);
  }
  return out;
}

function drawStates() {
  const allowed = transitionsFromSql();
  const domain = transitionsFromDomain();
  if (JSON.stringify(allowed) !== JSON.stringify(domain)) {
    throw new Error('transitions migration and packages/domain disagree');
  }
  const states = Object.keys(allowed);
  if (states.length !== 5) throw new Error(`expected 5 states, found ${states.length}`);

  const W = 1280;
  const H = 620;
  const top = ['unconfirmed', 'community', 'confirmed', 'verified'];
  const nodeW = 210;
  const nodeH = 62;
  const topY = 300;
  const pos = {};
  top.forEach((s, i) => (pos[s] = { x: 175 + i * 310, y: topY }));
  pos.disputed = { x: W / 2, y: 510 };

  const notes = {
    unconfirmed: 'new or imported, on the map at once',
    community: 'people nearby confirmed it',
    confirmed: 'more people confirmed it',
    verified: 'an admin checked it in person',
    disputed: '2 independent "not there" reports',
  };

  const parts = [];
  parts.push(`<defs>
<marker id="head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 1L10 5L0 9z" fill="${MUTED}"/></marker>
<marker id="headred" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto-start-reverse"><path d="M0 1L10 5L0 9z" fill="${STATE_COLOR.disputed}"/></marker>
</defs>`);
  parts.push(
    text(60, 62, 'How a bench moves between verification states', { size: 30, weight: 700 }),
  );
  parts.push(
    text(
      60,
      94,
      'Arrows are the pairs verification_transition_allowed() accepts. Anything else raises an error in Postgres.',
      { size: 17, fill: MUTED },
    ),
  );

  const drawn = new Set();
  const edges = [];
  for (const from of states) {
    for (const to of allowed[from]) {
      const key = [from, to].sort().join('|');
      if (drawn.has(key)) continue;
      drawn.add(key);
      const both = allowed[to].includes(from);
      edges.push({ from, to, both });
    }
  }

  for (const e of edges) {
    const a = pos[e.from];
    const b = pos[e.to];
    const touchesDisputed = e.from === 'disputed' || e.to === 'disputed';
    if (touchesDisputed) {
      const t = e.from === 'disputed' ? a : b;
      const s = e.from === 'disputed' ? b : a;
      const x1 = s.x + (t.x - s.x) * 0.08;
      const y1 = s.y + nodeH / 2 + 40;
      const x2 = t.x + (s.x - t.x) * 0.12;
      const y2 = t.y - nodeH / 2 - 4;
      const ends = e.both
        ? 'marker-start="url(#headred)" marker-end="url(#headred)"'
        : 'marker-end="url(#headred)"';
      parts.push(
        `<line x1="${r1(x1)}" y1="${r1(y1)}" x2="${r1(x2)}" y2="${r1(y2)}" stroke="${STATE_COLOR.disputed}" stroke-opacity="0.75" stroke-width="2" ${ends}/>`,
      );
      continue;
    }
    const [l, r] = a.x < b.x ? [a, b] : [b, a];
    const forward = a.x < b.x;
    const ends = e.both
      ? 'marker-start="url(#head)" marker-end="url(#head)"'
      : forward
        ? 'marker-end="url(#head)"'
        : 'marker-start="url(#head)"';
    const gap = Math.round((r.x - l.x) / 310);
    if (gap === 1) {
      parts.push(
        `<line x1="${l.x + nodeW / 2 + 4}" y1="${l.y}" x2="${r.x - nodeW / 2 - 4}" y2="${r.y}" stroke="${MUTED}" stroke-width="2" ${ends}/>`,
      );
    } else {
      // a cubic's peak sits at 3/4 of its control offset
      const lift = gap === 2 ? 62 : 118;
      const x1 = l.x + (gap === 2 ? 50 : -30);
      const x2 = r.x + (gap === 2 ? -50 : 30);
      const y = l.y - nodeH / 2 - 4;
      const cy = y - lift / 0.75;
      parts.push(
        `<path d="M${x1} ${y} C${x1} ${r1(cy)} ${x2} ${r1(cy)} ${x2} ${y}" fill="none" stroke="${MUTED}" stroke-width="2" ${ends}/>`,
      );
    }
  }

  for (const s of states) {
    const p = pos[s];
    const x = p.x - nodeW / 2;
    const y = p.y - nodeH / 2;
    const stroke = s === 'disputed' ? STATE_COLOR.disputed : EDGE;
    parts.push(
      `<rect x="${x}" y="${y}" width="${nodeW}" height="${nodeH}" rx="12" fill="${PANEL}" stroke="${stroke}" stroke-width="2"/>`,
    );
    parts.push(marker(x + 30, p.y, STATE_COLOR[s], 9));
    parts.push(text(x + 52, p.y + 7, s, { size: 20, weight: 600, mono: true }));
    const below = p.y + nodeH / 2 + 26;
    parts.push(text(p.x, below, notes[s], { size: 15, fill: MUTED, anchor: 'middle' }));
  }
  parts.push(
    text(W / 2 + nodeW / 2 + 24, pos.disputed.y + 6, 'a moderator puts it back in any state', {
      size: 15,
      fill: MUTED,
    }),
  );

  return svg(W, H, 'Verification state diagram for BenchFinder benches', parts.join('\n'));
}

// ------------------------------------------------------------------- pipeline

function box(x, y, w, h, title, lines, { dashed = false, accent = EDGE, mono = true } = {}) {
  const dash = dashed ? ' stroke-dasharray="7 6"' : '';
  const out = [
    `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="12" fill="${PANEL}" stroke="${accent}" stroke-width="2"${dash}/>`,
    text(x + 18, y + 32, title, { size: 18, weight: 600, mono }),
  ];
  lines.forEach((l, i) => out.push(text(x + 18, y + 58 + i * 22, l, { size: 15, fill: MUTED })));
  return out.join('\n');
}

function arrow(x1, y1, x2, y2, { label, dashed = false, labelDy = -10 } = {}) {
  const dash = dashed ? ' stroke-dasharray="7 6"' : '';
  const out = [
    `<line x1="${x1}" y1="${y1}" x2="${x2}" y2="${y2}" stroke="${MUTED}" stroke-width="2"${dash} marker-end="url(#head)"/>`,
  ];
  if (label) {
    out.push(
      text((x1 + x2) / 2, (y1 + y2) / 2 + labelDy, label, {
        size: 14,
        fill: MUTED,
        anchor: 'middle',
      }),
    );
  }
  return out.join('\n');
}

function drawPipeline() {
  const W = 1280;
  const H = 660;
  const p = [];
  p.push(
    `<defs><marker id="head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="8" markerHeight="8" orient="auto"><path d="M0 1L10 5L0 9z" fill="${MUTED}"/></marker></defs>`,
  );
  p.push(
    text(60, 62, 'Where a bench comes from and how it reaches the map', { size: 30, weight: 700 }),
  );
  p.push(
    text(60, 94, 'The phone never downloads benches as rows for the map. It asks for tiles.', {
      size: 17,
      fill: MUTED,
    }),
  );

  // ODbL zone
  p.push(
    `<rect x="40" y="128" width="760" height="190" rx="16" fill="none" stroke="#3b82f6" stroke-opacity="0.45" stroke-width="2" stroke-dasharray="4 6"/>`,
  );
  p.push(text(60, 156, 'OpenStreetMap side (ODbL)', { size: 15, fill: '#6ea8fe', weight: 600 }));
  p.push(
    box(60, 176, 200, 120, 'OpenStreetMap', ['amenity=bench', 'nodes and ways'], { mono: false }),
  );
  p.push(
    box(310, 176, 230, 120, 'osm-import', ['Overpass query by bbox', 'maps tags, unknown = null']),
  );
  p.push(box(590, 176, 190, 120, 'osm_features', ['raw OSM, verbatim', 'no client writes']));
  p.push(arrow(262, 236, 306, 236));
  p.push(arrow(542, 236, 586, 236));

  // bf_benches
  p.push(
    box(520, 400, 260, 120, 'bf_benches', ['origin, source_osm_id', 'status, verification_state']),
  );
  p.push(arrow(685, 300, 685, 396));
  p.push(text(697, 350, 'promoted, keeps', { size: 14, fill: MUTED }));
  p.push(text(697, 368, 'source_osm_id', { size: 14, fill: MUTED, mono: true }));

  // planned submission path
  p.push(box(60, 400, 200, 120, 'Phone', ['someone at the bench'], { mono: false, dashed: true }));
  p.push(
    box(
      300,
      400,
      180,
      120,
      'submit RPC',
      ['proximity, rate and', 'duplicate checks', '(not built yet)'],
      { dashed: true },
    ),
  );
  p.push(arrow(262, 460, 296, 460, { dashed: true }));
  p.push(arrow(482, 460, 516, 460, { dashed: true }));

  // thinning
  p.push(box(500, 552, 300, 76, 'compute_bench_min_zoom()', ['sets min_zoom after each import']));
  p.push(arrow(650, 550, 650, 524));

  // tile path
  p.push(box(860, 176, 380, 100, 'bench_tile(z, x, y)', ['ST_AsMVT, published benches only']));
  p.push(
    box(860, 318, 380, 100, 'GET /tiles/benches/z/x/y.mvt', ['edge function, cacheable, no auth']),
  );
  p.push(
    box(860, 460, 380, 100, 'MapLibre circle layer', ['one colour per verification state'], {
      mono: false,
    }),
  );
  p.push(arrow(782, 430, 856, 236));
  p.push(arrow(1050, 278, 1050, 314));
  p.push(arrow(1050, 420, 1050, 456));

  return svg(
    W,
    H,
    'BenchFinder data pipeline from OpenStreetMap and the phone to vector tiles',
    p.join('\n'),
  );
}

// ----------------------------------------------------------------------- zoom

// compute_bench_min_zoom(), line for line: every bench starts at 14, then for
// each level from 13 down to 10 keep the lowest id in each grid cell among the
// benches that survived the level above.
function thin(points) {
  const minZoom = points.map(() => 14);
  for (let lvl = 13; lvl >= 10; lvl--) {
    const cell = 360 / (2 ** lvl * 4);
    const keep = new Map();
    points.forEach((pt, id) => {
      if (minZoom[id] !== lvl + 1) return;
      const key = `${Math.round(pt.lon / cell)},${Math.round(pt.lat / cell)}`;
      if (!keep.has(key)) keep.set(key, id);
    });
    for (const id of keep.values()) minZoom[id] = lvl;
  }
  return minZoom;
}

function drawZoom() {
  // Halton Region import box from tools/osm-import/src/regions.ts.
  const [south, west, north, east] = [43.28, -80.16, 43.76, -79.54];
  const towns = [
    { lat: 43.45, lon: -79.69, n: 1100, s: 0.045 },
    { lat: 43.36, lon: -79.8, n: 950, s: 0.04 },
    { lat: 43.52, lon: -79.88, n: 450, s: 0.025 },
    { lat: 43.65, lon: -79.92, n: 250, s: 0.018 },
    { lat: 43.63, lon: -80.04, n: 113, s: 0.01 },
  ];
  const rand = rng(2863);
  const points = [];
  for (const t of towns) {
    for (let i = 0; i < t.n; i++) {
      let lat;
      let lon;
      do {
        lat = t.lat + gauss(rand) * t.s * 0.75;
        lon = t.lon + gauss(rand) * t.s;
      } while (!(lat > south && lat < north && lon > west && lon < east));
      points.push({ lat, lon });
    }
  }
  const minZoom = thin(points);

  const W = 1280;
  const H = 500;
  const levels = [14, 13, 12, 11, 10];
  const pw = 228;
  const kx = Math.cos((((south + north) / 2) * Math.PI) / 180);
  const ph = Math.round((pw * (north - south)) / ((east - west) * kx));
  const x0 = 40;
  const gapX = 16;
  const y0 = 184;
  const parts = [];
  parts.push(
    text(60, 62, 'Fewer benches as you zoom out, and the ones you see stay put', {
      size: 30,
      weight: 700,
    }),
  );
  parts.push(
    text(
      60,
      94,
      `${points.length.toLocaleString('en-US')} made-up points in the Halton import box, thinned by the same grid rule as compute_bench_min_zoom().`,
      { size: 17, fill: MUTED },
    ),
  );
  parts.push(
    text(
      60,
      118,
      'Each zoom keeps one bench per grid cell, picked from the benches the closer zoom kept.',
      {
        size: 17,
        fill: MUTED,
      },
    ),
  );

  levels.forEach((z, i) => {
    const px = x0 + i * (pw + gapX);
    const proj = (pt) => [
      px + ((pt.lon - west) / (east - west)) * pw,
      y0 + ((north - pt.lat) / (north - south)) * ph,
    ];
    parts.push(
      `<clipPath id="p${z}"><rect x="${px}" y="${y0}" width="${pw}" height="${ph}" rx="10"/></clipPath>`,
    );
    parts.push(`<rect x="${px}" y="${y0}" width="${pw}" height="${ph}" rx="10" fill="${PANEL}"/>`);
    if (z < 14) {
      const cell = 360 / (2 ** z * 4);
      const lines = [];
      for (let k = Math.ceil(west / cell - 0.5); (k + 0.5) * cell < east; k++) {
        const lon = (k + 0.5) * cell;
        if (lon <= west) continue;
        const x = px + ((lon - west) / (east - west)) * pw;
        lines.push(`M${r1(x)} ${y0}V${y0 + ph}`);
      }
      for (let k = Math.ceil(south / cell - 0.5); (k + 0.5) * cell < north; k++) {
        const lat = (k + 0.5) * cell;
        if (lat <= south) continue;
        const y = y0 + ((north - lat) / (north - south)) * ph;
        lines.push(`M${px} ${r1(y)}H${px + pw}`);
      }
      parts.push(
        `<path d="${lines.join('')}" stroke="#ffffff" stroke-opacity="${z >= 12 ? 0.05 : 0.09}" stroke-width="1"/>`,
      );
    }
    const shown = points.filter((_, id) => minZoom[id] <= z);
    const r = z === 14 ? 1.3 : z === 13 ? 2 : 3;
    const dots = shown.map((pt) => {
      const [x, y] = proj(pt);
      return `<circle cx="${r1(x)}" cy="${r1(y)}" r="${r}"/>`;
    });
    parts.push(
      `<g clip-path="url(#p${z})" fill="${STATE_COLOR.unconfirmed}" fill-opacity="${z === 14 ? 0.8 : 1}">${dots.join('')}</g>`,
    );
    parts.push(
      text(px, y0 - 16, `zoom ${z}${z === 10 ? ' and out' : ''}`, { size: 18, weight: 600 }),
    );
    parts.push(
      text(px, y0 + ph + 30, `${shown.length.toLocaleString('en-US')} shown`, {
        size: 17,
        weight: 600,
      }),
    );
    const note = z === 14 ? 'every bench' : `cell ${(360 / (2 ** z * 4)).toFixed(3)}°`;
    parts.push(text(px, y0 + ph + 54, note, { size: 15, fill: MUTED }));
  });

  // A bench kept at zoom z is also kept at every closer zoom.
  for (let z = 10; z < 14; z++) {
    points.forEach((_, id) => {
      if (minZoom[id] <= z && !(minZoom[id] <= z + 1)) throw new Error('sample not nested');
    });
  }

  return {
    svg: svg(W, H, 'Bench thinning by zoom level, five panels', parts.join('\n')),
    counts: levels.map((z) => [z, points.filter((_, id) => minZoom[id] <= z).length]),
    total: points.length,
  };
}

// --------------------------------------------------------------------- banner

function drawBanner() {
  const W = 1280;
  const H = 360;
  const rand = rng(7);
  const p = [];
  p.push(
    `<defs><radialGradient id="glow" cx="0.78" cy="0.45" r="0.55"><stop offset="0" stop-color="#f59e0b" stop-opacity="0.16"/><stop offset="1" stop-color="#f59e0b" stop-opacity="0"/></radialGradient></defs>`,
  );
  p.push(`<rect width="${W}" height="${H}" fill="url(#glow)"/>`);

  // tile grid on the right, like z/x/y squares
  const tiles = [];
  for (let x = 600; x <= W; x += 120) tiles.push(`M${x} 0V${H}`);
  for (let y = 0; y <= H; y += 120) tiles.push(`M600 ${y}H${W}`);
  p.push(`<path d="${tiles.join('')}" stroke="#ffffff" stroke-opacity="0.06" stroke-width="1"/>`);

  // a few streets
  const streets = [
    'M600 250 C760 230 860 150 1040 140 S1220 90 1280 80',
    'M700 360 C730 280 780 200 820 120 S880 20 900 0',
    'M960 360 C980 290 1020 230 1100 200 S1230 170 1280 175',
    'M600 90 C700 100 800 80 900 95 S1100 130 1280 120',
  ];
  for (const d of streets) {
    p.push(
      `<path d="${d}" fill="none" stroke="#ffffff" stroke-opacity="0.12" stroke-width="6" stroke-linecap="round"/>`,
    );
  }

  // markers in the map's colours, mostly unconfirmed like a fresh import
  const weights = [
    ['unconfirmed', 0.55],
    ['community', 0.15],
    ['confirmed', 0.13],
    ['verified', 0.12],
    ['disputed', 0.05],
  ];
  const placed = [];
  while (placed.length < 40) {
    const x = 730 + rand() * 520;
    const y = 24 + rand() * (H - 48);
    if (placed.some(([px, py]) => Math.hypot(px - x, py - y) < 34)) continue;
    placed.push([x, y]);
    let u = rand();
    let state = 'unconfirmed';
    for (const [s, w] of weights) {
      if (u < w) {
        state = s;
        break;
      }
      u -= w;
    }
    p.push(marker(x, y, STATE_COLOR[state], 6 + rand() * 3));
  }

  // bench
  const bx = 84;
  const by = 222;
  p.push(`<g stroke="${TEXT}" stroke-width="5" stroke-linecap="round" fill="none" opacity="0.9">
<path d="M${bx} ${by}H${bx + 124}" stroke-width="9"/>
<path d="M${bx + 10} ${by - 58}H${bx + 114}"/><path d="M${bx + 10} ${by - 38}H${bx + 114}"/>
<path d="M${bx + 20} ${by - 70}V${by}"/><path d="M${bx + 104} ${by - 70}V${by}"/>
<path d="M${bx + 14} ${by}V${by + 40}"/><path d="M${bx + 110} ${by}V${by + 40}"/>
</g>`);

  p.push(text(240, 178, 'BenchFinder', { size: 68, weight: 800 }));
  p.push(text(244, 222, 'Find a good place to sit.', { size: 28, fill: MUTED }));
  p.push(
    text(244, 262, 'Expo  ·  MapLibre  ·  PostGIS vector tiles  ·  OpenStreetMap', {
      size: 18,
      fill: MUTED,
    }),
  );
  return svg(W, H, 'BenchFinder: find a good place to sit', p.join('\n'));
}

// ---------------------------------------------------------------------- write

const zoom = drawZoom();
const files = {
  'banner.svg': drawBanner(),
  'states.svg': drawStates(),
  'pipeline.svg': drawPipeline(),
  'zoom.svg': zoom.svg,
};
for (const [name, body] of Object.entries(files)) {
  writeFileSync(join(here, name), body);
  console.log(`wrote docs/images/${name}`);
}
console.log(
  `zoom thinning, ${zoom.total} points: ${zoom.counts.map(([z, n]) => `z${z} ${n}`).join(', ')}`,
);
