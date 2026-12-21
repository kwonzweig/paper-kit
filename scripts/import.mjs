// Brings the company roles from their ASM export folders into a Paperclip company, and the
// routines from company/. Paperclip's own import creates no skill Source, refuses unpinned skill
// stubs and refuses an agent with no adapter on its agent-safe route, so this script makes the
// calls in order. Every
// command can be run again safely.
import fs from 'node:fs/promises';
import path from 'node:path';
import { parseArgs } from 'node:util';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { boardApi, readInstance } from './instance.mjs';

const EXPORTS = 'https://raw.githubusercontent.com/kwonzweig/agent-stack-manager/main/exports/paperclip';
const COMPANY_DIR = fileURLToPath(new URL('../company/', import.meta.url));
export const PRESETS = ['cao', 'ar', 'asa'];
const PACKAGE_ID = 'agentStackManagerPackageId';
const COMPANY_SETUP = '\n\n## Company-specific setup';
// Paperclip can grant hiring on creation when the preset omits permissions.
const COMPANY_SHAPE = {
  cao: { role: 'ceo' },
  ar: { permissions: { canCreateAgents: true } },
  asa: { permissions: { canCreateAgents: false } },
};

function frontmatter(text, where) {
  const match = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  if (!match) throw new Error(`${where} has no YAML frontmatter.`);
  return { data: YAML.parse(match[1]) ?? {}, body: match[2].trim() };
}

async function client(root, companyId) {
  if (!/^[0-9a-f-]{36}$/i.test(companyId ?? '')) throw new Error('--company must be the company id.');
  return { call: await boardApi(await readInstance(root)), company: `/companies/${companyId}`, companyId };
}

async function readExport(exportBase, id, file) {
  const url = `${exportBase}/${id}/${file}`;
  const response = await fetch(url);
  if (!response.ok) throw new Error(`Could not read the ASM export ${id}/${file}: ${url} answered ${response.status}.`);
  return response.text();
}

// Reads the export folder: the agent file, the settings, and one skill stub per AGENTS.md slug.
async function readPreset(id, exportBase) {
  const files = {};
  for (const file of ['COMPANY.md', '.paperclip.yaml', `agents/${id}/AGENTS.md`]) files[file] = await readExport(exportBase, id, file);
  const settings = YAML.parse(files['.paperclip.yaml'])?.agents?.[id];
  if (settings?.metadata?.[PACKAGE_ID] !== id) throw new Error(`The ASM export ${id}/.paperclip.yaml does not mark the agent as ${id}.`);
  const slugs = frontmatter(files[`agents/${id}/AGENTS.md`], `${id}/agents/${id}/AGENTS.md`).data.skills ?? [];
  const stubs = [];
  for (const slug of slugs) {
    const where = `${id}/skills/${slug}/SKILL.md`;
    const source = frontmatter(await readExport(exportBase, id, `skills/${slug}/SKILL.md`), where).data.metadata?.sources?.[0];
    if (source?.kind !== 'github-dir' || !/^[\w.-]+\/[\w.-]+$/.test(source.repo ?? '') || typeof source.path !== 'string' || !source.trackingRef) {
      throw new Error(`The ASM export ${where} has no github-dir source with a repo, path and trackingRef.`);
    }
    const folder = source.path.replace(/^\.?\/?|\/$/g, '');
    stubs.push({ slug, repositoryUrl: `https://github.com/${source.repo}`, trackingRef: source.trackingRef,
      selectedPath: folder ? `${folder}/SKILL.md` : 'SKILL.md' });
  }
  return { files, slugs, stubs };
}

// Puts the company's shape for this preset into the files the import sends: the role in the
// AGENTS.md frontmatter and in .paperclip.yaml, the rights in .paperclip.yaml. The rest of each file,
// the Instruction body included, is sent as the export has it.
function withCompanyShape(id, files) {
  const shape = COMPANY_SHAPE[id];
  const agentPath = `agents/${id}/AGENTS.md`;
  const settings = YAML.parseDocument(files['.paperclip.yaml']);
  if (shape.role) settings.setIn(['agents', id, 'role'], shape.role);
  for (const [right, value] of Object.entries(shape.permissions ?? {})) settings.setIn(['agents', id, 'permissions', right], value);
  let agent = files[agentPath];
  if (shape.role) {
    const [, head, rest] = agent.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---(\n?[\s\S]*)$/);
    const front = YAML.parseDocument(head);
    front.set('role', shape.role);
    agent = `---\n${front.toString()}---${rest}`;
  }
  return { ...files, '.paperclip.yaml': settings.toString(), [agentPath]: agent };
}

// One Source per repo and branch. A Source already in the company is reused, and a path it does
// not select yet is added to its selection; Paperclip refuses a second Source for the same pair.
async function ensureSources(api, stubs) {
  const groups = new Map();
  for (const stub of stubs) {
    const key = `${stub.repositoryUrl.toLowerCase()}\n${stub.trackingRef}`;
    if (!groups.has(key)) groups.set(key, { repositoryUrl: stub.repositoryUrl, trackingRef: stub.trackingRef, paths: [] });
    if (!groups.get(key).paths.includes(stub.selectedPath)) groups.get(key).paths.push(stub.selectedPath);
  }
  const existing = await api.call('GET', `${api.company}/skill-sources`);
  const results = [];
  for (const group of groups.values()) {
    const found = existing.find((source) => source.repositoryUrl.toLowerCase() === group.repositoryUrl.toLowerCase()
      && source.trackingRef === group.trackingRef);
    if (found) {
      const selected = (found.entries ?? []).filter((entry) => entry.selection === 'selected').map((entry) => entry.path);
      const missing = group.paths.filter((file) => !selected.includes(file));
      if (missing.length > 0) {
        await api.call('PATCH', `${api.company}/skill-sources/${found.id}`, {
          revision: found.revision, selectedPaths: [...selected, ...missing], excludedFolders: found.excludedFolders ?? [],
        });
      }
      results.push({ repository: group.repositoryUrl, trackingRef: group.trackingRef, action: missing.length ? 'selection extended' : 'kept' });
      continue;
    }
    const discovery = await api.call('POST', `${api.company}/skill-sources/discover`,
      { repositoryUrl: group.repositoryUrl, trackingRef: group.trackingRef });
    const offered = (discovery.candidates ?? []).map((candidate) => candidate.path);
    const absent = group.paths.filter((file) => !offered.includes(file));
    if (absent.length > 0) throw new Error(`${group.repositoryUrl} at ${group.trackingRef} has no ${absent.join(', ')}.`);
    await api.call('POST', `${api.company}/skill-sources`, {
      repositoryUrl: group.repositoryUrl, trackingRef: group.trackingRef, commitSha: discovery.commitSha,
      selectedPaths: group.paths, excludedFolders: [],
    });
    results.push({ repository: group.repositoryUrl, trackingRef: group.trackingRef, action: 'created' });
  }
  return results;
}

export function findPresetAgent(agents, id) {
  const matches = agents.filter((agent) => agent.status !== 'terminated' && agent.metadata?.[PACKAGE_ID] === id);
  if (matches.length > 1) throw new Error(`More than one agent has the ${id} preset. Check the company's agents.`);
  return matches[0];
}

export function presetHeartbeat(id, value = id === 'cao' ? 'off' : '86400') {
  if (value === 'off') return { enabled: false };
  if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new Error('--heartbeat takes off or a positive interval in seconds.');
  }
  return { enabled: true, intervalSec: Number(value), ...(id !== 'cao' && { skipTimerWhenNoActionableWork: false }) };
}

function matchesHeartbeat(agent, expected) {
  return Object.entries(expected).every(([key, value]) => agent.runtimeConfig?.heartbeat?.[key] === value);
}

export function checkHeartbeat(agent, expected) {
  if (!matchesHeartbeat(agent, expected)) {
    throw new Error(`Check the heartbeat on ${agent.name}. Expected ${JSON.stringify(expected)}.`);
  }
}

// A full company export can omit false and restore ASA with hiring enabled.
export function checkAsaHiring(agent, expected = false) {
  if (agent.permissions?.canCreateAgents !== expected) {
    throw new Error(`Expected ASA permissions.canCreateAgents=${expected}. Compare the source permissions before resuming ASA (INSTALL.md, step 3).`);
  }
}

const importBody = (companyId, rootPath, files, include) => ({
  source: { type: 'inline', rootPath, files, expectedFileCount: Object.keys(files).length },
  include: { company: false, agents: false, skills: false, projects: false, issues: false, ...include },
  target: { mode: 'existing_company', companyId },
  collisionStrategy: 'rename',
  pauseAutomations: true,
});

export async function importPreset(id, { root, companyId, exportBase = EXPORTS, heartbeat, expectAsaHiring }) {
  if (!PRESETS.includes(id)) throw new Error(`preset takes ${PRESETS.join(', ')}.`);
  const api = await client(root, companyId);
  const agents = await api.call('GET', `${api.company}/agents`);
  let agent = findPresetAgent(agents, id);
  const cao = findPresetAgent(agents, 'cao');
  if (id !== 'cao' && !cao) throw new Error('Import CAO first.');
  if (expectAsaHiring && (id !== 'asa' || !agent)) throw new Error('--expect-asa-hiring is only for an existing ASA with a recorded hiring grant.');
  if (id === 'asa' && agent) checkAsaHiring(agent, expectAsaHiring);
  const expected = agent && heartbeat === undefined ? null : presetHeartbeat(id, heartbeat);
  const preset = await readPreset(id, exportBase);
  const sources = await ensureSources(api, preset.stubs);
  const action = agent ? 'kept' : 'imported';
  if (agent) {
    // Source scans can wait on rate limits. Merge into the current runtime.
    agent = await api.call('GET', `/agents/${agent.id}`);
  } else {
    // The board route, because the export has no adapter; the stubs stay out of the files.
    await api.call('POST', '/companies/import', { ...importBody(companyId, id, withCompanyShape(id, preset.files), { agents: true }), agents: [id] });
    agent = findPresetAgent(await api.call('GET', `${api.company}/agents`), id);
    if (!agent) throw new Error(`The import of ${id} finished, but no agent in the company carries the ${id} marker.`);
  }
  // Paperclip disables timers on import. Apply the policy while the agent is still paused.
  // An existing off or hourly setting can be deliberate. Only migrate it when explicitly requested.
  const patch = {};
  if (id !== 'cao' && !agent.reportsTo) patch.reportsTo = cao.id;
  if (expected && !matchesHeartbeat(agent, expected)) {
    const runtime = agent.runtimeConfig;
    patch.runtimeConfig = { ...runtime, heartbeat: { ...runtime?.heartbeat, ...expected } };
  }
  if (Object.keys(patch).length) {
    await api.call('PATCH', `/agents/${agent.id}`, patch);
    agent = await api.call('GET', `/agents/${agent.id}`);
  }
  if (expected) checkHeartbeat(agent, expected);
  if (id === 'asa') checkAsaHiring(agent, expectAsaHiring);
  if (patch.reportsTo && agent.reportsTo !== cao.id) throw new Error(`${agent.name} must report to CAO.`);
  const assigned = await api.call('POST', `/agents/${agent.id}/skills/sync`, { mode: 'add', desiredSkills: preset.slugs });
  // An invalid source can echo the requested slug even when it has no skill version.
  const skills = preset.slugs.map((slug) => (assigned.desiredSkills ?? [])
    .find((key) => key.startsWith('github/') && key.endsWith(`/${slug}`)));
  const unresolved = preset.slugs.filter((_slug, index) => !skills[index]);
  if (unresolved.length > 0) throw new Error(`${agent.name} did not get ${unresolved.join(', ')} from its Sources.`);
  return { preset: id, agent: { id: agent.id, name: agent.name, action, reportsTo: agent.reportsTo,
    canCreateAgents: agent.permissions?.canCreateAgents, heartbeat: agent.runtimeConfig?.heartbeat }, sources, skills };
}

async function readCompany(companyDir) {
  const tasks = [];
  for (const slug of (await fs.readdir(path.join(companyDir, 'tasks'))).sort()) {
    const file = `tasks/${slug}/TASK.md`;
    const text = await fs.readFile(path.join(companyDir, file), 'utf8');
    const { data, body } = frontmatter(text, `company/${file}`);
    tasks.push({ slug, file, text, title: data.name, description: body });
  }
  const read = (file) => fs.readFile(path.join(companyDir, file), 'utf8');
  return { tasks, companyFile: await read('COMPANY.md'), settings: YAML.parse(await read('.paperclip.yaml')) };
}

const unassignedError = (titles) => new Error(`${titles.join(', ')} ${titles.length > 1 ? 'are' : 'is'} in the company without an assignee. `
  + 'Import CAO first, then set the assignee in Paperclip.');

// A Paperclip routine carries no slug and its import stores no origin, so a routine is matched to
// its TASK.md by title, the TASK.md name.
export async function importRoutines({ root, companyId, companyDir = COMPANY_DIR }) {
  const api = await client(root, companyId);
  const company = await readCompany(companyDir);
  const existing = await api.call('GET', `${api.company}/routines`);
  const missing = company.tasks.filter((task) => !existing.some((routine) => routine.title === task.title));
  const kept = existing.filter((routine) => company.tasks.some((task) => task.title === routine.title));
  const unassignedKept = kept.filter((routine) => !routine.assigneeAgentId).map((routine) => routine.title);
  if (unassignedKept.length > 0) throw unassignedError(unassignedKept);
  const results = company.tasks.map((task) => ({ slug: task.slug, action: missing.includes(task) ? 'created' : 'kept' }));
  if (missing.length === 0) return { routines: results };
  // Every routine in company/ is assigned to CAO. Without CAO in the company Paperclip would import
  // it with no assignee, so nothing is created.
  if (!findPresetAgent(await api.call('GET', `${api.company}/agents`), 'cao')) {
    throw new Error(`The company has no CAO agent to assign ${missing.map((task) => task.title).join(', ')} to. `
      + 'Import the CAO preset first (node scripts/import.mjs preset cao), then run routines again.');
  }
  const routines = Object.fromEntries(Object.entries(company.settings.routines ?? {}).filter(([slug]) => missing.some((task) => task.slug === slug)));
  const files = {
    'COMPANY.md': company.companyFile,
    '.paperclip.yaml': YAML.stringify({ ...company.settings, routines }),
    ...Object.fromEntries(missing.map((task) => [
      task.file,
      // Every routine ends with the heading under which the Board records the company's own setup.
      task.text.replace(/\r\n/g, '\n').replace(task.description, () => task.description + COMPANY_SETUP),
    ])),
  };
  const result = await api.call('POST', '/companies/import', importBody(companyId, 'company', files, { issues: true }));
  const unassigned = (result.warnings ?? []).filter((warning) => /without an assignee/.test(warning));
  if (unassigned.length > 0) throw new Error(`${unassigned.join(' ')} Import CAO first, then set the assignee in Paperclip.`);
  return { routines: results };
}

// Paperclip 2026.1106.0 imports every routine as a new one, whatever the collision strategy, so a
// changed routine is updated in place: its title and description, nothing else. Its assignee,
// status and triggers stay as they are in Paperclip. The routine is found by the TASK.md title.
export async function replaceRoutine(slug, { root, companyId, companyDir = COMPANY_DIR }) {
  const api = await client(root, companyId);
  const task = (await readCompany(companyDir)).tasks.find((item) => item.slug === slug);
  if (!task) throw new Error(`${slug} is not a routine in company/.`);
  const matches = (await api.call('GET', `${api.company}/routines`)).filter((routine) => routine.title === task.title);
  if (matches.length === 0) throw new Error(`The company has no routine named ${task.title}; run routines first.`);
  if (matches.length > 1) throw new Error(`The company has ${matches.length} routines named ${task.title}; keep one, then run this again.`);
  const [routine] = matches;
  // The routine keeps what was recorded for this company under its Company-specific setup.
  const [, companySetup = ''] = routine.description?.split(/\r?\n\r?\n## Company-specific setup(?=\r?\n|$)/) ?? [];
  const description = task.description + COMPANY_SETUP + companySetup;
  await api.call('PATCH', `/routines/${routine.id}`, {
    title: task.title, description,
    ...(routine.latestRevisionId ? { baseRevisionId: routine.latestRevisionId } : {}),
  });
  return { routines: [{ slug, id: routine.id, action: 'updated', updated: ['title', 'description'] }] };
}

const usage = `Paper Kit import\n\n`
  + `  node scripts/import.mjs preset <cao|ar|asa> [--heartbeat <seconds|off>] [--expect-asa-hiring] --root <root> --company <company-id>\n`
  + `  node scripts/import.mjs routines --root <root> --company <company-id>\n`
  + `  node scripts/import.mjs routines --replace <slug> --root <root> --company <company-id>\n\n`
  + `--root is the instance directory that host-prepare made. preset reads the export folder in ASM,\n`
  + `creates the skill Sources, imports the agent and assigns its skills; it makes CAO the company's ceo\n`
  + `and gives AI Resources the right to create agents. New AR and ASA timers run daily. An existing\n`
  + `timer changes only with --heartbeat. --expect-asa-hiring only verifies an existing hiring grant.\n`
  + `routines imports the routines in company/ that the\n`
  + `company does not have, matched by the TASK.md name. --replace writes a routine's title and instructions\n`
  + `again and keeps its company-specific setup, assignee, status and triggers. The calls are made\n`
  + `as the Board, so run this on the instance's host.\n`;

async function main(argv) {
  const { values, positionals } = parseArgs({ args: argv, allowPositionals: true,
    options: { root: { type: 'string' }, company: { type: 'string' }, heartbeat: { type: 'string' },
      'expect-asa-hiring': { type: 'boolean' }, replace: { type: 'string' }, help: { type: 'boolean' } } });
  if (values.help) return process.stdout.write(usage);
  const options = { root: values.root, companyId: values.company };
  const [command, id] = positionals;
  let result;
  if (command === 'preset' && positionals.length === 2 && values.replace === undefined) {
    result = await importPreset(id, { ...options, heartbeat: values.heartbeat, expectAsaHiring: values['expect-asa-hiring'] });
  } else if (command === 'routines' && positionals.length === 1 && values.heartbeat === undefined && !values['expect-asa-hiring']) {
    result = values.replace === undefined ? await importRoutines(options) : await replaceRoutine(values.replace, options);
  } else throw new Error(usage);
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main(process.argv.slice(2)).catch((error) => {
    process.stderr.write(`${error.message}\n`);
    process.exitCode = 1;
  });
}
