---
title: Paper Kit plugin
---
# Paper Kit plugin

The Paper Kit plugin is a [Paperclip plugin](https://docs.paperclip.ing/administration/plugins/). It compares the preset revisions recorded on CAO, AI Resources (AR) and AI Slop Auditor (ASA) with the exports in
[Agent Stack Manager](https://github.com/kwonzweig/agent-stack-manager) (ASM). A difference opens a Task for AR. Its npm
package is `@kwonzweig/paper-kit-plugin`, and its source is `plugin/` in the Paper Kit
repository.

<div class="pk-diagram">
<!--@include: ./public/plugin-check.svg-->
</div>

<a name="reads"></a>

## What it reads

**Its config, one row per company.** Two settings, saved by setup:

| Setting | Default | What it is for |
| --- | --- | --- |
| `repository` | `kwonzweig/agent-stack-manager` | The public GitHub repository that holds the exports |
| `ref` | `main` | The branch, tag or full commit id it reads; changed only to point a test company at a test ref |

A company without a config row is not checked.

**ASM's exports.** For each preset (`cao`, `ar`, `asa`) it reads
`exports/paperclip/<preset>/.paperclip.yaml` at the configured ref over public HTTPS without a
token. The file carries the preset's package ID and revision, a digest of the preset's content.
With the default `main` branch, the next check reads preset changes without a Paper Kit update.
A test company can use a different branch, tag, or full commit ID.

**The company's agents.** It finds each agent by the ASM package ID in its metadata and reads
the revision recorded on each.

**When.** Once a day, through its daily job, for every company with a config row; and when someone
presses **Check now** on the plugin's page, for that company.

<a name="writes"></a>

## What it writes

- **Its own state:** the time and result of the last check, and the Task it opened for each preset
  revision.
- **One Task for each preset revision that differs from the company**, assigned to AR and opened
  as todo. Its title is "Apply ASM preset update: CAO" (or AR or ASA). Its body gives the preset, the
  company's revision, ASM's revision, a link to the export folder's commit history on the
  configured branch, and the export's link. While that Task is open, no second one is opened. A
  closed Task for the same revision is not opened again. While AR is paused, Paperclip marks the
  Task blocked and asks the [Board](https://docs.paperclip.ing/guides/welcome/glossary/#board-operator) to decide; after AR is resumed, the Board sets it back to todo.

AR applies the update in place by its own instruction: it writes the new instruction file, adds
any new skill [Source](https://docs.paperclip.ing/guides/org/skills/#sync-skills-from-a-github-repository), assigns and removes skills to match the preset, and records the new
revision. It keeps the agent's adapter, model and reporting line, and the skills the company added.

The plugin does not edit instructions, skills, Sources or assignments, and it does not touch an
agent's adapter, model, account, budget, heartbeat or pause state, any other agent, or any
[routine](https://docs.paperclip.ing/guides/projects-workflow/routines/). Skill content does not pass through it: Paperclip's [automatic Source updates](https://docs.paperclip.ing/guides/org/skills/#keep-sources-up-to-date) bring it.

**If the configuration is invalid or an export cannot be read**, the check records the failure
and opens no Task. The page shows the cause, such as a GitHub HTTP error, an invalid configuration,
or a `.paperclip.yaml` file that could not be parsed.

<a name="page"></a>

## Its page

**Paper Kit** in the company sidebar opens it. Above the table are the **Check now** button and
the plugin version. The table has one row per preset.

| Column | What it shows |
| --- | --- |
| Role | CAO, AI Resources or AI Slop Auditor |
| Agent | The agent, linked, or None |
| Preset in ASM | The preset, linked to its folder at the configured ref |
| Company's revision, ASM's revision | The two revisions the check compared |
| Last checked | When it was last checked |
| Status | Not checked yet, Up to date, Update available, Update Task open (linked), Not in this company, or Check failed, with the cause above the table |

**Not in this company** means the agent is missing. To add ASA to an older company, follow
[Update Paper Kit](./manage-existing-company.md#update-paper-kit).

**Update available** means the check found a difference but could not open a Task: there is no
AR, or the Task for that revision is already closed.

**Up to date** means the agent's recorded `agentStackManagerRevision` matches the revision in the
export. The check reads the revision metadata only. If it still shows an open update Task, you can
cancel that Task after confirming the agent has the intended instructions and skills.

The footer says how this copy is updated: installed from npm and updated through Paperclip's plugin
update, or installed from a local build and updated by hand.

<a name="update"></a>

## How it is updated

A preset change needs no plugin update: the next check reads it. The plugin itself is updated
through Paperclip's own plugin path, by hand, when the user asks; Paperclip has no automatic plugin
update. [Manage an existing company](./manage-existing-company.md#update-the-plugin) gives the
steps for an npm install and for a local build.
