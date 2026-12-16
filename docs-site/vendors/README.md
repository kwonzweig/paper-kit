# How this folder is run

A note for whoever edits the pages in this folder. It is not a page of the site: the docs build
leaves every `README.md` out (`srcExclude` in `docs-site/.vitepress/config.ts`), and
`scripts/check-docs.mjs` does not count it as a page.

- **One page per guided account example**:
  `claude-code-subscription.md`, `claude-code-api.md`, `codex-subscription.md` and `codex-api.md`.
  Each ID in the [catalog of examples](setup-accounts.json) matches its account page's filename
  stem. The form also accepts named accounts. The installer checks the installed Paperclip
  adapter and official sign-in instructions for each request.
- **The vendor page holds what its accounts share**: `claude-code.md` and `codex.md` install the
  CLI and set the adapter, the engine, the models and the permission setting, and their "Sign in"
  section points to the vendor's account pages.
- **A step only one account needs goes on that account's page**, not on the vendor page and not
  on both: how that account is signed in or its key is set, and any setting only it needs.
- **A page may be a placeholder.** An account with nothing of its own beyond its one way of being
  set still has its page, which says so in one sentence, so that a step can be added there later.
- **A new guided account example** adds its page here, its entry in the catalog, its
  entry in the sidebar in `docs-site/.vitepress/config.ts`, and a link from its vendor page.
- **Each page has its Korean counterpart** under `docs-site/ko/vendors/` with the same file name,
  kept in step with the English page.
