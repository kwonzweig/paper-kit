---
title: Introduction
---
# Paper Kit

Paper Kit sets up a local [Paperclip](https://github.com/paperclipai/paperclip) company.
Give work to CAO, who owns delivery. AI Resources (AR) hires agents and maintains their skills.
AI Slop Auditor (ASA) independently checks for missed requests and wasted work, then reports to CAO.

<div class="pk-diagram">
<!--@include: ./public/structure.svg-->
</div>

## What it sets up

- An isolated local Paperclip instance with its own home, temp directory, database and loopback
  port, and a service that starts through Paper Kit's launcher.
- One company with CAO, AR and ASA, imported from their presets in
  [Agent Stack Manager](https://github.com/kwonzweig/agent-stack-manager) (ASM). A preset is a
  ready-made agent with its instruction and skill list. Their skills come from skill
  [Sources](https://docs.paperclip.ing/guides/org/skills/#sync-skills-from-a-github-repository),
  the GitHub repositories and branches that Paperclip reads a company's skills from. The Sources
  track the original repositories, so a skill change reaches the company without Paper Kit.
- A company-owned ASM checkout on a branch of the company's own, and a
  [daily upkeep](./routines/daily-upkeep.md) that cleans up after ended runs and copies the company to
  your Google Drive.
- The [Paper Kit plugin](./plugin.md), which tells AR when a recorded preset revision differs
  from the corresponding ASM export.
- [Manage an existing company](./manage-existing-company.md), the manual for the agent that looks
  after the company.

Paper Kit holds no skills and no agents, and it calls nothing in ASM: it reads the files ASM
exports. After setup, hiring is AR's work. AR builds a preset in the company's own ASM, exports it
and hires the role from the export; it hires an external role from its package's agent files the
same way.

## Who owns what

| Owner | What it owns |
| --- | --- |
| [Paperclip](https://github.com/paperclipai/paperclip) | Companies, agents, skills and their Sources, Tasks, routines, plugins and runs |
| [Agent Stack Manager](https://github.com/kwonzweig/agent-stack-manager) | The CAO, AR and ASA presets, exported to `exports/paperclip/` |
| The original skill repositories | Each skill's content |
| [Paper Kit](https://github.com/kwonzweig/paper-kit) | The host and import scripts, the routines, the plugin and these docs |

## Next

- Set up a company: [Setup](./setup.md).
- Sign in an agent account: [Codex subscription](./vendors/codex-subscription.md),
  [Codex API](./vendors/codex-api.md),
  [Claude Code subscription](./vendors/claude-code-subscription.md) or
  [Claude Code API](./vendors/claude-code-api.md). What each vendor's accounts share is on
  [Codex](./vendors/codex.md) and [Claude Code](./vendors/claude-code.md).
- Keep it running, back it up or update it: [Manage an existing company](./manage-existing-company.md).
