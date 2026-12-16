// company/ is the native company package Paper Kit owns. It carries routines only,
// and every routine arrives paused with no trigger that could start it.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import YAML from 'yaml';

const root = fileURLToPath(new URL('../company/', import.meta.url));

function files(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    return entry.isDirectory() ? files(full) : [path.relative(root, full).split(path.sep).join('/')];
  });
}

function frontmatter(rel) {
  const text = fs.readFileSync(path.join(root, rel), 'utf8').replace(/\r\n/g, '\n');
  const match = text.match(/^---\n([\s\S]*?)\n---\n/);
  assert.ok(match, `${rel} starts with YAML frontmatter`);
  return YAML.parse(match[1]);
}

const settings = () => YAML.parse(fs.readFileSync(path.join(root, '.paperclip.yaml'), 'utf8'));
const taskSlugs = () => files(root)
  .map((rel) => rel.match(/^tasks\/([^/]+)\/TASK\.md$/)?.[1])
  .filter(Boolean);

test('company/ is a native company package', () => {
  const company = frontmatter('COMPANY.md');
  assert.equal(company.schema, 'agentcompanies/v1');
  assert.equal(company.kind, 'company');
  assert.ok(company.name && company.slug, 'COMPANY.md names the package');
  assert.equal(settings().schemaVersion, 7);
});

test('company/ holds no agents and no skills', () => {
  for (const rel of files(root)) {
    assert.ok(!/^(?:agents|skills)\//.test(rel), `${rel} is an agent or skill folder`);
    assert.ok(!/(?:^|\/)(?:AGENTS|SKILL)\.md$/.test(rel), `${rel} is an agent or skill file`);
    assert.ok(rel === 'COMPANY.md' || rel === '.paperclip.yaml' || /^tasks\/[^/]+\/TASK\.md$/.test(rel), `${rel} is not a company, settings or routine file`);
  }
  const yaml = settings();
  assert.equal(yaml.agents, undefined, '.paperclip.yaml configures no agent');
  assert.equal(yaml.skills, undefined, '.paperclip.yaml configures no skill');
});

test('every task is a recurring routine assigned by an agent URL key', () => {
  const slugs = taskSlugs();
  assert.ok(slugs.length > 0, 'the package holds at least one routine');
  for (const slug of slugs) {
    const task = frontmatter(`tasks/${slug}/TASK.md`);
    assert.equal(task.schema, 'agentcompanies/v1', slug);
    assert.equal(task.kind, 'task', slug);
    assert.equal(task.slug, slug, `${slug} frontmatter slug matches its folder`);
    assert.equal(task.recurring, true, `${slug} is recurring, so it imports as a routine`);
    // Paperclip matches an assignee against the URL key it makes from the agent's name:
    // CAO gives cao, AI Resources gives ai-resources. Any other value imports unassigned.
    assert.ok(['cao', 'ai-resources'].includes(task.assignee), `${slug} assignee ${task.assignee}`);
  }
});

test('every routine is paused with no enabled trigger', () => {
  const routines = settings().routines || {};
  assert.deepEqual(Object.keys(routines).sort(), taskSlugs().sort(), 'one settings entry per routine');
  for (const [slug, routine] of Object.entries(routines)) {
    assert.equal(routine.status, 'paused', `${slug} is paused`);
    for (const trigger of routine.triggers || []) {
      assert.equal(trigger.enabled, false, `${slug} has an enabled ${trigger.kind} trigger`);
    }
  }
});
