---
title: Setup
---
# Setup

Send one line to an agent on your machine:

> Set up a Paperclip company with https://github.com/kwonzweig/paper-kit

The agent reads the repository's README and then
[INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md), which it follows
step by step.

<a name="accounts"></a>

## What you need

| You need | For |
| --- | --- |
| A computer that can stay on, with 40 GB of free disk space | The company runs on it: Linux with systemd user services, Windows through WSL, or macOS. On a Mac, stay logged in and keep the Mac awake for scheduled work. A schedule that was missed while the computer was off runs once when it is back. |
| An agent account | The agents' work: [Codex subscription](./vendors/codex-subscription.md), [Codex API](./vendors/codex-api.md), [Claude Code subscription](./vendors/claude-code-subscription.md) or [Claude Code API](./vendors/claude-code-api.md). Several are fine. |
| A GitHub account | Paperclip uses this connection for skill updates. You can download and update Paper Kit without signing in. |
| A Google account | The [daily copy](./routines/daily-upkeep.md) of the company on your Google Drive. How much room it needs depends on the files your agents attach to Tasks. |

Paperclip itself needs no account and no subscription. GitHub is connected to it with a token that you
make on GitHub, or with one approval through Paperclip Cloud.

<a name="questions"></a>

## Local setup form

Double-click the `paper-kit-setup.html` file the agent gives you. Fill in the fields and press
**Install** to start the installation agent. The file connects to the receiver the agent sets
up on your machine. Reopen it after signing back in to check progress. On macOS, the file stays in
the private setup folder. For quick access, make a Finder alias to it.

1. **Company name and purpose.** The purpose becomes the company description and goes to CAO in
   its first Task.
2. **Agent accounts.** Choose an example or enter the name of an account you want to use.
   You can name multiple accounts, including accounts from the same provider. The agent checks
   that Paperclip supports each chosen account and tells you what it needs to connect it.
3. **Additional requests (optional).** Tell the agent anything else it should know for this
   installation.

The agent selects a current flagship model at its highest reasoning effort for CAO and the next
tier for other roles from the accounts you chose.

<a name="steps"></a>

## The steps

Set up [Paperclip Connectors](https://docs.paperclip.ing/connectors/) as the default way for agents
from different providers to access shared services in the same workspace. Each agent can also use
skills, plugins, and tools available in its own runtime.

<div class="pk-diagram">
<!--@include: ./public/setup.svg-->
</div>

| When | What you do |
| --- | --- |
| On Windows | Run `wsl --install -d Ubuntu` in an administrator PowerShell when the agent asks, and restart if asked. If the agent cannot reach Windows from inside WSL, run the logon-task command it gives you in a Windows PowerShell that is not elevated. Paper Kit runs inside WSL. |
| On Windows, when Paperclip runs | Open the two links the agent gives you. With the first you make the [Board](https://docs.paperclip.ing/guides/welcome/glossary/#board-operator) login of this company's own Paperclip, with the second you let the agent finish the setup. On Linux and macOS the Board opens without a login. |
| Connect GitHub | Open the company’s [**Connectors**](https://docs.paperclip.ing/connectors/) page and select GitHub. Follow the sign-in option offered for your deployment. Review the repositories, agent access and tool permissions. [GitHub setup](https://docs.paperclip.ing/connectors/github-setup/) explains the available options. The skill [Sources](https://docs.paperclip.ing/guides/org/skills/#sync-skills-from-a-github-repository) use this connection. |
| Sign in the agent accounts | The agent gives you each sign-in page in the same message as the Connectors page, so you do both in one sitting. Open each and click through it. If the provider shows a code instead, read it to the agent. |
| Sign in to Google Drive | Open Google's [Personal mode](https://console.cloud.google.com/auth/overview/personal) page, choose **Desktop app**, continue and download the JSON file. Then open the link the agent gives you and allow the access. The company can then see only the files it puts on your Drive itself. |

<a name="paths"></a>

## Adding a predefined team

CAO leads the company. AR and ASA report to CAO. To import a predefined team, include the
public GitHub folder URL in **Additional requests**, for example a package from
[paperclipai/companies](https://github.com/paperclipai/companies). Extra roles arrive paused
under CAO. You or CAO can resume them as needed.

Paperclip refuses a package whose skills point to external sources without a pinned commit. The
agent reports that instead of changing the package.

<a name="existing"></a>

## Bringing in an existing company

To put a company that already runs in another Paperclip under Paper Kit, name it in
**Additional requests**. The agent then moves that company into the new instance with
Paperclip's [export and import](https://docs.paperclip.ing/how-to/back-up-and-restore-a-company/#8-migrating-to-another-instance)
instead of creating an empty one. Its roles, projects, Tasks and routines come along. Logins,
secret values and the activity history stay behind, as
[What a package contains](https://docs.paperclip.ing/how-to/back-up-and-restore-a-company/#what-a-package-contains)
says, so you sign in the accounts of those roles again.

Setup reuses each of the three presets already present and adds any missing ones. The former chief and every role that had no manager report to CAO,
and each other role keeps its manager. The roles and routines that came along arrive paused; you
or CAO resume the roles as needed. The agent writes down which routines were on and turns each
back on once its role runs here. Keep the old
Paperclip stopped but in place until you are sure nothing is missing.

<a name="result"></a>

## What you have afterwards

- One isolated Paperclip instance for this company, with its own home, temp directory, database and loopback port.
  Its service starts through Paper Kit's launcher. On Windows a logon task keeps WSL running.
- CAO, AR and ASA, resumed after the check. By default CAO's timer is off. AR and ASA each
  run a daily heartbeat even with no assigned Task. You can change or disable either timer.
  The skills Paperclip assigns them come from Sources that track a branch with
  Paperclip's [Automatic updates](https://docs.paperclip.ing/guides/org/skills/#keep-sources-up-to-date) on.
- Agents that work on this machine as the installation's OS user, with the same permissions on
  every adapter. [How agents use the host](./agents-on-the-host.md) says what they can reach on
  Linux, Windows and macOS.
- The [Paper Kit plugin](./plugin.md), with three rows showing **Up to date**.
- A company-owned ASM checkout that AR uses for hiring. It is on a branch of the company's own and
  cannot push to the original.
- [Daily upkeep](./routines/daily-upkeep.md), which removes what ended runs left and copies the company
  to your Google Drive, and the weekly [Disk cleanup](./routines/disk-cleanup.md). Both are on. Setup
  restores the first copy once to prove that it works.
- Company and CAO links and the time of the next daily upkeep in the setup page. The "Paper Kit
  setup record" Task keeps the installation details.

From then on you instruct the CAO. Hiring is AR's work: AR builds a preset in the company's own
ASM, exports it and hires the role from the export; it hires an external role from its package's
agent files the same way. To look after the company later, use
[Manage an existing company](./manage-existing-company.md).
