// Builds dist/ with the SDK's own esbuild presets, which keep React and the
// host's UI SDK external as the plugin loader expects. The worker bundle is
// ESM but carries CommonJS packages (yaml) that call require() for Node's own
// modules, so it gets a require of its own.
import fs from 'node:fs';
import { build } from 'esbuild';
import { createPluginBundlerPresets } from '@paperclipai/plugin-sdk/bundlers';

const presets = createPluginBundlerPresets({ uiEntry: 'src/ui/index.tsx', sourcemap: false });
fs.rmSync('dist', { recursive: true, force: true });
await build(presets.esbuild.manifest);
await build({
  ...presets.esbuild.worker,
  banner: { js: "import { createRequire as __paperKitRequire } from 'node:module'; const require = __paperKitRequire(import.meta.url);" },
});
await build({ ...presets.esbuild.ui, jsx: 'automatic' });
