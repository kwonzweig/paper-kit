import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { checkKey, tasksKey, type CheckRecord } from '../src/check.ts';
import type { PageView } from '../src/view.ts';
import { agent, COMPANY, FIXTURES, fakeGitHub, fixtureRevision, matchingAgents, OTHER_COMPANY, startHost } from './helpers.ts';

const RAW = 'https://raw.githubusercontent.com/kwonzweig/agent-stack-manager/main/exports/paperclip';
const OLD = 'a'.repeat(64);
const cao = (revision: string | null) => agent(`${COMPANY}-cao`, 'cao', 'CAO', revision);
const ar = (revision: string | null) => agent(`${COMPANY}-ar`, 'ar', 'AI Resources', revision);

const checkNow = (host: Awaited<ReturnType<typeof startHost>>, companyId = COMPANY) =>
  host.harness.performAction<PageView>('check-now', {}, { companyId });
const statuses = (view: PageView) => view.rows.map((row) => [row.label, row.status]);
const record = (host: Awaited<ReturnType<typeof startHost>>, companyId = COMPANY) =>
  host.harness.getState(checkKey(companyId)) as CheckRecord | undefined;

test('the fixtures are the ASM export folders, one per preset', () => {
  for (const id of ['cao', 'ar', 'asa']) {
    for (const file of ['.paperclip.yaml', 'COMPANY.md', `agents/${id}/AGENTS.md`]) {
      assert.ok(fs.existsSync(`${FIXTURES}${id}/${file}`), `${id}/${file}`);
    }
    assert.match(fixtureRevision(id), /^[0-9a-f]{64}$/);
  }
});

test('Up to date: all three agents carry the exported revision', async () => {
  const host = await startHost();
  const view = await checkNow(host);
  assert.deepEqual(statuses(view), [['CAO', 'up_to_date'], ['AI Resources', 'up_to_date'], ['AI Slop Auditor', 'up_to_date']]);
  assert.ok(view.rows.every((row) => row.statusText === 'Up to date'));
  assert.equal(view.cause, null);
  assert.equal(host.created.length, 0);
  assert.deepEqual(host.github.requested, [`${RAW}/cao/.paperclip.yaml`, `${RAW}/ar/.paperclip.yaml`, `${RAW}/asa/.paperclip.yaml`]);
});

test('a stale ASA opens one update for AR across manual and daily checks', async () => {
  const agents = [cao(fixtureRevision('cao')), ar(fixtureRevision('ar')), agent('audit', 'asa', 'AI Slop Auditor', OLD)];
  const host = await startHost({ agents });
  await host.harness.runJob('daily-check');
  const view = await checkNow(host);
  assert.equal(view.rows[2]?.status, 'task_open');
  assert.equal(host.created.length, 1);
  assert.equal(host.created[0].title, 'Apply ASM preset update: ASA');
  assert.equal(host.created[0].assigneeAgentId, `${COMPANY}-ar`);
  assert.ok(String(host.created[0].description).includes('/exports/paperclip/asa'));
});

test('Update Task open: a differing CAO opens one todo Task assigned to AR', async () => {
  const host = await startHost({ agents: [cao(OLD), ar(fixtureRevision('ar'))] });
  const view = await checkNow(host);
  assert.deepEqual(statuses(view), [['CAO', 'task_open'], ['AI Resources', 'up_to_date'], ['AI Slop Auditor', 'not_in_company']]);
  assert.equal(host.created.length, 1);
  const [task] = host.created;
  assert.equal(task.title, 'Apply ASM preset update: CAO');
  assert.equal(task.status, 'todo');
  assert.equal(task.assigneeAgentId, `${COMPANY}-ar`);
  assert.equal(task.companyId, COMPANY);
  assert.deepEqual(view.rows[0].task, { identifier: 'TST-1', path: '/issues/TST-1' });
  assert.equal(view.rows[0].statusText, 'Update Task open');
});

test('the Task body gives both revisions and links the export folder history on the ref', async () => {
  const host = await startHost({ agents: [cao(OLD), ar(fixtureRevision('ar'))] });
  await checkNow(host);
  const body = String(host.created[0].description);
  assert.ok(body.includes(`\`${OLD}\``), 'company revision');
  assert.ok(body.includes(`\`${fixtureRevision('cao')}\``), 'ASM revision');
  assert.ok(body.includes('https://github.com/kwonzweig/agent-stack-manager/commits/main/exports/paperclip/cao'));
  assert.ok(body.includes('https://github.com/kwonzweig/agent-stack-manager/tree/main/exports/paperclip/cao'));
});

test('no second Task while one is open, none again for the same revision, a new one for a new revision', async () => {
  const github = fakeGitHub();
  const host = await startHost({ agents: [cao(null), ar(fixtureRevision('ar'))], github });
  await checkNow(host);
  const again = await checkNow(host);
  assert.equal(again.rows[0].status, 'task_open');
  assert.deepEqual(again.rows[0].task, { identifier: 'TST-1', path: '/issues/TST-1' });
  await host.harness.runJob('daily-check');
  assert.equal(host.created.length, 1, 'still one Task while it is open');

  const first = (host.harness.getState(tasksKey(COMPANY)) as Record<string, { issueId: string }>).cao;
  await host.closeIssue(first.issueId);
  const afterClose = await checkNow(host);
  assert.equal(host.created.length, 1, 'a closed Task for this revision is not reopened');
  assert.equal(afterClose.rows[0].status, 'update_available');
  assert.equal(afterClose.rows[0].statusText, 'Update available');

  const NEW = 'b'.repeat(64);
  const changed = fs.readFileSync(`${FIXTURES}cao/.paperclip.yaml`, 'utf8').replace(fixtureRevision('cao'), NEW);
  const host2 = await startHost({
    agents: [cao(null), ar(fixtureRevision('ar'))],
    github: fakeGitHub({ replies: { [`${RAW}/cao/.paperclip.yaml`]: { status: 200, body: changed } } }),
  });
  await host2.harness.ctx.state.set(tasksKey(COMPANY), { cao: { revision: fixtureRevision('cao'), issueId: 'closed-issue', identifier: 'TST-9' } });
  const view = await checkNow(host2);
  assert.equal(host2.created.length, 1, 'a new revision opens a new Task');
  assert.ok(String(host2.created[0].description).includes(NEW));
  assert.equal(view.rows[0].status, 'task_open');
});

test('no second Task while one is open, even when ASM moves to another revision', async () => {
  const replies: Record<string, { status: number; body: string }> = {};
  const host = await startHost({ agents: [cao(null), ar(fixtureRevision('ar'))], github: fakeGitHub({ replies }) });
  await checkNow(host);
  assert.equal(host.created.length, 1);

  const NEW = 'b'.repeat(64);
  const changed = fs.readFileSync(`${FIXTURES}cao/.paperclip.yaml`, 'utf8').replace(fixtureRevision('cao'), NEW);
  replies[`${RAW}/cao/.paperclip.yaml`] = { status: 200, body: changed };
  const view = await checkNow(host);
  assert.equal(host.created.length, 1, 'no second Task while one is open');
  assert.equal(view.rows[0].asmRevision, NEW);
  assert.equal(view.rows[0].status, 'task_open');
  assert.deepEqual(view.rows[0].task, { identifier: 'TST-1', path: '/issues/TST-1' });
});

test('Up to date beside the open Task: when the preset matches again, the row keeps the link to its open Task', async () => {
  const replies: Record<string, { status: number; body: string }> = {};
  const host = await startHost({ agents: [cao(OLD), ar(fixtureRevision('ar'))], github: fakeGitHub({ replies }) });
  await checkNow(host);
  assert.equal(host.created.length, 1);

  // The ref moves back to the revision the company has, while the Task is still open.
  const back = fs.readFileSync(`${FIXTURES}cao/.paperclip.yaml`, 'utf8').replace(fixtureRevision('cao'), OLD);
  replies[`${RAW}/cao/.paperclip.yaml`] = { status: 200, body: back };
  const view = await checkNow(host);
  assert.equal(view.rows[0].status, 'up_to_date');
  assert.equal(view.rows[0].statusText, 'Up to date');
  assert.deepEqual(view.rows[0].task, { identifier: 'TST-1', path: '/issues/TST-1' }, 'the open Task stays linked');
  assert.equal(host.created.length, 1, 'no new Task');

  // Once that Task is closed, the row no longer links it.
  const first = (host.harness.getState(tasksKey(COMPANY)) as Record<string, { issueId: string }>).cao;
  await host.closeIssue(first.issueId);
  const closed = await checkNow(host);
  assert.equal(closed.rows[0].status, 'up_to_date');
  assert.equal(closed.rows[0].task, null);
});

test('the Task names no revision for AR to apply: AR takes the revision from the export as it is on the ref', async () => {
  const host = await startHost({ agents: [cao(OLD), ar(fixtureRevision('ar'))] });
  await checkNow(host);
  const body = String(host.created[0].description);
  assert.ok(body.includes(`ASM's revision when this Task was opened: \`${fixtureRevision('cao')}\``), body);
  assert.ok(body.includes("from the export as it is on `main` now"), body);
  assert.ok(body.includes("to the revision in that export's `.paperclip.yaml`"), body);
  assert.ok(!body.includes("to ASM's revision"), body);
});

test('a ref that is a full commit id is shortened to 12 characters in the preset link text', async () => {
  const commit = '0123456789abcdef0123456789abcdef01234567';
  const github = fakeGitHub({ refs: [commit] });
  const host = await startHost({ configs: { [COMPANY]: { ref: commit } }, github });
  const view = await checkNow(host);
  assert.equal(view.rows[0].preset.name, 'cao on 0123456789ab');
  assert.equal(view.rows[0].preset.url, `https://github.com/kwonzweig/agent-stack-manager/tree/${commit}/exports/paperclip/cao`);
  const branch = await (await startHost({ configs: { [COMPANY]: { ref: 'test-branch' } }, github: fakeGitHub({ refs: ['test-branch'] }) })).harness.performAction<PageView>('check-now', {}, { companyId: COMPANY });
  assert.equal(branch.rows[0].preset.name, 'cao on test-branch');
});

test('Not in this company: an agent without the package marker is not matched', async () => {
  const stranger = { ...cao(OLD), metadata: {} };
  const host = await startHost({ agents: [stranger, ar(fixtureRevision('ar'))] });
  const view = await checkNow(host);
  assert.deepEqual(statuses(view), [['CAO', 'not_in_company'], ['AI Resources', 'up_to_date'], ['AI Slop Auditor', 'not_in_company']]);
  assert.equal(view.rows[0].agent, null);
  assert.equal(view.rows[0].statusText, 'Not in this company');
  assert.equal(host.created.length, 0);
});

test('Update available, with no Task, when there is no AR to assign it to', async () => {
  const host = await startHost({ agents: [cao(OLD)] });
  const view = await checkNow(host);
  assert.deepEqual(statuses(view), [['CAO', 'update_available'], ['AI Resources', 'not_in_company'], ['AI Slop Auditor', 'not_in_company']]);
  assert.equal(host.created.length, 0);
});

for (const [name, reply, cause] of [
  ['a 404', { status: 404, body: '404: Not Found' }, '`exports/paperclip/ar/.paperclip.yaml` at `main` not found.'],
  ['a 403', { status: 403, body: 'Forbidden' }, 'GitHub answered 403 for `exports/paperclip/ar/.paperclip.yaml` at `main`.'],
  ['an unparsable file', { status: 200, body: 'agents: [unclosed' }, '`exports/paperclip/ar/.paperclip.yaml` at `main` could not be parsed.'],
  ['a file without the revision', { status: 200, body: 'schemaVersion: 7\nagents: {}\n' }, '`exports/paperclip/ar/.paperclip.yaml` at `main` has no agentStackManagerRevision for the ar preset.'],
  ['a network failure', new Error('getaddrinfo ENOTFOUND'), 'GitHub could not be reached for `exports/paperclip/ar/.paperclip.yaml` at `main`: getaddrinfo ENOTFOUND'],
] as const) {
  test(`Check failed: ${name} opens no Task and names the cause`, async () => {
    const host = await startHost({
      agents: [cao(OLD), ar(fixtureRevision('ar'))],
      github: fakeGitHub({ replies: { [`${RAW}/ar/.paperclip.yaml`]: reply } }),
    });
    const view = await checkNow(host);
    assert.equal(host.created.length, 0, 'fail whole: not even the differing CAO gets a Task');
    assert.deepEqual(statuses(view), [['CAO', 'check_failed'], ['AI Resources', 'check_failed'], ['AI Slop Auditor', 'check_failed']]);
    assert.ok(view.rows.every((row) => row.statusText === 'Check failed'));
    assert.equal(view.cause, cause, 'the page names the cause');
    assert.equal(record(host)?.cause, cause);
    assert.equal(host.harness.getState(tasksKey(COMPANY)), undefined);
  });
}

test('nothing is written beyond plugin state and the Task', async () => {
  const host = await startHost({ agents: [cao(OLD), ar(OLD)] });
  host.calls.length = 0;
  await checkNow(host);
  await host.harness.runJob('daily-check');
  await host.harness.getData('status', { companyId: COMPANY });
  const reads = new Set(['config.get', 'agents.list', 'companies.list', 'issues.get', 'state.get', 'http.fetch']);
  const writes = new Set(['state.set', 'issues.create']);
  const other = host.calls.filter((call) => !reads.has(call) && !writes.has(call) && !call.startsWith('logger.'));
  assert.deepEqual(other, []);
  assert.deepEqual(host.calls.filter((call) => writes.has(call)).sort(), ['issues.create', 'issues.create', 'state.set', 'state.set', 'state.set']);
});

test('a failed check saved by the previous plugin version still shows the failure and its cause', async () => {
  const host = await startHost();
  const cause = 'The exported file could not be parsed.';
  await host.harness.ctx.state.set(checkKey(COMPANY), {
    checkedAt: '2026-11-22T03:00:00.000Z',
    repository: 'kwonzweig/agent-stack-manager',
    ref: 'main',
    cause,
    presets: ['cao', 'ar'].map((id) => ({
      id, agent: null, companyRevision: null, asmRevision: null, status: 'unreachable', task: null,
    })),
  });
  const view = await host.harness.getData<PageView>('status', { companyId: COMPANY });
  assert.deepEqual(statuses(view), [['CAO', 'check_failed'], ['AI Resources', 'check_failed'], ['AI Slop Auditor', 'not_checked']]);
  assert.equal(view.cause, cause);
});

test('config pointed at another repository and ref reads from there, and the links follow', async () => {
  const github = fakeGitHub({ repo: 'someone/asm-fork', refs: ['test-branch'] });
  const host = await startHost({ agents: [cao(OLD), ar(fixtureRevision('ar'))], configs: { [COMPANY]: { repository: 'someone/asm-fork', ref: 'test-branch' } }, github });
  const view = await checkNow(host);
  assert.deepEqual(github.requested, [
    'https://raw.githubusercontent.com/someone/asm-fork/test-branch/exports/paperclip/cao/.paperclip.yaml',
    'https://raw.githubusercontent.com/someone/asm-fork/test-branch/exports/paperclip/ar/.paperclip.yaml',
    'https://raw.githubusercontent.com/someone/asm-fork/test-branch/exports/paperclip/asa/.paperclip.yaml',
  ]);
  assert.equal(view.rows[0].preset.url, 'https://github.com/someone/asm-fork/tree/test-branch/exports/paperclip/cao');
  assert.ok(String(host.created[0].description).includes('https://github.com/someone/asm-fork/commits/test-branch/exports/paperclip/cao'));
});

test('a config that names no GitHub repository fails whole with its cause', async () => {
  const host = await startHost({ agents: [cao(OLD), ar(OLD)], configs: { [COMPANY]: { repository: 'not a repo' } } });
  const view = await checkNow(host);
  assert.equal(host.github.requested.length, 0);
  assert.equal(host.created.length, 0);
  assert.equal(view.rows[0].statusText, 'Check failed');
  assert.equal(view.cause, 'The configured repository "not a repo" is not a GitHub owner/name.');
});

test('the daily job checks only the companies that have a config row', async () => {
  const agents = [cao(OLD), ar(fixtureRevision('ar')), ...matchingAgents(OTHER_COMPANY).map((a) => ({ ...a, metadata: { agentStackManagerPackageId: a.metadata.agentStackManagerPackageId } }))];
  const host = await startHost({ agents, configs: { [COMPANY]: {} } });
  await host.harness.runJob('daily-check');
  assert.ok(record(host), 'the configured company was checked');
  assert.equal(record(host, OTHER_COMPANY), undefined, 'the company without a config row was not');
  assert.deepEqual(host.created.map((task) => task.companyId), [COMPANY]);
});

test('Check now checks the company the page passes, and the job checks every configured company', async () => {
  const agents = [...matchingAgents(COMPANY), ...matchingAgents(OTHER_COMPANY)];
  const configs = { [COMPANY]: {}, [OTHER_COMPANY]: {} };
  const host = await startHost({ agents, configs });
  await checkNow(host, OTHER_COMPANY);
  assert.equal(record(host, COMPANY), undefined);
  assert.ok(record(host, OTHER_COMPANY));

  // A fresh host, so no record exists before the job runs.
  const fresh = await startHost({ agents, configs });
  await fresh.harness.runJob('daily-check');
  assert.ok(record(fresh, COMPANY), 'the job checked the first configured company');
  assert.ok(record(fresh, OTHER_COMPANY), 'the job checked the second configured company');
});

test('the page shows the version, no IDs, and how this copy updates', async () => {
  const host = await startHost();
  const before = await host.harness.getData<PageView>('status', { companyId: COMPANY });
  assert.deepEqual(statuses(before), [['CAO', 'not_checked'], ['AI Resources', 'not_checked'], ['AI Slop Auditor', 'not_checked']]);
  const view = await checkNow(host);
  assert.equal(view.version, '0.2.0');
  assert.equal(view.footer, 'Installed from a local build: update by hand, see Manage an existing company.');
  assert.deepEqual(view.rows[0].agent, { name: 'CAO', path: '/agents/cao' });
  assert.deepEqual(view.rows[1].agent, { name: 'AI Resources', path: '/agents/ai-resources' });
  assert.deepEqual(view.rows[2].agent, { name: 'AI Slop Auditor', path: '/agents/ai-slop-auditor' });
  // The SDK's DataTable wants a stable id on every row; the preset id is one.
  assert.deepEqual(view.rows.map((row) => row.id), ['cao', 'ar', 'asa']);
  assert.ok(!JSON.stringify(view).includes(COMPANY), 'no company or agent id reaches the page');
});
