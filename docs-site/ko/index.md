---
title: 소개
---
<a name="paper-kit"></a>

# Paper Kit

Paper Kit은 추천 agent 둘을 갖춘 나만의 로컬 Paperclip 회사를 설치합니다. 사용자가 지시하는 유일한
agent인 CAO와, 회사에 필요한 role을 채용하고 그 skill을 관리하는 AI Resources(AR)입니다.
[Paperclip](https://github.com/paperclipai/paperclip)을 쓰고 싶지만 구성 요소를 직접 고르기 어려운
사람을 위해 만들었습니다.

<div class="pk-diagram">
<!--@include: ../public/structure.svg-->
</div>

<a name="what-it-sets-up"></a>

## 설치하는 것

- 자체 home, temp directory, database, loopback port를 가진 격리된 로컬 Paperclip instance와, Paper Kit의 launcher로
  시작하는 service.
- [Agent Stack Manager](https://github.com/kwonzweig/agent-stack-manager)(ASM)의 preset에서 import한
  CAO와 AR이 있는 회사 하나. Preset은 instruction과 skill 목록을 갖춘 기성 agent입니다. CAO와 AR의
  skill은 skill
  [Source](https://docs.paperclip.ing/guides/org/skills/#sync-skills-from-a-github-repository)에서
  옵니다. Source는 Paperclip이 회사의 skill을 읽어 오는 GitHub repository와 branch입니다. Source가
  원본 repository를 추적하므로, skill이 바뀌면 Paper Kit 없이 회사에 반영됩니다.
- 회사 자체의 branch에 있는 회사 전용 ASM checkout과, 끝난 run의 뒷정리를 하고 회사를 내 Google
  Drive에 복사하는 [Daily upkeep](./routines/daily-upkeep.md).
- CAO나 AR에 기록된 preset revision이 ASM export와 다를 때 AR에게 알리는
  [Paper Kit plugin](./plugin.md).
- 회사를 돌보는 agent를 위한 manual, [기존 회사 관리](./manage-existing-company.md).

Paper Kit은 skill도 agent도 담고 있지 않고, ASM의 어떤 것도 호출하지 않습니다. ASM이 export한
파일만 읽습니다. 설치가 끝나면 채용은 AR의 일입니다. AR은 회사의 자체 ASM에서 preset을 만들고
export한 뒤 그 export로 role을 채용하며, 외부 role도 그 package의 agent file에서 같은 방식으로
채용합니다.

<a name="who-owns-what"></a>

## 누가 무엇을 소유하나

| 소유자 | 소유하는 것 |
| --- | --- |
| [Paperclip](https://github.com/paperclipai/paperclip) | 회사, agent, skill과 그 Source, Task, routine, plugin, run |
| [Agent Stack Manager](https://github.com/kwonzweig/agent-stack-manager) | `exports/paperclip/`로 export되는 CAO와 AR preset |
| 원본 skill repository | 각 skill의 내용 |
| [Paper Kit](https://github.com/kwonzweig/paper-kit) | Host와 import script, routine, plugin, 이 문서 |

<a name="next"></a>

## 다음

- 회사 설치: [설치](./setup.md).
- Agent 계정 로그인: [Codex subscription](./vendors/codex-subscription.md), [Codex API](./vendors/codex-api.md),
  [Claude Code subscription](./vendors/claude-code-subscription.md) 또는
  [Claude Code API](./vendors/claude-code-api.md). 한 vendor의 계정이 함께 쓰는 것은
  [Codex](./vendors/codex.md)와 [Claude Code](./vendors/claude-code.md)에 있습니다.
- 운영, backup, update: [기존 회사 관리](./manage-existing-company.md).
