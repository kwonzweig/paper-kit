# Install Paper Kit

Follow this file when you are asked to set up a Paperclip company with
[Paper Kit](https://github.com/kwonzweig/paper-kit). You end with one isolated local
[Paperclip](https://github.com/paperclipai/paperclip) instance for one operating company with CAO, AI Resources (AR)
and AI Slop Auditor (ASA) from their [Agent Stack Manager](https://github.com/kwonzweig/agent-stack-manager)
presets, a company-owned ASM checkout, a [daily upkeep](docs-site/routines/daily-upkeep.md) that
cleans up and copies the company to the user's Google Drive, and the Paper Kit plugin.
The user opens a local HTML file and presses **Install** to start the installation agent.

Before you start, follow [External tools](AGENTS.md#external-tools) and check that the user has the
[accounts a company needs](docs-site/setup.md#accounts). For a second operating company, run this
file again with a new root.

To look after a company that Paper Kit set up, use
[Manage an existing company](docs-site/manage-existing-company.md) instead. A company that runs
in another Paperclip is brought in with this file: the user asks for it in **Additional
requests**, and steps 3, 5, 8 and 9 say what is different for it.

Hosts include Linux with systemd user services, Ubuntu under WSL, and macOS with launchd.
Before installing, tell the user that company agents run with the installation user's file and
network access. Agent CLIs may also load instructions from folders above their workspaces,
including the user's home. A dedicated OS user gives the company its own home, as
[On Windows](#on-windows) shows.
[How agents use the host](docs-site/agents-on-the-host.md) says what an agent can reach on each
host and where a workspace goes.

If a manual Paperclip setup already exists, first identify its instance, service, database, ports
and local workspace paths. Open that instance's Board or use its API to check for companies and
their agents, projects, Tasks, routines and attachments. Check the workspace folders for files.
Start a new company in step 3 if the old attempt contains only setup files or an empty test
company and the user has nothing to carry forward. If the old Board is unavailable, inspect
the existing data before treating it as empty. Follow the migration steps in step 3 for work
the user wants to keep.
Use a separate Paper Kit root, instance ID and ports. Keep the original instance available for
inspection and rollback.

When a step needs the user or is blocked, report what failed and what you saw. Also
[update the local result](#update-the-local-result) after the user submits the plan. Use the Paperclip
API for company changes. Keep scratch files in the private setup directory of step 1.

## On Windows

This section applies on a Windows machine, and that includes the case where you are already
working inside a WSL distribution. Do not guess which case you are in: inside WSL the kernel
release that `uname -r` prints names Microsoft or WSL, for example
`5.15.167.4-microsoft-standard-WSL2`. If you are already inside WSL, items 1 to 4 describe what is
already there: check items 2 and 3 for the user you work as
(`loginctl show-user <user> --property=Linger` prints `Linger=yes`), keep the files in the Linux
home as item 4 says, and go on. The distribution name of item 1 is in `WSL_DISTRO_NAME`, or in
what `wsl.exe -l -v` shows. Item 5 is still yours to do.

Paper Kit does not run on Windows itself. Use WSL and do the whole setup inside it:

1. Ask the user to run `wsl --install -d Ubuntu` in an administrator PowerShell and to restart if
   asked ([Install WSL](https://learn.microsoft.com/windows/wsl/install)). Record the distribution
   name that `wsl -l -v` shows; the logon task needs it exactly.
2. Check that systemd runs in the distribution: `ps -p 1 -o comm=` prints `systemd`. If it does
   not, put `systemd=true` under `[boot]` in `/etc/wsl.conf`
   ([systemd in WSL](https://learn.microsoft.com/windows/wsl/systemd)) and run `wsl --shutdown`
   once, which stops every running distribution.
3. As root or with `sudo` in the distribution, create the Linux user that will own the
   installation and let its services run without a login session:
   `useradd -m -s /bin/bash <user>`, then `loginctl enable-linger <user>`. That user needs no
   `sudo` of its own.
4. Follow the rest of this file inside WSL as that user (`wsl -d <distribution> -u <user>`). Keep
   the clone, the private setup directory and the instance directory in the Linux home. A Windows
   drive under `/mnt/c` does not keep Linux file permissions.
5. Before giving the user the HTML file, register the logon task from Windows, so that Windows
   keeps the distribution running. Systemd services alone do not keep a WSL distribution alive.
   In a Windows PowerShell that is not elevated, run the script from the clone in the Linux home.
   From inside the distribution, `powershell.exe` is reachable through Windows interop and the
   command is the same; in a Linux shell write it on one line, since the backticks are
   PowerShell's line continuations. If `command -v powershell.exe` finds nothing, ask the user to run the
   command in a Windows PowerShell.

   ```powershell
   powershell.exe -NoProfile -ExecutionPolicy Bypass `
     -File '\\wsl.localhost\<distribution>\home\<user>\<clone>\scripts\windows\startup.ps1' `
     -Action Install -Distribution '<distribution>' -LinuxUser '<user>' `
     -InstanceId '<instance-id>' -InstallDirectory '<new-windows-directory>'
   ```

   `<new-windows-directory>` is a new absolute Windows directory whose parent exists, for example
   `%USERPROFILE%\PaperKit-<instance-id>`, written out in full as `$env:USERPROFILE` prints it in
   PowerShell. Do not put it under AppData: Windows redirects new AppData folders that a packaged
   app's processes make (an agent's desktop app, for example) into that app's own storage, and
   Task Scheduler cannot start the task from there. Do not use a copy of the scripts checked out
   on the Windows side: its line endings can differ, and the script then does not recognize the
   launcher it installed. Windows reads the `\\wsl.localhost` path as the distribution's default
   user; if that user cannot read the installation user's home, copy both files in
   `scripts/windows/` with `cp` to a directory it can read and use that path. Run the same command
   with `-Action Status`, then `-Action Start`, then `-Action Status` again, and go on only when it
   reports the task's state as `Running` (the output's `TaskState` field is `Running`; `Install`
   alone leaves it `Ready`). If it is not running, the script does not replace an existing task: remove
   the task (`Unregister-ScheduledTask -TaskName "PaperKit-<instance-id>-WSL" -Confirm:$false`)
   and the directory, and install again in another directory. The task,
   `PaperKit-<instance-id>-WSL`, uses Windows Script Host (`wscript.exe` with JScript) to run
   the installed copy of `scripts/windows/wsl-keepalive.js` at each logon. It starts WSL
   without a terminal window, waits for it to exit and reports its exit code. This requires
   Windows Script Host to be available and enabled. The task uses no elevation or saved password.

## On macOS

Open Terminal in the graphical session of the macOS user who will own the company. Run
`launchctl print "gui/$(id -u)" >/dev/null` to check that this user's launchd domain exists.
Keep the checkout, private setup directory and instance under this user's home, outside
Desktop, Documents, Downloads and iCloud Drive. These locations require the app running in the
background to have its own access. [macOS file access](https://support.apple.com/guide/security/controlling-app-access-to-files-secddd1d86a6/web)

Use the chosen Node binary's physical path from
`node -p 'require("node:fs").realpathSync(process.execPath)'`.

The setup receiver and Paperclip run as LaunchAgents. They start when this user signs in.
Scheduled work needs the user signed in and the Mac awake. On a MacBook used for unattended work,
connect power and set [sleep options](https://support.apple.com/guide/mac-help/mchle41a6ccd/mac).
After a reboot, sign in and run `host-status` from step 2.

## 1. Open the local setup form

Have Git and Python 3.11 or newer available for Agent Stack Manager in step 3.

1. Install Node 24, version 24.11 or newer 24.x, from [nodejs.org](https://nodejs.org/en/download).
   Use a Node that this OS user owns, for example the binary archive unpacked in its home: the
   agents' CLIs are installed into this Node's prefix, and npm cannot write there when another user
   owns it. Note the absolute path of its `node`; the service runs with it. Run every `node` and `npm`
   command below with this Node first on `PATH`: `export PATH="<directory of that node>:$PATH"`.
2. Make a private setup directory, for example `~/paper-kit-setup/<instance-id>` (mode `0700`).
   Choose an instance ID made of letters, digits, `-` or `_`, other than `default`. Keep the
   form's configuration and result, the host config and the local plugin build here.
3. Clone `https://github.com/kwonzweig/paper-kit.git` on `main` or the branch the user names.
   Keep the checkout in place for daily upkeep. Run `npm ci --ignore-scripts` from the checkout.
4. Set up the installation agent's unattended runner. Verify that it can start as this OS user,
   read a task from standard input, and follow this file in the checkout. The runner
   needs access to the host, the tools for installation, and the account flows it will verify.
   Put its absolute executable path and fixed arguments in the private setup directory in a
   file with mode `0600`:

   ```json
   {
     "command": "/absolute/path/to/agent",
     "args": ["<fixed arguments for unattended execution from stdin>"]
   }
   ```

   Choose the arguments from the installed agent's documentation. Keep credentials in the
   agent's existing sign-in and use a trusted executable. The receiver invokes it directly
   from the Paper Kit checkout and sends the task on standard input.
5. Choose a free, fixed loopback port. From the checkout, generate the HTML for this
   installation and start its receiver:

   ```sh
   node scripts/setup-form.mjs --html <path-to-paper-kit-setup.html> \
     --config <private-setup.json> --runner <private-runner.json> --port <fixed-port>
   ```

   Use absolute paths. Add `--lang ko` to open in Korean, or `--result <path>` for a custom
   private result path. Give this paired HTML file only to the user on this machine. On macOS,
   write it in the private setup directory. The user can make a Finder alias to it.
   On WSL, write the HTML on the Windows side and test it in the Windows browser. Keep the
   runner config, confirmed plan, pairing state and result under the Linux user's home.
   Register the command as a systemd user service on Linux or a launchd user agent on macOS.
   Use the absolute Node path from item 1 and the checkout that generated the HTML.
   On macOS, put the plist in `~/Library/LaunchAgents` with a unique `Label`, the checkout as
   `WorkingDirectory`, and the Node path, script and each argument as separate `ProgramArguments`
   entries. Set `RunAtLoad` and `KeepAlive` to true and supply an absolute `PATH` in
   `EnvironmentVariables` that includes the Node and installation tool directories. After stopping
   the foreground receiver, load the plist with `launchctl bootstrap "gui/$(id -u)" <plist>`.
   Enable the service at login, keeping the same paths,
   port and language option. On WSL, the Windows logon
   task starts the distribution so that the enabled systemd user service can start. Verify the
   saved file reconnects after restarting the receiver.
6. Give the user the paired HTML file and let them press **Install**. The receiver validates and
   saves the choices, launches the configured agent, and sends the launch and installation
   status to this file. The installation agent starts at step 2 and uses the confirmed config:

   | Field | Confirmed choice |
   | --- | --- |
   | `companyName`, `purpose` | The name and the purpose of this company. |
   | `accounts` | One or more choices. A string is the filename stem of an existing sign-in guide from the [catalog of examples](docs-site/vendors/setup-accounts.json). An object `{"name":"<account name>"}` names an account for step 7 to resolve. |
   | Additional requests | Instructions from the user about this installation. If they explicitly request a team package, resolve its public GitHub folder URL. Honor `teamPackage` in an existing confirmed config. If they ask to bring in an existing company, find out which Paperclip it runs in and its company id. |

   Step 8 selects the model for each role. Use the [local result](#update-the-local-result)
   to record progress and show the user what needs their attention.

## 2. Prepare the host

1. Get the Paperclip installer into a bootstrap directory of its own. Paperclip refuses program files
   that others can change, so set the `umask` first:

   ```sh
   umask 022
   npm install --prefix <bootstrap-directory> paperclipai
   ```

   Host preparation runs it once to install the latest stable Paperclip into the instance. npm may
   warn that install scripts were skipped; setup does not need them.
2. Install [rclone](docs-site/routines/daily-upkeep.md#setup) for the Google Drive copy and
   [`psql`](docs-site/routines/daily-upkeep.md#psql) for database restore verification.
3. Copy [examples/host.json](examples/host.json) into the private setup directory (mode `0600`)
   and fill it in:

   | Field | Value |
   | --- | --- |
   | `root` | A new, absolute directory for this instance only. Not your home or a directory above it. |
   | `instanceId` | The instance ID from step 1. |
   | `port`, `databasePort` | Two different free loopback ports, for the server and its database. Check with `ss -ltn` (macOS: `lsof -iTCP -sTCP:LISTEN`) that neither port is listening, and that no other instance's host config names it. |
   | `bootstrapCli` | `<bootstrap-directory>/node_modules/paperclipai/dist/index.js`. |
   | `nodePath` | The absolute path to the `node` from step 1, which this OS user owns. |
   | `userHomeDir` | The OS user's own home directory. |
   | `runtimeDir` | On Linux, `/run/user/` followed by the output of `id -u`. On macOS, remove the field. |

   Every path is absolute.
4. From the clone:

   ```sh
   node scripts/host.mjs host-prepare --config <private-host.json>
   node scripts/host.mjs host-status --config <private-host.json>
   ```

   `host-prepare` installs the latest stable Paperclip into `<root>` with the instance home
   `<root>/home` as `HOME`, its own database and the loopback port, and registers a user service
   that starts through Paper Kit's launcher. The instance has its own temp directory, `<root>/tmp`,
   which the launcher empties each time the service starts. `host-prepare` can be run again with
   the same config; it repairs what `host-status` reports.
   `host-status` changes nothing. Go on only when it reports `"state": "running"` with a healthy
   server.

   As the service user, run `bash --version`, `curl --version` and `jq --version` on the service's
   `PATH` (the Node directory from step 1, `/opt/homebrew/bin` on macOS, then
   `/usr/local/bin:/usr/bin:/bin`). Paperclip's scripts for updating Tasks and uploading files
   use all three. Without `jq`, both stop before sending a request.
   If a command is missing, install it on that `PATH` with the host's package manager and
   repeat the check.
5. Inside WSL, give the [Board](https://docs.paperclip.ing/guides/welcome/glossary/#board-operator)
   its sign-in. Paperclip counts a browser on Windows as another computer, so `host-prepare` made the
   instance ask for one. On Linux and macOS the Board opens without a sign-in, and you skip this item.

   - `<root>/paperclip auth bootstrap-ceo` prints a link. The user opens it in the Windows browser and
     makes the login of this company's own Paperclip, with a password of their own.
   - `<root>/paperclip auth login --instance-admin --no-browser` prints a second link and waits. Keep it
     running in the background and give the user the link to approve. Your API calls use this approval. It
     lasts 30 days, and the same command renews it.

   These two links come first in the user's one sitting, which [step 4](#4-connect-github) describes.
   Tell the user that more pages follow.
6. Open `http://127.0.0.1:<port>`. If Paperclip opens its own onboarding, which asks for the name of an
   organization, leave it: step 3 creates the company through the API.
7. When this Linux is a WSL distribution, verify the Windows logon task from
   [On Windows](#on-windows), item 5, is running.

From here on, start, stop and restart the service only through `<root>/paperclip`. A bare
`paperclipai service` command drops the launcher.

The `/api/...` calls below go to `http://127.0.0.1:<port>` as the Board. This command in the clone
makes one, with the sign-in of item 5 where there is one, and prints the answer. `@<file>` in place of
the JSON reads it from a file. Prefer it for every body, with the file in the private setup directory:
inline JSON breaks when a value holds a quote or passes through another shell.

```sh
node scripts/api.mjs <root> POST /api/companies @<private setup directory>/company.json
```

## 3. Create the company

For a new company, send `POST /api/companies` with `{"name": "<companyName>", "description": "<purpose>"}` using
the confirmed values from the form. Read back the description via `GET /api/companies/<company-id>`.
See the [Companies API](https://docs.paperclip.ing/reference/api/companies/).
Keep the `id` it returns: it is the
`<company-id>` of every step below. Keep its issue prefix too: the company's pages in Paperclip are
at `http://127.0.0.1:<port>/<issue prefix>/...`.

**If the user asked to bring in an existing company**, follow
[Paperclip's migration steps](https://docs.paperclip.ing/how-to/back-up-and-restore-a-company/#8-migrating-to-another-instance)
to import it as the new company.

1. On the source, save the export fidelity report. Record each preset's `runtimeConfig.heartbeat`
   from `GET /api/companies/<company-id>/agents` before export. If the company has ASA, save
   `permissions.canCreateAgents` and `access` from `GET /api/agents/<id>`. Record agent and routine states, enabled
   triggers, the repository, branch and chosen skills of each **Skills → Sources** entry, and the
   local workspace paths. Keep a database and filesystem backup alongside the company export.
2. Let active runs finish, then pause the source company before the final export. Include its
   company, agents, projects, skills and Tasks with attachments. Import into the new instance
   with `"pauseAutomations": true`. Keep the source installed and paused.
3. Before resuming any agent in step 9, compare the original and imported agents, reporting lines,
   projects, Tasks, routines and attachments. Match attachments to their Tasks and verify the
   downloaded bytes against the export's blob digests. Copy local workspace files to the new host
   and verify the copies and the new project paths. Resolve discrepancies before switching over.
   If you need to roll back, pause the new company before restoring the source's recorded states.

Paperclip 2026.1117.0 can omit `canCreateAgents: false` on export and give the imported ASA hiring
rights. Compare the two ASA records **while paused**. Check `access.grants` for any explicit
`agents:create` grant first. The permissions PATCH below removes that grant.
If the source denied hiring and the copy allows it, use `PATCH /api/agents/<new-asa-id>/permissions`
as the Board. Send `canCreateAgents: false` and set `canAssignTasks` to true only when the source
`access.taskAssignSource` was `explicit_grant`, otherwise false. Copying the effective assignment
right can turn a default into an explicit grant. Read back hiring, assignment rights and reporting
line and compare with the source. Preserve deliberate user grants.

If Paperclip refuses the import because a bundled skill "must resolve
to a pinned Git commit", send the same import into the empty company that the refused one left
(observed on Paperclip 2026.1117.0), with `"collisionStrategy": "skip"` and with `selectedFiles`
naming every file of the export except the files of those bundled skills: the new Paperclip has them
already.

Tasks keep their numbers under the new company's issue prefix (observed on Paperclip 2026.1117.0).
The import can replace the company's name and
description with those of the export, so set the confirmed ones, and make a paused company
active again, with `PATCH /api/companies/<company-id>` and
`{"name": "<companyName>", "description": "<purpose>", "status": "active"}`. Its `id` is the
`<company-id>` of every step below. Once step 4 has connected GitHub, make its Sources again as you
wrote them down, and check that its agents have their skills.

As the instance owner, clone [Agent Stack Manager](https://github.com/kwonzweig/agent-stack-manager)
into `<root>/home/workspaces/agent-stack-manager`, a checkout this company keeps. The company works on
a branch of its own there and takes changes in from the original's `main`. Nothing it makes goes to the
original, so pushing is turned off:

```sh
git clone https://github.com/kwonzweig/agent-stack-manager.git <asm-workspace>
git -C <asm-workspace> switch -c company
git -C <asm-workspace> remote set-url --push origin no-push
git -C <asm-workspace> config user.name "<companyName>"
git -C <asm-workspace> config user.email company@localhost
```

Check that `exports/paperclip/<preset>/.paperclip.yaml` exists for `cao`, `ar` and `asa`.
Follow the local install steps of its
[README](https://github.com/kwonzweig/agent-stack-manager#readme) in this checkout so AR can use its
CLI and API when needed. Setup needs only the install, not `serve`. On Ubuntu, WSL included,
`python3 -m venv` stops with "ensurepip is not available" until `sudo apt install python3-venv` has
run, by root or a user with `sudo`, as for item 3 of [On Windows](#on-windows).

Create an **Agent Stack Manager** project via `POST /api/companies/<company-id>/projects` with
`{"name":"Agent Stack Manager","workspace":{"name":"Company ASM","cwd":"<absolute-asm-workspace>","isPrimary":true}}`.
Read back `GET /api/projects/<project-id>/workspaces` and confirm its primary workspace uses
this path. Keep the project ID for CAO's handoff. See the
[Goals and Projects API](https://docs.paperclip.ing/reference/api/goals-and-projects/#project-workspaces).

## 4. Connect GitHub

Make the company's GitHub connection before any import. The company's skill Sources are read and
kept up to date through it.
Without it every Source sync is unauthenticated and shares GitHub's limit of 60 requests an hour
with every other instance on the machine's address, so skill updates can wait an hour or more.

Bring the user in once for this connection, step 7's sign-ins and Google Drive. Inside WSL the
sitting begins at step 2 item 5: the Board's login first, then its approval page, which needs that
login. Resolve the requested accounts and start their sign-ins as step 7 describes. Once step 3 has
made the company, give the user, in one message, the Connectors page with what items 1 and 2 say,
each sign-in page with what it signs in to, and Google's page for the client file. The Google Drive
sign-in comes last, since it needs that file; items 2 and 3 of
[Set it up](docs-site/routines/daily-upkeep.md#setup) say how. When the user says they are done,
check the connection as item 3 below says and verify each login using its documented status check.

1. Before the user connects, tell the user why the company needs the connection (the reason
   above) and what it reaches: the repositories the user selects for Paperclip's GitHub app on
   the user's GitHub account. Check who can use the connection and review its tool actions under **Permissions**. If the same
   account serves other companies, verify their connections after authorization.
2. Give the user the company's Connectors page, `http://127.0.0.1:<port>/<issue prefix>/apps`. Select
   GitHub and follow the [connection method for this deployment](https://docs.paperclip.ing/connectors/github-setup/).
   Verify that the company can read the selected repositories in step 3.
3. Check the connection before you go on: `GET /api/companies/<company-id>/tools/connections`
   answers with an object whose `connections` list holds a GitHub connection. If it holds none, say
   what is missing and check again once the user has connected. Then use the connection once:
   `GET /api/companies/<company-id>/skill-sources/repositories` answers with `"connectionCount"`
   at least 1 and `"failedConnectionCount": 0` (on Paperclip 2026.1106.0 the answer also holds
   `repositories` and `connections`). A `"connectionCount"` of 0 means that the company has no
   GitHub authorization it can use, the same as a failed one (observed on Paperclip 2026.1106.0).
   When either part does not hold, the authorization cannot be
   used, and Paperclip then reads GitHub anonymously without saying so, with the 60 requests an
   hour that the whole machine shares. Ask the user to press **Reconnect** on the connection on
   the Connectors page, and check again. If the user will not connect now, tell them what that costs
   (the reason above) and go on to step 5 without this check. The setup record of step 9 lists the
   connection as pending, and the user can make it later on the same page.

4. If local agents will use `gh` for pull requests, run `gh --version` on the
   [service's `PATH`](#2-prepare-the-host) from step 2, item 4. If it fails, install GitHub CLI
   on that path and repeat the check. A working company connection can read Sources even when
   the CLI is missing. Keep authentication on the company connection. Skip this check for
   Source sync alone.

## 5. Bring in CAO, AR, ASA and the routines

From the clone, in this order, one command at a time. Go on to the next only when the one before
succeeded. A command that answers `skill_source_github_rate_limited` means that GitHub was read
anonymously: go back to the check of step 4, item 3. If the user went on without a connection there,
wait for GitHub's anonymous allowance as the team package paragraph below says, and run the command
again.

```sh
node scripts/import.mjs preset cao --root <root> --company <company-id>
node scripts/import.mjs preset ar --root <root> --company <company-id>
node scripts/import.mjs preset asa --root <root> --company <company-id>
node scripts/import.mjs routines --root <root> --company <company-id>
```

- `preset` reads the preset's export folder in Agent Stack Manager over HTTPS. It creates one skill
  Source per repository and branch, imports the agent paused, and assigns its skills. It makes CAO
  the company's `ceo` and gives AI Resources the right to create agents. The Sources track their
  branch with Paperclip's Automatic updates on, so a skill change reaches the company without
  Paper Kit.
- `routines` imports the [routines](docs-site/routines/index.md) in [company/](company/), assigned to
  CAO and paused. Daily upkeep is not among them: the last step installs it and turns these on.
  Without CAO in the company the command creates nothing and fails.

Paperclip [disables timers on import](https://github.com/paperclipai/paperclip/blob/v2026.1214.0/server/src/services/company-portability.ts#L1335-L1344).
The preset commands set and read back the new agents' settings while paused. CAO's timer stays
off. AR and ASA report to CAO and each runs a daily heartbeat (`intervalSec: 86400`,
`skipTimerWhenNoActionableWork: false`) even with an empty inbox. ASA gets no extra rights.
Ordinary assignments still wake each role. The commands reuse agents by ASM package ID on retry.

For a user exception, append `--heartbeat off` or `--heartbeat <seconds>` to that preset's command.
An existing agent keeps its timer unless you pass this option. **When moving a company**, pass the
source setting from step 3 for each moved preset because the imported copy starts off. Follow the
[AR migration in step 4](docs-site/manage-existing-company.md#update-paper-kit) before resuming a
moved AR. Only for an existing ASA with a documented user grant of hiring rights, add
`--expect-asa-hiring` to `preset asa` and to `finish-setup.mjs` in step 9. This checks the grant
without changing permissions. Compare the printed agent ID, hiring rights, reporting line and heartbeat
with the expected values before resuming. If interrupted between import and configuration, rerun with the intended
`--heartbeat` value. When Paperclip limits repository scans, the command waits and retries.

For a moved company, keep existing reporting lines. Set each role other than CAO with no manager
to report to CAO (`PATCH /api/agents/<id>` with `{"reportsTo": "<CAO id>"}`), the company's former
chief included, and give the former chief a role other than
`ceo`: `PATCH /api/agents/<id>` with `{"role": "general"}`. CAO is then the company's only chief,
and every other role keeps the manager it had.

**If the user requested a team package**, import it from its public GitHub URL, as the Board:

```json
POST /api/companies/import
{
  "source": { "type": "github", "url": "<package URL>" },
  "include": { "company": false, "agents": true, "skills": true, "projects": false, "issues": false },
  "target": { "mode": "existing_company", "companyId": "<company-id>" },
  "agents": ["<the package's agent slugs>"],
  "collisionStrategy": "rename",
  "pauseAutomations": true
}
```

`<package URL>` is the GitHub URL of the package's folder, the one that holds its `COMPANY.md`, for
example `https://github.com/paperclipai/companies/tree/main/<package>`. The agent slugs are the
folder names under the package's `agents/`. Its chief, such as its CEO, is the agent whose
`AGENTS.md` says `reportsTo: null`. Leave it and any copies of the three ASM presets out of `agents`
and list the remaining slugs. Read these through GitHub's contents API, which creates nothing on
the host: `GET https://api.github.com/repos/<owner>/<repo>/contents/<package path>/agents?ref=<branch>`
lists one entry of `"type": "dir"` per agent, whose `name` is the slug, and
`GET https://api.github.com/repos/<owner>/<repo>/contents/<package path>/agents/<slug>/AGENTS.md?ref=<branch>`
answers with a `download_url` that gives the file. Made without a token, these calls count against
the 60 requests an hour of step 4. When such a read is refused because that allowance is spent
(GitHub answers 403 or 429, or `GET https://api.github.com/rate_limit` shows `"remaining": 0`
under `resources.core`), tell the user that setup waits for GitHub's anonymous allowance and until
when, wait until the `reset` time that `rate_limit` gives there, and read again. Reading
`rate_limit` does not count against the allowance. The roles that reported to the chief arrive with no manager: set each
imported agent whose `reportsTo` is empty to report to CAO, as for AR. A warning that a role
references the skill `paperclip`, which the package does not hold, is expected: Paperclip assigns
its built-in `paperclip` skill. The package's skills stay pinned to the commits it names; Paper Kit
creates no Source for them, so they are not updated automatically. Tell the user. Paperclip refuses
a package whose skills point to external sources without a pinned commit (422). Report that to the
user; do not edit the package.

After the import, check that every slug you sent is among the company's agents. Paperclip reads
the package anonymously, not through the company's connection, within the 60 requests an hour of
step 4; if
the import answered 200 and brought nothing, Paperclip could not read the package (observed on
Paperclip 2026.1106.0): wait and import again. The imported agents' skills are read at the end of
step 8, once their adapter is set.

Step 5 is finished, with the package's roles imported and reporting to CAO, before step 6 starts.
While you wait for GitHub, do no later step.

## 6. Install the plugin

Install the local packed build. In the clone's `plugin/` folder
run `npm ci`, then `npm pack --pack-destination <private-setup-directory>`. Unpack the archive
into a folder of the private setup directory that is kept for this and every later version, for
example `<private-setup-directory>/plugin/`:
`mkdir -p <private-setup-directory>/plugin && tar -xzf <archive> -C <private-setup-directory>/plugin`
gives `plugin/package/`. Send `POST /api/plugins/install` with
`{"packageName": "<absolute path of that package folder>", "isLocalPath": true}`. A local build is
ready at once. Paperclip installs a plugin only once, so a later version goes into the same folder,
as the manual says.

Keep the plugin `id` the install returns, and save the company's plugin config: `POST
/api/plugins/<plugin id>/config` with

```json
{ "companyId": "<company-id>", "configJson": { "repository": "kwonzweig/agent-stack-manager", "ref": "main" } }
```

Plugin config is per company. The plugin's daily check acts only on companies that have it.

## 7. Sign in the agent accounts

This step says how to start the sign-ins that step 4 gives the user. Resolve each choice first. Open
`docs-site/vendors/<account-id>.md` for a guide ID. For a named account, use the name to identify
the provider, the user's access route and a compatible adapter. Ask for the missing detail if the
name is ambiguous. Use Paperclip's [adapter inventory](https://docs.paperclip.ing/reference/api/adapters/)
(`GET /api/adapters?companyId=<company-id>` or **Settings → Adapters**) to check that the adapter
is available and enabled in this instance. Use the adapter's published configuration reference
and the provider's official instructions to verify support for the exact account route requested.
Account names are labels. Take commands and URLs from the official instructions.

Install a local CLI when the adapter requires one. Keep local credentials in the instance home
(`HOME=<root>/home`) and use Paperclip's company secrets when the adapter requires a key. Check
the documented login status before starting a sign-in. For multiple accounts on one provider,
use documented, separately selectable profiles or secrets. Verify that each account can be
selected from the agent's runtime before starting a login that would replace another.
Start the provider's
sign-in yourself and keep it running in the background until it has finished. Give the user only
the page to open and say what it signs in to; never hand the user a command to run or a code to
type into a terminal. Prefer the way of signing in that the user's click on that page completes.
If the provider shows a code instead, ask the user for that code and enter it into the waiting
sign-in yourself. Afterwards verify the login for each requested account. If a required adapter,
official isolated sign-in method or separate account profile is unavailable, leave setup pending.
[Show the account, missing requirement and next action](#update-the-local-result). Preserve the
chosen provider and access route unless the user changes them.

Sign the company in to Google Drive in the same sitting, as items 2 and 3 of
[Set it up](docs-site/routines/daily-upkeep.md#setup) say.

## 8. Set each agent's adapter and model

Put a current flagship model at its highest reasoning effort on CAO and the next tier on every
other role, using the accounts the user chose. Look the model up with the vendor, for that
account: the model list in Paperclip
and the agent CLI it starts can be older and leave out the newest one. For each agent, read it
first (`GET /api/agents/<id>`), then send `PATCH /api/agents/<id>` with the selected runtime’s
`adapterType` and merge the model and the documented settings for the selected account and
runtime into the existing `adapterConfig`. Use the vendor guide where available and the
adapter's official reference otherwise. For AR, also merge `"cwd": "<absolute-asm-workspace>"`,
the checkout of step 3: ASM work belongs in AR's own folder, and a Task without a project runs
there. Give every agent the same permissions, whatever the adapter: merge the setting its vendor
guide names, or for an adapter without a guide the one its official reference names, so that the
agent's CLI runs without its own sandbox and approval prompts, and leave sandbox, approval-mode
and additional-folder arguments out of the agent's extra arguments.
[How agents use the host](docs-site/agents-on-the-host.md) gives the reasons and says what an
agent can then reach. Never send a fresh `adapterConfig`:
it holds the agent's skill assignment and the paths of its managed `AGENTS.md`. Run the
[environment test](https://docs.paperclip.ing/reference/cli/adapter/) in the company's Paperclip
against the exact adapter and settings for each agent and each requested account route, including
routes held in reserve. The agent's Harness / Runtime page has **Run test**. The API is
`POST /api/companies/<company-id>/adapters/<adapter-type>/test-environment`. It passes when the
answer's `status` is `pass`; a `warn` with a check that says a login is required is a failed test.
Where the test only checks configuration or CLI availability, also verify the selected login and
model with a minimal request through the documented adapter path. A failed test leaves setup pending. Name
the failing account and the next action in the local result before resuming any agent.
After this, the company owns these settings.

**If the user asked to bring in an existing company**, each moved role keeps the adapter type
and model it arrived with. An export holds no logins or secret values, so resolve and sign in the
accounts those roles use as step 7 says. Merge into each moved role's `adapterConfig` only what
this step sets for its adapter, and take out of its extra arguments the sandbox, approval-mode
and additional-folder arguments, which its vendor guide lists where there is one. Then give this
host the rest of what an export does not carry (observed on Paperclip 2026.1117.0):

- The account of an AI connection, an account saved in Paperclip. An agent that ran on one still
  names it in its `runtimeConfig` after the import, and the new instance holds no saved account.
  Connect that account in Paperclip again.
- An agent's `cwd`, and a command given as an absolute path. Set each again for this host.
- A project workspace that is only a folder on the old host. Bring its files over yourself, and
  give the project a folder where [Where a workspace goes](docs-site/agents-on-the-host.md#workspaces)
  says.

**If the user requested a team package**, read each imported agent's skills now that its adapter is
set (`GET /api/agents/<id>/skills`). Its `entries` list every skill of the company; count only
those with `"desired": true`. Among them, a `missing` entry whose `detail` says that it will be
materialized on the next run is not a failure, and you do not name it (observed on Paperclip
2026.1106.0 for a skill added shortly before). Every other desired entry whose `state` is
`missing` cannot be used by that role. Do not repair it; name it, with the role it belongs to, to the user at the handover and in
the setup record of step 9.

## 9. Check and hand over

1. Write the setup record in the description of an unassigned Task titled "Paper Kit setup
   record". Include `<root>`, the instance ID, the private host config path, the clone,
   its branch and its commit (`git rev-parse HEAD`), the company and plugin IDs,
   the plugin version its page shows, the ASM project and checkout path, user timer exceptions and any pending work.
   Create it with `POST /api/companies/<company-id>/issues` and
   `{"title": "Paper Kit setup record", "description": "<the record>"}`. Read back the description
   via `GET /api/issues/<setup-record-task-id>` and keep its ID. On a retry, update the existing
   setup record. Later Paper Kit updates replace the commit and plugin version in
   the description and note what changed in a comment.
2. `node scripts/host.mjs host-status --config <private-host.json>` reports `"state": "running"`
   with a healthy server.
3. On the company's **Paper Kit** page (in the sidebar under Work, at
   `http://127.0.0.1:<port>/<issue prefix>/paper-kit`), press **Check now**. The CAO, AI Resources
   and AI Slop Auditor rows show **Up to date**. Without a browser, the button's call is
   `POST /api/plugins/<plugin id>/actions/check-now` with
   `{"companyId": "<company-id>", "params": {"companyId": "<company-id>"}}`; each row's `status`
   must be `up_to_date`. A row may show **Update Task open** (`task_open`) instead when ASM's `main`
   changed that preset after step 5 imported it. Accept it: the Task is AR's, and
   [The plugin's update Tasks](docs-site/manage-existing-company.md#plugin-tasks) says what the Board
   does with it once item 5 has resumed AR.
4. Use the GitHub connection once more, as step 4 item 3 does: the answer has
   `"connectionCount"` at least 1 and `"failedConnectionCount": 0`; a `"connectionCount"` of 0 means
   that the company has no GitHub authorization it can use, the same as a failed one. Then read the company's Sources,
   `GET /api/companies/<company-id>/skill-sources`: none has `"syncState": "error"`. If either
   check fails, tell the user what needs attention (**Reconnect** on the Connectors page),
   write it in the setup record and check again before publishing a ready result. When the user went
   on without a connection in step 4, the first check fails by that choice: keep it in the setup
   record and do not hold the result back for it. Such a company's Sources read GitHub within the
   anonymous allowance that the whole machine shares, so one can show `"syncState": "error"` until
   the allowance resets within the hour, and then recovers by itself, with nothing to repair.
5. Read `GET /api/agents/<asa-id>` again. Check `permissions.canCreateAgents` is false unless the
   user granted hiring in step 3's source record. Resolve any mismatch before resuming anyone.
   Resume CAO, AR and ASA with `POST /api/agents/<id>/resume`. Its own answer can still say `paused`
   (observed on Paperclip 2026.1106.0), so read `GET /api/agents/<id>` until `status` is no longer
   `paused`.
6. Send the company purpose to CAO in a "Company kickoff" Task via
   [`POST /api/companies/<company-id>/issues`](https://docs.paperclip.ing/reference/api/issues/#create-issue)
   with `assigneeAgentId` set to the CAO ID, `projectId` set to the ASM project ID, and
   `status: "todo"`. In its description, include the confirmed purpose verbatim and ask CAO to
   summarize the company's first concrete priority for the Board. Ask CAO to have AR locate
   the company ASM checkout and list the available presets as a read-only smoke check.
   Read back the Task and AR's response. Confirm the reported ASM path matches the project
   workspace and that the handoff Task closes.
7. Turn the routines on and publish the result:

   ```sh
   node scripts/finish-setup.mjs --config <private-setup.json> --root <root> --company <company-id> \
     --project <asm-project-id> --asm <absolute-asm-workspace>
   ```

   The command verifies all three roles, their timers, the company and the ASM checkout.
   Pass each timer exception from step 5, for example `--heartbeat ar=off --heartbeat asa=7200`.
   It installs [Daily upkeep](docs-site/routines/daily-upkeep.md), runs it once, proves that the copy on Google Drive
   can be restored, and turns the weekly [Disk cleanup](docs-site/routines/disk-cleanup.md) on. Then it
   publishes `ready` with the folder on Google Drive and the next run. When it stops, do what it says and
   run it again. Pass `--result <file>` if you chose a path of your own for the local result. Add the
   folder and the time of the daily run to the setup record. Verify the first scheduled checks
   from the run history when due. A saved timer alone does not confirm a run.

   It needs all three resumed, and they stay paused while a test of step 8 fails, so it cannot run
   while a sign-in of step 7 is still pending. Meanwhile the upkeep's install and the check of its
   copy, items 4 and 5 of [Set it up](docs-site/routines/daily-upkeep.md#setup), can run on their own.
   Run this command once the agents are on.
8. Give the user the company and CAO links and the time of the next daily upkeep. Check the paired
   HTML file shows the same result. If a team package was imported, tell them
   its extra roles arrive paused. The user or CAO resumes each role when it is wanted. The same
   holds for the roles and routines of a company that was brought in.
9. **If the user asked to bring in an existing company**, turn its routines back on, from what you
   wrote down before the export. Nothing else does it. Once a routine's role runs here:

   - Correct what its `## Company-specific setup` says about the old host, such as paths and the
     schedule's time zone. If you changed something, run it once with `POST /api/routines/<id>/run` and
     check the Task it opens.
   - Enable each trigger that was on with `PATCH /api/routine-triggers/<id>` and
     `{"enabled": true}`, then make the routine active with `PATCH /api/routines/<id>` and
     `{"status": "active"}`. Read the routine back and check each trigger's `nextRunAt`.

   List the routines whose role is still paused in the setup record, with the triggers they had.

### Update the local result

Use `setup-result.json` next to the private config. While waiting for user action or recovering a
setup step, write `{"status":"needs-attention","message":"<specific next action>"}` to that file.
Use `waiting` for work in progress. Add the verified company and CAO links, installed presets
and ASM workspace as they become available. `readResult` in `scripts/setup-form.mjs` defines the
fields and their limits. A file that breaks one reaches the page as needs attention without its
message, because the receiver reads it as `invalid-operator-result`: for example a `companyName` other
than the confirmed one, a `companyUrl` or `caoUrl` that is not an `http` or `https` URL, a
`backup.nextRunAt` or `backup.verifiedAt` that is not an ISO time with seconds and a zone such as
`2026-12-16T09:00:00Z`, or a `message` over 2000 characters. Write through a temporary file in the
same private directory with mode `0600` and rename it over the result path. Keep credentials in the
provider and Paperclip sign-in flows. Only the finish
command publishes `ready`.

The receiver reads this file and publishes the result to the paired HTML page. Keep the
receiver running so the user can reopen the file and see the latest status. When a sign-in
or approval needs the user, give the exact page address and action in the result message.
Keep the installation agent running and check the provider's or Board's documented status
until the action completes, then continue from the waiting step.

If the runner has exited after starting installation, invoke the installation agent directly
with the same private config and result paths. Have it inspect the host and Board for the
existing instance and company, verify the completed steps, and continue from the first
unfinished step. Reuse the original installation directories and IDs.

After this the user instructs the CAO. Hiring is AR's work. Looking after the company is in
[Manage an existing company](docs-site/manage-existing-company.md).
