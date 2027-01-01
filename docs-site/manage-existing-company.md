---
title: Manage an existing company
---
# Manage an existing company

This page is for the agent in the user's app that looks after a Paperclip company created with
Paper Kit. The company's own agents run inside Paperclip and do not run the commands on this page.

A company that Paper Kit did not set up has no "Paper Kit setup record" Task, and this page does
not apply to it yet. Bring it in first, as
[Bringing in an existing company](./setup.md#existing) says.

## Before a command

Follow [External tools](https://github.com/kwonzweig/paper-kit/blob/main/AGENTS.md#external-tools)
in the Paper Kit clone's `AGENTS.md` before troubleshooting or changing the installation.

Work as the OS user that owns the installation. On Windows that is the Linux user inside WSL;
see [On Windows](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#on-windows).
Read these from the company's "Paper Kit setup record" Task:

- `<root>`: the instance directory.
- `<id>`: the instance ID.
- `<private-host.json>`: the host config in the private setup directory.
- The Paper Kit clone. Run the `node scripts/...` commands below from it, and read this page and the
  others there too, so that they match its scripts. Leave the clone where it is: the company's
  [Daily upkeep](./routines/daily-upkeep.md) runs from it.
- The company id and the [plugin](https://docs.paperclip.ing/administration/plugins/) id, for the
  API calls. `node scripts/api.mjs <root> GET /api/companies` makes one as the
  [Board](https://docs.paperclip.ing/guides/welcome/glossary/#board-operator), and
  `node scripts/api.mjs <root> PATCH /api/agents/<id> '<JSON>'` one with content. When the answer says
  that the sign-in ended, run the command it names in the background and give the user the link that it
  prints.

Scratch files of a command on this page go into the private setup directory, not into `/tmp`.

When the [Paperclip docs](https://docs.paperclip.ing/) or [source](https://github.com/paperclipai/paperclip)
say `paperclipai`, use `<root>/paperclip`.

If `<root>/paperclip` does not exist, run `host-prepare` from a current clone with the same config.
It writes the command. If it then asks for the service to be stopped, run
`<root>/paperclip service stop --instance <id>` and run `host-prepare` again; it starts the service.

<a name="host"></a>

## Check and repair the host

| Task | Command |
| --- | --- |
| Check the host | `node scripts/host.mjs host-status --config <private-host.json>`. It changes nothing. It passes with `"state": "running"` and a healthy server. Read the `state` field: the exit code is 0 for a stopped service too. |
| Check commands for local agents | Follow [setup step 2, item 4](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#2-prepare-the-host) to check the service's `PATH`. A healthy server can still be missing `jq`. |
| Check the service | `<root>/paperclip service status --instance <id>` and `<root>/paperclip service logs --instance <id>`. |
| Repair what `host-status` reports | `node scripts/host.mjs host-prepare --config <private-host.json>`. It restores the files Paper Kit wrote, such as a service definition that lost the launcher. |
| Run any other Paperclip CLI command | `<root>/paperclip <command>`. |
| Update Paperclip | Only when the user asks. Press **Run** on Daily upkeep first, so that today's copy is on Google Drive. Inside WSL, see [the Board's sign-in](#wsl-sign-in) before you go on. Then follow [Update Paperclip to the latest version](https://docs.paperclip.ing/how-to/update-paperclip/) in Paperclip's docs; on this host `paperclipai` is `<root>/paperclip`. |

<a name="service"></a>

## Start, stop and restart the service

Only through `<root>/paperclip`:

```sh
<root>/paperclip service start --instance <id>
<root>/paperclip service stop --instance <id>
<root>/paperclip service restart --instance <id>
```

Paperclip writes the service definition again from the caller's environment on every start and
restart. A `paperclipai service` command typed in another environment therefore takes
the launcher out of the service, and the instance would run with the user's home and logins.
`<root>/paperclip` gives these commands the launcher. It refuses `run` and `onboard`, `uninstall`,
and `service uninstall`.

On Linux, Paper Kit's drop-in `paperclipai-<id>.service.d/paper-kit.conf` keeps the service on the
launcher even after such a rewrite, and `host-status` reports it. To watch a start in the
foreground, stop the service, check that `service status` shows it inactive, then run
`<root>/launch-paperclip run --instance <id>`. The launcher does not check for a running service.

`service stop` does not turn off start at login. To keep the instance stopped, also run
`systemctl --user disable paperclipai-<id>.service` on Linux, and on Windows disable the logon task
`PaperKit-<id>-WSL`. Turn both back on to resume.

<a name="wsl-sign-in"></a>

## The Board's sign-in inside WSL

From 2026.1202.0 on, a Paperclip without a sign-in answers only programs on its own computer, and it
counts a browser on Windows as another one: the Board shows "Board access required" there. An instance
with a sign-in has no such limit. If the Board of an instance inside WSL opens without one, give it one
before you update Paperclip past that version, and tell the user first: every program that calls this
company's API without a key needs one afterwards. The company's agents have theirs.

1. In `<root>/data/instances/<id>/config.json` set `server.deploymentMode` to `authenticated`, and
   restart the service when no agent is working.
2. `<root>/paperclip service logs --instance <id>` shows a link with `/board-claim/`. The user opens it
   in the Windows browser, makes a login and presses **Claim ownership**.
3. Run `<root>/paperclip auth login --instance-admin --no-browser` in the background and give the user
   its link to approve. It lasts 30 days for your API calls.
4. Run the `install` command of [Daily upkeep](./routines/daily-upkeep.md#setup) again, so that its
   Tasks go to the new login.

<a name="disk"></a>

## When the disk fills up

Read the newest Daily upkeep Task first. It lists the size of the database, its backups, the attachments and the run
logs, and what is free. If there is no Task from today or yesterday, find out why: the company or the
routine is paused, or the service was not running.

- The database grows with the company's work, and Paperclip has no setting that limits it
  ([paperclipai/paperclip#1846](https://github.com/paperclipai/paperclip/issues/1846)). The daily report
  shows how fast.
- Task attachments take space on the instance and in Google Drive. The seven-day window applies to
  database and files snapshots. The shared attachment folder can contain the only copy of a file,
  and the routine keeps it. [Daily upkeep rules](./routines/daily-upkeep.md#rules)
- `<root>/data/cli/installs/` holds the Paperclip in use and up to two earlier ones, about 3 GB each. An
  update removes the ones beyond that.
- Inside WSL, a file that Linux deletes does not make the disk file on Windows smaller. Linux uses the
  space again for new files. To give it back to Windows, every distribution has to be stopped, so ask
  the user first ([WSL disk space](https://learn.microsoft.com/windows/wsl/disk-space)).

<a name="update-the-plugin"></a>

## Update the plugin

Only when the user asks. The plugin's page footer says how this copy was installed.

- **Installed from npm:** use Paperclip's plugin upgrade, in its plugin settings or with
  `POST /api/plugins/<plugin id>/upgrade`. An upgrade that asks for new capabilities waits until
  someone approves them.
- **Installed from a local build:** Paperclip refuses a second install of the same plugin, so the
  new version replaces the files of the folder this copy was installed from:
  1. Build and pack the new version as in setup step 6 of
     [INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md), and unpack
     the archive in a new folder.
  2. Find the folder this copy was installed from: `packagePath` in `GET /api/plugins/<plugin id>`.
     Keep a copy of it, then copy the contents of the new `package/` folder over it.
  3. `POST /api/plugins/<plugin id>/upgrade`.
  4. Restart the service: `<root>/paperclip service restart --instance <id>`. A local build's new
     version loads only when the server starts again; until then the upgrade answers with the old
     version.
  5. Check that the plugin page's header shows the new version.

Then read the company's config row with `GET /api/plugins/<plugin id>/config?companyId=<company id>`
and save it again if it is missing, as setup step 6 does, and press **Check now** on the plugin's
page.

The next check reads changes to the presets the plugin tracks. A company still on the two-role
plugin needs [a Paper Kit update](#update-paper-kit) to add ASA.

<a name="plugin-tasks"></a>

## The plugin's update Tasks

The plugin opens a Task for AR when the recorded and exported preset revisions differ. While AR is paused,
Paperclip marks that Task blocked and asks the Board to decide. After AR is resumed, the Board sets
the Task back to todo. If an update Task is still open when the page shows **Up to date**, compare the agent’s actual instructions and assigned skills with its preset before cancelling the Task.

<a name="when-work-stops"></a>

## When work stops

The CAO looks for stopped work at the start of each run, but Paperclip leaves some steps to the
Board. The **Blocked** tab of the inbox says what each Task waits for, and Paperclip's
[Blocked Inbox](https://docs.paperclip.ing/guides/day-to-day/blocked-inbox/) guide says what to do
about each kind. The Board's steps are:

- Resume a paused agent or subtree once the reason for the pause is gone.
- Retry a run that failed, after signing in again or fixing what stopped it.
- Answer a card, or have the agent withdraw it when the agent can decide.

If an agent running `gh` gets “requested GitHub command is not installed”, check
[GitHub CLI on the service path](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#4-connect-github)
as in step 4, item 4. A successful Git push only confirms that Git works.

Paperclip reopens a waiting Task only when everything it waits for is done. Take a cancelled Task
off the Tasks that wait for it.

When work keeps stopping for the same reason, the cause is in the presets, in Paper Kit or in the
setup. For the CAO, AR or ASA preset, [open an issue in ASM](https://github.com/kwonzweig/agent-stack-manager/issues/new/choose):
a fix there reaches every company.

<a name="update-paper-kit"></a>

## Update Paper Kit

Only when the user asks. Changes to installed [skills](#skills) and [preset revisions](#plugin-tasks)
arrive separately.

1. Read the recorded commit from the "Paper Kit setup record" Task. In the clone run
   `git switch main`, or the branch the record says the user chose, then `git pull --ff-only` and
   `npm ci --ignore-scripts`. `git log --oneline <recorded commit>..HEAD` says what changed.
   If the pull fails, check `git remote get-url origin` against
   `https://github.com/kwonzweig/paper-kit.git`. Public reads need no account.
2. Run `host-status` with the same config. If it reports a problem, run `host-prepare` with that
   config. Also [check the commands for local agents](#host).
3. Bring the routines up to date:
   - `node scripts/import.mjs routines --root <root> --company <company id>` adds a new one.
     `git diff --name-status <recorded commit> HEAD -- company/tasks` lists the changed ones (`M`), for
     [Update a routine](#routines), and the removed ones (`D`): archive those in Paperclip.
   - If the company has no **Daily upkeep**, [set it up](./routines/daily-upkeep.md#setup). Otherwise its
     script is up to date with the clone.
   - If **Disk cleanup** is new, [set it up](./routines/disk-cleanup.md#setup) and turn it on.
4. Check the company's [ASM checkout](#asm), and that AR's `adapterConfig.cwd` is that checkout. If not,
   set it as
   [setup step 8](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#8-set-each-agents-adapter-and-model)
   does, keeping every other field. A Task that has already run keeps the execution workspace of
   its earlier runs, so the change does not move it (observed on Paperclip 2026.1117.0). Give AR its
   ASM work on a new Task. Before waking an older AR that still turns its own timer on, apply
   [its preset update in place](https://github.com/kwonzweig/agent-stack-manager/blob/main/docs/paperclip.md#apply-a-preset-update)
   as the Board. Check the setup record and history for user timer choices, including off and an
   explicitly chosen hour. For the confirmed old hourly default only, run
   `node scripts/import.mjs preset ar --root <root> --company <company-id> --heartbeat 86400`.
   Check `GET /api/companies/<company-id>/agents` by `metadata.agentStackManagerPackageId`.
   If `asa` is missing, have AR [hire the ASA preset](https://github.com/kwonzweig/agent-stack-manager/blob/main/docs/paperclip.md#import-a-preset)
   under CAO with hiring disabled. Reuse a pending hire. Check the instructions and skills on
   the one resulting agent. For a new hire, run
   `node scripts/import.mjs preset asa --root <root> --company <company-id> --heartbeat 86400`
   as the Board, substituting any user override for `86400`. It finds the agent by package ID
   and checks the saved timer and hiring permission. Leave existing user settings and paused agents alone.
5. For every agent the API returns, hired and imported roles included, compare its `adapterConfig` with what
   [setup step 8](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#8-set-each-agents-adapter-and-model)
   sets for its adapter and add what is missing, keeping the model and every other field:
   `PATCH /api/agents/<id>` with the whole `adapterConfig`, as step 8 does. This step also corrects
   three things: where the permission setting differs from the
   [permission default](./agents-on-the-host.md#permissions), set it; take out of the extra
   arguments what the vendor's page excludes; and take out `workspaceStrategy` where it is
   `{"type": "project_primary"}`, which step 8 used to add, by sending the rest with
   `"replaceAdapterConfig": true`. With it, when a Task returns to the agent that had its first
   run, that agent starts over instead of continuing its conversation (tested on Paperclip
   2026.1117.0). Then write into the instance home any settings that the page of one of the
   company's accounts names and that are not there yet ([Codex subscription](./vendors/codex-subscription.md#sign-in),
   [Codex API](./vendors/codex-api.md#sign-in),
   [Claude Code subscription](./vendors/claude-code-subscription.md#sign-in),
   [Claude Code API](./vendors/claude-code-api.md#sign-in)). Tell the user what you added or
   changed.
6. **Check now** can open update Tasks that wake AR, so this step comes after step 5, which gives
   every agent what setup step 8 sets. If `git diff --quiet <recorded commit> HEAD -- plugin` finds
   no change, skip the plugin's build and upgrade. Still read the company's config row with
   `GET /api/plugins/<plugin id>/config?companyId=<company id>` and press **Check now** on the
   plugin's page (without a browser, make the call
   [setup step 9](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#9-check-and-hand-over)
   names for it). Otherwise update the plugin as in [Update the plugin](#update-the-plugin).
   Check all three rows and verify installed instructions and skills after any updates.
7. Read back the three agents' `runtimeConfig.heartbeat` against
   [setup step 5](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#5-bring-in-cao-ar-asa-and-the-routines)
   and any user exceptions. Check the next timer runs in activity, including whether AR and ASA
   perform their checks with empty inboxes. Record any run still unobserved separately.
   Run `host-status` once more with the same config. It must be clean: `"state": "running"`
   with a healthy server and no problem reported.
8. Put the new commit and plugin version in the description of the "Paper Kit setup record" Task, and the
   ASM project and checkout if step 4 made them. Then add a comment on that Task that says what this
   update changed.

<a name="refresh-setup-form"></a>

### Refresh the setup form

An update that changes the setup page can make the receiver report `Choose an unused HTML path`
at startup. Once setup is complete, stop the receiver, move the old HTML into the private setup
directory under a different name, and start the receiver from the updated checkout. Keep the
original config, runner, result, port and language options. Keep the `.pair` and `.launch` files
beside the config so the receiver reuses the pairing and knows setup has already started.

If the receiver's HTML was on Desktop, Documents, Downloads or iCloud Drive on macOS, use
`--html` in the LaunchAgent to put the regenerated file in the private setup directory.
Reload the LaunchAgent and open the regenerated HTML to check that it shows the existing result.

<a name="asm"></a>

## The company's ASM checkout

AR builds the company's presets in its own checkout of
[Agent Stack Manager](https://github.com/kwonzweig/agent-stack-manager), the primary workspace of the
**Agent Stack Manager** project. The checkout is on the company's own branch, takes changes in from the
original's `main`, and cannot push to it:

| Check | Expected |
| --- | --- |
| `git -C <checkout> branch --show-current` | `company`, or another branch that is not `main` |
| `git -C <checkout> remote get-url --push origin` | `no-push` |

Where that is not so, run `git -C <checkout> switch -c company` and
`git -C <checkout> remote set-url --push origin no-push`. Both leave the files as they are, uncommitted
changes included; ask AR to commit those. If the company has no checkout or no such project, make them as
[setup step 3](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#3-create-the-company)
does.

To take in what is new in the original, ask AR to commit its work and run `git pull origin main` there,
then to export and review the presets that changed.

<a name="skills"></a>

## Skills

Skills follow their [Sources](https://docs.paperclip.ing/guides/org/skills/#sync-skills-from-a-github-repository).
Each Source tracks a branch with Paperclip's
[**Automatic updates**](https://docs.paperclip.ing/guides/org/skills/#keep-sources-up-to-date) on,
so a change in a skill's repository reaches the company without Paper Kit and without anyone
starting an update. Do not suggest turning Automatic updates off or pinning a skill. A Source
reads GitHub through the company's GitHub connection; without one, syncs share GitHub's limit of 60
requests an hour with every instance on the machine's address and can wait an hour or more.

A connection whose authorization has stopped working is still listed as `active`, and Paperclip
then reads GitHub anonymously without saying so. To see it, use the connection as
[setup step 4](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#4-connect-github) item 3 does:
`GET /api/companies/<company-id>/skill-sources/repositories` answers with `"connectionCount"` at
least 1 and `"failedConnectionCount": 0` while the authorization works. A `"connectionCount"` of 0
means that the company has no GitHub authorization it can use, the same as a failed one, with the
same repair. To repair it, press **Reconnect** on
the GitHub connection on the company's Connectors page, `http://127.0.0.1:<port>/<issue prefix>/apps`,
and check again. If other companies use the same GitHub account, verify that each can still read its Source repositories after reconnecting.

<a name="backup"></a>

## Back up and restore

[Daily upkeep](./routines/daily-upkeep.md) copies the company to the user's Google Drive every day. Its
page says [what is copied](./routines/daily-upkeep.md#rules), how to
[prove a copy works](./routines/daily-upkeep.md#setup) and how to
[bring the company back](./routines/daily-upkeep.md#restore).

<a name="routines"></a>

## Update a routine

When a routine's `TASK.md` in the Paper Kit repository changed, update the clone and run:

```sh
node scripts/import.mjs routines --replace <slug> --root <root> --company <company id>
```

It sets the routine's title and description from `TASK.md` and leaves its assignee, status and
triggers as they are. It keeps everything under **Company-specific setup**.
`node scripts/import.mjs routines` without `--replace` adds a routine the
company does not have yet and leaves the others alone.

<a name="sign-in"></a>

## Sign in again

When an agent's run fails because its account is signed out, start the sign-in on that account's
page with `HOME=<root>/home` ([Codex subscription](./vendors/codex-subscription.md#sign-in),
[Claude Code subscription](./vendors/claude-code-subscription.md#sign-in)) as setup step 7 says: keep it running in the
background, give the user only the page to open and say what it signs in to, never a command to
run or a code to type into a terminal. Do not copy a login from another home.

<a name="change-adapter"></a>

## Change an agent's adapter

Only when the user asks. The agent keeps its role, its instructions, its skills and its
permissions: the [permission default](./agents-on-the-host.md#permissions) is the same on every
adapter.

1. Sign in the account of the new adapter, as its page says, if the instance does not hold that
   login yet. For an agent on an AI connection, an account saved in Paperclip, the new account is
   one of the company's AI connections instead
   (`GET /api/companies/<company-id>/ai-connections`). If it is not listed there, ask the user to
   connect it in Paperclip, and go on when it is.
2. Read the agent (`GET /api/agents/<id>`). Send `PATCH /api/agents/<id>` with the new
   `adapterType` and the agent's whole `adapterConfig`, changed in two ways: take out the settings
   of the old adapter (its model, its permission setting, its extra arguments, its command, the
   variables in `env` that only its CLI reads, and the other options its vendor's page or
   Paperclip's adapter reference names), and put in what
   [setup step 8](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#8-set-each-agents-adapter-and-model)
   sets for the new one. For a changed adapter type Paperclip stores what you send and adds back
   only the instruction paths, the prompt templates, the skill assignment, `env`, `cwd` and the
   timeouts you left out (observed on Paperclip 2026.1117.0), so a setting of the old adapter that
   you send stays on the agent. For an agent on an AI connection, send its whole `runtimeConfig`
   in the same request, with `aiConnection` naming the new account: Paperclip refuses an adapter
   change that leaves a binding the new adapter cannot use (observed on Paperclip 2026.1117.0).
3. Read the agent again. Its `adapterConfig` holds the settings of the new adapter, the same
   instruction paths and `paperclipSkillSync` as before, and no setting of the old adapter, in
   `env` either. If one is left, send `PATCH /api/agents/<id>` with `"replaceAdapterConfig": true`
   and the whole `adapterConfig` without it: while the adapter type stays the same, Paperclip
   otherwise keeps every key you leave out (observed on Paperclip 2026.1117.0).
4. Run the environment test for the new adapter, as setup step 8 does, before the agent runs
   again.

<a name="move"></a>

## Move to another host

The company moves through its copy on Google Drive, whole: its history, skills, Sources, routines and
plugin come along.

1. When no agent is working, press **Run** on Daily upkeep. As soon as its Task is done, stop the service
   here and keep it stopped, as [Start, stop and restart the service](#service) says. Leave the old
   instance in place until the user says it can go.
2. On the new host, [bring the company back](./routines/daily-upkeep.md#restore). To keep the company's
   secrets, take `<root>/data/instances/<id>/secrets/master.key` along yourself; it is not on Google
   Drive.
3. Folders under the old `<root>` now have their new path everywhere in the company. Correct what lies
   outside it: an agent's `cwd` or command given as an absolute path, and a project workspace that is only
   a folder on the old host. Bring those files over yourself, to
   [where a workspace goes](./agents-on-the-host.md#workspaces).

<a name="files"></a>

## Where the instance files are

| Path | Contents |
| --- | --- |
| `<root>/paperclip` | The management command. |
| `<root>/launch-paperclip` | The launcher that the service starts. It gives the server a clean environment with the instance home as `HOME`. |
| `<root>/tmp/` | The instance's own temp directory, which the launcher empties each time the service starts. |
| `<root>/paper-kit-host.json` | Paper Kit's record of the host: the config it was prepared with and the service files it wrote. |
| `<root>/home/` | The instance home, which is the agents' home. Their CLI logins, the sign-in to Google Drive and the company's ASM checkout are here. |
| `<root>/data/cli/` | Paperclip's own install of its CLI and server. |
| `<root>/data/instances/<id>/` | The instance: `config.json`, the database in `db/`, the attachments in `data/storage/`, the run logs in `data/run-logs/`, and [database backups](./routines/daily-upkeep.md#rules) in `data/backups/`. |
| `~/.config/systemd/user/paperclipai-<id>.service` | The service unit on Linux, with Paper Kit's drop-in in `paperclipai-<id>.service.d/` beside it and its enable link in `default.target.wants/`. |
| `~/Library/LaunchAgents/ing.paperclip.paperclipai.<id>.plist` | The service on macOS. |

<a name="macos"></a>

## macOS

Leave `runtimeDir` out of the host config and keep `<root>` under the user's home. The
service runs only while its user is logged in to the desktop.

launchd has no drop-ins, so nothing keeps the launcher in place if a `paperclipai service` command
typed in another environment rewrites the definition. `host-status` reports it and `host-prepare`
repairs it, which restarts the service. Run service commands only through `<root>/paperclip`.

On macOS a vendor's CLI may keep its login outside `HOME`, so two companies on one Mac may share
it; the account's page says so where this is known
([Claude Code subscription](./vendors/claude-code-subscription.md#macos)).

## Do not

- Do not link the instance home, its `.config` or a login in it to another home. The host commands
  refuse such a host.
- Do not update the plugin from a company agent, a routine or a schedule.
- Do not pin a Source to a commit or turn its Automatic updates off.
- Do not push from the company's ASM checkout to the original, or open a pull request there, unless the
  user asks for it.
- Do not make a plan depend on a change in Paperclip.
