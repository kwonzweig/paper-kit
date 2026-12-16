// The Paper Kit page in the company sidebar (docs-site/plugin.md, Its page): one Check now button,
// the plugin version, and one row each for CAO and AI Resources. It renders
// what the worker's "status" data returns and shows no IDs.
import { useState, type ComponentType } from 'react';
import {
  DataTable,
  Spinner,
  StatusBadge,
  useHostNavigation,
  usePluginAction,
  usePluginData,
  type DataTableColumn,
  type DataTableProps,
  type PluginPageProps,
  type PluginSidebarProps,
  type StatusBadgeVariant,
} from '@paperclipai/plugin-sdk/ui';
import type { PageRow, PageView, RowStatus } from '../view.ts';

const BADGE: Record<RowStatus, StatusBadgeVariant> = {
  up_to_date: 'ok',
  update_available: 'warning',
  task_open: 'info',
  not_in_company: 'pending',
  check_failed: 'error',
  not_checked: 'pending',
};

// The SDK types DataTable for untyped rows only; this is the same component
// typed for the page's rows, so the columns are checked against PageRow.
const Table = DataTable as unknown as ComponentType<DataTableProps<PageRow>>;

// The page draws its own button and link styles, so they read as controls in
// either host theme without depending on the host's stylesheet.
const BUTTON = {
  padding: '6px 12px',
  borderRadius: 6,
  border: '1px solid currentColor',
  background: 'transparent',
  color: 'inherit',
  font: 'inherit',
  cursor: 'pointer',
} as const;
const LINK = { color: 'inherit', textDecoration: 'underline', textUnderlineOffset: 2 } as const;

// The class list of the host's own sidebar entries in Paperclip 2026.1106.0,
// so the Paper Kit entry lines up with them.
const SIDEBAR_LINK =
  'flex items-center gap-2.5 mx-2 rounded-lg px-2 py-1.5 font-medium transition-colors text-foreground/80 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground';

// A cause names files and refs in backticks; show those as code.
function Cause({ text }: { text: string }) {
  return (
    <p role="alert">
      The last check failed:{' '}
      {text.split('`').map((part, index) => (index % 2 === 1 ? <code key={index}>{part}</code> : part))}
    </p>
  );
}

const short = (revision: string | null) => (revision ? revision.slice(0, 12) : 'none');
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString() : 'never');

export function PaperKitPage({ context }: PluginPageProps) {
  const companyId = context.companyId;
  const navigation = useHostNavigation();
  const { data, loading, error, refresh } = usePluginData<PageView>('status', { companyId });
  const checkNow = usePluginAction('check-now');
  const [checking, setChecking] = useState(false);
  const [checkError, setCheckError] = useState<string | null>(null);

  // Paperclip 2026.1106.0 does not hand a plugin page the SDK's ActionBar, so
  // Check now is a plain button that calls the action.
  async function onCheckNow() {
    setChecking(true);
    setCheckError(null);
    try {
      await checkNow({ companyId });
      refresh();
    } catch (err) {
      setCheckError(err instanceof Error ? err.message : String(err));
    } finally {
      setChecking(false);
    }
  }

  if (!companyId) return <p>Open this page inside a company.</p>;
  if (loading && !data) return <Spinner label="Loading" />;
  if (error) return <p>Paper Kit could not load this company's check: {error.message}</p>;
  if (!data) return null;

  const columns: DataTableColumn<PageRow>[] = [
    { key: 'label', header: 'Role' },
    {
      key: 'agent',
      header: 'Agent',
      render: (_, row) => (row.agent ? <a {...navigation.linkProps(row.agent.path)} style={LINK}>{row.agent.name}</a> : 'None'),
    },
    {
      key: 'preset',
      header: 'Preset in ASM',
      render: (_, row) =>
        row.preset.url ? (
          <a href={row.preset.url} target="_blank" rel="noopener noreferrer" style={LINK}>
            {row.preset.name}
          </a>
        ) : (
          row.preset.name
        ),
    },
    { key: 'companyRevision', header: "Company's revision", render: (_, row) => <code>{short(row.companyRevision)}</code> },
    { key: 'asmRevision', header: "ASM's revision", render: (_, row) => <code>{short(row.asmRevision)}</code> },
    { key: 'checkedAt', header: 'Last checked', render: (_, row) => when(row.checkedAt) },
    {
      key: 'status',
      header: 'Status',
      render: (_, row) => (
        <span>
          <StatusBadge status={BADGE[row.status]} label={row.statusText} />
          {row.task ? (
            <>
              {' '}
              <a {...navigation.linkProps(row.task.path)} style={LINK}>{row.task.identifier}</a>
            </>
          ) : null}
        </span>
      ),
    },
  ];

  return (
    <div style={{ display: 'grid', gridTemplateColumns: 'minmax(0, 1fr)', gap: 16, maxWidth: 1100 }}>
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16 }}>
        <button type="button" onClick={onCheckNow} disabled={checking} style={{ ...BUTTON, opacity: checking ? 0.6 : 1 }}>
          {checking ? 'Checking' : 'Check now'}
        </button>
        <span>Paper Kit {data.version}</span>
      </div>
      {checkError ? <p role="alert">Check now failed: {checkError}</p> : null}
      {data.cause ? <Cause text={data.cause} /> : null}
      {/* The table keeps the width its columns need, and a narrower pane scrolls it sideways
          inside this container instead of squeezing or cutting off its right-hand columns. */}
      <div style={{ overflowX: 'auto' }}>
        <div style={{ minWidth: 960 }}>
          <Table columns={columns} rows={data.rows} />
        </div>
      </div>
      <p>{data.footer}</p>
    </div>
  );
}

export function PaperKitSidebarLink(_: PluginSidebarProps) {
  const navigation = useHostNavigation();
  return (
    <a {...navigation.linkProps('/paper-kit')} className={SIDEBAR_LINK}>
      <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <path d="m8 12 3 3 5-6" />
      </svg>
      <span>Paper Kit</span>
    </a>
  );
}
