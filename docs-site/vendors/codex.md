---
title: Codex
---
# Codex

For a company that uses a Codex account: how the setup agent installs the Codex CLI and sets the
adapter, the models and the permission setting, which every Codex account shares. What one account
needs is on that account's page. Paperclip's
[Codex adapter](https://docs.paperclip.ing/reference/adapters/codex/) page is the reference for
the adapter itself.

Run every command here as the OS user that owns the installation. `<root>` is the instance
directory; `<root>/home` is the instance home, which the service gives the agents as `HOME`.

<a name="install"></a>

## Install the CLI

The service runs agents with a `PATH` of the directory of the host config's `nodePath`, then
`/usr/local/bin`, `/usr/bin` and `/bin` (on macOS also `/opt/homebrew/bin`). Install the CLI where
that `PATH` finds it, with the same Node first on `PATH`:

```sh
PATH="<directory of nodePath>:$PATH" npm install -g @openai/codex
<directory of nodePath>/codex --version
```

npm installs into the prefix of the `node` that runs it, so another Node earlier on `PATH` would
send the install to its own prefix. The `node` of `nodePath` has to belong to the OS user that owns
the installation, as step 1 of
[INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#1-open-the-local-setup-form)
says: npm cannot install into the prefix of a Node that another user owns.

Paperclip checks that the CLI is new enough for the chosen model when it tests the agent.

<a name="sign-in"></a>

## Sign in

- **Codex subscription**: [its page](./codex-subscription.md) says how it is signed in inside the instance home.
- **Codex API**: [its page](./codex-api.md) says how its key is set.

<a name="models"></a>

## Adapter and models

Each agent's adapter type is `codex_local`, with the model in `adapterConfig.model` and
`"engine": "cli"` beside it, so that the agent runs the `codex` installed above. Read the agent
first and merge both into the `adapterConfig` it has, together with the workspace strategy setup
step 8 of [INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md) adds,
as that step says. Both subscription and API access work with this adapter. [Paperclip Runner](https://docs.paperclip.ing/reference/adapters/paperclip-runner/) is a separate adapter (`paperclip_runner`).
Take the model ids from `GET /api/companies/<company-id>/adapters/codex_local/models`: the newest `*-astra`
id for CAO and the newest `*-sol` id for every other role, whatever else the list offers.

| Role | Model |
| --- | --- |
| CAO | The newest Astra model |
| Every other role | The newest Sol model |

Leave fast mode off: it uses up the plan's quota quickly. After setting an agent, run Paperclip's
environment test (**Run test** on the agent's Harness / Runtime page).

Codex may load account plugins after it starts, so the skills a Codex agent can use are not only
the ones Paperclip assigned to it.

<a name="permissions"></a>

## Permissions

Merge `"dangerouslyBypassApprovalsAndSandbox": true` into the same `adapterConfig`. Paperclip then
starts `codex` with `--dangerously-bypass-approvals-and-sandbox`, which is the
[permission default](../agents-on-the-host.md#permissions) of every agent. Paperclip 2026.1117.0
assumes `true` when the key is missing; write it out, so that the setting shows on the agent and
does not depend on that default.

With `false`, Paperclip runs the CLI in its `workspace-write` sandbox. Commands then cannot write
outside the run's folder, and on WSL they cannot start a Windows program (observed with Codex CLI
0.172.0). A tool call that asks for approval is refused, because no one answers it in a run
([openai/codex#24135](https://github.com/openai/codex/issues/24135)); calls to Paperclip's
Connectors are refused with this setting (observed on Paperclip 2026.1117.0).

Keep `--sandbox` (`-s`), `--approve-for-me`, `--add-dir` and `-c` overrides of `sandbox_mode` or
`approval_policy` out of `extraArgs`. Codex CLI 0.172.0 does not start when `--approve-for-me`
comes with the bypass. `--skip-git-repo-check`, which Paperclip adds to an agent it imports, may
stay: the bypass already lets the CLI run in a folder that is not a Git repository (observed with
Codex CLI 0.172.0).

<a name="instruction-files"></a>

## Instruction files above the working folder

Inside a Git repository, Codex loads `AGENTS.md` from that repository and nothing from the folders
above it. Outside one, it loads `AGENTS.md` or `AGENTS.override.md` and `.agents/skills` from the
working folder and from the folders above it (observed with Codex CLI 0.172.0). `HOME` does not
change this.

[Where a workspace goes](../agents-on-the-host.md#workspaces) says what follows for a workspace
and for the instance directory.

<a name="run-homes"></a>

## A home for each run

For an agent on an AI connection, Paperclip gives each Codex run its own `CODEX_HOME` in
`<root>/data/instances/<id>/companies/<company-id>/codex-home/skill-runtimes/<agent-id>/`, or in
`codex-home/connector-runtimes/<agent-id>/` for an agent with connector skills. The folder's name
comes from the run's temporary sign-in folder under `<root>/tmp`, so no later run uses it again, and
Paperclip removes none of them
([paperclipai/paperclip#19723](https://github.com/paperclipai/paperclip/issues/19723), open in
Paperclip 2026.1214.0). Each holds the run's session and Codex's plugin cache, about 50 MB, and an
`auth.json` link to the sign-in file in that temporary folder, which Paperclip removes when the run
ends. An agent on a subscription signed in to the instance home, or on an API key, keeps one home
that its runs reuse. [Daily upkeep](../routines/daily-upkeep.md) removes a home whose
`auth.json` link points at a file that is gone and that nothing changed for a day.
