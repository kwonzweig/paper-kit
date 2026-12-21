---
title: 설치
---
<a name="setup"></a>

# 설치

내 컴퓨터의 agent에게 한 줄을 보냅니다.

> Set up a Paperclip company with https://github.com/kwonzweig/paper-kit

Agent는 repository의 README를 읽고
[INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md)를 단계별로 따릅니다.

<a name="accounts"></a>

## 필요한 것

| 필요한 것 | 쓰이는 곳 |
| --- | --- |
| 계속 켜 둘 수 있고 디스크가 40 GB 이상 남은 컴퓨터 | 회사가 여기서 실행됩니다. systemd user service가 있는 Linux, WSL을 통한 Windows, macOS를 지원합니다. Mac에서는 로그인 상태로 잠자기를 해제해야 예약 작업이 실행됩니다. 컴퓨터가 꺼져 있어서 놓친 일정은 다시 켜면 한 번 실행됩니다. |
| Agent 계정 | Agent가 일하는 데 씁니다. [Codex subscription](./vendors/codex-subscription.md), [Codex API](./vendors/codex-api.md), [Claude Code subscription](./vendors/claude-code-subscription.md), [Claude Code API](./vendors/claude-code-api.md) 중에서 고르고, 여러 개를 써도 됩니다. |
| GitHub 계정 | Paperclip이 agent의 skill을 갱신할 때 씁니다. Paper Kit 설치와 업데이트는 로그인 없이 가능합니다. |
| Google 계정 | 회사의 [매일 사본](./routines/daily-upkeep.md)을 내 Google Drive에 둡니다. 필요한 용량은 agent가 Task에 첨부하는 파일에 따라 다릅니다. |

Paperclip 자체에는 계정도 구독도 필요하지 않습니다. GitHub는 GitHub에서 만든 token으로, 또는 Paperclip
Cloud에서 한 번 승인해서 연결합니다.

<a name="questions"></a>

## 로컬 설치 폼

Agent가 준 `paper-kit-setup.html` 파일을 더블클릭합니다. 항목을 입력하고 **설치**를 누르면 설치
agent가 실행됩니다. 파일은 agent가 내 컴퓨터에 준비한 설치 서비스에 연결됩니다. 다시 로그인한 뒤에도
파일을 열어 진행 상황을 확인할 수 있습니다. macOS에서는 파일을 비공개 설치 폴더에 둡니다.
자주 열려면 Finder에서 가상본을 만듭니다.

1. **회사 이름과 목적.** 목적은 회사 설명에 저장되고 첫 Task에서 CAO에게 전달됩니다.
2. **Agent 계정.** 예시에서 고르거나 쓰려는 계정의 이름을 입력합니다. 같은 provider의
   계정도 여러 개 추가할 수 있습니다. Agent가 Paperclip에서 각 계정을 쓸 수 있는지
   확인하고, 연결에 필요한 조치가 있으면 알려 줍니다.
3. **추가 요청(선택).** 설치할 때 agent가 알아야 할 내용을 적습니다.

Agent는 고른 계정 중에서 CAO에 현재 flagship model을 가장 높은 reasoning effort로,
나머지 role에 그다음 등급의 model을 배정합니다.

<a name="steps"></a>

## 단계

서로 다른 제공자의 agent들이 같은 workspace에서 일할 수 있도록, 공용 서비스는
[Paperclip Connectors](https://docs.paperclip.ing/connectors/)에서 설정하고 이 연결을 기본으로 사용합니다.
각 agent는 자기 실행 환경에서 제공하는 skill, plugin, 도구도 쓸 수 있습니다.

<div class="pk-diagram">
<!--@include: ../public/setup.svg-->
</div>

| 시점 | 사용자가 하는 일 |
| --- | --- |
| Windows에서 | Agent가 요청하면 관리자 PowerShell에서 `wsl --install -d Ubuntu`를 실행하고, 재시작하라고 하면 재시작합니다. Agent가 WSL 안에서 Windows에 닿지 못하면, agent가 주는 logon task 명령을 관리자 권한이 아닌 Windows PowerShell에서 실행합니다. Paper Kit은 WSL 안에서 실행됩니다. |
| Windows에서 Paperclip이 실행되면 | Agent가 주는 링크 두 개를 엽니다. 첫 링크에서 이 회사 전용 Paperclip의 [Board](https://docs.paperclip.ing/guides/welcome/glossary/#board-operator) 로그인을 만들고, 두 번째 링크에서 agent가 설치를 마치도록 승인합니다. Linux와 macOS에서는 로그인 없이 Board가 열립니다. |
| GitHub 연결 | 회사의 [**Connectors**](https://docs.paperclip.ing/connectors/) 페이지에서 GitHub를 선택하고 이 설치 환경에서 제공하는 방법으로 연결합니다. 허용할 repository, 연결을 쓸 직원과 도구 권한을 확인합니다. 연결 방법은 [GitHub 설정](https://docs.paperclip.ing/connectors/github-setup/)에 있습니다. Skill [Source](https://docs.paperclip.ing/guides/org/skills/#sync-skills-from-a-github-repository)가 이 연결을 씁니다. |
| Agent 계정 로그인 | Agent는 각 로그인 페이지를 Connectors 페이지와 같은 메시지로 주므로, 둘을 한 번에 끝냅니다. 각 페이지를 열고 클릭해 진행합니다. Provider가 대신 code를 보여 주면 그 code를 agent에게 읽어 줍니다. |
| Google Drive 로그인 | Google의 [Personal mode](https://console.cloud.google.com/auth/overview/personal) 페이지에서 **Desktop app**을 골라 계속한 뒤 JSON 파일을 내려받습니다. 그다음 agent가 주는 링크를 열어 접근을 허용합니다. 회사는 자기가 Drive에 올린 파일만 볼 수 있습니다. |

<a name="paths"></a>

## 미리 정의된 팀 추가

CAO가 회사를 이끌고 AR과 ASA는 CAO에게 보고합니다. 미리 정의된 팀을 가져오려면 **추가 요청**에 공개
GitHub 폴더 URL을 적습니다. [paperclipai/companies](https://github.com/paperclipai/companies)의
package를 쓸 수 있습니다. 추가 role은 CAO 아래에 paused 상태로 들어옵니다. 필요할 때 사용자나
CAO가 resume할 수 있습니다.

Skill이 commit을 고정하지 않은 외부 source를 가리키는 package는 Paperclip이 거부합니다. Agent는
package를 고치지 않고 이를 보고합니다.

<a name="existing"></a>

## 이미 있는 회사 들여오기

다른 Paperclip에서 이미 운영 중인 회사를 Paper Kit 아래로 옮기려면 **추가 요청**에 그 회사를
적습니다. Agent는 빈 회사를 만드는 대신 Paperclip의
[export와 import](https://docs.paperclip.ing/how-to/back-up-and-restore-a-company/#8-migrating-to-another-instance)로
그 회사를 새 instance로 옮깁니다. Role, project, Task, routine이 함께 옵니다. 로그인, secret 값,
activity 기록은 [What a package contains](https://docs.paperclip.ing/how-to/back-up-and-restore-a-company/#what-a-package-contains)가
말하는 대로 남으므로, 그 role들의 계정에는 다시 로그인합니다.

세 preset 중 이미 있는 직원은 유지하고 빠진 직원만 추가합니다. 이전 chief와 manager가 없던 role은 CAO에게 보고하고, 나머지
role은 원래 manager를 유지합니다. 함께 온 role과 routine은 paused 상태로 들어오며, role은 필요할 때
사용자나 CAO가 resume합니다. Agent는 어떤 routine이 켜져 있었는지 적어 두고, 각 routine의 role이
이곳에서 실행되면 다시 켭니다.
빠진 것이 없다고 확인할 때까지 이전 Paperclip은 멈춘 채 남겨 둡니다.

<a name="result"></a>

## 설치 후 갖게 되는 것

- 이 회사 전용의 격리된 Paperclip instance 하나. 자체 home, temp directory, database, loopback port가 있고, service는
  Paper Kit의 launcher로 시작합니다. Windows에서는 logon task가 WSL을 계속 실행합니다.
- 확인 후 resume된 CAO, AR, ASA. 기본적으로 CAO의 타이머는 꺼져 있습니다. AR과 ASA는 배정된 Task가
  없어도 하루 한 번씩 heartbeat로 점검합니다. 사용자는 각 타이머의 주기를 바꾸거나 끌 수 있습니다.
  Paperclip에서 세 직원에게 배정한 skill은 [Automatic updates](https://docs.paperclip.ing/guides/org/skills/#keep-sources-up-to-date)가 켜진 채
  branch를 추적하는 Source에서 옵니다.
- 설치를 소유한 OS 사용자로 이 컴퓨터에서 일하는 agent. 권한은 어느 adapter에서나 같습니다. Linux,
  Windows, macOS에서 agent가 닿을 수 있는 곳은 [Agent가 host를 쓰는 방식](./agents-on-the-host.md)에
  있습니다.
- 세 행 모두 **Up to date**인 [Paper Kit plugin](./plugin.md).
- AR이 채용에 쓰는 회사 전용 ASM checkout. 회사 자체의 branch에 있고 원본에는 push할 수 없습니다.
- 끝난 run이 남긴 것을 지우고 회사를 내 Google Drive에 복사하는
  [Daily upkeep](./routines/daily-upkeep.md)과 매주 실행하는
  [Disk cleanup](./routines/disk-cleanup.md). 둘 다 켜져 있습니다. 설치는 첫 사본을 한 번 복구해
  쓸 수 있는 것인지 확인합니다.
- 설치 페이지에 표시되는 회사와 CAO 링크, 다음 Daily upkeep 실행 시각. 자세한 설치 정보는
  "Paper Kit setup record" Task에 남습니다.

그다음부터는 CAO에게 지시합니다. 채용은 AR의 일입니다. AR은 회사의 자체 ASM에서 preset을 만들고
export한 뒤 그 export로 role을 채용하며, 외부 role도 그 package의 agent file에서 같은 방식으로
채용합니다. 나중에 회사를 돌볼 때는
[기존 회사 관리](./manage-existing-company.md)를 씁니다.
