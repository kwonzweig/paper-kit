import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { definePlugin, runWorker, type PluginContext } from '@paperclipai/plugin-sdk';
import { checkKey, runCheck, type CheckRecord } from './check.ts';
import { pageView } from './view.ts';

// A package Paperclip installed by name sits under its node_modules; a local
// build is run from where it was built.
const installedFromNpm = fileURLToPath(import.meta.url).split(path.sep).includes('node_modules');

function companyOf(params: Record<string, unknown>): string {
  const companyId = params.companyId;
  if (typeof companyId !== 'string' || companyId === '') throw new Error('Paper Kit needs a company to check.');
  return companyId;
}

async function view(ctx: PluginContext, companyId: string) {
  const record = (await ctx.state.get(checkKey(companyId))) as CheckRecord | null;
  return pageView(record, ctx.manifest.version, installedFromNpm);
}

// The daily job has no company of its own. Paperclip lets a job act only on
// the plugin's configured companies and refuses the others, so a company whose
// config cannot be read has no config row and is skipped.
async function dailyCheck(ctx: PluginContext): Promise<void> {
  const companies = await ctx.companies.list();
  for (const company of companies) {
    try {
      await ctx.config.get(company.id);
    } catch {
      continue;
    }
    try {
      await runCheck(ctx, company.id);
    } catch (error) {
      ctx.logger.warn('Paper Kit check failed', { companyId: company.id, error: error instanceof Error ? error.message : String(error) });
    }
  }
}

const plugin = definePlugin({
  // Every check reads its own company's config and keys its state on that
  // company, so one worker serves every configured company.
  multiCompanyConfig: true,
  async setup(ctx) {
    ctx.jobs.register('daily-check', async () => dailyCheck(ctx));
    ctx.actions.register('check-now', async (params) => {
      const companyId = companyOf(params);
      await runCheck(ctx, companyId);
      return view(ctx, companyId);
    });
    ctx.data.register('status', async (params) => view(ctx, companyOf(params)));
  },
  // Config is read again on every check, so a saved change needs no restart.
  async onConfigChanged() {},
});

export default plugin;
runWorker(plugin, import.meta.url);
