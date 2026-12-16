// The built package is what Paperclip loads, so it is tested too: `npm test`
// builds first. A worker bundle that cannot even be imported fails here.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import source from '../src/manifest.ts';

const dist = new URL('../dist/', import.meta.url);

test('the built manifest is the source manifest', async () => {
  const built = (await import(new URL('manifest.js', dist).href)).default;
  assert.deepEqual(built, source);
});

test('the built worker and page load', async () => {
  const worker = (await import(new URL('worker.js', dist).href)).default;
  assert.equal(typeof worker.definition.setup, 'function');
  assert.ok(fs.existsSync(new URL('ui/index.js', dist)));
  const ui = fs.readFileSync(new URL('ui/index.js', dist), 'utf8');
  assert.match(ui, /export \{[^}]*PaperKitPage[^}]*\}/);
  assert.match(ui, /PaperKitSidebarLink/);
});

// The SDK declares more shared components than the host hands a plugin page.
// Paperclip 2026.1106.0 puts exactly these on its plugin bridge (read from its
// ui-dist); anything else throws at render and the page shows "failed to
// render", as ActionBar did on a real instance.
const HOST_SDK_UI = new Set([
  'usePluginData', 'usePluginAction', 'useHostContext', 'useHostLocation', 'useHostNavigation',
  'usePluginStream', 'usePluginToast', 'copyTextToClipboard', 'MarkdownBlock', 'MetricCard',
  'StatusBadge', 'DataTable', 'KeyValueList', 'JsonTree', 'Spinner', 'ErrorBoundary',
  'MarkdownEditor', 'FileTree', 'IssuesList', 'AssigneePicker', 'ProjectPicker', 'ManagedRoutinesList',
]);

test('the page names a failed check as a failed check, and its table scrolls sideways in its own container', () => {
  const ui = fs.readFileSync(new URL('ui/index.js', dist), 'utf8');
  assert.ok(ui.includes('The last check failed:'), 'cause prefix');
  assert.ok(!ui.includes('ASM not reachable:'), 'no ASM prefix for a cause that may be a bad config');
  assert.match(ui, /overflowX:\s*"auto"/);
  // The table keeps a width its columns fit in, so a narrow pane scrolls it instead of squeezing it.
  assert.match(ui, /minWidth:\s*\d{3,}/);
});

test('the page uses only what the host provides to a plugin page', () => {
  const ui = fs.readFileSync(new URL('ui/index.js', dist), 'utf8');
  const imports = [...ui.matchAll(/import\s*\{([^}]*)\}\s*from\s*["']@paperclipai\/plugin-sdk\/ui["']/g)];
  assert.ok(imports.length > 0, 'the page imports the SDK UI');
  const names = imports.flatMap((m) => m[1].split(',').map((part) => part.trim().split(/\s+as\s+/)[0]).filter(Boolean));
  assert.deepEqual(names.filter((name) => !HOST_SDK_UI.has(name)), []);
});
