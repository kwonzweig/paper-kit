// The fake API imports test presets from plugin/test/fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import http from 'node:http';
import { execFile, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';
import { importPreset, importRoutines, replaceRoutine } from '../scripts/import.mjs';

const fixtures = fileURLToPath(new URL('../plugin/test/fixtures/', import.meta.url));
const companyDir = fileURLToPath(new URL('../company/', import.meta.url));
const COMPANY_ID = '11111111-1111-4111-8111-111111111111';

// The SKILL.md paths each public repo offers on its tracked branch, as discover lists them.
const REPOS = {
  'kwonzweig/agent-operating-standards': { id: '1001', paths: ['skills/agent-operating-standards/SKILL.md'] },
  'vercel-labs/skills': { id: '1002', paths: ['skills/find-skills/SKILL.md', 'skills/other/SKILL.md'] },
  'kwonzweig/there-is-a-tool-for-that': { id: '1003', paths: ['skills/find-tools/SKILL.md'] },
  'blader/humanizer': { id: '1004', paths: ['SKILL.md'] },
  'kwonzweig/agent-stack-manager': { id: '1005', paths: ['packages/ar/.apm/skills/technology-research/SKILL.md', 'skills/fix-ai-sabotage/SKILL.md'] },
};
const BUNDLED = ['paperclipai/paperclip/paperclip', 'paperclipai/paperclip/complain', 'paperclipai/paperclip/suggestion-box'];

// Paperclip makes an agent's URL key from its name: CAO gives cao, AI Resources gives ai-resources.
const urlKey = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
const skillName = (file) => (path.posix.dirname(file) === '.' ? null : path.posix.basename(path.posix.dirname(file)));

function frontmatter(text) {
  const match = text.replace(/\r\n/g, '\n').match(/^---\n([\s\S]*?)\n---\n?([\s\S]*)$/);
  return match ? { head: match[1], body: match[2].trim() } : { head: '', body: text.trim() };
}

function fakePaperclip(exportRoot = fixtures) {
  const state = { calls: [], sources: [], skills: [], agents: [], routines: [], missing: new Set() };
  let n = 0;
  const id = () => `00000000-0000-4000-8000-${String(++n).padStart(12, '0')}`;
  const send = (res, status, body) => { res.writeHead(status, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
  const repoOf = (url) => url.replace(/^https:\/\/github\.com\//, '');

  function addSkills(source, paths) {
    for (const file of paths) {
      const entry = source.entries.find((item) => item.path === file);
      if (entry) entry.selection = 'selected';
      else source.entries.push({ path: file, selection: 'selected' });
      const repo = REPOS[source.fullName];
      const slug = skillName(file) ?? source.fullName.split('/')[1];
      const hash = createHash('sha256').update(`${repo.id}:${file}`).digest('hex').slice(0, 16);
      // Paperclip names the key itself; the key in an ASM stub is not kept.
      if (!state.skills.some((skill) => skill.sourceId === source.id && skill.path === file)) {
        state.skills.push({ key: `github/${repo.id}/${hash}/${slug}`, slug, sourceId: source.id, path: file });
      }
    }
  }

  function resolveSkill(ref) {
    return state.skills.find((skill) => skill.key === ref || skill.slug === ref)?.key ?? null;
  }

  function importBundle(body, mode) {
    const files = body.source?.files ?? {};
    const stub = Object.keys(files).find((file) => /^skills\/[^/]+\/SKILL\.md$/.test(file));
    // Unpinned skill stubs fail the import with 422, even with include.skills false.
    if (stub) {
      return [422, { error: `External skill source "${stub.split('/')[1]}" must resolve to a pinned Git commit before import.` }];
    }
    if (mode === 'agent_safe' && body.collisionStrategy === 'replace') return [422, { error: 'Safe imports cannot replace.' }];
    const settings = files['.paperclip.yaml'] ?? '';
    const result = { agents: [], routines: [], warnings: [] };
    if (body.include?.agents) {
      for (const file of Object.keys(files).filter((name) => /^agents\/[^/]+\/AGENTS\.md$/.test(name))) {
        const slug = file.split('/')[1];
        if (mode === 'agent_safe' && !body.adapterOverrides?.[slug]) {
          return [403, { error: 'Adapter type "process" is not allowed in safe imports' }];
        }
        const { head, body: instructions } = frontmatter(files[file]);
        const front = YAML.parse(head);
        const name = front.name;
        const skills = front.skills ?? [];
        const block = YAML.parse(settings)?.agents?.[slug] ?? {};
        const taken = state.agents.some((agent) => agent.name === name);
        const agent = {
          id: id(), name: taken ? `${name} 2` : name, role: block.role ?? front.role ?? 'general', status: 'paused',
          adapterType: body.adapterOverrides?.[slug]?.adapterType ?? 'process', reportsTo: null, instructions,
          // Paperclip disables timers on import, even when the package requests one.
          runtimeConfig: { ...block.runtime, heartbeat: { ...block.runtime?.heartbeat, enabled: false } },
          permissions: { canCreateAgents: true, ...block.permissions },
          metadata: {
            agentStackManagerPackageId: block.metadata?.agentStackManagerPackageId,
            agentStackManagerRevision: block.metadata?.agentStackManagerRevision,
          },
          // The AGENTS.md skills list becomes the desired skills, resolved by slug to Source skills.
          desiredSkills: [...BUNDLED, ...skills.map(resolveSkill).filter(Boolean)],
        };
        agent.urlKey = urlKey(agent.name);
        state.agents.push(agent);
        result.agents.push({ slug, id: agent.id, action: 'created', name: agent.name });
        for (const skill of skills) result.warnings.push(`Agent ${slug} references skill ${skill}, but that skill is not present in the package.`);
      }
    }
    if (body.include?.issues) {
      for (const file of Object.keys(files).filter((name) => /^tasks\/[^/]+\/TASK\.md$/.test(name))) {
        const slug = file.split('/')[1];
        const { head, body: description } = frontmatter(files[file]);
        const assignee = head.match(/^assignee: (.+)$/m)?.[1].trim();
        const agent = state.agents.find((item) => item.urlKey === assignee);
        // Paperclip 2026.1106.0 plans every routine as a new one, whatever collisionStrategy says.
        const routine = { id: id(), title: head.match(/^name: (.+)$/m)[1].trim(), description, status: 'paused', assigneeAgentId: agent?.id ?? null };
        state.routines.push(routine);
        result.routines.push({ slug, id: routine.id, action: 'created', title: routine.title, status: 'paused' });
        if (!agent) result.warnings.push(`Routine ${slug} was imported without an assignee and will stay paused until one is set.`);
      }
    }
    return [200, result];
  }

  const server = http.createServer(async (req, res) => {
    let raw = '';
    for await (const chunk of req) raw += chunk;
    const body = raw ? JSON.parse(raw) : undefined;
    const url = new URL(req.url, 'http://fake');
    state.calls.push({ method: req.method, path: url.pathname, body });
    const company = `/api/companies/${COMPANY_ID}`;
    const route = `${req.method} ${url.pathname}`;

    if (req.method === 'GET' && url.pathname.startsWith('/asm/')) {
      const file = path.join(exportRoot, ...url.pathname.slice('/asm/'.length).split('/'));
      if (state.missing.has(url.pathname) || !fs.existsSync(file)) { res.writeHead(404); return res.end('404: Not Found'); }
      res.writeHead(200, { 'content-type': 'text/plain' });
      return res.end(fs.readFileSync(file, 'utf8').replace(/\r\n/g, '\n'));
    }
    if (route === `GET ${company}/agents`) return send(res, 200, state.agents);
    const agentMatch = url.pathname.match(/^\/api\/agents\/([^/]+)$/);
    if (agentMatch) {
      const agent = state.agents.find((item) => item.id === agentMatch[1]);
      if (!agent) return send(res, 404, { error: 'Agent not found' });
      if (req.method === 'GET') return send(res, 200, agent);
      if (req.method === 'PATCH') {
        if (state.ignoreRuntime) return send(res, 200, { ...agent, ...body });
        return send(res, 200, Object.assign(agent, body));
      }
    }
    if (route === `GET ${company}/skill-sources`) return send(res, 200, state.sources);
    if (route === `POST ${company}/skill-sources/discover`) {
      if (state.limited > 0) {
        state.limited -= 1;
        return send(res, 429, { error: 'Too many scans.', code: 'skill_source_scan_limited', retryAfterSeconds: 0.01 });
      }
      const repo = REPOS[repoOf(body.repositoryUrl)];
      if (!repo) return send(res, 422, { error: 'GitHub branch or commit was not found.' });
      return send(res, 200, {
        connectionId: null, repositoryId: repo.id, repositoryUrl: body.repositoryUrl, fullName: repoOf(body.repositoryUrl),
        trackingRef: body.trackingRef, commitSha: createHash('sha1').update(body.repositoryUrl).digest('hex'),
        candidates: repo.paths.map((file) => ({ path: file, name: skillName(file) ?? repoOf(body.repositoryUrl).split('/')[1], error: null })),
      });
    }
    if (route === `POST ${company}/skill-sources`) {
      state.onCreateSource?.();
      if (state.sources.some((source) => source.repositoryUrl === body.repositoryUrl && source.trackingRef === body.trackingRef)) {
        return send(res, 409, { error: 'This repository and branch are already in Sources. Manage its skills there.' });
      }
      const source = {
        id: id(), repositoryUrl: body.repositoryUrl, fullName: repoOf(body.repositoryUrl), trackingRef: body.trackingRef,
        commitSha: body.commitSha, revision: 1, excludedFolders: body.excludedFolders, automaticUpdates: true, entries: [],
      };
      state.sources.push(source);
      addSkills(source, body.selectedPaths);
      return send(res, 201, { imported: state.skills.filter((skill) => skill.sourceId === source.id), source });
    }
    const sourceMatch = url.pathname.match(new RegExp(`^${company}/skill-sources/([^/]+)$`));
    if (req.method === 'PATCH' && sourceMatch) {
      const source = state.sources.find((item) => item.id === sourceMatch[1]);
      if (body.revision !== source.revision) return send(res, 409, { error: 'This source changed. Reload before saving your selection.' });
      source.revision += 1;
      addSkills(source, body.selectedPaths);
      return send(res, 200, { source });
    }
    if (route === 'POST /api/companies/import') {
      const [status, result] = importBundle(body, 'board_full');
      return send(res, status, result);
    }
    if (route === `POST ${company}/imports/apply`) {
      const [status, result] = importBundle(body, 'agent_safe');
      return send(res, status, result);
    }
    const syncMatch = url.pathname.match(/^\/api\/agents\/([^/]+)\/skills\/sync$/);
    if (req.method === 'POST' && syncMatch) {
      const agent = state.agents.find((item) => item.id === syncMatch[1]);
      const keys = body.desiredSkills.map(resolveSkill);
      if (keys.includes(null)) return send(res, 422, { error: 'Unknown skill' });
      if (body.mode === 'add') agent.desiredSkills = [...new Set([...agent.desiredSkills, ...keys])];
      if (body.mode === 'remove') agent.desiredSkills = agent.desiredSkills.filter((key) => !keys.includes(key));
      if (body.mode === 'replace') agent.desiredSkills = [...BUNDLED, ...keys];
      const desiredSkills = agent.desiredSkills.map((key) =>
        key.endsWith(`/${state.unresolvedSlug}`) ? state.unresolvedSlug : key);
      return send(res, 200, { adapterType: agent.adapterType, desiredSkills });
    }
    if (route === `GET ${company}/routines`) return send(res, 200, state.routines);
    const routineMatch = url.pathname.match(/^\/api\/routines\/([^/]+)$/);
    if (req.method === 'PATCH' && routineMatch) {
      const routine = state.routines.find((item) => item.id === routineMatch[1]);
      if (!routine) return send(res, 404, { error: 'Routine not found' });
      Object.assign(routine, body);
      return send(res, 200, routine);
    }
    send(res, 404, { error: `No fake route for ${route}` });
  });

  return new Promise((resolve) => server.listen(0, '127.0.0.1', () => {
    const origin = `http://127.0.0.1:${server.address().port}`;
    resolve({
      state, origin, exportBase: `${origin}/asm`,
      close: () => new Promise((done) => server.close(done)),
      writes: () => state.calls.filter((call) => call.method !== 'GET'),
    });
  }));
}

async function withFake(run, exportRoot) {
  const fake = await fakePaperclip(exportRoot);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-instance-'));
  fs.writeFileSync(path.join(root, 'paper-kit-host.json'), JSON.stringify({ target: { root, instanceId: 'moss', port: Number(new URL(fake.origin).port) } }));
  try {
    await run(fake, { root, companyId: COMPANY_ID, exportBase: fake.exportBase });
  } finally {
    await fake.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
}

test('preset cao creates one Source per repo and branch, with SKILL.md paths selected', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  const sources = Object.fromEntries(fake.state.sources.map((source) => [source.fullName, source]));
  assert.deepEqual(Object.keys(sources).sort(), ['blader/humanizer', 'kwonzweig/agent-operating-standards', 'kwonzweig/there-is-a-tool-for-that', 'vercel-labs/skills']);
  assert.deepEqual(sources['vercel-labs/skills'].entries.map((entry) => entry.path), ['skills/find-skills/SKILL.md']);
  assert.deepEqual(sources['blader/humanizer'].entries.map((entry) => entry.path), ['SKILL.md'], 'a root skill selects SKILL.md');
  const creates = fake.state.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/skill-sources'));
  for (const create of creates) {
    assert.equal(create.body.trackingRef, 'main', 'the Source tracks the stub branch');
    const discover = fake.state.calls.find((call) => call.path.endsWith('/discover') && call.body.repositoryUrl === create.body.repositoryUrl);
    assert.ok(discover, `${create.body.repositoryUrl} was discovered first`);
    assert.equal(create.body.commitSha, createHash('sha1').update(create.body.repositoryUrl).digest('hex'), 'the commit discover resolved');
    assert.equal(create.body.automaticUpdates, undefined, 'automatic updates stay at Paperclip default');
  }
  const order = fake.writes().map((call) => call.path);
  assert.ok(order.lastIndexOf(`/api/companies/${COMPANY_ID}/skill-sources`) < order.indexOf('/api/companies/import'), 'Sources exist before the import');
}));

// The CAO export with a fifth skill on vercel-labs/skills, the repo and branch find-skills is on.
function sharedRepoExport() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-export-'));
  fs.cpSync(path.join(fixtures, 'cao'), path.join(dir, 'cao'), { recursive: true });
  const agent = path.join(dir, 'cao/agents/cao/AGENTS.md');
  fs.writeFileSync(agent, fs.readFileSync(agent, 'utf8').replace(/\r\n/g, '\n').replace('  - humanizer\n', '  - humanizer\n  - other\n'));
  const stub = path.join(dir, 'cao/skills/other/SKILL.md');
  fs.mkdirSync(path.dirname(stub), { recursive: true });
  fs.writeFileSync(stub, fs.readFileSync(path.join(dir, 'cao/skills/find-skills/SKILL.md'), 'utf8').replace(/find-skills/g, 'other'));
  return dir;
}

test('two stubs on the same repo and branch make one Source that selects both SKILL.md paths', async () => {
  const dir = sharedRepoExport();
  try {
    await withFake(async (fake, options) => {
      const result = await importPreset('cao', options);
      const creates = fake.state.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/skill-sources')
        && call.body.repositoryUrl === 'https://github.com/vercel-labs/skills');
      assert.equal(creates.length, 1, 'a second create for the same repo and branch is refused with 409');
      assert.deepEqual(creates[0].body.selectedPaths, ['skills/find-skills/SKILL.md', 'skills/other/SKILL.md']);
      assert.equal(fake.state.sources.length, 4);
      assert.ok(result.skills.some((key) => key.endsWith('/other')), 'the fifth skill is assigned');
    }, dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('preset cao imports the agent through the board route with no skill stub in the payload', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  const imports = fake.state.calls.filter((call) => call.path.endsWith('/import') || call.path.endsWith('/imports/apply'));
  assert.equal(imports.length, 1);
  const [{ path: route, body }] = imports;
  assert.equal(route, '/api/companies/import', 'the board route, because the export has no adapter');
  assert.deepEqual(Object.keys(body.source.files).sort(), ['.paperclip.yaml', 'COMPANY.md', 'agents/cao/AGENTS.md']);
  assert.equal(body.source.type, 'inline');
  assert.equal(body.source.expectedFileCount, 3);
  assert.deepEqual(body.include, { company: false, agents: true, skills: false, projects: false, issues: false });
  assert.deepEqual(body.target, { mode: 'existing_company', companyId: COMPANY_ID });
  assert.deepEqual(body.agents, ['cao']);
  assert.equal(body.pauseAutomations, true);
  assert.equal(body.adapterOverrides, undefined);
  const [cao] = fake.state.agents;
  assert.equal(cao.name, 'CAO');
  assert.equal(cao.role, 'ceo');
  assert.equal(cao.adapterType, 'process');
  assert.equal(cao.metadata.agentStackManagerPackageId, 'cao');
}));

// The export file as ASM's main has it, and the same file as the import payload carried it.
const exported = (id, file) => fs.readFileSync(path.join(fixtures, id, ...file.split('/')), 'utf8').replace(/\r\n/g, '\n');
const sentFiles = (fake, id) => fake.state.calls.find((call) => call.path === '/api/companies/import' && call.body.agents?.[0] === id).body.source.files;
const agentFile = (text) => { const { head, body } = frontmatter(text); return { front: YAML.parse(head), body }; };
const agentSettings = (text, id) => YAML.parse(text).agents[id];

test('the fixtures are the export as ASM writes it: every agent general, with no rights', () => {
  for (const id of ['cao', 'ar', 'asa']) {
    assert.equal(agentFile(exported(id, `agents/${id}/AGENTS.md`)).front.role, 'general');
    const settings = agentSettings(exported(id, '.paperclip.yaml'), id);
    assert.equal(settings.role, 'general');
    assert.equal(settings.permissions, undefined);
  }
});

test('preset cao makes CAO the ceo in AGENTS.md and .paperclip.yaml, and sends the rest of the export as it is', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  const files = sentFiles(fake, 'cao');
  const sent = agentFile(files['agents/cao/AGENTS.md']);
  const source = agentFile(exported('cao', 'agents/cao/AGENTS.md'));
  assert.deepEqual(sent.front, { ...source.front, role: 'ceo' });
  assert.equal(sent.body, source.body, 'the Instruction body is the export\'s');
  assert.deepEqual(agentSettings(files['.paperclip.yaml'], 'cao'), { ...agentSettings(exported('cao', '.paperclip.yaml'), 'cao'), role: 'ceo' },
    'only the role changes: the metadata and the runtime are the export\'s, and CAO gets no rights entry');
  assert.equal(files['COMPANY.md'], exported('cao', 'COMPANY.md'));
  const [cao] = fake.state.agents;
  assert.equal(cao.role, 'ceo');
  assert.equal(cao.instructions, source.body);
  assert.deepEqual(cao.metadata, agentSettings(exported('cao', '.paperclip.yaml'), 'cao').metadata);
}));

test('preset ar gives AI Resources the right to create agents in .paperclip.yaml, and sends the rest of the export as it is', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  await importPreset('ar', options);
  const files = sentFiles(fake, 'ar');
  assert.equal(files['agents/ar/AGENTS.md'], exported('ar', 'agents/ar/AGENTS.md'), 'the role stays general and the body is the export\'s');
  assert.deepEqual(agentSettings(files['.paperclip.yaml'], 'ar'),
    { ...agentSettings(exported('ar', '.paperclip.yaml'), 'ar'), permissions: { canCreateAgents: true } });
  assert.equal(files['COMPANY.md'], exported('ar', 'COMPANY.md'));
  const ar = fake.state.agents.find((agent) => agent.metadata.agentStackManagerPackageId === 'ar');
  assert.equal(ar.role, 'general');
  assert.equal(ar.instructions, agentFile(exported('ar', 'agents/ar/AGENTS.md')).body);
  assert.equal(agentSettings(sentFiles(fake, 'cao')['.paperclip.yaml'], 'cao').permissions, undefined,
    'CAO creates agents as the ceo, so its payload carries no rights entry');
  const arSync = fake.state.calls.filter((call) => call.path === `/api/agents/${ar.id}/skills/sync`);
  assert.deepEqual(arSync.map((call) => call.body.desiredSkills), [agentFile(exported('ar', 'agents/ar/AGENTS.md')).front.skills],
    'the skills are the export\'s');
}));

test('a desired slug echoed without a resolved source key is not an installed skill', () => withFake(async (fake, options) => {
  fake.state.unresolvedSlug = 'humanizer';
  await assert.rejects(importPreset('cao', options), /did not get humanizer/);
}));

test('preset cao assigns its skills by slug and they resolve to the Source skills', () => withFake(async (fake, options) => {
  const result = await importPreset('cao', options);
  const sync = fake.state.calls.filter((call) => call.path.endsWith('/skills/sync'));
  assert.equal(sync.length, 1);
  assert.equal(sync[0].path, `/api/agents/${fake.state.agents[0].id}/skills/sync`);
  assert.deepEqual(sync[0].body, { mode: 'add', desiredSkills: ['agent-operating-standards', 'find-tools', 'find-skills', 'humanizer'] });
  const keys = fake.state.skills.map((skill) => skill.key);
  for (const key of keys) assert.ok(fake.state.agents[0].desiredSkills.includes(key), `${key} is assigned`);
  assert.deepEqual(result.skills.sort(), keys.sort(), 'the result names the keys Paperclip gave');
}));

test('preset ar reuses the Sources CAO already created and adds only its own repo', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  const before = fake.state.sources.length;
  await importPreset('ar', options);
  const creates = fake.state.calls.filter((call) => call.method === 'POST' && call.path.endsWith('/skill-sources')).length;
  assert.equal(creates, before + 1, 'no create is sent for a repo and branch already in Sources');
  assert.equal(fake.state.sources.at(-1).fullName, 'kwonzweig/agent-stack-manager');
  const ar = fake.state.agents.find((agent) => agent.metadata.agentStackManagerPackageId === 'ar');
  assert.equal(ar.name, 'AI Resources');
  assert.equal(ar.role, 'general');
  assert.ok(ar.desiredSkills.some((key) => key.endsWith('/technology-research')));
}));

test('a preset skill at a path its existing Source does not select is added to that Source', () => withFake(async (fake, options) => {
  fake.state.sources.push({ id: 'pre', repositoryUrl: 'https://github.com/vercel-labs/skills', fullName: 'vercel-labs/skills',
    trackingRef: 'main', revision: 3, excludedFolders: [], entries: [{ path: 'skills/other/SKILL.md', selection: 'selected' }] });
  await importPreset('cao', options);
  const patch = fake.state.calls.find((call) => call.method === 'PATCH');
  assert.equal(patch.path, `/api/companies/${COMPANY_ID}/skill-sources/pre`);
  assert.deepEqual(patch.body, { revision: 3, selectedPaths: ['skills/other/SKILL.md', 'skills/find-skills/SKILL.md'], excludedFolders: [] });
  assert.equal(fake.state.sources.filter((source) => source.fullName === 'vercel-labs/skills').length, 1);
}));

test('a preset rerun changes nothing: no second agent, Source or import', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  const agents = fake.state.agents.length, sources = fake.state.sources.length;
  const writes = fake.writes().length;
  const result = await importPreset('cao', options);
  assert.equal(fake.state.agents.length, agents, 'a second import with rename would add "CAO 2"');
  assert.equal(fake.state.sources.length, sources);
  const again = fake.writes().slice(writes);
  assert.deepEqual(again.map((call) => call.path), [`/api/agents/${fake.state.agents[0].id}/skills/sync`], 'only the idempotent assignment repeats');
  assert.equal(result.agent.action, 'kept');
}));

test('an export file that cannot be read fails the preset before anything is written', () => withFake(async (fake, options) => {
  fake.state.missing.add('/asm/cao/skills/humanizer/SKILL.md');
  await assert.rejects(importPreset('cao', options), /cao\/skills\/humanizer\/SKILL\.md.*404/);
  assert.deepEqual(fake.writes(), []);
}));

test('preset accepts only the three company roles', () => withFake(async (_fake, options) => {
  await assert.rejects(importPreset('web-app-engineer', options), /cao.*ar.*asa/);
}));

const daily = { enabled: true, intervalSec: 86400, skipTimerWhenNoActionableWork: false };

test('AR and ASA report to CAO and can run with empty inboxes, without starting them during import', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  await importPreset('ar', options);
  const [cao, ar] = fake.state.agents;
  assert.deepEqual(ar.runtimeConfig.heartbeat, daily);
  await importPreset('asa', options);
  const asa = fake.state.agents[2];
  assert.equal(asa.name, 'AI Slop Auditor');
  assert.equal(asa.permissions.canCreateAgents, false);
  assert.deepEqual(asa.runtimeConfig.heartbeat, daily);
  assert.equal(cao.runtimeConfig.heartbeat.enabled, false);
  assert.deepEqual([ar.reportsTo, asa.reportsTo], [cao.id, cao.id]);
  assert.ok(fake.state.agents.every((agent) => agent.status === 'paused'));
  const source = fake.state.sources.find((item) => item.fullName === 'kwonzweig/agent-stack-manager');
  assert.deepEqual(source.entries.map((entry) => entry.path), ['packages/ar/.apm/skills/technology-research/SKILL.md', 'skills/fix-ai-sabotage/SKILL.md']);
  assert.ok(asa.desiredSkills.some((key) => key.endsWith('/fix-ai-sabotage')));
}));

test('a moved ASA with hiring enabled needs a recorded grant before setup proceeds', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  await importPreset('asa', options);
  const asa = fake.state.agents[1];
  // A company transfer on Paperclip 2026.1117.0 drops false from the export and defaults hiring to true.
  asa.permissions.canCreateAgents = true;
  asa.reportsTo = 'manager';
  asa.runtimeConfig.heartbeat.enabled = false;
  const previous = structuredClone(asa);
  await assert.rejects(importPreset('asa', { ...options, heartbeat: '86400' }), /canCreateAgents/);
  assert.deepEqual(asa, previous);
  const kept = await importPreset('asa', { ...options, expectAsaHiring: true });
  assert.equal(kept.agent.canCreateAgents, true);
  assert.deepEqual(asa, previous);
  asa.permissions.canCreateAgents = false;
  await assert.rejects(importPreset('asa', { ...options, expectAsaHiring: true }), /canCreateAgents/);
  assert.equal(asa.permissions.canCreateAgents, false);
}));

test('migration changes the old AR timer in place and keeps later overrides, unrelated runtime and reporting lines', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  const ar = { id: 'old', name: 'AI Resources', reportsTo: 'manager', status: 'idle', metadata: { agentStackManagerPackageId: 'ar' },
    desiredSkills: ['company-skill'], runtimeConfig: { aiConnection: { id: 'ours' }, heartbeat: {
      enabled: true, intervalSec: 3600, maxConcurrentRuns: 2, skipTimerWhenNoActionableWork: true, wakeOnAssignment: true,
    } } };
  fake.state.agents.push(ar);
  await importPreset('ar', options);
  assert.equal(ar.runtimeConfig.heartbeat.intervalSec, 3600, 'a user can also choose hourly');
  await importPreset('ar', { ...options, heartbeat: '86400' });
  assert.deepEqual(ar.runtimeConfig, { aiConnection: { id: 'ours' }, heartbeat: { ...daily, maxConcurrentRuns: 2, wakeOnAssignment: true } });
  assert.equal(ar.reportsTo, 'manager');
  assert.equal(ar.status, 'idle');
  assert.ok(ar.desiredSkills.includes('company-skill'));
  await importPreset('asa', { ...options, heartbeat: 'off' });
  const asa = fake.state.agents[2];
  assert.equal(asa.runtimeConfig.heartbeat.enabled, false);
  ar.runtimeConfig.heartbeat.intervalSec = 7200;
  const count = fake.writes().length;
  await importPreset('ar', options);
  await importPreset('asa', options);
  assert.equal(ar.runtimeConfig.heartbeat.intervalSec, 7200);
  assert.equal(asa.runtimeConfig.heartbeat.enabled, false);
  assert.equal(fake.state.agents.length, 3);
  assert.ok(fake.writes().slice(count).every((call) => call.path.endsWith('/skills/sync')));
}));

test('an imported timer reset by Paperclip can be restored and a failed readback blocks success', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  fake.state.ignoreRuntime = true;
  await assert.rejects(importPreset('ar', options), /heartbeat/i);
  fake.state.ignoreRuntime = false;
  await importPreset('ar', { ...options, heartbeat: '7200' });
  assert.equal(fake.state.agents.length, 2);
  assert.deepEqual(fake.state.agents[1].runtimeConfig.heartbeat, { ...daily, intervalSec: 7200 });
}));

test('a slow Source scan does not roll back a concurrent runtime change', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  const ar = { id: 'old', name: 'AI Resources', reportsTo: 'manager', status: 'idle', metadata: { agentStackManagerPackageId: 'ar' },
    desiredSkills: [], runtimeConfig: { heartbeat: { enabled: true, intervalSec: 3600 } } };
  fake.state.agents.push(ar);
  fake.state.onCreateSource = () => { ar.runtimeConfig.heartbeat.maxConcurrentRuns = 3; };
  await importPreset('ar', { ...options, heartbeat: '86400' });
  assert.deepEqual(ar.runtimeConfig.heartbeat, { ...daily, maxConcurrentRuns: 3 });
}));

test('no orphaned auditor is imported and malformed overrides make no writes', () => withFake(async (fake, options) => {
  await assert.rejects(importPreset('asa', options), /CAO/);
  await assert.rejects(importPreset('cao', { ...options, heartbeat: '0' }), /heartbeat/);
  assert.deepEqual(fake.writes(), []);
  await importPreset('cao', options);
  const writes = fake.writes().length;
  await assert.rejects(importPreset('asa', { ...options, expectAsaHiring: true }), /existing ASA/);
  assert.equal(fake.writes().length, writes);
}));

test('a terminated auditor is replaced but multiple current auditors are not updated at random', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  await importPreset('asa', options);
  fake.state.agents[1].status = 'terminated';
  const next = await importPreset('asa', options);
  assert.equal(next.agent.action, 'imported');
  fake.state.agents[1].status = 'idle';
  const writes = fake.writes().length;
  await assert.rejects(importPreset('asa', options), /more than one/i);
  assert.equal(fake.writes().length, writes);
}));

const companyImport = (fake) => fake.state.calls.find((item) => item.path === '/api/companies/import' && item.body.include.issues);

// company/ and one routine more, so that a test can tell the routines of a company apart.
function twoRoutines(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pk-company-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.cpSync(companyDir, dir, { recursive: true });
  const task = fs.readFileSync(path.join(dir, 'tasks/disk-cleanup/TASK.md'), 'utf8');
  fs.mkdirSync(path.join(dir, 'tasks/weekly-report'));
  fs.writeFileSync(path.join(dir, 'tasks/weekly-report/TASK.md'), task.replace('name: Disk cleanup', 'name: Weekly report').replace('slug: disk-cleanup', 'slug: weekly-report'));
  const settings = YAML.parse(fs.readFileSync(path.join(dir, '.paperclip.yaml'), 'utf8'));
  settings.routines['weekly-report'] = { status: 'paused', triggers: [] };
  fs.writeFileSync(path.join(dir, '.paperclip.yaml'), YAML.stringify(settings));
  return dir;
}

test('routines imports company/ inline through the board route, assigned to CAO by its URL key', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  const result = await importRoutines({ ...options, companyDir });
  const call = companyImport(fake);
  assert.deepEqual(Object.keys(call.body.source.files).sort(), ['.paperclip.yaml', 'COMPANY.md', 'tasks/disk-cleanup/TASK.md']);
  assert.deepEqual(call.body.include, { company: false, agents: false, skills: false, projects: false, issues: true });
  assert.deepEqual(call.body.target, { mode: 'existing_company', companyId: COMPANY_ID });
  assert.equal(call.body.pauseAutomations, true);
  const [routine] = fake.state.routines;
  assert.equal(routine.title, 'Disk cleanup');
  assert.equal(routine.assigneeAgentId, fake.state.agents[0].id);
  assert.equal(routine.status, 'paused');
  assert.ok(routine.description.endsWith('\n\n## Company-specific setup'), 'it ends with the setup heading');
  assert.deepEqual(result.routines, [{ slug: 'disk-cleanup', action: 'created' }]);
}));

test('a routines rerun sends no import and adds no copy', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  await importRoutines({ ...options, companyDir });
  const writes = fake.writes().length;
  const result = await importRoutines({ ...options, companyDir });
  assert.equal(fake.state.routines.length, 1, 'Paperclip would import a second copy');
  assert.deepEqual(fake.writes().slice(writes), []);
  assert.deepEqual(result.routines, [{ slug: 'disk-cleanup', action: 'kept' }]);
}));

test('routines imports only the routine the company does not have yet', (t) => withFake(async (fake, options) => {
  await importPreset('cao', options);
  fake.state.routines.push({ id: 'existing', title: 'Disk cleanup', description: 'Kept as set.', status: 'paused', assigneeAgentId: fake.state.agents[0].id });
  const result = await importRoutines({ ...options, companyDir: twoRoutines(t) });
  const call = companyImport(fake);
  assert.deepEqual(Object.keys(call.body.source.files).sort(), ['.paperclip.yaml', 'COMPANY.md', 'tasks/weekly-report/TASK.md']);
  assert.deepEqual(Object.keys(YAML.parse(call.body.source.files['.paperclip.yaml']).routines), ['weekly-report']);
  assert.equal(fake.state.routines[0].description, 'Kept as set.');
  assert.deepEqual(result.routines, [{ slug: 'disk-cleanup', action: 'kept' }, { slug: 'weekly-report', action: 'created' }]);
}));

test('routines creates nothing when the company has no CAO to assign a routine to', (t) => withFake(async (fake, options) => {
  await assert.rejects(importRoutines({ ...options, companyDir: twoRoutines(t) }), /no CAO agent to assign Disk cleanup, Weekly report to\. Import the CAO preset first/);
  assert.deepEqual(fake.writes(), [], 'no import is sent');
  assert.equal(fake.state.routines.length, 0);
}));

test('the routines command exits non-zero and says to import CAO first when the company has no CAO', () => withFake(async (fake, options) => {
  const script = fileURLToPath(new URL('../scripts/import.mjs', import.meta.url));
  const run = promisify(execFile)(process.execPath, [script, 'routines', '--root', options.root, '--company', options.companyId]);
  const failed = await run.then(() => null, (error) => error);
  assert.ok(failed, 'the command fails');
  assert.equal(failed.code, 1);
  assert.match(failed.stderr, /Import the CAO preset first/);
  assert.deepEqual(fake.writes(), []);
}));

test('routines fails when Paperclip imports a routine with no assignee', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  fake.state.agents[0].urlKey = 'chief-agent-officer';
  await assert.rejects(importRoutines({ ...options, companyDir }), /without an assignee/);
  assert.equal(fake.state.routines.length, 1, 'the import happened; the script reports it instead of hiding it');
}));

test('a routine left without an assignee by an earlier run fails a later routines run', () => withFake(async (fake, options) => {
  fake.state.routines.push({ id: 'left', title: 'Disk cleanup', description: '', status: 'paused', assigneeAgentId: null });
  await importPreset('cao', options);
  const writes = fake.writes().length;
  await assert.rejects(importRoutines({ ...options, companyDir }), /Disk cleanup is in the company without an assignee/);
  assert.deepEqual(fake.writes().slice(writes), [], 'nothing is imported again');
  assert.equal(fake.state.routines.length, 1);
}));

function changedCompany(t, change = (text) => text) {
  const dir = twoRoutines(t);
  const task = path.join(dir, 'tasks/disk-cleanup/TASK.md');
  fs.writeFileSync(task, `${change(fs.readFileSync(task, 'utf8').replace(/\r\n/g, '\n'))}\nOne changed line.\n`);
  return dir;
}

test('routines --replace updates the existing routine in place and keeps the company\'s own setup, with no import and no copy', (t) => withFake(async (fake, options) => {
  await importPreset('cao', options);
  await importRoutines({ ...options, companyDir });
  const [routine] = fake.state.routines;
  const setup = '\n\nCleanup folders: /srv/work\n';
  routine.description += setup;
  const before = { ...routine };
  const writes = fake.writes().length;
  const result = await replaceRoutine('disk-cleanup', { ...options, companyDir: changedCompany(t) });
  assert.deepEqual(result.routines, [{ slug: 'disk-cleanup', id: before.id, action: 'updated', updated: ['title', 'description'] }]);
  // A board import with collisionStrategy replace still creates a second routine in Paperclip
  // 2026.1106.0, so the script updates the routine itself.
  const sent = fake.writes().slice(writes);
  assert.deepEqual(sent.map((call) => `${call.method} ${call.path}`), [`PATCH /api/routines/${before.id}`]);
  assert.deepEqual(Object.keys(sent[0].body).sort(), ['description', 'title']);
  assert.equal(fake.state.routines.length, 1);
  assert.ok(routine.description.endsWith(`One changed line.\n\n## Company-specific setup${setup}`), routine.description);
  assert.equal(routine.description.split('## Company-specific setup').length, 2, 'one setup section');
  assert.doesNotMatch(routine.description, /^---/, 'the frontmatter is not part of the description');
  assert.equal(routine.status, before.status, 'the routine stays as it was set');
  assert.equal(routine.assigneeAgentId, before.assigneeAgentId);
}));

test('routines --replace gives a routine imported without the setup heading one', () => withFake(async (fake, options) => {
  await importPreset('cao', options);
  await importRoutines({ ...options, companyDir });
  const [routine] = fake.state.routines;
  routine.description = routine.description.replace(/\n\n## Company-specific setup$/, '');
  await replaceRoutine('disk-cleanup', { ...options, companyDir });
  assert.ok(routine.description.endsWith('\n\n## Company-specific setup'), routine.description);
}));

test('routines --replace finds the routine by its TASK.md name and changes nothing when the company has no such name', (t) => withFake(async (fake, options) => {
  await importPreset('cao', options);
  await importRoutines({ ...options, companyDir });
  const before = fake.state.routines.map((item) => ({ ...item }));
  const writes = fake.writes().length;
  const dir = changedCompany(t, (text) => text.replace(/^name: .+$/m, 'name: Disk sweep'));
  await assert.rejects(replaceRoutine('disk-cleanup', { ...options, companyDir: dir }), /no routine named Disk sweep/);
  assert.deepEqual(fake.writes().slice(writes), [], 'no PATCH and no import');
  assert.deepEqual(fake.state.routines, before);
}));

test('routines --replace refuses a slug company/ does not have, or a routine the company does not have', () => withFake(async (fake, options) => {
  await assert.rejects(replaceRoutine('no-such-routine', { ...options, companyDir }), /no-such-routine.*company\//);
  await assert.rejects(replaceRoutine('disk-cleanup', { ...options, companyDir }), /no routine named Disk cleanup/);
  assert.deepEqual(fake.writes(), []);
}));

test('a preset import waits when Paperclip limits how fast skills are read, then goes on', () => withFake(async (fake, options) => {
  fake.state.limited = 1;
  const result = await importPreset('cao', options);
  assert.equal(result.agent.action, 'imported');
  assert.equal(fake.state.limited, 0);
}));

test('the command line help names the Board as Paperclip writes it', async () => {
  const help = spawnSync(process.execPath, [fileURLToPath(new URL('../scripts/import.mjs', import.meta.url)), '--help'], { encoding: 'utf8' });
  assert.equal(help.status, 0);
  assert.match(help.stdout, /The calls are made\nas the Board, so run this on the instance's host\./);
});
