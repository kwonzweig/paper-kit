#!/usr/bin/env node
// Draws the docs diagrams in docs-site/public/ from the files that own each part.
//
// Usage:
//   node scripts/render-structure.mjs           write the diagrams
//   node scripts/render-structure.mjs --check   exit 1 when a diagram is out of date
//
// Sources: company/ (the routines), plugin/ (package name, config defaults,
// daily schedule, page statuses and the Task title), scripts/import.mjs (the ASM export
// folders), INSTALL.md (the setup steps) and the manual's title. A change in any of them
// changes the diagrams, so --check catches a diagram that was not redrawn.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const DIAGRAMS = ['structure.svg', 'setup.svg', 'plugin-check.svg'];

const FONT = 'Segoe UI, -apple-system, Helvetica, Arial, sans-serif';
const RAMPS = {
  teal: ['#E1F5EE', '#0F6E56', '#085041', '#0F6E56'],
  purple: ['#EEEDFE', '#534AB7', '#3C3489', '#534AB7'],
  coral: ['#FAECE7', '#D85A30', '#712B13', '#993C1D'],
  gray: ['#F1EFE8', '#888780', '#444441', '#5F5E5A'],
  plain: ['#FFFFFF', '#B4B2A9', '#2C2C2A', '#5F5E5A'],
};
const LINKS = {
  paperKit: 'https://github.com/kwonzweig/paper-kit',
  paperclip: 'https://github.com/paperclipai/paperclip',
};

const read = (root, file) => fs.readFileSync(path.join(root, file), 'utf8').replace(/\r\n/g, '\n');
const need = (value, what) => {
  if (value === undefined || value === null || value === '') throw new Error(`render-structure: cannot read ${what}`);
  return value;
};
const escape = (value) => String(value).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

// ---- sources ----------------------------------------------------------------
export function sources(root = REPO) {
  const tasksDir = path.join(root, 'company', 'tasks');
  const routines = fs.readdirSync(tasksDir).sort().filter((slug) => fs.existsSync(path.join(tasksDir, slug, 'TASK.md'))).map((slug) => {
    const front = YAML.parse(need(read(root, `company/tasks/${slug}/TASK.md`).match(/^---\n([\s\S]*?)\n---/)?.[1], `company/tasks/${slug}/TASK.md frontmatter`));
    return need(front.name, `the name in company/tasks/${slug}/TASK.md`);
  });
  if (!routines.length) throw new Error('render-structure: company/tasks/ holds no routine');

  const configTs = read(root, 'plugin/src/config.ts');
  const plugin = {
    packageName: need(JSON.parse(read(root, 'plugin/package.json')).name, 'plugin/package.json name'),
    repository: need(configTs.match(/repository:\s*'([^']+)'/)?.[1], 'the default repository in plugin/src/config.ts'),
    ref: need(configTs.match(/ref:\s*'([^']+)'/)?.[1], 'the default ref in plugin/src/config.ts'),
    displayName: need(read(root, 'plugin/src/manifest.ts').match(/displayName:\s*'([^']+)'/)?.[1], 'the displayName in plugin/src/manifest.ts'),
    schedule: need(read(root, 'plugin/src/manifest.ts').match(/schedule:\s*'([^']+)'/)?.[1], 'the job schedule in plugin/src/manifest.ts'),
    statuses: [...need(read(root, 'plugin/src/view.ts').match(/STATUS_TEXT[^{]*\{([\s\S]*?)\};/)?.[1], 'STATUS_TEXT in plugin/src/view.ts')
      .matchAll(/(\w+):\s*'([^']+)'/g)].map(([, key, text]) => ({ key, text })),
    taskTitle: need(read(root, 'plugin/src/check.ts').match(/title:\s*`([^`$]+)\$\{/)?.[1], 'the Task title in plugin/src/check.ts').trim(),
  };

  const importJs = read(root, 'scripts/import.mjs');
  const exportsUrl = need(importJs.match(/const EXPORTS = '([^']+)'/)?.[1], 'EXPORTS in scripts/import.mjs');
  const exportsMatch = need(exportsUrl.match(/^https:\/\/raw\.githubusercontent\.com\/([^/]+\/[^/]+)\/([^/]+)\/(.+)$/), 'the ASM repository in EXPORTS');
  const presets = need(importJs.match(/const PRESETS = \[([^\]]+)\]/)?.[1], 'PRESETS in scripts/import.mjs').match(/'([^']+)'/g).map((item) => item.slice(1, -1));
  const asm = { repository: exportsMatch[1], ref: exportsMatch[2], folder: exportsMatch[3], presets };
  if (asm.repository !== plugin.repository || asm.ref !== plugin.ref) {
    throw new Error(`render-structure: scripts/import.mjs reads ${asm.repository}@${asm.ref} but the plugin defaults to ${plugin.repository}@${plugin.ref}`);
  }

  const steps = [...read(root, 'INSTALL.md').matchAll(/^## (?:(\d+)\. )?(.+)$/gm)].map(([, number, title]) => ({ number: number ?? null, title: title.trim() }));
  const manual = need(read(root, 'docs-site/manage-existing-company.md').match(/^title:\s*(.+)$/m)?.[1], 'the manual title').trim();
  return { routines, plugin, asm, steps, manual };
}

// ---- drawing ----------------------------------------------------------------
// Text width is estimated so that a label too long for its box fails the render instead of
// being clipped in the picture.
const textWidth = (value, size, bold) => String(value).length * size * (bold ? 0.6 : 0.53);

class Svg {
  constructor(id, title, width) {
    Object.assign(this, { id, title, width, parts: [] });
  }

  rect(x, y, w, h, ramp, { dashed = false, rx = 8 } = {}) {
    const [fill, stroke] = RAMPS[ramp];
    this.parts.push(`<rect x="${x}" y="${y}" width="${w}" height="${h}" rx="${rx}" fill="${fill}" stroke="${stroke}" stroke-width="1"${dashed ? ' stroke-dasharray="4 4"' : ''}/>`);
  }

  text(x, y, value, { ramp = 'plain', size = 14, bold = false, sub = false, anchor = 'start', max = null, rotate = false } = {}) {
    if (max !== null && textWidth(value, size, bold) > max) throw new Error(`render-structure: "${value}" does not fit in ${max}px in ${this.id}`);
    const color = RAMPS[ramp][sub ? 3 : 2];
    const turn = rotate ? ` transform="rotate(-90 ${x} ${y})"` : '';
    return `<text x="${x}" y="${y}" font-size="${size}"${bold ? ' font-weight="600"' : ''} fill="${color}" text-anchor="${anchor}" dominant-baseline="central"${turn}>${escape(value)}</text>`;
  }

  add(...items) {
    this.parts.push(...items);
  }

  link(href, items) {
    this.parts.push(`<a href="${escape(href)}">${items.join('')}</a>`);
  }

  // A box with a bold title and up to three lines under it, centred.
  box(x, y, w, ramp, title, lines = [], { href = null, dashed = false, size = 12 } = {}) {
    const h = 34 + lines.length * 18;
    this.rect(x, y, w, h, ramp, { dashed });
    const items = [this.text(x + w / 2, y + 19, title, { ramp, bold: true, anchor: 'middle', max: w - 16 })];
    lines.forEach((line, index) => items.push(this.text(x + w / 2, y + 38 + index * 18, line, { ramp, size, sub: true, anchor: 'middle', max: w - 16 })));
    if (href) this.link(href, items);
    else this.add(...items);
    return y + h;
  }

  arrow(points, label = null, { at = null, anchor = 'start', rotate = false } = {}) {
    this.parts.push(`<polyline points="${points.map(([x, y]) => `${x},${y}`).join(' ')}" fill="none" stroke="#73726C" stroke-width="1.2" marker-end="url(#${this.id}-arrow)"/>`);
    if (label) {
      const [x, y] = at;
      for (const [index, line] of [label].flat().entries()) this.add(this.text(x, y + index * 14, line, { size: 12, sub: true, anchor, rotate }));
    }
  }

  legend(y, items) {
    let x = 20;
    for (const [ramp, label] of items) {
      this.rect(x, y - 7, 14, 14, ramp, { rx: 3 });
      this.add(this.text(x + 20, y, label, { size: 12, sub: true }));
      x += 34 + Math.ceil(textWidth(label, 12, false));
    }
    if (x > this.width) throw new Error(`render-structure: the legend of ${this.id} is wider than the picture`);
  }

  render(height) {
    // One line per element and no blank line, so a docs page can include the file as one HTML block.
    return [
      `<svg xmlns="http://www.w3.org/2000/svg" width="${this.width}" height="${height}" viewBox="0 0 ${this.width} ${height}" font-family="${FONT}" style="max-width:100%;height:auto" aria-labelledby="${this.id}-title">`,
      `<title id="${this.id}-title">${escape(this.title)}</title>`,
      `<defs><marker id="${this.id}-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M2 1L8 5L2 9" fill="none" stroke="#73726C" stroke-width="1.5"/></marker></defs>`,
      `<rect width="${this.width}" height="${height}" fill="#FFFFFF"/>`,
      ...this.parts,
      '</svg>',
      '',
    ].join('\n');
  }
}

const asmLink = (s) => `https://github.com/${s.asm.repository}`;

function structure(s) {
  const svg = new Svg('pk-structure', 'Paper Kit structure', 960);
  // Top: who starts what.
  svg.box(60, 24, 204, 'plain', 'User', ['only instructs the CAO']);
  svg.box(280, 24, 204, 'plain', 'Your agent', ['any agent on the machine']);

  // Centre: Paper Kit.
  svg.rect(44, 120, 896, 144, 'teal', { rx: 12 });
  svg.link(LINKS.paperKit, [svg.text(924, 142, 'Paper Kit', { ramp: 'teal', bold: true, anchor: 'end' })]);
  svg.add(svg.text(924, 162, new URL(LINKS.paperKit).pathname.slice(1), { ramp: 'teal', size: 12, sub: true, anchor: 'end' }));
  svg.box(60, 176, 204, 'teal', 'Manual', [s.manual, 'for agents that manage it'], { size: 11 });
  svg.box(280, 176, 204, 'teal', 'Setup', ['Local form and INSTALL.md'], { size: 11 });
  // The npm package name, split after its scope so that it fits the box.
  svg.box(500, 176, 204, 'teal', s.plugin.displayName + ' plugin', s.plugin.packageName.replace(/^(@[^/]+\/)/, '$1\n').split('\n'));
  const routine = s.routines.length === 1 ? s.routines[0] : `${s.routines.length} routines`;
  svg.box(720, 176, 204, 'teal', 'Routines', ['Daily upkeep, a script', `company/: ${routine}`], { size: 11 });

  // Bottom: the company, ASM and the user's Google Drive.
  svg.rect(44, 320, 380, 208, 'purple', { rx: 12 });
  svg.link(LINKS.paperclip, [svg.text(60, 342, 'Your Paperclip company', { ramp: 'purple', bold: true })]);
  svg.add(svg.text(60, 362, 'isolated instance, one company', { ramp: 'purple', size: 12, sub: true }));
  svg.box(60, 384, 164, 'plain', 'CAO', ['the user\'s contact']);
  svg.box(244, 384, 164, 'plain', 'AI Resources (AR)', ['hires roles']);
  svg.box(60, 456, 164, 'plain', 'AI Slop Auditor', ['audits work for CAO']);
  svg.box(244, 456, 164, 'plain', 'Company\'s own ASM', ['run by AR'], { href: asmLink(s) });
  const presets = s.asm.presets.join(',');
  svg.box(520, 320, 220, 'gray', 'ASM presets', [s.asm.repository, `${s.asm.folder}/{${presets}}`, `on ${s.asm.ref}`], { href: asmLink(s) });
  svg.box(760, 320, 180, 'gray', 'User\'s Google Drive', ['the last 7 daily copies']);

  // Arrows, each with its verb.
  svg.arrow([[60, 52], [24, 52], [24, 412], [58, 412]], 'instructs', { at: [16, 230], anchor: 'middle', rotate: true });
  svg.arrow([[382, 80], [382, 174]], 'follows INSTALL.md', { at: [388, 100] });
  svg.arrow([[296, 80], [190, 174]], 'manages with', { at: [236, 100], anchor: 'end' });
  svg.arrow([[382, 248], [382, 318]], 'creates, imports', { at: [376, 290], anchor: 'end' });
  svg.arrow([[512, 248], [404, 382]], 'opens update Task', { at: [482, 300] });
  svg.arrow([[602, 248], [602, 318]], 'reads exports daily', { at: [608, 290] });
  svg.arrow([[840, 248], [840, 318]], 'copy daily', { at: [846, 290] });
  svg.arrow([[518, 412], [426, 412]], ['presets', 'imported'], { at: [472, 378], anchor: 'middle' });
  svg.arrow([[326, 436], [326, 454]], 'hires through', { at: [334, 445] });

  svg.legend(560, [['teal', 'Paper Kit, this repo'], ['purple', 'Paperclip'], ['gray', 'outside Paper Kit']]);
  svg.add(svg.text(20, 586, 'Paper Kit, Your Paperclip company and ASM link to their repositories.', { size: 12, sub: true }));
  return svg.render(604);
}

// What the agent does in each INSTALL.md section, and what the user does there. The titles come
// from INSTALL.md; a section this table does not know, or a known one that is gone, fails the render.
const STEPS = {
  'On Windows': { agent: 'Works inside WSL as the Linux user', user: 'runs wsl --install', asks: true, condition: 'Windows only' },
  'On macOS': { agent: 'Checks the signed-in user’s launchd session', user: 'keeps the Mac awake', condition: 'macOS only' },
  'Open the local setup form': { agent: 'Pairs the HTML with the installation agent', user: 'presses Install' },
  'Prepare the host': { agent: 'Latest stable Paperclip, host-prepare', user: 'makes the Board login', condition: 'Windows only' },
  'Create the company': { agent: 'Saves the purpose and provisions company ASM' },
  'Connect GitHub': { agent: 'Starts each sign-in, gives both pages in one message, checks both', user: 'allows GitHub, signs in', condition: 'one sitting' },
  'Bring in CAO, AR, ASA and the routines': { agent: 'Imports roles and routines, sets employee timers' },
  'Install the plugin': { agent: 'Installs it and saves the company config row' },
  'Sign in the agent accounts': { agent: 'Checks each login, signs in only what is not signed in yet', user: 'allows Google Drive' },
  "Set each agent's adapter and model": { agent: 'Flagship on CAO, next tier on the rest' },
  'Check and hand over': { agent: 'CAO handoff, first copy and test restore, routines on', user: 'opens the company' },
};

function setup(s) {
  const svg = new Svg('pk-setup', 'Paper Kit setup path', 760);
  const titles = s.steps.map((step) => step.title);
  for (const title of titles) if (!STEPS[title]) throw new Error(`render-structure: INSTALL.md section "${title}" is not in the setup diagram`);
  for (const title of Object.keys(STEPS)) if (!titles.includes(title)) throw new Error(`render-structure: the setup diagram names "${title}", which INSTALL.md no longer has`);

  let y = 20;
  s.steps.forEach((step, index) => {
    const info = STEPS[step.title];
    svg.rect(20, y + 14, 28, 28, 'teal', { rx: 14 });
    svg.add(svg.text(34, y + 28, step.number ?? (step.title === 'On macOS' ? 'M' : 'W'), { ramp: 'teal', size: 12, bold: true, anchor: 'middle' }));
    svg.box(64, y, 440, 'teal', step.title, [info.agent]);
    if (info.user) {
      svg.box(560, y, 180, 'coral', info.condition ? `User, ${info.condition}` : 'User', [info.user]);
      svg.arrow([[506, y + 26], [558, y + 26]]);
      if (info.asks) {
        svg.rect(520, y + 32, 24, 18, 'coral', { rx: 9 });
        svg.add(svg.text(532, y + 41, '?', { ramp: 'coral', size: 12, bold: true, anchor: 'middle' }));
      }
    }
    y += 52;
    if (index < s.steps.length - 1) svg.arrow([[34, y + 2], [34, y + 18]]);
    y += 20;
  });
  y += 8;
  svg.legend(y, [['teal', 'Agent'], ['coral', 'User']]);
  svg.rect(200, y - 10, 24, 20, 'coral', { rx: 10 });
  svg.add(svg.text(212, y, '?', { ramp: 'coral', size: 12, bold: true, anchor: 'middle' }), svg.text(232, y, 'the agent asks the user', { size: 12, sub: true }));
  svg.add(svg.text(400, y, 'W for Windows, M for macOS', { size: 12, sub: true }));
  return svg.render(y + 22);
}

function pluginCheck(s) {
  const svg = new Svg('pk-plugin-check', 'Paper Kit plugin check', 760);
  const p = s.plugin;
  svg.box(40, 20, 320, 'teal', 'Daily check', [`cron ${p.schedule}, every configured company`]);
  svg.box(400, 20, 320, 'teal', 'Check now', [`button on the ${p.displayName} page, its company`]);
  svg.arrow([[200, 74], [200, 96], [380, 96], [380, 114]]);
  svg.arrow([[560, 74], [560, 96], [380, 96]]);
  svg.box(160, 116, 440, 'teal', 'Read the company\'s config row', [`defaults: ${p.repository} on ${p.ref}`]);
  svg.arrow([[380, 170], [380, 192]]);
  svg.box(160, 194, 440, 'teal', 'Read each preset\'s .paperclip.yaml', [`${s.asm.folder}/{${s.asm.presets.join(',')}}, over public HTTPS`]);
  svg.box(620, 194, 130, 'plain', 'Read fails', ['no Task; the page', 'shows the cause']);
  svg.arrow([[600, 221], [618, 221]]);
  svg.arrow([[380, 248], [380, 270]]);
  svg.box(160, 272, 440, 'teal', 'Compare the company\'s preset revisions', ['one per agent, against ASM\'s']);
  svg.arrow([[380, 326], [380, 348]]);

  // The page statuses, as the page words them.
  const shown = p.statuses.filter((status) => status.key !== 'not_checked');
  const chipW = 136;
  const gap = 8;
  const total = shown.length * chipW + (shown.length - 1) * gap;
  if (total > 720) throw new Error('render-structure: the plugin statuses do not fit in one row');
  const start = Math.round((760 - total) / 2);
  shown.forEach((status, index) => {
    const x = start + index * (chipW + gap);
    svg.rect(x, 350, chipW, 32, status.key === 'update_available' || status.key === 'task_open' ? 'teal' : 'plain', { rx: 16 });
    svg.add(svg.text(x + chipW / 2, 366, status.text, { size: 12, anchor: 'middle', max: chipW - 12 }));
  });
  svg.add(svg.text(380, 398, 'the status of each row on the page', { size: 12, sub: true, anchor: 'middle' }));
  svg.arrow([[380, 410], [380, 432]], 'a revision differs and no Task is open', { at: [388, 421] });
  svg.box(160, 434, 440, 'teal', 'Opens one Task, assigned to AI Resources', [`"${p.taskTitle} <role>", as todo`]);
  svg.arrow([[380, 488], [380, 510]]);
  svg.box(160, 512, 440, 'gray', 'AI Resources applies it', ['instruction file, skill Sources, skills, revision']);
  svg.legend(596, [['teal', `${p.displayName} plugin`], ['gray', 'outside the plugin']]);
  return svg.render(616);
}

export function render(root = REPO) {
  const s = sources(root);
  return { 'structure.svg': structure(s), 'setup.svg': setup(s), 'plugin-check.svg': pluginCheck(s) };
}

// Writes the diagrams of the repo at root, or with --check compares them and returns 1 when one
// is out of date. The tests pass a copy of the repo as root.
export function main(argv, root = REPO) {
  const check = argv.includes('--check');
  if (argv.some((arg) => arg !== '--check')) {
    console.error('Usage: node scripts/render-structure.mjs [--check]');
    return 1;
  }
  const out = path.join(root, 'docs-site', 'public');
  let stale = 0;
  for (const [name, svg] of Object.entries(render(root))) {
    const file = path.join(out, name);
    // A checkout that turns line endings into CRLF holds the same diagram.
    const current = fs.existsSync(file) ? fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n') : null;
    const rel = path.relative(root, file).split(path.sep).join('/');
    if (check) {
      if (current !== svg) {
        console.error(`${rel} is out of date: run node scripts/render-structure.mjs`);
        stale += 1;
      } else console.log(`${rel} is up to date.`);
    } else if (current === svg) console.log(`${rel}: no changes.`);
    else {
      fs.mkdirSync(out, { recursive: true });
      fs.writeFileSync(file, svg);
      console.log(`Wrote ${rel}.`);
    }
  }
  return stale ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    process.exitCode = main(process.argv.slice(2));
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
