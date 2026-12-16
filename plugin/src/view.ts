// What the page shows (docs-site/plugin.md, Its page), built from the last check. The page itself
// only renders this.
import { exportLinks, PRESETS, type CheckRecord, type Status } from './check.ts';
import { DEFAULT_CONFIG } from './config.ts';

export type RowStatus = Status | 'not_checked';

export interface PageRow {
  // The preset id: the stable row key the SDK's DataTable asks for. Not shown.
  id: string;
  label: string;
  agent: { name: string; path: string } | null;
  preset: { name: string; url: string | null };
  companyRevision: string | null;
  asmRevision: string | null;
  checkedAt: string | null;
  status: RowStatus;
  statusText: string;
  task: { identifier: string; path: string } | null;
}

export interface PageView {
  version: string;
  footer: string;
  // Why the last check failed, shown above the table; null when it passed. A
  // check fails whole, so one cause covers both rows.
  cause: string | null;
  rows: PageRow[];
}

const STATUS_TEXT: Record<RowStatus, string> = {
  up_to_date: 'Up to date',
  update_available: 'Update available',
  task_open: 'Update Task open',
  not_in_company: 'Not in this company',
  not_checked: 'Not checked yet',
  check_failed: 'Check failed',
};

export const FOOTER = {
  npm: "Installed from npm, updated through Paperclip's plugin update.",
  local: 'Installed from a local build: update by hand, see Manage an existing company.',
};

// A full commit id is shortened to 12 characters, as the revision columns are, so the link
// fits its column; a branch or tag is shown whole.
const shortRef = (ref: string) => (/^[0-9a-f]{40}$/.test(ref) ? ref.slice(0, 12) : ref);

export function pageView(record: CheckRecord | null, version: string, installedFromNpm: boolean): PageView {
  const rows = PRESETS.map((preset): PageRow => {
    const result = record?.presets.find((item) => item.id === preset.id) ?? null;
    const savedStatus = result?.status;
    const status: RowStatus = savedStatus === 'unreachable' ? 'check_failed' : savedStatus ?? 'not_checked';
    const config = record?.repository ? { repository: record.repository, ref: record.ref } : DEFAULT_CONFIG;
    return {
      id: preset.id,
      label: preset.label,
      agent: result?.agent ? { name: result.agent.name, path: `/agents/${result.agent.urlKey}` } : null,
      preset: { name: `${preset.id} on ${shortRef(config.ref)}`, url: exportLinks(config, preset.id).folder },
      companyRevision: result?.companyRevision ?? null,
      asmRevision: result?.asmRevision ?? null,
      checkedAt: record?.checkedAt ?? null,
      status,
      statusText: STATUS_TEXT[status],
      task: result?.task?.identifier ? { identifier: result.task.identifier, path: `/issues/${result.task.identifier}` } : null,
    };
  });
  return { version, footer: installedFromNpm ? FOOTER.npm : FOOTER.local, cause: record?.cause ?? null, rows };
}
