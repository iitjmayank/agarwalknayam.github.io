// Generates two images per post from the same artwork:
//   assets/img/posts/<slug>.png         1200x630 cover: share image (front matter
//                                       `image:`) and Writing-page thumbnail
//   assets/img/posts/<slug>-banner.png  1200x360 banner without the title, shown
//                                       above the headline on the post page
//
// Usage: node _tools/covers/covers.mjs <path-to-sharp> [slug ...]
//   (sharp is not a site dependency; point at any local install of it)
// To add a post: add an entry to POSTS below, run the script, and set
// `image: /assets/img/posts/<slug>.png` in the post's front matter.

import { createRequire } from 'node:module';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const [sharpPath, ...only] = process.argv.slice(2);
if (!sharpPath) { console.error('usage: node covers.mjs <path-to-sharp> [slug ...]'); process.exit(1); }
const sharp = createRequire(import.meta.url)(sharpPath);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const OUT = path.join(ROOT, 'assets/img/posts');

// Site palette (assets/css/site.css)
const C = { bg: '#fafaf8', ink: '#16150f', muted: '#6b6a63', line: '#9a988e', tint: '#f1efe8', accent: '#b4502d' };
const SERIF = "Georgia, 'Times New Roman', serif";
const SANS = "Helvetica, Arial, sans-serif";

const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const box = (x, y, w, h, { fill = 'none', stroke = C.line, sw = 2.5, rx = 10, dash, op = 1 } = {}) =>
  `<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" fill-opacity="${op}" stroke="${stroke}" stroke-width="${sw}"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
const line = (d, { stroke = C.line, sw = 2.5, dash, arrow = true } = {}) =>
  `<path d="${d}" fill="none" stroke="${stroke}" stroke-width="${sw}" stroke-linecap="round"${dash ? ` stroke-dasharray="${dash}"` : ''}${arrow ? ' marker-end="url(#arrow)"' : ''}/>`;
const text = (x, y, s, { size = 20, fill = C.muted, anchor = 'middle', font = SANS, weight = 400 } = {}) =>
  `<text x="${x}" y="${y}" font-family="${font}" font-size="${size}" font-weight="${weight}" fill="${fill}" text-anchor="${anchor}">${esc(s)}</text>`;

// Illustrations live in a 430x430 box (translated to x=700, y=110).
const ART = {
  // Ten patterns, the same few keep coming back.
  failures() {
    let s = '';
    for (let i = 0; i < 10; i++) {
      const col = i % 5, row = Math.floor(i / 5), x = col * 88, y = 110 + row * 110;
      const hot = [1, 4, 8].includes(i);
      s += box(x, y, 70, 80, { fill: hot ? C.accent : C.tint, stroke: hot ? C.accent : C.line, op: hot ? 0.9 : 1 });
      s += text(x + 35, y + 52, i + 1, { size: 30, font: SERIF, fill: hot ? C.bg : C.ink });
    }
    s += line('M50 330 C120 400, 300 400, 380 330', { stroke: C.accent, dash: '6 8' });
    s += text(215, 420, 'same shapes, different clothes', { size: 19 });
    return s;
  },
  // One shared dependency, everything in range goes down.
  blast() {
    let s = '';
    [180, 120, 62].forEach((r, i) => {
      s += `<circle cx="215" cy="215" r="${r}" fill="${C.accent}" fill-opacity="${0.06 + i * 0.08}" stroke="${C.accent}" stroke-opacity="0.5" stroke-width="2" stroke-dasharray="5 7"/>`;
    });
    s += `<circle cx="215" cy="215" r="26" fill="${C.accent}"/>`;
    const nodes = [[215, 95], [320, 160], [300, 300], [130, 320], [100, 150], [215, 395], [375, 260], [50, 250], [395, 120]];
    nodes.forEach(([x, y], i) => {
      const hit = Math.hypot(x - 215, y - 215) < 182;
      s += `<circle cx="${x}" cy="${y}" r="13" fill="${hit ? C.accent : C.bg}" fill-opacity="${hit ? 0.75 : 1}" stroke="${hit ? C.accent : C.line}" stroke-width="2.5"/>`;
      if (i < 4) s += line(`M215 215 L${x} ${y}`, { stroke: C.accent, sw: 1.5, arrow: false, dash: '2 6' });
    });
    return s;
  },
  // A fork that turns out not to be one.
  career() {
    let s = '';
    s += line('M215 410 L215 290', { stroke: C.ink, sw: 3, arrow: false });
    s += line('M215 290 C215 220, 90 200, 90 120', { stroke: C.line, sw: 3, dash: '8 8' });
    s += line('M215 290 C215 220, 340 200, 340 120', { stroke: C.accent, sw: 4 });
    s += `<circle cx="215" cy="410" r="10" fill="${C.ink}"/>`;
    s += box(30, 50, 120, 52, { fill: C.tint }) + text(90, 84, 'Manage', { size: 22 });
    s += box(280, 50, 120, 52, { fill: C.accent, stroke: C.accent, op: 0.9 }) + text(340, 84, 'Build', { size: 22, fill: C.bg, weight: 700 });
    s += line('M150 40 C190 0, 240 0, 280 40', { stroke: C.accent, sw: 2, dash: '4 6', arrow: false });
    s += line('M280 40 C240 0, 190 0, 150 40', { stroke: C.accent, sw: 2, dash: '4 6', arrow: false });
    s += text(215, 455, 'not separate tracks', { size: 19 });
    return s;
  },
  // A log that keeps growing while the consumer sits still.
  kafka() {
    let s = '';
    for (let i = 0; i < 8; i++) {
      const x = i * 52, done = i < 3;
      s += box(x, 120, 44, 64, { fill: done ? C.tint : C.bg, rx: 6 });
      s += text(x + 22, 160, i, { size: 20, font: 'Menlo, monospace', fill: done ? C.muted : C.ink });
    }
    s += line('M430 152 L418 152', { stroke: C.ink, sw: 2.5 }) + text(430, 105, 'producer', { size: 17, anchor: 'end' });
    s += line('M130 270 L130 196', { stroke: C.ink, sw: 2.5 });
    s += `<path d="M156 210 L156 222 L414 222 L414 210" fill="none" stroke="${C.accent}" stroke-width="3"/>`;
    s += text(285, 252, 'lag keeps growing', { size: 19, fill: C.accent, weight: 700 });
    s += box(50, 280, 160, 70, { fill: C.tint });
    s += text(130, 312, 'consumer pod', { size: 18, fill: C.ink, weight: 700 });
    s += text(130, 336, 'status: Running', { size: 16 });
    s += text(215, 420, 'healthy is not the same as working', { size: 19 });
    return s;
  },
  // Index once on the primary; replicas copy finished segments.
  search() {
    let s = '';
    s += box(135, 40, 160, 110, { fill: C.accent, stroke: C.accent, op: 0.9 });
    s += text(215, 78, 'primary', { size: 20, fill: C.bg, weight: 700 });
    for (let i = 0; i < 4; i++) s += box(160 + i * 29, 96, 22, 36, { fill: C.bg, stroke: C.bg, rx: 3, sw: 1 });
    [[30, 'replica'], [240, 'replica']].forEach(([x, label]) => {
      s += box(x, 270, 160, 110, { fill: C.tint });
      s += text(x + 80, 306, label, { size: 20, fill: C.ink, weight: 700 });
      for (let i = 0; i < 4; i++) s += box(x + 25 + i * 29, 324, 22, 36, { fill: C.accent, stroke: C.accent, rx: 3, sw: 1, op: 0.6 });
    });
    s += line('M190 152 C170 200, 120 220, 110 262', { stroke: C.ink });
    s += line('M240 152 C260 200, 310 220, 320 262', { stroke: C.ink });
    s += text(215, 222, 'copy segments', { size: 17 });
    s += text(215, 430, 'index once, serve everywhere', { size: 19 });
    return s;
  },
  // Four products -> one runtime shape -> five problems.
  agentsShape() {
    let s = '';
    for (let i = 0; i < 4; i++) {
      s += box(i * 110, 60, 90, 60, { fill: C.tint });
      s += line(`M${i * 110 + 45} 124 L${i * 110 + 45} 170`);
    }
    s += box(0, 176, 420, 70, { fill: C.accent, stroke: C.accent, op: 0.9 });
    s += text(210, 219, 'one runtime shape', { size: 22, fill: C.bg, weight: 700 });
    for (let i = 0; i < 5; i++) {
      s += line(`M${i * 88 + 34} 250 L${i * 88 + 34} 296`);
      s += box(i * 88, 302, 68, 60, { rx: 8 });
      s += text(i * 88 + 34, 341, i + 1, { size: 24, font: SERIF, fill: C.ink });
    }
    return s;
  },
  // Pods only for active sessions; everything else is storage.
  agentsBaseline() {
    let s = box(0, 30, 430, 250, { fill: C.tint, rx: 14 });
    s += text(20, 64, 'cluster', { size: 18, anchor: 'start' });
    for (let r = 0; r < 4; r++) for (let c = 0; c < 8; c++) {
      const on = (r === 1 && c === 2) || (r === 2 && c === 6);
      s += `<circle cx="${50 + c * 47}" cy="${100 + r * 47}" r="15" fill="${on ? C.accent : 'none'}" stroke="${on ? C.accent : C.line}" stroke-width="2.5"${on ? '' : ' stroke-dasharray="4 5"'}/>`;
    }
    s += line('M215 284 L215 330', { stroke: C.ink });
    s += `<ellipse cx="215" cy="345" rx="110" ry="18" fill="${C.bg}" stroke="${C.ink}" stroke-width="2.5"/>`;
    s += `<path d="M105 345 L105 400 A110 18 0 0 0 325 400 L325 345" fill="${C.bg}" stroke="${C.ink}" stroke-width="2.5"/>`;
    s += text(215, 392, 'sessions live here', { size: 18, fill: C.ink });
    return s;
  },
  // A run of tool calls; the hook catches the repeat and turns the agent around.
  agentBreaks() {
    let s = '';
    const rows = [['Bash  go test ./...', 'ok'], ['Search  "points": []', 'empty'], ['Search  "points": []', 'empty'], ['Search  "points": []', 'empty'], ['Read  sample doc', 'ok']];
    rows.forEach(([label, kind], i) => {
      const y = 30 + i * 70, bad = kind === 'empty';
      s += box(0, y, 300, 50, { fill: bad ? C.bg : C.tint, stroke: bad ? C.accent : C.line, dash: bad ? '6 5' : undefined, rx: 8 });
      s += text(18, y + 32, label, { size: 18, anchor: 'start', font: 'Menlo, monospace', fill: bad ? C.accent : C.ink });
    });
    s += `<path d="M318 105 L340 105 L340 315 L318 315" fill="none" stroke="${C.accent}" stroke-width="3"/>`;
    s += box(352, 178, 78, 64, { fill: C.accent, stroke: C.accent, op: 0.9 });
    s += text(391, 217, 'hook', { size: 20, fill: C.bg, weight: 700 });
    s += line('M391 246 C391 330, 340 340, 306 345', { stroke: C.accent });
    s += text(215, 420, 'stop retrying, inspect the data', { size: 19 });
    return s;
  },
  // Two specialists, and the gaps neither covers.
  agentVs() {
    let s = '';
    s += `<circle cx="150" cy="170" r="125" fill="${C.accent}" fill-opacity="0.12" stroke="${C.accent}" stroke-width="2.5"/>`;
    s += `<circle cx="280" cy="170" r="125" fill="${C.tint}" fill-opacity="0.7" stroke="${C.line}" stroke-width="2.5"/>`;
    s += text(92, 150, 'Claude Code', { size: 20, fill: C.ink, weight: 700 });
    s += text(92, 176, 'long plans', { size: 16 });
    s += text(338, 150, 'Codex', { size: 20, fill: C.ink, weight: 700 });
    s += text(338, 176, 'inner loops', { size: 16 });
    s += box(40, 330, 350, 70, { fill: C.bg, stroke: C.accent, dash: '6 6' });
    s += text(215, 362, 'neither: silent failures,', { size: 18, fill: C.accent, weight: 700 });
    s += text(215, 386, 'infra checks, knowing when to stop', { size: 16, fill: C.accent });
    return s;
  },
  // The funnel screens for the old skill; the job needs the new ones.
  hiring() {
    let s = '';
    const bands = [['algorithms', false], ['plan review', true], ['failure intuition', true], ['scope discipline', true]];
    bands.forEach(([label, now], i) => {
      const inset = i * 38, y = 30 + i * 82, w = 430 - inset * 2;
      s += `<path d="M${inset} ${y} L${430 - inset} ${y} L${430 - inset - 38} ${y + 70} L${inset + 38} ${y + 70}Z" fill="${now ? C.accent : C.tint}" fill-opacity="${now ? 0.15 + i * 0.2 : 1}" stroke="${now ? C.accent : C.line}" stroke-width="2.5" stroke-linejoin="round"/>`;
      s += text(215, y + 42, label, { size: 19, fill: i === 3 ? C.bg : C.ink, weight: now ? 700 : 400 });
    });
    s += text(215, 400, 'screen for judgment, not typing', { size: 19 });
    return s;
  },
  // A stack of identical cells; the blast radius stops at one.
  agentsCells() {
    let s = '';
    for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) {
      const x = c * 146, y = 20 + r * 136, hot = r === 1 && c === 1;
      s += box(x, y, 130, 118, { fill: hot ? C.accent : C.tint, stroke: hot ? C.accent : C.line, op: hot ? 0.9 : 1 });
      for (let k = 0; k < 4; k++) s += box(x + 16, y + 18 + k * 22, 98 - (k % 2) * 30, 12, { fill: hot ? C.bg : C.line, stroke: 'none', rx: 4, op: hot ? 0.9 : 0.45 });
    }
    s += text(215, 455, 'identical cells, each ~500K agents', { size: 19 });
    return s;
  },
  // One request fans out to every app; the agent picks on price and speed.
  agentShopping() {
    let s = '';
    s += box(0, 170, 150, 90, { fill: C.ink, stroke: C.ink, rx: 18 });
    s += text(75, 210, 'agent', { size: 17, fill: C.bg });
    s += text(75, 240, '"get milk"', { size: 21, fill: C.bg, weight: 700 });
    [['App A', '₹32 · 8 min', false], ['App B', '₹34 · 15 min', false], ['App C', '₹31 · 10 min', true]].forEach(([name, meta, pick], i) => {
      const y = 40 + i * 130;
      s += box(250, y, 180, 90, { fill: pick ? C.accent : C.tint, stroke: pick ? C.accent : C.line, op: pick ? 0.9 : 1 });
      s += text(340, y + 38, name, { size: 21, fill: pick ? C.bg : C.ink, weight: 700 });
      s += text(340, y + 66, meta, { size: 17, fill: pick ? C.bg : C.muted });
      s += line(`M152 215 C200 215, 200 ${y + 45}, 244 ${y + 45}`, { stroke: pick ? C.accent : C.line, sw: pick ? 3.5 : 2.5, dash: pick ? undefined : '6 7' });
    });
    s += text(215, 455, 'no banner gets a look', { size: 19 });
    return s;
  },
};

const POSTS = [
  { slug: 'production-failure-patterns', label: 'RELIABILITY', title: ['10 Production Failure', 'Patterns I Keep Seeing'], art: 'failures' },
  { slug: 'shared-infrastructure-blast-radius', label: 'RELIABILITY', title: ['Global Scope /', 'Shared Infrastructure', 'Blast Radius'], art: 'blast' },
  { slug: 'what-choosing-ic-has-taught-me', label: 'CAREER', title: ['What Choosing IC', 'Has Taught Me'], art: 'career' },
  { slug: 'where-ai-coding-agents-break', label: 'AI CODING AGENTS · PART 1 OF 3', title: ['Where AI Coding', 'Agents Break'], art: 'agentBreaks' },
  { slug: 'claude-code-vs-codex-is-the-wrong-question', label: 'AI CODING AGENTS · PART 2 OF 3', title: ['Claude Code vs Codex', 'Is the Wrong', 'Question'], art: 'agentVs' },
  { slug: 'hiring-and-onboarding-in-the-agent-era', label: 'AI CODING AGENTS · PART 3 OF 3', title: ['Hiring and', 'Onboarding When', 'Agents Write Code'], art: 'hiring' },
  { slug: 'kafka-reliability-assumptions', label: 'KAFKA · RELIABILITY', title: ['Kafka Reliability', 'Assumptions That', 'Will Cost You Orders'], art: 'kafka' },
  { slug: 'sub-second-search-on-opensearch-or2', label: 'SEARCH · ON THE AWS BLOG', title: ['Sub-Second Search', 'on OpenSearch OR2'], art: 'search' },
  { slug: 'agents-are-not-web-services', label: 'AGENT RUNTIME · PART 1 OF 3', title: ['Agents Are Not', 'Web Services'], art: 'agentsShape' },
  { slug: 'runtime-for-your-first-few-hundred-agents', label: 'AGENT RUNTIME · PART 2 OF 3', title: ['A Runtime for Your', 'First Few Hundred', 'Agents'], art: 'agentsBaseline' },
  { slug: 'runtime-for-millions-of-agents', label: 'AGENT RUNTIME · PART 3 OF 3', title: ['A Runtime for', 'Millions of Agents'], art: 'agentsCells' },
  { slug: 'indias-shopping-apps-cant-say-no-to-your-agent', label: 'AGENTIC COMMERCE · INDIA', title: ["India's Shopping", "Apps Can't Say No", 'to Your Agent'], art: 'agentShopping' },
];

const ARROW_DEFS = `<defs><marker id="arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M1 1.5L9 5L1 8.5" fill="none" stroke="${C.line}" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></marker></defs>`;
const labelSvg = (x, y, label) =>
  text(x, y, label, { size: 22, fill: C.accent, anchor: 'start', weight: 700 }).replace('<text ', '<text letter-spacing="3" ');

// The post page already shows the title as its headline, so the banner leaves it out.
function banner({ label, art }) {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="360" viewBox="0 0 1200 360">
${ARROW_DEFS}
<rect width="1200" height="360" fill="${C.bg}"/>
<rect width="1200" height="10" fill="${C.accent}"/>
${labelSvg(92, 190, label)}
<line x1="92" y1="220" x2="300" y2="220" stroke="#e6e4dc" stroke-width="2"/>
<g transform="translate(760 22) scale(0.74)">${ART[art]()}</g>
</svg>`;
}

function cover({ label, title, art }) {
  const long = title.length > 2 || Math.max(...title.map(t => t.length)) > 20;
  const size = long ? 54 : 62, lh = size * 1.18;
  const top = 315 - ((title.length - 1) * lh) / 2;
  const titleSvg = title.map((t, i) =>
    `<text x="90" y="${top + i * lh}" font-family="${SERIF}" font-size="${size}" fill="${C.ink}" letter-spacing="-1">${esc(t)}</text>`).join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="630" viewBox="0 0 1200 630">
${ARROW_DEFS}
<rect width="1200" height="630" fill="${C.bg}"/>
<rect width="1200" height="12" fill="${C.accent}"/>
${labelSvg(92, 130, label)}
${titleSvg}
<line x1="92" y1="520" x2="300" y2="520" stroke="#e6e4dc" stroke-width="2"/>
${text(92, 562, 'agarwalknayam.com', { size: 24, fill: C.accent, anchor: 'start', weight: 700 })}
<g transform="translate(700 110)">${ART[art]()}</g>
</svg>`;
}

// The site-wide share card: role/company come from `profile` in _config.yml.
{
  const config = fs.readFileSync(path.join(ROOT, '_config.yml'), 'utf8');
  const field = k => (config.match(new RegExp(`^\\s+${k}:\\s*"?([^"#\\n]+?)"?\\s*(#.*)?$`, 'm')) || [])[1];
  const svgPath = path.join(ROOT, 'assets/img/og-card.svg');
  const svg = fs.readFileSync(svgPath, 'utf8')
    .replace(/(<text id="role"[^>]*>)[^<]*(<\/text>)/, `$1${esc(`${field('role')} at ${field('company')}`)}$2`);
  fs.writeFileSync(svgPath, svg);
  await sharp(Buffer.from(svg)).png().toFile(path.join(ROOT, 'assets/img/og-card.png'));
  console.log('assets/img/og-card.png', `(${field('role')} at ${field('company')})`);
}

// X/Twitter profile header (1500x500). The avatar covers the bottom-left, so
// content sits right of centre.
{
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="1500" height="500" viewBox="0 0 1500 500">
${ARROW_DEFS}
<rect width="1500" height="500" fill="${C.bg}"/>
<rect width="1500" height="10" fill="${C.accent}"/>
${labelSvg(450, 150, 'DISTINGUISHED ENGINEER · ZEPTO')}
<text x="450" y="228" font-family="${SERIF}" font-size="52" fill="${C.ink}" letter-spacing="-1">Systems at scale,</text>
<text x="450" y="290" font-family="${SERIF}" font-size="52" fill="${C.ink}" letter-spacing="-1">and the agents that run on them.</text>
${text(452, 344, 'Search · ML · Supply chain · Platform · AI agents', { size: 24, anchor: 'start' })}
${text(452, 400, 'agarwalknayam.com', { size: 24, fill: C.accent, anchor: 'start', weight: 700 })}
<g transform="translate(1180 120) scale(0.56)">${ART.agentsCells()}</g>
</svg>`;
  await sharp(Buffer.from(svg)).png().toFile(path.join(ROOT, 'assets/img/x-header.png'));
  console.log('assets/img/x-header.png');
}

fs.mkdirSync(OUT, { recursive: true });
for (const post of POSTS.filter(p => !only.length || only.includes(p.slug))) {
  for (const [suffix, svg] of [['', cover(post)], ['-banner', banner(post)]]) {
    const out = path.join(OUT, `${post.slug}${suffix}.png`);
    await sharp(Buffer.from(svg)).png({ compressionLevel: 9 }).toFile(out);
    console.log(path.relative(ROOT, out), fs.statSync(out).size);
  }
}
