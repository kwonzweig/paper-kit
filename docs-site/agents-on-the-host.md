---
title: How agents use the host
---
# How agents use the host

Each agent of the company runs its vendor's CLI on the host, as the OS user that owns the
installation. The service gives it the instance home as `HOME`. For a run on an AI connection (an
account saved in Paperclip), Paperclip replaces that with a folder it makes for the run in the
instance's temp directory (observed on Paperclip 2026.1117.0). This page says what an agent may do
on the host. It is the same for every adapter.

<a name="permissions"></a>

## One permission default

An agent's CLI runs without a sandbox of its own and without approval prompts, and its extra
arguments name no sandbox, approval mode or additional folder. Setup step 8 of
[INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#8-set-each-agents-adapter-and-model)
sets this on every agent. Each vendor's page names the setting for its adapter and the arguments
that do not go with it ([Codex](./vendors/codex.md#permissions),
[Claude Code](./vendors/claude-code.md#permissions)).

It is the default for these reasons:

- A CLI's sandbox does not decide which settings, skills and logins the CLI loads. Its `HOME` and
  the folders above the agent's working folder decide that
  ([Where a workspace goes](#workspaces)). The sandbox limits where commands write and what they
  start.
- Each vendor's sandbox limits different things, so with the sandbox on, the same Task can pass on
  one adapter and fail on another.
- No one answers an approval prompt during a run.

<a name="reach"></a>

## What an agent can reach

An agent can read, change and run what the installation's OS user can.

| Host | What that covers |
| --- | --- |
| Linux | That user's files and programs. Where the installation runs as a person's own login, the person's home is among them. An OS user made for the installation has what file permissions give it; the [Windows steps](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#on-windows) make one inside WSL. |
| Windows | The same inside the WSL distribution, and Windows too: its drives, mounted under `/mnt/<drive>`, and its programs, which WSL starts from Linux. Both act as the Windows user who runs the distribution, whichever Linux user the agent is. So an agent can work with a program installed on Windows, and it can read and change that Windows user's files. Paper Kit leaves both on; WSL's [interop](https://learn.microsoft.com/windows/wsl/wsl-config#interop-settings) and [automount](https://learn.microsoft.com/windows/wsl/wsl-config#automount-settings) settings turn them off for a distribution. |
| macOS | The files and programs of the user who is logged in and runs the service. The instance directory is under that user's home ([macOS](./manage-existing-company.md#macos)). |

<a name="workspaces"></a>

## Where a workspace goes

A CLI can load agent files from the folders above its working folder, whatever `HOME` is
([Codex](./vendors/codex.md#instruction-files),
[Claude Code](./vendors/claude-code.md#instruction-files)). A workspace therefore goes in one of
the three places below. The paragraph after the list says what is above each.

- A project workspace that Paperclip clones from a repository URL is kept inside the instance,
  under `<root>/data` (observed on Paperclip 2026.1117.0).
- A workspace folder you give a project yourself goes in the `workspaces` folder of the instance
  home (`<root>/home`), where the company's ASM checkout is, and belongs to the installation's OS
  user. Do not give a project a folder anywhere else in a person's home or profile.
- On Windows, a workspace whose files a Windows program has to open goes on a Windows drive, in a
  folder made for this instance outside every user's profile, for example
  `<drive>:\PaperKit\<instance-id>\workspaces`. Give Paperclip the path that folder has inside the
  distribution, `/mnt/<drive>/PaperKit/<instance-id>/workspaces`. A folder on a Windows drive is
  limited by its [Windows permissions](https://learn.microsoft.com/windows/wsl/file-permissions),
  and a new folder takes them from the folder above it: at the root of the system drive that lets
  every user signed in to the PC change its files (observed on Windows 11). Limit the folder at
  the root of the drive (`<drive>:\PaperKit`) to the Windows user who runs the distribution, as
  that user's profile folder is
  ([icacls](https://learn.microsoft.com/windows-server/administration/windows-commands/icacls));
  the folders below take their permissions from it. Microsoft
  [recommends](https://learn.microsoft.com/windows/wsl/filesystems#file-storage-and-performance-across-file-systems)
  keeping files in the file system of the tools that work on them. The instance itself stays in
  the Linux home, as the
  [Windows steps](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#on-windows)
  say.

The first two places are inside the instance, so the folders above the instance directory are
above them too. An OS user made for the installation, as the Windows steps make one, has nothing
of a person's there. Where the installation runs as a person's own login and the instance
directory is below that person's home, the agent files the person keeps in that home can reach
the company's agents; each vendor's page says which files its CLI reads this way. Above the third
place are the folders made for it and the root of the drive, which the permissions you set do not
cover. An agent file put in any of them can reach the company's agents the same way.
