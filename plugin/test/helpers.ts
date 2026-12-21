// A fake GitHub that serves the fixture export folders, and a fake Paperclip
// host built on the SDK's own test harness. The host part adds what the
// harness does not model: one config row per company, which a job may read only
// for a configured company, and a record of every call the plugin makes.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createTestHarness, type TestHarness } from '@paperclipai/plugin-sdk/testing';
import manifest from '../src/manifest.ts';
import plugin from '../src/worker.ts';

export const FIXTURES = fileURLToPath(new URL('./fixtures/', import.meta.url));
export const COMPANY = 'company-1';
export const OTHER_COMPANY = 'company-2';
export const fixtureRevision = (id: string) => {
  const text = fs.readFileSync(`${FIXTURES}${id}/.paperclip.yaml`, 'utf8');
  return text.match(/agentStackManagerRevision: (\S+)/)![1];
};

type Reply = { status: number; body?: string } | Error;

// Serves https://raw.githubusercontent.com/<repo>/<ref>/exports/paperclip/<id>/<file>
// from fixtures/<id>/<file> for the given repo and refs. `replies` overrides
// one URL; anything else is a 404.
export function fakeGitHub(options: { repo?: string; refs?: string[]; replies?: Record<string, Reply> } = {}) {
  const repo = options.repo ?? 'kwonzweig/agent-stack-manager';
  const refs = options.refs ?? ['main'];
  const requested: string[] = [];
  const fetch = async (url: string): Promise<Response> => {
    requested.push(url);
    const reply = options.replies?.[url];
    if (reply instanceof Error) throw reply;
    if (reply) return new Response(reply.body ?? '', { status: reply.status });
    for (const ref of refs) {
      const prefix = `https://raw.githubusercontent.com/${repo}/${ref}/exports/paperclip/`;
      if (!url.startsWith(prefix)) continue;
      const file = `${FIXTURES}${url.slice(prefix.length)}`;
      if (fs.existsSync(file)) return new Response(fs.readFileSync(file, 'utf8'), { status: 200 });
    }
    return new Response('404: Not Found', { status: 404 });
  };
  return { fetch, requested };
}

export function agent(id: string, packageId: string, name: string, revision: string | null, companyId = COMPANY) {
  return {
    id,
    companyId,
    name,
    urlKey: name.toLowerCase().replace(/\s+/g, '-'),
    role: packageId === 'cao' ? 'ceo' : 'general',
    status: 'paused',
    metadata: revision === null ? { agentStackManagerPackageId: packageId } : { agentStackManagerPackageId: packageId, agentStackManagerRevision: revision },
  };
}

// The company as setup leaves it, at the fixture revisions.
export const matchingAgents = (companyId = COMPANY) => [
  agent(`${companyId}-cao`, 'cao', 'CAO', fixtureRevision('cao'), companyId),
  agent(`${companyId}-ar`, 'ar', 'AI Resources', fixtureRevision('ar'), companyId),
  agent(`${companyId}-asa`, 'asa', 'AI Slop Auditor', fixtureRevision('asa'), companyId),
];

export interface Host {
  harness: TestHarness;
  calls: string[];
  created: Array<Record<string, unknown>>;
  github: ReturnType<typeof fakeGitHub>;
  closeIssue(issueId: string, companyId?: string): Promise<void>;
}

export async function startHost(options: {
  agents?: unknown[];
  configs?: Record<string, Record<string, unknown>>;
  github?: ReturnType<typeof fakeGitHub>;
} = {}): Promise<Host> {
  // issues.update lets a test close a Task as AR would. The plugin never calls
  // it: the test of what it writes records every call.
  const harness = createTestHarness({ manifest, capabilities: [...manifest.capabilities, 'issues.update'] });
  const ctx = harness.ctx as unknown as Record<string, any>;
  harness.seed({
    companies: [{ id: COMPANY, name: 'Test company' }, { id: OTHER_COMPANY, name: 'Other company' }] as never,
    agents: (options.agents ?? matchingAgents()) as never,
  });
  const configs = options.configs ?? { [COMPANY]: {} };
  const github = options.github ?? fakeGitHub();
  const originalUpdate = ctx.issues.update.bind(ctx.issues);
  let issueNumber = 0;

  ctx.config = {
    async get(companyId: string) {
      if (!(companyId in configs)) throw new Error('company context is required');
      return { ...configs[companyId] };
    },
  };
  ctx.http = { fetch: github.fetch };
  const originalCreate = ctx.issues.create.bind(ctx.issues);
  const created: Array<Record<string, unknown>> = [];
  ctx.issues.create = async (input: Record<string, unknown>) => {
    created.push(input);
    const issue = await originalCreate(input);
    issueNumber += 1;
    return { ...issue, identifier: `TST-${issueNumber}` };
  };

  // Record every host call by its path, e.g. "issues.create" or "state.set".
  const calls: string[] = [];
  const record = (target: Record<string, any>, prefix: string, depth: number) => {
    for (const key of Object.keys(target)) {
      const value = target[key];
      if (typeof value === 'function') {
        target[key] = (...args: unknown[]) => {
          calls.push(`${prefix}${key}`);
          return value.apply(target, args);
        };
      } else if (value && typeof value === 'object' && depth < 2 && key !== 'manifest') {
        record(value, `${prefix}${key}.`, depth + 1);
      }
    }
  };
  record(ctx, '', 0);

  await plugin.definition.setup(harness.ctx);
  return {
    harness,
    calls,
    created,
    github,
    async closeIssue(issueId, companyId = COMPANY) {
      await originalUpdate(issueId, { status: 'done' }, companyId);
    },
  };
}
