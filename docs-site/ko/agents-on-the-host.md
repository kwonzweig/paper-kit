---
title: Agent가 host를 쓰는 방식
---
<a name="how-agents-use-the-host"></a>

# Agent가 host를 쓰는 방식

회사의 각 agent는 설치를 소유한 OS 사용자로 host에서 자기 vendor의 CLI를 실행합니다. Service는 agent에게
instance home을 `HOME`으로 줍니다. AI connection(Paperclip에 저장한 계정)으로 실행되는 run에서는
Paperclip이 그 `HOME`을 instance의 temp directory에 그 run용으로 만든 folder로 바꿉니다(Paperclip
2026.1117.0에서 관찰). 이 페이지는 agent가 host에서 무엇을 할 수 있는지 적었습니다. 어느 adapter든
같습니다.

<a name="permissions"></a>

## 권한 기본값은 하나

Agent의 CLI는 자체 sandbox와 승인 요청 없이 실행하고, extra argument에는 sandbox, 승인 방식, 추가
folder를 지정하는 것을 넣지 않습니다.
[INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#8-set-each-agents-adapter-and-model)의
설치 8단계가 모든 agent에 이렇게 설정합니다. Adapter별 설정 이름과, 그 설정과 함께 쓰지 않는 argument는
각 vendor 페이지에 있습니다([Codex](./vendors/codex.md#permissions),
[Claude Code](./vendors/claude-code.md#permissions)).

기본값을 이렇게 둔 이유입니다.

- CLI가 어떤 설정, skill, 로그인을 불러올지는 CLI의 sandbox가 정하지 않습니다. CLI의 `HOME`과 agent의
  작업 folder 위에 있는 folder들이 정합니다([Workspace를 두는 곳](#workspaces)). Sandbox는 명령이
  어디에 쓰고 무엇을 실행하는지를 제한합니다.
- Sandbox가 제한하는 것은 vendor마다 다릅니다. 그래서 sandbox를 켜면 같은 Task가 한 adapter에서는
  되고 다른 adapter에서는 실패할 수 있습니다.
- Run 중에는 승인 요청에 답할 사람이 없습니다.

<a name="reach"></a>

## Agent가 닿을 수 있는 곳

Agent는 설치를 소유한 OS 사용자가 읽고, 바꾸고, 실행할 수 있는 것을 똑같이 할 수 있습니다.

| Host | 그 범위 |
| --- | --- |
| Linux | 그 사용자의 파일과 프로그램. 설치를 사람이 쓰는 로그인으로 실행하면 그 사람의 home도 들어갑니다. 설치 전용으로 만든 OS 사용자는 파일 권한이 허용하는 것만 갖습니다. [Windows 단계](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#on-windows)가 WSL 안에 그런 사용자를 만듭니다. |
| Windows | WSL distribution 안에서는 Linux와 같고, 여기에 Windows가 더해집니다. `/mnt/<drive>` 아래에 mount된 Windows drive와, WSL이 Linux에서 실행해 주는 Windows 프로그램입니다. Agent가 어느 Linux 사용자로 실행되든, 둘 다 distribution을 실행한 Windows 사용자의 권한으로 동작합니다. 그래서 agent는 Windows에 설치된 프로그램으로 일할 수 있고, 그 Windows 사용자의 파일을 읽고 바꿀 수도 있습니다. Paper Kit은 둘 다 켜 둡니다. Distribution에서 끄려면 WSL의 [interop](https://learn.microsoft.com/windows/wsl/wsl-config#interop-settings) 설정과 [automount](https://learn.microsoft.com/windows/wsl/wsl-config#automount-settings) 설정을 씁니다. |
| macOS | 로그인해서 service를 실행하는 사용자의 파일과 프로그램. Instance directory는 그 사용자의 home 아래에 있습니다([macOS](./manage-existing-company.md#macos)). |

<a name="workspaces"></a>

## Workspace를 두는 곳

CLI는 `HOME`이 무엇이든 작업 folder 위에 있는 folder들에서 agent 파일을 불러올 수 있습니다
([Codex](./vendors/codex.md#instruction-files),
[Claude Code](./vendors/claude-code.md#instruction-files)). 그래서 workspace는 아래 세 곳 중 한 곳에
둡니다. 각 곳의 위에 무엇이 있는지는 목록 다음 문단에 적었습니다.

- Paperclip이 repository URL에서 clone하는 project workspace는 instance 안, `<root>/data` 아래에
  있습니다(Paperclip 2026.1117.0에서 관찰).
- Project에 workspace folder를 직접 줄 때는 instance home(`<root>/home`)의 `workspaces` folder 안에
  두고, 설치를 소유한 OS 사용자의 folder로 합니다. 회사의 ASM checkout도 거기 있습니다. 사람의 home이나
  profile 안의 다른 곳에 있는 folder는 project에 주지 않습니다.
- Windows에서 Windows 프로그램이 workspace의 파일을 열어야 한다면 workspace를 Windows drive에 둡니다.
  어느 사용자의 profile에도 속하지 않는 이 instance 전용 folder를 만듭니다. 예를 들면
  `<drive>:\PaperKit\<instance-id>\workspaces`입니다. Paperclip에는 그 folder가 distribution 안에서
  갖는 경로 `/mnt/<drive>/PaperKit/<instance-id>/workspaces`를 줍니다. Windows drive의 folder는
  [Windows 권한](https://learn.microsoft.com/windows/wsl/file-permissions)으로 제한되고, 새 folder는
  위 folder의 권한을 물려받습니다. System drive의 root에서는 그 PC에 로그인한 모든 사용자가 그 안의
  파일을 바꿀 수 있습니다(Windows 11에서 관찰). 그래서 drive의 root에 있는 folder(`<drive>:\PaperKit`)를,
  distribution을 실행하는 Windows 사용자의 profile folder처럼 그 사용자만 쓸 수 있게 제한합니다
  ([icacls](https://learn.microsoft.com/windows-server/administration/windows-commands/icacls)).
  그 아래 folder들은 이 권한을 물려받습니다. Microsoft는 파일을 그 파일을 다루는 도구와 같은 file system에 두라고
  [권장합니다](https://learn.microsoft.com/windows/wsl/filesystems#file-storage-and-performance-across-file-systems).
  Instance 자체는
  [Windows 단계](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#on-windows)가
  말하는 대로 Linux home에 둡니다.

앞의 두 곳은 instance 안에 있으므로, instance directory 위의 folder들은 이 두 곳의 위이기도 합니다.
Windows 단계가 만드는 것처럼 설치 전용으로 만든 OS 사용자라면 거기에 사람의 것이 없습니다. 설치를 사람이
쓰는 로그인으로 실행하고 instance directory가 그 사람의 home 아래에 있으면, 그 사람이 home에 둔 agent
파일이 회사의 agent에게 들어갈 수 있습니다. CLI가 이렇게 읽는 파일이 무엇인지는 각 vendor 페이지에
있습니다. 세 번째 곳의 위에는 그 workspace용으로 만든 folder들과 drive의 root가 있고, 위에서 정한 권한은
drive의 root에는 미치지 않습니다. 이 가운데 어느 곳에든 agent 파일을 두면 같은 방식으로 회사의
agent에게 들어갈 수 있습니다.
