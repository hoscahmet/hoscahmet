// Draws every profile card (light + dark) into profile/cards/ and writes README.md.
import { readFile, writeFile, mkdir, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import * as simpleIcons from 'simple-icons';
import subsetFont from 'subset-font';

const dir = new URL('.', import.meta.url);
const cfg = JSON.parse(await readFile(new URL('config.json', dir), 'utf8'));

// Fontsource splits each weight into latin + latin-ext files; both are embedded with unicode-range so ş/ğ/İ render too.
const fontsource = (pkg, file) => readFile(new URL(`../node_modules/@fontsource/${pkg}/files/${file}`, dir));
const FAMILIES = { m: ['jetbrains-mono', 'jetbrains-mono', 'ui-monospace,SFMono-Regular,Menlo,monospace'], s: ['fraunces', 'fraunces', 'Georgia,serif'] };
const RANGES = { latin: 'U+0000-00FF,U+2000-22FF', 'latin-ext': 'U+0100-02FF' };
const fonts = {};
for (const [f, [pkg, prefix]] of Object.entries(FAMILIES)) for (const w of f === 'm' ? [400, 700] : [400, 600]) for (const sub of Object.keys(RANGES)) {
  fonts[`${f}${w}${sub}`] = await fontsource(pkg, `${prefix}-${sub}-${w}-normal.woff2`);
}

// ---------- helpers ----------
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const charW = size => size * 0.6; // JetBrains Mono advance is 600/1000 em

const iconList = Object.values(simpleIcons).filter(i => i && i.path && i.title);
function brand(name) {
  const n = name.toLowerCase();
  return iconList.find(i => i.title.toLowerCase() === n || i.slug === n)
    || iconList.find(i => i.title.toLowerCase() === n.replace(/\d+$/, '')); // "CSS3" -> "CSS"
}
const LINE = { // 24x24 line icons for logos simple-icons does not have
  globe: 'M3 12a9 9 0 1 0 18 0a9 9 0 1 0-18 0M12 3c-4.5 5-4.5 13 0 18M12 3c4.5 5 4.5 13 0 18M3 12h18',
  linkedin: 'M5 3h14a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zM8 10.5V17M8 7v.01M12 17v-6.5M12 13.5a2.8 2.8 0 0 1 5.6 0V17',
  'react native': 'M8 2h8a2 2 0 0 1 2 2v16a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2zM10.5 18.5h3',
  rag: 'M4 6c0-1.7 3.6-3 8-3s8 1.3 8 3-3.6 3-8 3-8-1.3-8-3zM4 6v6c0 1.7 3.6 3 8 3M20 6v4M4 12v6c0 1.7 3.6 3 8 3M17 20a3 3 0 1 0 0-6 3 3 0 0 0 0 6zM19.2 19.2l2.3 2.3',
  openai: 'M12 3l2 6.5 6.5 2.5-6.5 2-2 7-2-7-6.5-2L10 9.5z',
  aws: 'M7 18h10.5a4 4 0 0 0 .6-7.95A6 6 0 0 0 6.3 8.6 4.7 4.7 0 0 0 7 18z',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5M14 4l-4 16',
  'prompt engineering': 'M4 5h16a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H9l-5 4V6a1 1 0 0 1 1-1zM8 11l2-2-2-2M12 13h4',
  websockets: 'M4 8h9a3 3 0 0 1 0 6H9M20 16h-9a3 3 0 0 1 0-6h4',
  insider: 'M12 3a9 9 0 1 0 0 18a9 9 0 1 0 0-18M12 7a5 5 0 1 0 0 10a5 5 0 1 0 0-10M12 11v2',
  zustand: 'M6.5 4a2.5 2.5 0 1 0 0 5M17.5 4a2.5 2.5 0 1 1 0 5M5 13a7 7 0 1 0 14 0a7 7 0 1 0-14 0M10 12v.01M14 12v.01M10.5 16h3',
  'tanstack query': 'M4 12a8 8 0 0 1 14-5.3M20 12a8 8 0 0 1-14 5.3M18 3v4h-4M6 21v-4h4',
};
function icon(name, x, y, size, color) {
  const b = brand(name), tr = `transform="translate(${x} ${y}) scale(${(size / 24).toFixed(3)})"`;
  if (b) return `<path ${tr} d="${b.path}" fill="${color}"/>`;
  return `<path ${tr} d="${LINE[name.toLowerCase()] || LINE.code}" fill="none" stroke="${color}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>`;
}

// ---------- card ----------
// Cards have no background, so they sit on GitHub's own light or dark page.
class Card {
  constructor(t, w, h, title) { Object.assign(this, { t, w, h, title }); this.parts = []; this.chars = {}; this.css = ''; }
  add(...s) { this.parts.push(...s); }
  text(x, y, s, { size = 18, font = 'm', weight = 400, fill = this.t.text, anchor = 'start', attrs = '' } = {}) {
    const k = font + weight; this.chars[k] = (this.chars[k] || '') + s;
    return `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}"${weight !== 400 ? ` font-weight="${weight}"` : ''} fill="${fill}"${anchor !== 'start' ? ` text-anchor="${anchor}"` : ''}${attrs ? ' ' + attrs : ''}>${esc(s)}</text>`;
  }
  async svg() {
    let css = '';
    for (const [k, s] of Object.entries(this.chars)) {
      const chars = [...new Set(s)].sort().join(''), [f, w] = [k[0], +k.slice(1)];
      for (const sub of Object.keys(RANGES)) {
        if (sub === 'latin-ext' && ![...chars].some(ch => ch.codePointAt(0) > 0xFF)) continue;
        const font = await subsetFont(fonts[k + sub], chars, { targetFormat: 'woff2' });
        css += `@font-face{font-family:${f};font-weight:${w};unicode-range:${RANGES[sub]};src:url(data:font/woff2;base64,${font.toString('base64')}) format("woff2")}`;
      }
    }
    for (const [f, [, , fallback]] of Object.entries(FAMILIES)) css += `text[font-family="${f}"]{font-family:${f},${fallback}}`;
    css += this.css + '@media (prefers-reduced-motion:reduce){*{animation:none!important}}';
    const { w, h } = this;
    return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-labelledby="title"><title id="title">${esc(this.title)}</title><style>${css}</style>${this.parts.join('')}</svg>\n`;
  }
}

// ---------- cards ----------
function header(t) {
  const c = new Card(t, 1280, 280, `${cfg.name}: ${cfg.role}. ${cfg.focus}. ${cfg.motto}`), cx = 640;
  c.add(c.text(cx, 112, cfg.name, { font: 's', weight: 600, size: 88, anchor: 'middle' }),
    c.text(cx, 170, cfg.role, { size: 24, anchor: 'middle' }),
    c.text(cx, 206, cfg.focus, { size: 20, fill: t.muted, anchor: 'middle' }),
    c.text(cx, 256, cfg.motto, { font: 's', size: 24, fill: t.muted, anchor: 'middle' }));
  return c;
}

// Skill tree: languages are the roots, each area is a branch, tools are the leaves. Grows once on load.
function tree(t, mode) {
  const { roots, branches } = cfg.skills, W = 1280, CX = 640, FS = 18, CH = 44, ROW = 56, GAP = 12;
  const all = [...roots.items, ...branches.flatMap(b => b.items)].map(i => i.name ?? i);
  const c = new Card(t, W, 0, `Skill tree. ${roots.name}: ${roots.items.join(', ')}. ${branches.map(b => `${b.name}: ${b.items.map(i => i.name ?? i).join(', ')}`).join('. ')}.`);
  c.css = '.g{stroke-dasharray:1;animation:grow 1s cubic-bezier(.3,.7,.3,1) both}@keyframes grow{from{stroke-dashoffset:1}to{stroke-dashoffset:0}}'
    + '.f{animation:fade .6s ease-out both}@keyframes fade{from{opacity:0}to{opacity:1}}';
  const delay = d => `style="animation-delay:${d.toFixed(2)}s"`;
  const chipW = item => 16 + 22 + 10 + (item.name ?? item).length * charW(FS) + 18;
  const chip = (item, x, y, hue, d) => {
    const s = item.name ?? item, w = chipW(item);
    return `<g class="f" ${delay(d)}><rect x="${x}" y="${y}" width="${w}" height="${CH}" rx="${CH / 2}" fill="${hue}" fill-opacity=".1" stroke="${hue}" stroke-opacity=".4"/>${icon(item.icon ?? s, x + 16, y + 11, 22, hue)}${c.text(x + 48, y + 28, s, { size: FS })}</g>`;
  };
  const rows = (items, maxW) => items.reduce((rs, it) => {
    const r = rs.at(-1), w = chipW(it);
    if (r.length && r.w + GAP + w > maxW) rs.push(Object.assign([it], { w })); else { r.push(it); r.w = r.length > 1 ? r.w + GAP + w : w; }
    return rs;
  }, [Object.assign([], { w: 0 })]);
  // align: 'center' | 'end' (right edge at x) | 'start'
  const block = (items, x, y, hue, align, d) => rows(items, align === 'center' ? 1100 : 500).map((r, ri) => {
    let cx = align === 'center' ? x - r.w / 2 : align === 'end' ? x - r.w : x;
    return r.map((it, i) => { const s = chip(it, cx, y + ri * ROW, hue, d + i * 0.06); cx += chipW(it) + GAP; return s; }).join('');
  }).join('');
  const branch = (d, hue, w, dl) => `<path class="g" ${delay(dl)} d="${d}" pathLength="1" fill="none" stroke="${hue}" stroke-width="${w}" stroke-linecap="round"/>`;
  const leaf = (x, y, hue, flip, dl) => `<path class="f" ${delay(dl)} d="M${x} ${y}c${flip * 10} -14 ${flip * 26} -14 ${flip * 34} -6c${-flip * 10} 12 ${-flip * 24} 14 ${-flip * 34} 6z" fill="${hue}" fill-opacity=".8"/>`;
  const hue = b => b.color[mode];

  // crown: first branch sits on top of the trunk
  const [top, ...sides] = branches;
  let y = 56, d0 = 1.2;
  c.add(c.text(CX, y, top.name, { font: 's', weight: 600, size: 28, fill: hue(top), anchor: 'middle' }));
  c.add(block(top.items, CX, y + 24, hue(top), 'center', d0 + 0.6));
  const topRows = rows(top.items, 1100).length, trunkTop = y + 24 + topRows * ROW + 14;
  y = trunkTop + 30;
  // shortcut: branches after the first are laid out in left/right pairs; an odd one out sits alone on the left.
  const forks = [], sap = []; // sap: paths a light runs along, from: trunk height it leaves at
  for (let i = 0; i < sides.length; i += 2) {
    const pair = sides.slice(i, i + 2), ly = y + 28;
    pair.forEach((b, k) => {
      const side = k ? 1 : -1, edge = CX + side * 100, h = hue(b), dl = 0.5 + (i + k) * 0.18;
      c.add(c.text(edge, ly, b.name, { font: 's', weight: 600, size: 26, fill: h, anchor: side < 0 ? 'end' : 'start' }));
      c.add(block(b.items, edge, ly + 20, h, side < 0 ? 'end' : 'start', dl + 0.7));
      const d = `M${CX} ${ly + 50}C${CX + side * 30} ${ly + 40} ${edge - side * 56} ${ly - 6} ${edge - side * 24} ${ly - 8}`;
      sap.push({ d, from: ly + 50, dur: 0.7 });
      forks.push(branch(d, t.bark, 4, dl),
        leaf(edge - side * 26, ly - 9, h, -side, dl + 0.8)); // tip and leaf stop 24px short of the label
    });
    y = ly + 20 + Math.max(...pair.map(b => rows(b.items, 500).length)) * ROW + 30;
  }
  const trunkBottom = y;
  c.add(branch(`M${CX} ${trunkBottom}V${trunkTop}`, t.bark, 8, 0), ...forks);
  // the trunk splits into two short twigs that hold the crown
  for (const s of [-1, 1]) {
    const d = `M${CX} ${trunkTop + 24}C${CX} ${trunkTop + 4} ${CX + s * 40} ${trunkTop + 6} ${CX + s * 70} ${trunkTop - 4}`;
    sap.push({ d, from: trunkTop + 24, dur: 0.5 });
    c.add(branch(d, t.bark, 4, 0.9), leaf(CX + s * 70, trunkTop - 4, hue(top), s, 1.6));
  }

  // roots
  const ry = trunkBottom + 90, rw = roots.items.reduce((s, it) => s + chipW(it), 0) + GAP * (roots.items.length - 1);
  let rx = CX - rw / 2; const roots_ = [];
  roots.items.forEach((it, i) => {
    const w = chipW(it), mid = rx + w / 2;
    const d = `M${CX} ${trunkBottom - 4}C${CX} ${trunkBottom + 40} ${mid} ${ry - 50} ${mid} ${ry}`;
    roots_.push(d);
    c.add(branch(d, t.bark, 3, 0.2 + i * 0.05), chip(it, rx, ry, t.bark, 0.7 + i * 0.06));
    rx += w + GAP;
  });
  // Heartbeat: once the tree has grown, light pulses rise from the roots, up the trunk and out to every branch, as if feeding it.
  const P = 3.6, TRUNK = [0.95, 1.1], light = (d, s, e, rev) => {
    const [a, b] = [s / P, e / P].map(v => +v.toFixed(3)), timing = `dur="${P}s" begin="2.2s" repeatCount="indefinite"`;
    return `<g class="sap" opacity="0"><circle r="11" fill="url(#sapg)"/><circle r="3" fill="${t.sap}"/>`
      + `<animateMotion path="${d}" ${timing} calcMode="linear" keyPoints="${rev ? '1;1;0;0' : '0;0;1;1'}" keyTimes="0;${a};${b};1"/>`
      + `<animate attributeName="opacity" values="0;0;1;1;0;0" keyTimes="0;${a};${+(a + 0.02).toFixed(3)};${+(b - 0.02).toFixed(3)};${b};1" ${timing}/></g>`;
  };
  const at = y => TRUNK[0] + TRUNK[1] * (trunkBottom - y) / (trunkBottom - trunkTop); // when the trunk light passes height y
  c.add(`<defs><radialGradient id="sapg"><stop stop-color="${t.sap}" stop-opacity=".75"/><stop offset="1" stop-color="${t.sap}" stop-opacity="0"/></radialGradient></defs>`,
    ...roots_.map(d => light(d, 0.05, TRUNK[0], true)),
    light(`M${CX} ${trunkBottom}V${trunkTop}`, TRUNK[0], TRUNK[0] + TRUNK[1]),
    ...sap.map(s => light(s.d, at(s.from), at(s.from) + s.dur)));
  c.css += '@media (prefers-reduced-motion:reduce){.sap{display:none}}';
  c.add(c.text(CX, ry + CH + 44, roots.name, { font: 's', weight: 600, size: 24, fill: t.muted, anchor: 'middle' }));
  c.h = ry + CH + 70;
  if (new Set(all).size !== all.length) console.warn('skill tree: a skill is listed twice');
  return c;
}

function link(t, l) {
  const c = new Card(t, 300, 84, `${l.label}: ${l.url}`), w = 30 + 14 + l.label.length * charW(22), x = (300 - w) / 2;
  c.add(`<rect x="1.5" y="1.5" width="297" height="81" rx="40.5" fill="none" stroke="${t.line}" stroke-width="2"/>`,
    icon(l.icon || l.label, x, 27, 30, t.text), c.text(x + 44, 50, l.label, { size: 22 }));
  return c;
}

// ---------- layout ----------
const slug = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const rows = [
  [{ id: 'header', make: header, width: '100%' }],
  [{ id: 'skills', make: tree, width: '100%', heading: 'Skill tree' }],
  cfg.links.map((l, i) => ({ id: `link-${slug(l.label)}`, make: t => link(t, l), width: '23%', href: l.url, heading: i ? null : 'Find me' })),
];

const cardsDir = new URL('cards/', dir);
await rm(cardsDir, { recursive: true, force: true });
await mkdir(cardsDir, { recursive: true });
for (const row of rows) for (const item of row) {
  const hash = createHash('sha1');
  for (const mode of ['light', 'dark']) {
    const card = await item.make({ ...cfg.colors[mode] }, mode), svg = await card.svg();
    item.alt = card.title;
    hash.update(svg);
    await writeFile(new URL(`${item.id}-${mode}.svg`, cardsDir), svg);
  }
  item.v = hash.digest('hex').slice(0, 7); // changes with the card, so GitHub's image cache fetches the new one at once
}

const pic = (it, src) => {
  const img = src
    ? `<img src="${src(it)}" width="${it.width}" alt="${esc(it.alt)}">`
    : `<picture><source media="(prefers-color-scheme: dark)" srcset="profile/cards/${it.id}-dark.svg?v=${it.v}"><img src="profile/cards/${it.id}-light.svg?v=${it.v}" width="${it.width}" alt="${esc(it.alt)}"></picture>`;
  return it.href ? `<a href="${esc(it.href)}">${img}</a>` : img;
};
const heading = r => r[0].heading ? `<h3 align="center">${esc(r[0].heading)}</h3>\n\n` : '';
const readme = `<!-- Generated by profile/render.mjs from profile/config.json. Edit the config, not this file. -->\n\n`
  + rows.map(r => `${heading(r)}<p align="center">\n${r.map(it => pic(it)).join('\n')}\n</p>`).join('\n\n') + '\n';
await writeFile(new URL('../README.md', dir), readme);

// Local preview (gitignored): both themes side by side at GitHub's README width.
const col = mode => rows.map(r => `${heading(r)}<p align="center">${r.map(it => pic(it, x => `../cards/${x.id}-${mode}.svg`)).join(' ')}</p>`).join('');
await mkdir(new URL('data/', dir), { recursive: true });
await writeFile(new URL('data/preview.html', dir), `<!doctype html><meta charset="utf-8"><title>Profile cards preview</title>
<style>body{margin:0;display:flex;gap:24px;padding:24px;background:#888;font:14px system-ui}section{flex:none;width:830px;padding:16px;border-radius:8px}section h2{margin:0 0 8px;font-size:14px}.light{background:#fff;color:#1f2328}.dark{background:#0d1117;color:#e6edf3}img{vertical-align:top}p{margin:0 0 16px}a{text-decoration:none}</style>
<section class="light"><h2>Light</h2>${col('light')}</section><section class="dark"><h2>Dark</h2>${col('dark')}</section>`);

console.log(`Rendered ${rows.flat().length} cards x2 into profile/cards/, wrote README.md.`);
