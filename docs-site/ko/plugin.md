---
title: Paper Kit plugin
---
<a name="paper-kit-plugin"></a>

# Paper Kit plugin

Paper Kit plugin은 [Paperclip plugin](https://docs.paperclip.ing/administration/plugins/)입니다. CAO, AI Resources(AR), AI Slop Auditor(ASA)에 기록된 preset revision을
[Agent Stack Manager](https://github.com/kwonzweig/agent-stack-manager)(ASM)의 export와 대조합니다. 다르면 AR에게 Task를 엽니다. npm package는
`@kwonzweig/paper-kit-plugin`이고, source는 Paper Kit repository의 `plugin/`입니다.

<div class="pk-diagram">
<!--@include: ../public/plugin-check.svg-->
</div>

<a name="reads"></a>

## 읽는 것

**Config, 회사마다 한 행.** 설치할 때 저장하는 설정 두 개입니다.

| 설정 | 기본값 | 용도 |
| --- | --- | --- |
| `repository` | `kwonzweig/agent-stack-manager` | Export를 담은 공개 GitHub repository |
| `ref` | `main` | 읽는 branch, tag 또는 전체 commit id. Test 회사가 test ref를 읽게 할 때만 바꿉니다 |

Config 행이 없는 회사는 확인하지 않습니다.

**ASM의 export.** Preset `cao`, `ar`, `asa` 각각에 대해 설정한 ref의
`exports/paperclip/<preset>/.paperclip.yaml`을 token 없이 공개 HTTPS로 읽습니다. 이 파일에는
preset의 package ID와 revision(preset 내용의 digest)이 들어 있습니다. 기본값인 `main`을
쓰면 Paper Kit을 업데이트하지 않아도 다음 확인에서 preset 변경 사항을 읽습니다. 테스트
회사에서는 다른 branch, tag 또는 전체 commit ID를 지정할 수 있습니다.

**회사의 agent.** Metadata의 ASM package ID로 각 직원을 찾고 기록된 revision을 읽습니다.

**시점.** 하루 한 번 daily job으로 config 행이 있는 모든 회사를, 그리고 plugin 페이지에서 누군가
**Check now**를 누르면 그 회사를 확인합니다.

<a name="writes"></a>

## 쓰는 것

- **자체 state:** 마지막 확인의 시각과 결과, 그리고 preset revision마다 연 Task.
- **회사와 다른 preset revision마다 Task 하나.** AR에게 assign하고 todo로 엽니다. 제목은
  "Apply ASM preset update: CAO"(또는 AR, ASA)입니다. 본문에는 preset, 회사의 revision, ASM의 revision,
  설정된 branch에서 export folder의 commit history link, export link가 있습니다. 그 Task가 열려 있는
  동안에는 두 번째 Task를 열지 않습니다. 같은 revision의 Task가 닫혔다면 다시 열지 않습니다. AR이
  paused인 동안 Paperclip은 그 Task를 blocked로 표시하고 [Board](https://docs.paperclip.ing/guides/welcome/glossary/#board-operator)에게 결정을 요청합니다. AR을 resume한
  뒤에는 Board가 Task를 다시 todo로 돌립니다.

AR은 자기 instruction에 따라 update를 그 자리에서 적용합니다. 새 instruction file을 쓰고, 새 skill
[Source](https://docs.paperclip.ing/guides/org/skills/#sync-skills-from-a-github-repository)를 추가하고, preset에 맞게 skill을 assign·제거하고, 새 revision을 기록합니다. Agent의 adapter,
model, 보고 라인과 회사가 추가한 skill은 그대로 둡니다.

Plugin은 instruction, skill, Source, assignment를 편집하지 않고, agent의 adapter, model, 계정, budget,
heartbeat, pause 상태, 다른 agent,
[routine](https://docs.paperclip.ing/guides/projects-workflow/routines/)을 건드리지 않습니다. Skill 내용은 plugin을 거치지 않습니다.
Paperclip의 [자동 Source update](https://docs.paperclip.ing/guides/org/skills/#keep-sources-up-to-date)가 가져옵니다.

**설정이 잘못됐거나 export를 읽을 수 없으면** 확인 실패를 기록하고 Task를 열지 않습니다.
페이지에는 설정 오류, GitHub의 HTTP 오류, `.paperclip.yaml` 형식 오류 등 실패한 원인이 표시됩니다.

<a name="page"></a>

## Plugin 페이지

회사 sidebar의 **Paper Kit**으로 엽니다. 표 위에 **Check now** 버튼과 plugin 버전이 있습니다.
표에는 각 preset이 한 행씩 표시됩니다.

| 열 | 내용 |
| --- | --- |
| Role | CAO, AI Resources 또는 AI Slop Auditor |
| Agent | link된 agent. 없으면 None |
| Preset in ASM | 설정한 ref의 preset 폴더 링크 |
| Company's revision, ASM's revision | 확인에서 비교한 두 revision |
| Last checked | 마지막 확인 시각 |
| Status | Not checked yet, Up to date, Update available, Update Task open(link), Not in this company, Check failed. 실패 원인은 표 위에 표시됩니다 |

**Not in this company**는 해당 직원이 없다는 뜻입니다. 기존 회사에 ASA를 추가하려면
[Paper Kit update](./manage-existing-company.md#update-paper-kit)를 따릅니다.

**Update available**은 확인에서 차이를 찾았지만 Task를 열 수 없었다는 뜻입니다. AR이 없거나 그
revision의 Task가 이미 닫힌 경우입니다.

**Up to date**는 agent에 기록된 `agentStackManagerRevision`이 export의 revision과 일치한다는
뜻입니다. 이 확인은 revision metadata만 읽습니다. 열린 update Task가 표시되면 agent의
instruction과 skill이 의도한 상태인지 확인한 뒤 그 Task를 취소할 수 있습니다.

Footer에는 이 사본을 어떻게 update하는지 나옵니다. npm으로 설치했다면 Paperclip의 plugin update로,
local build로 설치했다면 직접 update합니다.

<a name="update"></a>

## Update 방법

Preset이 바뀌어도 plugin을 update할 필요는 없습니다. 다음 확인 때 바뀐 preset을 읽습니다. Plugin
자체는 사용자가 요청할 때 Paperclip의 plugin 경로로 직접 update합니다. Paperclip에는 자동 plugin update가 없습니다. npm
설치와 local build의 단계는 [기존 회사 관리](./manage-existing-company.md#update-the-plugin)에 있습니다.
