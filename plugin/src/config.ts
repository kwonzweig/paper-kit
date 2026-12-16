// The plugin's two settings, one row per company (docs-site/plugin.md, What it reads). They exist so
// that validation can point a test company at a test branch.

export interface PaperKitConfig {
  repository: string;
  ref: string;
}

export const DEFAULT_CONFIG: PaperKitConfig = {
  repository: 'kwonzweig/agent-stack-manager',
  ref: 'main',
};

const REPOSITORY = /^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/;
const REF = /^[A-Za-z0-9._\/-]+$/;

// A missing or blank value takes its default; a value that cannot name a
// GitHub repository or branch is refused, so the check fails whole with that
// cause instead of reading somewhere unexpected.
export function readConfig(raw: unknown): { config: PaperKitConfig } | { cause: string } {
  const source = raw && typeof raw === 'object' ? (raw as Record<string, unknown>) : {};
  const pick = (key: keyof PaperKitConfig): string => {
    const value = source[key];
    return typeof value === 'string' && value.trim() !== '' ? value.trim() : DEFAULT_CONFIG[key];
  };
  const config = { repository: pick('repository'), ref: pick('ref') };
  if (!REPOSITORY.test(config.repository)) {
    return { cause: `The configured repository "${config.repository}" is not a GitHub owner/name.` };
  }
  if (!REF.test(config.ref) || config.ref.split('/').includes('..')) {
    return { cause: `The configured branch "${config.ref}" is not a branch name.` };
  }
  return { config };
}
