import type { PaperclipPluginManifestV1 } from '@paperclipai/plugin-sdk';
import { DEFAULT_CONFIG } from './config.ts';

// Each capability is here because the worker or the page uses it, and nothing
// else is. The manifest test pins this list.
const manifest: PaperclipPluginManifestV1 = {
  id: 'kwonzweig.paper-kit',
  apiVersion: 1,
  version: '0.2.0',
  displayName: 'Paper Kit',
  description:
    'Checks the CAO, AR and ASA presets against ASM exports and assigns updates to AI Resources.',
  author: 'kwonzweig',
  categories: ['automation', 'ui'],
  capabilities: [
    'http.outbound',
    'companies.read',
    'agents.read',
    'issues.read',
    'issues.create',
    'plugin.state.read',
    'plugin.state.write',
    'jobs.schedule',
    'ui.page.register',
    'ui.sidebar.register',
  ],
  entrypoints: { worker: 'dist/worker.js', ui: 'dist/ui' },
  instanceConfigSchema: {
    type: 'object',
    properties: {
      repository: {
        type: 'string',
        title: 'Agent Stack Manager repository',
        description: 'The public GitHub repository, as owner/name, whose exports/paperclip/ folders hold the company presets.',
        default: DEFAULT_CONFIG.repository,
      },
      ref: {
        type: 'string',
        title: 'Branch, tag or commit',
        description: 'The ref the check reads: a branch, a tag or a full commit id. Change it only to point a test company at a test ref.',
        default: DEFAULT_CONFIG.ref,
      },
    },
    additionalProperties: false,
  },
  jobs: [
    {
      jobKey: 'daily-check',
      displayName: 'Daily check',
      description: 'Checks CAO, AR and ASA against Agent Stack Manager in every configured company.',
      schedule: '0 3 * * *',
    },
  ],
  ui: {
    slots: [
      { type: 'page', id: 'paper-kit-page', displayName: 'Paper Kit', exportName: 'PaperKitPage', routePath: 'paper-kit' },
      { type: 'sidebar', id: 'paper-kit-sidebar', displayName: 'Paper Kit', exportName: 'PaperKitSidebarLink' },
    ],
  },
};

export default manifest;
