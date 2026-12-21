// The check: read each preset's .paperclip.yaml from the ASM repository, compare
// its revision with the one recorded on the company's agent, and open one Task
// for AR per preset revision that differs (docs-site/plugin.md).
import YAML from 'yaml';
import type { PluginContext } from '@paperclipai/plugin-sdk';
import { readConfig, type PaperKitConfig } from './config.ts';

export const PRESETS = [
  { id: 'cao', label: 'CAO', title: 'CAO' },
  { id: 'ar', label: 'AI Resources', title: 'AR' },
  { id: 'asa', label: 'AI Slop Auditor', title: 'ASA' },
] as const;

export type PresetId = (typeof PRESETS)[number]['id'];
export type Status = 'up_to_date' | 'update_available' | 'task_open' | 'not_in_company' | 'check_failed';

export interface AgentSummary {
  name: string;
  urlKey: string;
}

export interface TaskRecord {
  revision: string;
  issueId: string;
  identifier: string | null;
}

export interface PresetResult {
  id: PresetId;
  agent: AgentSummary | null;
  companyRevision: string | null;
  asmRevision: string | null;
  status: Status | 'unreachable'; // Previous versions saved failed checks as unreachable.
  task: TaskRecord | null;
}

export interface CheckRecord {
  checkedAt: string;
  repository: string;
  ref: string;
  cause: string | null;
  presets: PresetResult[];
}

type Ctx = Pick<PluginContext, 'config' | 'http' | 'agents' | 'issues' | 'state'>;
type AgentLike = { id: string; name: string; urlKey: string; status: string; metadata: Record<string, unknown> | null };

const PACKAGE_ID = 'agentStackManagerPackageId';
const REVISION = 'agentStackManagerRevision';
const CLOSED = new Set(['done', 'cancelled']);

export const checkKey = (companyId: string) => ({ scopeKind: 'company' as const, scopeId: companyId, stateKey: 'check' });
export const tasksKey = (companyId: string) => ({ scopeKind: 'company' as const, scopeId: companyId, stateKey: 'tasks' });

export function exportLinks(config: PaperKitConfig, id: PresetId) {
  const folder = `exports/paperclip/${id}`;
  return {
    file: `https://raw.githubusercontent.com/${config.repository}/${config.ref}/${folder}/.paperclip.yaml`,
    folder: `https://github.com/${config.repository}/tree/${config.ref}/${folder}`,
    history: `https://github.com/${config.repository}/commits/${config.ref}/${folder}`,
  };
}

// Reads one export's revision. Any failure comes back as a cause a person can
// act on, never as a thrown error.
export async function readPreset(
  fetch: (url: string) => Promise<Response>,
  config: PaperKitConfig,
  id: PresetId,
): Promise<{ revision: string } | { cause: string }> {
  const where = `\`exports/paperclip/${id}/.paperclip.yaml\` at \`${config.ref}\``;
  let text: string;
  try {
    const response = await fetch(exportLinks(config, id).file);
    if (response.status === 404) return { cause: `${where} not found.` };
    if (!response.ok) return { cause: `GitHub answered ${response.status} for ${where}.` };
    text = await response.text();
  } catch (error) {
    return { cause: `GitHub could not be reached for ${where}: ${error instanceof Error ? error.message : String(error)}` };
  }
  let doc: unknown;
  try {
    doc = YAML.parse(text);
  } catch {
    return { cause: `${where} could not be parsed.` };
  }
  const agents = doc && typeof doc === 'object' ? (doc as { agents?: unknown }).agents : null;
  const entries = agents && typeof agents === 'object' ? Object.values(agents as Record<string, unknown>) : [];
  for (const entry of entries) {
    const metadata = entry && typeof entry === 'object' ? (entry as { metadata?: Record<string, unknown> }).metadata : null;
    if (metadata?.[PACKAGE_ID] !== id) continue;
    const revision = metadata[REVISION];
    if (typeof revision === 'string' && revision.trim() !== '') return { revision: revision.trim() };
  }
  return { cause: `${where} has no ${REVISION} for the ${id} preset.` };
}

export function findAgent(agents: AgentLike[], id: PresetId): AgentLike | null {
  return agents.find((agent) => agent.status !== 'terminated' && agent.metadata?.[PACKAGE_ID] === id) ?? null;
}

export function compare(agent: AgentLike | null, asmRevision: string): 'missing' | 'match' | 'differs' {
  if (!agent) return 'missing';
  return agent.metadata?.[REVISION] === asmRevision ? 'match' : 'differs';
}

function summary(agent: AgentLike | null): AgentSummary | null {
  return agent ? { name: agent.name, urlKey: agent.urlKey } : null;
}

function companyRevision(agent: AgentLike | null): string | null {
  const value = agent?.metadata?.[REVISION];
  return typeof value === 'string' ? value : null;
}

export function taskBody(config: PaperKitConfig, preset: (typeof PRESETS)[number], fromRevision: string | null, toRevision: string): string {
  const links = exportLinks(config, preset.id);
  return [
    `The preset revision recorded on ${preset.label} differs from the current Agent Stack Manager (ASM) export.`,
    '',
    `- Preset: \`${preset.id}\`, in \`${config.repository}\` on \`${config.ref}\``,
    `- The company's revision: ${fromRevision ? `\`${fromRevision}\`` : 'none recorded'}`,
    `- ASM's revision when this Task was opened: \`${toRevision}\``,
    `- What changed: [commit history of the export folder](${links.history})`,
    `- The export: ${links.folder}`,
    '',
    `Update ${preset.label} in place from the export as it is on \`${config.ref}\` now, as your instruction says`,
    `for a preset update Task, and set its \`${REVISION}\` to the revision in that export's \`.paperclip.yaml\`.`,
  ].join('\n');
}

async function isOpen(ctx: Ctx, task: TaskRecord | undefined, companyId: string): Promise<boolean> {
  if (!task) return false;
  const issue = await ctx.issues.get(task.issueId, companyId);
  return Boolean(issue && !CLOSED.has(issue.status));
}

// One check of one company. It writes only plugin state and, where a preset
// differs and no Task for it is open, one Task assigned to AR.
export async function runCheck(ctx: Ctx, companyId: string, now: () => Date = () => new Date()): Promise<CheckRecord> {
  const read = readConfig(await ctx.config.get(companyId));
  const config = 'config' in read ? read.config : { repository: '', ref: '' };
  const agents = (await ctx.agents.list({ companyId })) as AgentLike[];
  const reads = 'config' in read
    ? await Promise.all(PRESETS.map((preset) => readPreset((url) => ctx.http.fetch(url), config, preset.id)))
    : PRESETS.map(() => ({ cause: read.cause }));

  const failed = reads.find((result): result is { cause: string } => 'cause' in result);
  if (failed) {
    // Fail whole: no Task, nothing but this record.
    const record: CheckRecord = {
      checkedAt: now().toISOString(),
      repository: config.repository,
      ref: config.ref,
      cause: failed.cause,
      presets: PRESETS.map((preset) => {
        const agent = findAgent(agents, preset.id);
        return { id: preset.id, agent: summary(agent), companyRevision: companyRevision(agent), asmRevision: null, status: 'check_failed', task: null };
      }),
    };
    await ctx.state.set(checkKey(companyId), record);
    return record;
  }

  const tasks = ((await ctx.state.get(tasksKey(companyId))) ?? {}) as Partial<Record<PresetId, TaskRecord>>;
  let tasksChanged = false;
  const ar = findAgent(agents, 'ar');
  const presets: PresetResult[] = [];
  for (const [index, preset] of PRESETS.entries()) {
    const asmRevision = (reads[index] as { revision: string }).revision;
    const agent = findAgent(agents, preset.id);
    const base = { id: preset.id, agent: summary(agent), companyRevision: companyRevision(agent), asmRevision };
    const result = compare(agent, asmRevision);
    if (result === 'missing') {
      presets.push({ ...base, status: 'not_in_company', task: null });
      continue;
    }
    const previous = tasks[preset.id];
    if (result === 'match') {
      // An update Task that is still open stays linked beside Up to date, so a reader sees it and
      // can cancel it; the plugin has no capability to close it.
      const open = await isOpen(ctx, previous, companyId);
      presets.push({ ...base, status: 'up_to_date', task: open ? previous ?? null : null });
      continue;
    }
    if (await isOpen(ctx, previous, companyId)) {
      presets.push({ ...base, status: 'task_open', task: previous ?? null });
      continue;
    }
    // One Task per revision: a closed Task for this same revision is not reopened.
    if (previous?.revision === asmRevision || !ar) {
      presets.push({ ...base, status: 'update_available', task: null });
      continue;
    }
    const issue = await ctx.issues.create({
      companyId,
      title: `Apply ASM preset update: ${preset.title}`,
      description: taskBody(config, preset, base.companyRevision, asmRevision),
      status: 'todo',
      assigneeAgentId: ar.id,
    });
    const task: TaskRecord = { revision: asmRevision, issueId: issue.id, identifier: issue.identifier ?? null };
    tasks[preset.id] = task;
    tasksChanged = true;
    presets.push({ ...base, status: 'task_open', task });
  }

  if (tasksChanged) await ctx.state.set(tasksKey(companyId), tasks);
  const record: CheckRecord = { checkedAt: now().toISOString(), repository: config.repository, ref: config.ref, cause: null, presets };
  await ctx.state.set(checkKey(companyId), record);
  return record;
}
