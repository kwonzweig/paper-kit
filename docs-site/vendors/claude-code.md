---
title: Claude Code
---
# Claude Code

For a company that uses a Claude Code account: how the setup agent installs the Claude Code CLI
and sets the adapter, the models and the permission setting, which every Claude Code account
shares. What one account needs is on that account's page. Paperclip's
[Claude Code adapter](https://docs.paperclip.ing/reference/adapters/claude-code/) page is the
reference for the adapter itself.

Run every command here as the OS user that owns the installation. `<root>` is the instance
directory; `<root>/home` is the instance home, which the service gives the agents as `HOME`.

<a name="install"></a>

## Install the CLI

The service runs agents with a `PATH` of the directory of the host config's `nodePath`, then
`/usr/local/bin`, `/usr/bin` and `/bin` (on macOS also `/opt/homebrew/bin`). Install the CLI where
that `PATH` finds it, with the same Node first on `PATH`:

```sh
PATH="<directory of nodePath>:$PATH" npm install -g @anthropic-ai/claude-code
<directory of nodePath>/claude --version
```

npm installs into the prefix of the `node` that runs it, so another Node earlier on `PATH` would
send the install to its own prefix. The `node` of `nodePath` has to belong to the OS user that owns
the installation, as step 1 of
[INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#1-open-the-local-setup-form)
says: npm cannot install into the prefix of a Node that another user owns.

<a name="sign-in"></a>

## Sign in

- **Claude Code subscription**: [its page](./claude-code-subscription.md) says how to sign in inside the instance home.
- **Claude Code API**: [its page](./claude-code-api.md) says how its key is set.

<a name="models"></a>

## Adapter and models

Each agent's adapter type is `claude_local`, with the model in `adapterConfig.model` and
`"engine": "cli"` beside it, so that the agent runs the `claude` installed above. Read the agent
first and merge both into the `adapterConfig` it has, together with the workspace strategy setup
step 8 of [INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md) adds,
as that step says. Both subscription and API access work with this adapter. [Paperclip Runner](https://docs.paperclip.ing/reference/adapters/paperclip-runner/) is a separate adapter (`paperclip_runner`).
Take the model ids from `GET /api/companies/<company-id>/adapters/claude_local/models`: the newest
`claude-fable-*` id for CAO and the newest `claude-opus-*` id for every other role, whatever else
the list offers.

| Role | Model |
| --- | --- |
| CAO | The newest Fable model |
| Every other role | The newest Opus model |

After setting an agent, run Paperclip's environment test (**Run test** on the agent's Harness /
Runtime page, or `POST /api/companies/<company-id>/adapters/claude_local/test-environment` with
`{"agentId": "<id>", "adapterConfig": <the agent's adapterConfig>}`). It passes with
`"status": "pass"` and the check `claude_hello_probe_passed`. `"status": "warn"` with
`claude_hello_probe_auth_required` is a failed test: the instance home has no login. That check's
hint says to run `claude login`; sign in as [Claude Code subscription](./claude-code-subscription.md#sign-in)
says instead, with `claude auth login` and `HOME=<root>/home`.

<a name="permissions"></a>

## Permissions

Merge `"dangerouslySkipPermissions": true` into the same `adapterConfig`. Paperclip then starts
`claude` with `--dangerously-skip-permissions`, which is the
[permission default](../agents-on-the-host.md#permissions) of every agent. Paperclip 2026.1117.0
assumes `true` when the key is missing; write it out, so that the setting shows on the agent and
does not depend on that default. Keep permission arguments such as `--permission-mode`, and
`--add-dir`, out of `extraArgs`.

<a name="instruction-files"></a>

## Instruction files above the working folder

Claude Code loads `CLAUDE.md` and `CLAUDE.local.md` from its working folder and from every folder
above it ([How CLAUDE.md files load](https://code.claude.com/docs/en/memory#how-claude-md-files-load)).
From those folders it also loads `.claude/CLAUDE.md` and `.claude/rules/`, and, when the working
folder is not inside a Git repository, `.claude/skills`, `.claude/commands` and `.claude/agents`
(observed with Claude Code 2.1.332). `HOME` does not change this.

For an agent on an AI connection, an account saved in Paperclip that the agent's `runtimeConfig`
names, Paperclip starts the CLI with `--setting-sources user`. None of these files load then, a
workspace's own included (observed on Paperclip 2026.1117.0 with Claude Code 2.1.332).

[Where a workspace goes](../agents-on-the-host.md#workspaces) says what follows for a workspace
and for the instance directory.
