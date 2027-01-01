---
title: 기존 회사 관리
---
<a name="manage-an-existing-company"></a>

# 기존 회사 관리

이 페이지는 사용자 앱에서 Paper Kit으로 만든 Paperclip 회사를 돌보는 agent를 위한 것입니다. 회사의
agent는 Paperclip 안에서 실행되며 이 페이지의 명령을 실행하지 않습니다.

Paper Kit으로 만들지 않은 회사에는 "Paper Kit setup record" Task가 없고, 이 페이지는 아직 그
회사에 적용되지 않습니다. 먼저 [이미 있는 회사 들여오기](./setup.md#existing)대로 들여옵니다.

<a name="before-a-command"></a>

## 명령을 실행하기 전에

문제를 진단하거나 설치를 변경하기 전에 Paper Kit clone의 `AGENTS.md`에서
[외부 도구 사용 지침](https://github.com/kwonzweig/paper-kit/blob/main/AGENTS.md#external-tools)을 읽고 따릅니다.

설치를 소유한 OS 사용자로 작업합니다. Windows에서는 WSL 안의 Linux 사용자입니다.
[On Windows](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#on-windows)를 참고하세요.
아래 값은 회사의 "Paper Kit setup record" Task에서 읽습니다.

- `<root>`: instance directory.
- `<id>`: instance ID.
- `<private-host.json>`: private 설치 directory에 있는 host config.
- Paper Kit clone. 아래의 `node scripts/...` 명령은 여기서 실행하고, 이 페이지와 다른 페이지도 여기서
  읽습니다. 그래야 script와 내용이 맞습니다. 회사의 [Daily upkeep](./routines/daily-upkeep.md)이 이
  clone에서 실행되므로 clone은 그 자리에 둡니다.
- API 호출에 쓰는 company id와 [plugin](https://docs.paperclip.ing/administration/plugins/) id.
  `node scripts/api.mjs <root> GET /api/companies`는
  [Board](https://docs.paperclip.ing/guides/welcome/glossary/#board-operator)로 호출합니다. 내용이 있는
  호출은 `node scripts/api.mjs <root> PATCH /api/agents/<id> '<JSON>'`처럼 합니다. 로그인이 끝났다는
  답이 오면, 답에 적힌 명령을 background에서 실행하고 명령이 보여 주는 링크를 사용자에게 줍니다.

이 페이지의 명령이 쓰는 임시 파일은 `/tmp`가 아니라 private 설치 directory에 둡니다.

[Paperclip 문서](https://docs.paperclip.ing/)와 [소스 코드](https://github.com/paperclipai/paperclip)에 나오는
`paperclipai` 명령은 `<root>/paperclip`으로 실행합니다.

`<root>/paperclip`이 없다면 최신 clone에서 같은 config로 `host-prepare`를 실행합니다.
`host-prepare`가 `<root>/paperclip`을 만듭니다. 이때 `host-prepare`가 service를 멈추라고 하면
`<root>/paperclip service stop --instance <id>`를 실행하고 `host-prepare`를 다시 실행합니다. 그러면 service가 시작됩니다.

<a name="host"></a>

## Host 확인과 복구

| 작업 | 명령 |
| --- | --- |
| Host 확인 | `node scripts/host.mjs host-status --config <private-host.json>`. 아무것도 바꾸지 않습니다. `"state": "running"`이고 server가 정상이면 통과입니다. `state` 값을 읽습니다. Service가 멈춰 있어도 exit code는 0입니다. |
| 로컬 agent가 쓰는 명령 확인 | [설치 2단계 4번](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#2-prepare-the-host)대로 서비스의 `PATH`를 확인합니다. 서버가 정상이어도 `jq`가 없을 수 있습니다. |
| Service 확인 | `<root>/paperclip service status --instance <id>`와 `<root>/paperclip service logs --instance <id>`. |
| `host-status`가 알린 문제 복구 | `node scripts/host.mjs host-prepare --config <private-host.json>`. Launcher가 빠진 service 정의처럼 Paper Kit이 쓴 파일을 되돌립니다. |
| 다른 Paperclip CLI 명령 실행 | `<root>/paperclip <command>`. |
| Paperclip update | 사용자가 요청할 때만 합니다. 먼저 Daily upkeep에서 **Run**을 눌러 오늘의 사본을 Google Drive에 둡니다. WSL 안이라면 계속하기 전에 [Board 로그인](#wsl-sign-in)을 봅니다. 그다음 Paperclip 문서의 [Update Paperclip to the latest version](https://docs.paperclip.ing/how-to/update-paperclip/)을 따릅니다. 이 host에서 `paperclipai`는 `<root>/paperclip`입니다. |

<a name="service"></a>

## Service 시작, 중지, 재시작

반드시 `<root>/paperclip`으로 합니다.

```sh
<root>/paperclip service start --instance <id>
<root>/paperclip service stop --instance <id>
<root>/paperclip service restart --instance <id>
```

Paperclip은 start와 restart 때마다 호출한 쪽의 환경으로 service 정의를 다시 씁니다. 그래서 다른
환경에서 입력한 `paperclipai service` 명령은 service에서 launcher를 빼 버리고, instance가 사용자의
home과 로그인으로 실행됩니다. `<root>/paperclip`은 이 명령들에 launcher를 넘깁니다. `run`, `onboard`,
`uninstall`, `service uninstall`은 거부합니다.

Linux에서는 Paper Kit의 drop-in `paperclipai-<id>.service.d/paper-kit.conf`가 그렇게 다시 쓰인 뒤에도
service를 launcher에 붙여 두고, `host-status`가 이를 알립니다. Foreground에서 시작을 보려면 service를
멈추고 `service status`가 inactive인지 확인한 뒤 `<root>/launch-paperclip run --instance <id>`를
실행합니다. Launcher는 실행 중인 service를 확인하지 않습니다.

`service stop`은 로그인할 때 자동으로 시작하는 것을 끄지 않습니다. 멈춘 상태를 유지하려면 Linux에서
`systemctl --user disable paperclipai-<id>.service`도 실행하고, Windows에서는 logon task
`PaperKit-<id>-WSL`을 비활성화합니다. 재개할 때 둘 다 다시 켭니다.

<a name="wsl-sign-in"></a>

## WSL 안의 Board 로그인

2026.1202.0부터 로그인이 없는 Paperclip은 같은 컴퓨터의 program에만 답하고, Windows의 browser를 다른
컴퓨터로 봅니다. 그래서 Windows에서 Board를 열면 "Board access required"가 보입니다. 로그인이 있는
instance에는 이 제한이 없습니다. WSL 안의 instance가 로그인 없이 Board를 연다면, Paperclip을 그 버전 너머로
update하기 전에 로그인을 만듭니다. 그 뒤로는 key 없이 이 회사의 API를 부르던 program에도 key가 필요하므로
먼저 사용자에게 알립니다. 회사의 agent는 자기 key를 이미 갖고 있습니다.

1. `<root>/data/instances/<id>/config.json`에서 `server.deploymentMode`를 `authenticated`로 바꾸고, 일하는
   agent가 없을 때 service를 재시작합니다.
2. `<root>/paperclip service logs --instance <id>`에 `/board-claim/`이 든 링크가 나옵니다. 사용자가
   Windows browser에서 열어 로그인을 만들고 **Claim ownership**을 누릅니다.
3. `<root>/paperclip auth login --instance-admin --no-browser`를 background에서 실행하고 링크를 사용자에게
   주어 승인받습니다. 이 승인으로 API를 30일 동안 부를 수 있습니다.
4. [Daily upkeep](./routines/daily-upkeep.md#setup)의 `install` 명령을 다시 실행해, 그 Task가 새 로그인으로
   가게 합니다.

<a name="disk"></a>

## 디스크가 찼을 때

가장 최근의 Daily upkeep Task를 먼저 읽습니다. Database, 백업, 첨부파일, run log의 크기와 남은 공간이 적혀
있습니다. 오늘이나 어제의 Task가 없다면 이유를 찾습니다. 회사나 routine이 paused이거나 service가 실행되지
않은 것입니다.

- Database는 회사가 일하는 만큼 커지며, Paperclip에는 이를 제한하는 설정이 없습니다
  ([paperclipai/paperclip#1846](https://github.com/paperclipai/paperclip/issues/1846)). 얼마나 빨리 커지는지는
  매일의 보고에서 볼 수 있습니다.
- Task 첨부파일은 instance와 Google Drive의 공간을 차지합니다. 7일 보관 기간은 database와 파일 사본에
  적용합니다. Drive의 첨부파일 folder에는 그곳에만 있는 파일도 있어서 routine이 이 파일들을 보관합니다.
  [Daily upkeep 규칙](./routines/daily-upkeep.md#rules)
- `<root>/data/cli/installs/`에는 지금 쓰는 Paperclip과 이전 버전 최대 두 개가 있고, 하나에 3 GB 정도입니다.
  그보다 오래된 것은 update가 지웁니다.
- WSL 안에서는 Linux가 파일을 지워도 Windows에 있는 디스크 파일이 작아지지 않습니다. Linux는 그 공간을 새
  파일에 다시 씁니다. Windows에 돌려주려면 모든 distribution을 멈춰야 하므로 먼저 사용자에게 묻습니다
  ([WSL disk space](https://learn.microsoft.com/windows/wsl/disk-space)).

<a name="update-the-plugin"></a>

## Plugin update

사용자가 요청할 때만 합니다. Plugin 페이지의 footer가 이 사본의 설치 방식을 알려 줍니다.

- **npm으로 설치:** Paperclip의 plugin upgrade를 씁니다. Plugin 설정에서 하거나
  `POST /api/plugins/<plugin id>/upgrade`로 합니다. 새 capability를 요구하는 upgrade는 누군가 승인할
  때까지 기다립니다.
- **Local build로 설치:** Paperclip은 같은 plugin을 두 번 설치하는 것을 거부하므로, 새 버전으로 이
  사본을 설치한 folder의 파일을 바꿉니다.
  1. [INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md)의 설치
     6단계대로 새 버전을 build하고 pack한 뒤, archive를 새 folder에 풉니다.
  2. 이 사본을 설치한 folder를 찾습니다. `GET /api/plugins/<plugin id>`의 `packagePath`입니다. 그
     folder를 따로 복사해 두고, 새 `package/` folder의 내용을 그 위에 복사합니다.
  3. `POST /api/plugins/<plugin id>/upgrade`.
  4. Service를 재시작합니다: `<root>/paperclip service restart --instance <id>`. Local build의 새
     버전은 server가 다시 시작할 때에만 load되며, 그 전까지 upgrade는 이전 버전으로 답합니다.
  5. Plugin 페이지 머리글에 새 버전이 보이는지 확인합니다.

그다음 `GET /api/plugins/<plugin id>/config?companyId=<company id>`로 회사의 config 행을 읽고, 없으면
설치 6단계처럼 다시 저장한 뒤 plugin 페이지에서 **Check now**를 누릅니다.

Plugin이 추적하는 preset은 다음 확인 때 변경 사항을 읽습니다. 두 직원만 확인하는 이전 버전이라면
[Paper Kit update](#update-paper-kit)로 ASA를 추가합니다.

<a name="plugin-tasks"></a>

## Plugin의 update Task

CAO, AR, ASA에 기록된 preset revision이 ASM export와 다르면 plugin이 AR에게 Task를 엽니다. AR이 paused인 동안
Paperclip은 그 Task를 blocked로 표시하고 Board에게 결정을 요청합니다. AR을 resume한 뒤에는 Board가
Task를 다시 todo로 돌립니다. **Up to date** 상태에서 update Task가 열려 있으면 직원의 실제 지침과 배정된 skill을 preset과 대조한 뒤 취소 여부를 판단합니다.

<a name="when-work-stops"></a>

## 일이 멈췄을 때

CAO는 실행될 때마다 멈춘 일을 먼저 찾지만, Paperclip이 Board에게 맡기는 단계가 있습니다. Inbox의
**Blocked** 탭에서 각 Task가 무엇을 기다리는지 볼 수 있고, 종류별로 할 일은 Paperclip의
[Blocked Inbox](https://docs.paperclip.ing/guides/day-to-day/blocked-inbox/) 안내에 있습니다. Board가
하는 일은 다음과 같습니다.

- 멈춘 이유가 없어진 agent나 subtree를 resume합니다.
- 실패한 run은 다시 로그인하거나 원인을 고친 뒤 retry합니다.
- 카드에 답합니다. Agent가 스스로 정할 수 있는 질문이면 카드를 거두게 합니다.

Agent가 `gh` 실행 중 “requested GitHub command is not installed”를 받으면
[설치 4단계의 4번](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#4-connect-github)대로
서비스 경로에서 GitHub CLI가 실행되는지 확인합니다. Git push에 성공해도 `gh`가 없을 수 있습니다.

Paperclip은 기다리던 일이 모두 done일 때만 Task를 다시 엽니다. 취소된 Task는 그것을 기다리는
Task에서 뺍니다.

같은 이유로 계속 멈추면 원인은 preset이나 Paper Kit, 또는 설치에 있습니다. CAO, AR, ASA preset이 원인이면
[ASM에 issue를 엽니다](https://github.com/kwonzweig/agent-stack-manager/issues/new/choose). 거기서 고치면
모든 회사에 반영됩니다.

<a name="update-paper-kit"></a>

## Paper Kit update

사용자가 요청할 때만 합니다. 설치된 [skill](#skills)과 [preset revision](#plugin-tasks)의 변경 사항은 따로 반영됩니다.

1. "Paper Kit setup record" Task에서 기록된 commit을 읽습니다. Clone에서 `git switch main`을 실행한 뒤(사용자가
   고른 branch가 record에 있으면 그 branch) `git pull --ff-only`와 `npm ci --ignore-scripts`를 실행합니다.
   `git log --oneline <기록된 commit>..HEAD`가 변경 내용을 보여 줍니다.
   가져오지 못하면 `git remote get-url origin`이 `https://github.com/kwonzweig/paper-kit.git`을
   가리키는지 확인합니다. 이 repo는 로그인 없이 읽을 수 있습니다.
2. 같은 config로 `host-status`를 실행합니다. 문제를 알리면 그 config로 `host-prepare`를 실행합니다.
   [로컬 agent가 쓰는 명령](#host)도 확인합니다.
3. Routine을 최신으로 맞춥니다.
   - `node scripts/import.mjs routines --root <root> --company <company id>`가 새 routine을 추가합니다.
     `git diff --name-status <기록된 commit> HEAD -- company/tasks`는 바뀐 것(`M`)과 없어진 것(`D`)을 보여
     줍니다. 바뀐 것은 [Routine update](#routines)대로 하고, 없어진 것은 Paperclip에서 archive합니다.
   - 회사에 **Daily upkeep**이 없으면 [설정합니다](./routines/daily-upkeep.md#setup). 있으면 그 script는
     clone과 함께 이미 최신입니다.
   - **Disk cleanup**이 새로 추가됐으면 [설정하고](./routines/disk-cleanup.md#setup) 켭니다.
4. 회사의 [ASM checkout](#asm)을 확인하고, AR의 `adapterConfig.cwd`가 그 checkout인지 확인합니다. 아니면
   [설치 8단계](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#8-set-each-agents-adapter-and-model)처럼
   설정하고 다른 모든 field는 그대로 둡니다. 이미 실행된 Task는 이전 run이 쓴 execution
   workspace를 계속 쓰므로, 이 변경은 그 Task를 옮기지 않습니다(Paperclip 2026.1117.0에서 관찰).
   AR에게 줄 ASM 작업은 새 Task로 줍니다. 기존 AR 지침이 자기 타이머를 켜도록 돼 있다면 깨우기 전에
   Board로 [기존 직원의 preset을 갱신](https://github.com/kwonzweig/agent-stack-manager/blob/main/docs/paperclip.md#apply-a-preset-update)합니다.
   Setup record와 변경 이력에서 사용자가 끄거나 직접 1시간으로 설정했는지 확인합니다. 예전 1시간
   기본값일 때만 `node scripts/import.mjs preset ar --root <root> --company <company-id> --heartbeat 86400`을 실행합니다.
   `GET /api/companies/<company-id>/agents` 결과에서 `metadata.agentStackManagerPackageId`를 확인합니다.
   `asa`가 없으면 AR이 [ASA preset을 채용](https://github.com/kwonzweig/agent-stack-manager/blob/main/docs/paperclip.md#import-a-preset)하게 합니다.
   ASA는 CAO에게 보고하고 채용 권한을 주지 않습니다. 진행 중인 채용이 있으면 그 건을 이어갑니다.
   ASA가 한 명이고 지침과 skill이 맞는지 확인합니다. 새로 채용했다면 Board로
   `node scripts/import.mjs preset asa --root <root> --company <company-id> --heartbeat 86400`을
   실행합니다. 사용자가 주기를 지정했다면 `86400` 대신 그 값을 씁니다. Package ID로 기존 직원을
   찾아 타이머를 설정하고 저장된 주기와 채용 권한을 확인합니다. 사용자 설정과 기존 직원의 정지 상태를 유지합니다.
5. API가 돌려준 모든 직원의 `adapterConfig`를 채용하거나 import한 role까지 포함해
   [설치 8단계](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#8-set-each-agents-adapter-and-model)가
   그 adapter에 설정하는 내용과 비교해 빠진 것을 더합니다. Model과 다른 모든 field는 그대로 둡니다. 8단계처럼
   `adapterConfig` 전체를 담아 `PATCH /api/agents/<id>`를 보냅니다. 이 단계에서 값을 바로잡는 것은 세
   가지입니다. 권한 설정이 [권한 기본값](./agents-on-the-host.md#permissions)과 다르면 기본값으로
   설정하고, vendor 페이지가 넣지 말라고 한 것을 extra argument에서 뺍니다. 예전 8단계가 넣던
   `workspaceStrategy`의 `{"type": "project_primary"}`도 빼고 나머지를 `"replaceAdapterConfig": true`와
   함께 보냅니다. 이 값이 있으면 Task의 첫 run을 맡은 agent가 그 Task를 돌려받을 때 하던 대화를 잇지
   못하고 처음부터 시작합니다(Paperclip 2026.1117.0에서 시험). 그다음 회사가 쓰는 계정의 페이지가
   말하는 설정 가운데 instance home에 아직 없는 것을 씁니다([Codex subscription](./vendors/codex-subscription.md#sign-in),
   [Codex API](./vendors/codex-api.md#sign-in),
   [Claude Code subscription](./vendors/claude-code-subscription.md#sign-in),
   [Claude Code API](./vendors/claude-code-api.md#sign-in)). 더하거나 바꾼 것을 사용자에게 알립니다.
6. **Check now**는 AR을 깨우는 update Task를 열 수 있으므로, 이 단계는 모든 agent에게 설치 8단계가
   설정하는 것을 주는 5단계 뒤에 합니다. `git diff --quiet <기록된 commit> HEAD -- plugin`이 바뀐 것을
   찾지 못하면 plugin의 build와 upgrade를 건너뜁니다. 그래도
   `GET /api/plugins/<plugin id>/config?companyId=<company id>`로 회사의 config 행을 읽고 plugin
   페이지에서 **Check now**를 누릅니다(browser가 없으면
   [설치 9단계](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#9-check-and-hand-over)가
   알려 주는 호출을 보냅니다). 그렇지 않으면 [Plugin update](#update-the-plugin)대로 plugin을 update합니다.
   세 행을 모두 확인하고 update 후 실제 지침과 skill을 대조합니다.
7. 세 직원의 `runtimeConfig.heartbeat`를 다시 읽고
   [설치 5단계](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#5-bring-in-cao-ar-asa-and-the-routines)와
   사용자 예외 설정에 맞는지 대조합니다. 다음 타이머 실행 기록에서 AR과 ASA가 inbox가 비어 있어도
   점검했는지 확인합니다. 아직 관찰하지 못한 실행은 따로 기록합니다.
   같은 config로 `host-status`를 한 번 더 실행합니다. 문제가 없어야 합니다: `"state": "running"`이고
   server가 정상이며 알리는 문제가 없습니다.
8. "Paper Kit setup record" Task의 description에 새 commit과 plugin 버전을 적고, 4단계에서 ASM project와
   checkout을 만들었으면 그것도 적습니다. 그다음 이번 update가 무엇을 바꿨는지 적은 comment를 그 Task에
   남깁니다.

<a name="refresh-setup-form"></a>

### 설치 폼 다시 만들기

Update로 설치 페이지가 바뀌면 설치 서비스가 시작할 때 `Choose an unused HTML path` 오류를
낼 수 있습니다. 설치가 완료된 뒤 서비스를 중지하고, 기존 HTML의 이름을 바꿔 비공개 설치
폴더로 옮긴 다음, 업데이트한 checkout에서 서비스를 시작합니다. Config, runner, result 경로와
port 및 언어 옵션은 그대로 씁니다. 설치 서비스가 기존 연결 정보를 쓰고 설치가 시작된 적이
있음을 확인할 수 있도록 config 옆의 `.pair`와 `.launch` 파일을 보관합니다.

macOS에서 HTML이 바탕 화면, 문서, 다운로드 또는 iCloud Drive에 있었다면 LaunchAgent의
`--html` 경로를 비공개 설치 폴더 안으로 바꿉니다. LaunchAgent를 다시 로드한 뒤 새 HTML을 열어
기존 설치 결과가 표시되는지 확인합니다.

<a name="asm"></a>

## 회사의 ASM checkout

AR은 회사의 preset을 회사 전용
[Agent Stack Manager](https://github.com/kwonzweig/agent-stack-manager) checkout에서 만듭니다. 이 checkout은
**Agent Stack Manager** project의 primary workspace입니다. 회사 자체의 branch에 있고, 원본의 `main`에서 변경을
받아 오며, 원본에는 push할 수 없습니다.

| 확인 | 기대하는 값 |
| --- | --- |
| `git -C <checkout> branch --show-current` | `company`, 또는 `main`이 아닌 다른 branch |
| `git -C <checkout> remote get-url --push origin` | `no-push` |

그렇지 않으면 `git -C <checkout> switch -c company`와
`git -C <checkout> remote set-url --push origin no-push`를 실행합니다. 둘 다 commit하지 않은 변경까지 파일을
그대로 둡니다. 그 변경은 AR에게 commit하게 합니다. 회사에 checkout이나 그 project가 없으면
[설치 3단계](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#3-create-the-company)처럼 만듭니다.

원본의 새 내용을 받으려면 AR에게 작업을 commit하고 그곳에서 `git pull origin main`을 실행한 뒤, 바뀐 preset을
export하고 검토하게 합니다.

<a name="skills"></a>

## Skill

Skill은 [Source](https://docs.paperclip.ing/guides/org/skills/#sync-skills-from-a-github-repository)를
따릅니다. 각 Source는 Paperclip의
[**Automatic updates**](https://docs.paperclip.ing/guides/org/skills/#keep-sources-up-to-date)를 켠 채
branch를 추적하므로,
skill repository의 변경이 Paper Kit 없이, 누가 update를 시작하지 않아도 회사에 반영됩니다. Automatic
updates를 끄거나 skill을 고정하라고 제안하지 않습니다. Source는 회사의 GitHub 연결로 GitHub를 읽습니다.
연결이 없으면 sync는 이 컴퓨터와 같은 주소에서 나가는 모든 instance와 GitHub의 시간당 60회 한도를
나눠 쓰므로, 한 시간 이상 기다릴 수 있습니다.

Authorization이 더 이상 쓰이지 않는 연결도 목록에는 `active`로 나오며, 그때 Paperclip은 알리지 않고
GitHub를 익명으로 읽습니다. 이를 보려면 [설치 4단계](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#4-connect-github)의 3번 항목처럼 연결을 한 번
써 봅니다: authorization이 쓰이는 동안 `GET /api/companies/<company-id>/skill-sources/repositories`는
`"connectionCount"`가 1 이상이고 `"failedConnectionCount": 0`으로 답합니다. `"connectionCount"`가 0이면
회사에 쓸 수 있는 GitHub authorization이 없다는 뜻이며, 실패한 연결과 같고 고치는 방법도 같습니다. 고치려면 회사의 Connectors 페이지
`http://127.0.0.1:<port>/<issue prefix>/apps`에서 GitHub 연결의 **Reconnect**를 누르고 다시
확인합니다. 같은 계정으로 여러 회사를 연결했다면 다시 연결한 뒤 각 회사의 Source에서 repository를 읽을 수 있는지 확인합니다.

<a name="backup"></a>

## Backup과 restore

[Daily upkeep](./routines/daily-upkeep.md)이 매일 회사를 사용자의 Google Drive에 복사합니다.
[무엇을 복사하는지](./routines/daily-upkeep.md#rules),
[사본을 쓸 수 있는지 확인하는 방법](./routines/daily-upkeep.md#setup),
[회사를 되살리는 방법](./routines/daily-upkeep.md#restore)이 그 페이지에 있습니다.

<a name="routines"></a>

## Routine update

Paper Kit repository에서 routine의 `TASK.md`가 바뀌었다면 clone을 update하고 다음을 실행합니다.

```sh
node scripts/import.mjs routines --replace <slug> --root <root> --company <company id>
```

`TASK.md`에서 routine의 제목과 설명을 설정하고, assignee, status, trigger는 그대로 둡니다.
**Company-specific setup** 아래의 내용은 유지합니다. `--replace` 없이
`node scripts/import.mjs routines`를 실행하면 회사에 아직 없는 routine만 추가합니다.

<a name="sign-in"></a>

## 다시 로그인

계정이 로그아웃되어 agent의 실행이 실패하면, 그 계정 페이지의 로그인을 `HOME=<root>/home`으로
설치 7단계대로 시작합니다([Codex subscription](./vendors/codex-subscription.md#sign-in),
[Claude Code subscription](./vendors/claude-code-subscription.md#sign-in)).
로그인을 background에서 계속 실행하고, 사용자에게는 열 페이지만 주며 무엇에 로그인하는지 말합니다.
실행할 명령이나 terminal에 입력할 code는 주지 않습니다. 다른 home의 로그인을 복사하지 않습니다.

<a name="change-adapter"></a>

## Agent의 adapter 바꾸기

사용자가 요청할 때만 합니다. Agent의 role, 지침, skill, 권한은 그대로입니다.
[권한 기본값](./agents-on-the-host.md#permissions)은 어느 adapter에서나 같습니다.

1. Instance에 새 adapter 계정의 로그인이 아직 없으면 그 계정 페이지대로 로그인합니다. AI
   connection(Paperclip에 저장한 계정)으로 실행되는 agent라면 새 계정은 회사의 AI connection 가운데
   하나여야 합니다(`GET /api/companies/<company-id>/ai-connections`). 목록에 없으면 사용자에게
   Paperclip에서 그 계정을 연결해 달라고 하고, 목록에 나오면 계속합니다.
2. Agent를 읽습니다(`GET /api/agents/<id>`). 새 `adapterType`과 agent의 `adapterConfig` 전체를 담아
   `PATCH /api/agents/<id>`를 보내되, 두 가지를 바꿉니다. 이전 adapter의 설정(model, 권한 설정, extra
   argument, command, `env`에서 그 CLI만 읽는 변수, 그리고 그 vendor 페이지나 Paperclip의 adapter
   reference가 말하는 다른 option)을 빼고,
   [설치 8단계](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#8-set-each-agents-adapter-and-model)가
   새 adapter에 설정하는 것을 넣습니다. Adapter type이 바뀌면 Paperclip은 보낸 내용을 그대로 저장하고,
   빠진 것 가운데 지침 경로, prompt template, skill 배정, `env`, `cwd`, timeout만
   되살립니다(Paperclip 2026.1117.0에서 관찰). 그래서 이전 adapter의 설정을 함께 보내면 agent에 그대로
   남습니다. AI connection으로 실행되는 agent는 같은 요청에 `runtimeConfig` 전체를 함께 보내고, 그
   `aiConnection`이 새 계정을 가리키게 합니다. 새 adapter가 쓸 수 없는 계정 지정(`aiConnection`)이 남는
   adapter 변경은 Paperclip이 거부합니다(Paperclip 2026.1117.0에서 관찰).
3. Agent를 다시 읽습니다. `adapterConfig`에 새 adapter의 설정이 있고, 지침 경로와 `paperclipSkillSync`가
   전과 같으며, 이전 adapter의 설정은 `env`를 포함해 어디에도 없어야 합니다. 남은 것이 있으면
   `"replaceAdapterConfig": true`와 그것을 뺀 `adapterConfig` 전체를 담아 `PATCH /api/agents/<id>`를
   보냅니다. Adapter type이 그대로일 때 Paperclip은 그렇게 하지 않으면 보내지 않은 key를 모두 그대로
   둡니다(Paperclip 2026.1117.0에서 관찰).
4. Agent가 다시 실행되기 전에 설치 8단계처럼 새 adapter의 environment test를 실행합니다.

<a name="move"></a>

## 다른 host로 옮기기

회사는 Google Drive의 사본으로 통째로 옮깁니다. 기록, skill, Source, routine, plugin이 함께 갑니다.

1. 일하는 agent가 없을 때 Daily upkeep에서 **Run**을 누릅니다. 그 Task가 끝나면 바로
   [Service 시작, 중지, 재시작](#service)대로 이곳의 service를 멈추고 멈춘 상태를 유지합니다. 사용자가 지워도
   된다고 할 때까지 이전 instance는 그대로 둡니다.
2. 새 host에서 [회사를 되살립니다](./routines/daily-upkeep.md#restore). 회사의 secret을 유지하려면
   `<root>/data/instances/<id>/secrets/master.key`를 직접 옮깁니다. 이 파일은 Google Drive에 없습니다.
3. 이전 `<root>` 아래의 folder는 회사 안의 모든 곳에서 새 경로로 바뀝니다. 그 밖에 있는 것은 직접 고칩니다.
   절대 경로로 준 agent의 `cwd`나 command, 이전 host의 folder로만 된 project workspace입니다. 그 파일은
   [Workspace를 두는 곳](./agents-on-the-host.md#workspaces)대로 직접 옮깁니다.

<a name="files"></a>

## Instance의 파일 위치

| 경로 | 내용 |
| --- | --- |
| `<root>/paperclip` | 관리 명령. |
| `<root>/launch-paperclip` | Service가 시작하는 launcher. Instance home을 `HOME`으로 하는 깨끗한 환경을 server에 줍니다. |
| `<root>/tmp/` | Instance 자체의 temp directory. Service가 시작할 때마다 launcher가 비웁니다. |
| `<root>/paper-kit-host.json` | Paper Kit의 host 기록: host를 준비한 config와 Paper Kit이 쓴 service 파일. |
| `<root>/home/` | Agent의 home인 instance home. CLI 로그인, Google Drive 로그인, 회사 전용 ASM checkout이 여기 있습니다. |
| `<root>/data/cli/` | Paperclip이 직접 설치한 자기 CLI와 server. |
| `<root>/data/instances/<id>/` | Instance: `config.json`, `db/`의 database, `data/storage/`의 첨부파일, `data/run-logs/`의 run log, `data/backups/`의 [DB 백업](./routines/daily-upkeep.md#rules). |
| `~/.config/systemd/user/paperclipai-<id>.service` | Linux의 service unit. Paper Kit의 drop-in은 그 옆 `paperclipai-<id>.service.d/`에, enable link는 `default.target.wants/`에 있습니다. |
| `~/Library/LaunchAgents/ing.paperclip.paperclipai.<id>.plist` | macOS의 service. |

<a name="macos"></a>

## macOS

Host config에서 `runtimeDir`를 빼고 `<root>`는 사용자의 home 아래에 둡니다. Service는
사용자가 desktop에 로그인해 있는 동안에만 실행됩니다.

launchd에는 drop-in이 없어서, 다른 환경에서 입력한 `paperclipai service` 명령이 정의를 다시 쓰면
launcher를 지켜 줄 것이 없습니다. `host-status`가 이를 알리고 `host-prepare`가 복구하며, 이때 service가
재시작됩니다. Service 명령은 `<root>/paperclip`으로만 실행합니다.

macOS에서는 vendor의 CLI가 로그인을 `HOME` 밖에 둘 수 있어서 한 Mac의 두 회사가 이를 공유할 수
있습니다. 알려진 경우는 그 계정의 페이지에 있습니다
([Claude Code subscription](./vendors/claude-code-subscription.md#macos)).

<a name="do-not"></a>

## 하지 말 것

- Instance home, 그 `.config`, 그 안의 로그인을 다른 home으로 link하지 않습니다. Host 명령이 그런
  host를 거부합니다.
- 회사 agent, routine, schedule로 plugin을 update하지 않습니다.
- Source를 commit에 고정하거나 그 Automatic updates를 끄지 않습니다.
- 사용자가 요청하지 않는 한 회사의 ASM checkout에서 원본으로 push하거나 원본에 pull request를 열지 않습니다.
- Paperclip이 바뀌어야 성립하는 계획을 세우지 않습니다.
