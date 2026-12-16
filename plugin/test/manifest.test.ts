import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { pluginManifestV1Schema, PLUGIN_CAPABILITIES } from '@paperclipai/shared';
import manifest from '../src/manifest.ts';

const pkg = JSON.parse(fs.readFileSync(new URL('../package.json', import.meta.url), 'utf8'));

test('the manifest declares exactly the capabilities the worker and page use', () => {
  assert.deepEqual([...manifest.capabilities].sort(), [
    'agents.read',
    'companies.read',
    'http.outbound',
    'issues.create',
    'issues.read',
    'jobs.schedule',
    'plugin.state.read',
    'plugin.state.write',
    'ui.page.register',
    'ui.sidebar.register',
  ]);
  for (const capability of manifest.capabilities) assert.ok(PLUGIN_CAPABILITIES.includes(capability), capability);
});

test("the manifest passes Paperclip's own manifest schema", () => {
  const result = pluginManifestV1Schema.safeParse(manifest);
  assert.ok(result.success, JSON.stringify(result.error?.issues));
});

test('the manifest and the package agree on name, version and entry points', () => {
  assert.equal(pkg.name, '@kwonzweig/paper-kit-plugin');
  assert.equal(manifest.displayName, 'Paper Kit');
  assert.equal(manifest.version, pkg.version);
  assert.equal(pkg.paperclipPlugin.worker, manifest.entrypoints.worker);
  assert.equal(pkg.paperclipPlugin.ui, manifest.entrypoints.ui);
  assert.deepEqual(pkg.files, ['dist']);
});

test('config has only repository and ref, defaulting to ASM on main', () => {
  const schema = manifest.instanceConfigSchema as { properties: Record<string, { default: string }> };
  assert.deepEqual(Object.keys(schema.properties), ['repository', 'ref']);
  assert.equal(schema.properties.repository.default, 'kwonzweig/agent-stack-manager');
  assert.equal(schema.properties.ref.default, 'main');
});

test('the ref setting says it takes a branch, a tag or a full commit id', () => {
  const schema = manifest.instanceConfigSchema as { properties: Record<string, { title: string; description: string }> };
  assert.equal(schema.properties.ref.title, 'Branch, tag or commit');
  assert.equal(schema.properties.ref.description, 'The ref the check reads: a branch, a tag or a full commit id. Change it only to point a test company at a test ref.');
});

test('one daily job, one page and its sidebar entry', () => {
  assert.deepEqual(manifest.jobs?.map((job) => [job.jobKey, job.schedule]), [['daily-check', '0 3 * * *']]);
  assert.deepEqual(manifest.ui?.slots?.map((slot) => slot.type), ['page', 'sidebar']);
});
