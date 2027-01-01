# Paper Kit

| Request | Instructions |
| --- | --- |
| Install a company or bring one over from another instance | [INSTALL.md](INSTALL.md) |
| Check, repair, update, move or restore an installation | [Manage an existing company](docs-site/manage-existing-company.md) |
| Change Paper Kit | Follow the conventions below. |

## External tools

During installation, maintenance and development, read the tool's official documentation for the installed version and use its built-in features first. For Paperclip, start with the [official docs](https://docs.paperclip.ing/) and use its connectors, public API, CLI or plugin SDK. If a call fails, check the configuration and the permissions of the account that made it before concluding the feature is missing.

Do not modify external tools, including Paperclip's runtime files, adapters and third-party plugins, unless the user explicitly requests that specific change. A request to fix a connection or grant access does not authorize a patch. Local edits and scripts that reapply them can break on upgrade and leave the user maintaining a private version.

If you find a bug in the tool itself, discuss it with the user first. Show what fails on the official version, what supported options remain and what a patch would cost to maintain across updates. Wait for the user's decision before changing the tool.

## Changes

- Read CAO, AI Resources and AI Slop Auditor presets from [ASM exports](https://github.com/kwonzweig/agent-stack-manager/tree/main/exports/paperclip). Keep skills in their source repositories. Only paused routines with disabled triggers belong in `company/`.
- Keep vendor instructions in [the account guides](docs-site/vendors/README.md). Keep other docs and code vendor-neutral except where the platform requires a specific setting.
- Write a failing test before changing behavior. Remove obsolete paths, tests and references together.
- Explain each operation once. Link to it from other pages. Update English and Korean guides together, keeping matching heading IDs and navigation in `docs-site/.vitepress/config.ts`.
- Edit diagrams through `scripts/render-structure.mjs` or its inputs and run `npm run structure`.
- Run the [checks](.github/workflows/check.yml) with Node 24.11 or later in the 24.x line. Build the docs before checking anchors. The host suite needs Linux. The service smoke test needs macOS.
- Send changes to `main` through a reviewed pull request with the test results.
