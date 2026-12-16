---
title: Codex
---
<a name="codex"></a>

# Codex

Codex 계정을 쓰는 회사를 위한 페이지입니다. 설치 agent가 Codex CLI를 설치하고 adapter, model, 권한 설정을
정하는 방법을 적었습니다. 이것은 모든 Codex 계정이 함께 씁니다. 한 계정에만 필요한 것은 그 계정의
페이지에 있습니다. Adapter 자체는 Paperclip의
[Codex adapter](https://docs.paperclip.ing/reference/adapters/codex/) 페이지가 기준입니다.

여기의 모든 명령은 설치를 소유한 OS 사용자로 실행합니다. `<root>`는 instance directory이고,
`<root>/home`은 service가 agent에게 `HOME`으로 주는 instance home입니다.

<a name="install"></a>

## CLI 설치

Service는 host config의 `nodePath`가 있는 directory, 그다음 `/usr/local/bin`, `/usr/bin`, `/bin`
(macOS에서는 `/opt/homebrew/bin`도) 순서의 `PATH`로 agent를 실행합니다. 그 `PATH`가 찾는 곳에 CLI를
설치합니다. 같은 Node를 `PATH` 맨 앞에 두고 설치합니다.

```sh
PATH="<directory of nodePath>:$PATH" npm install -g @openai/codex
<directory of nodePath>/codex --version
```

npm은 자기를 실행한 `node`의 prefix에 설치하므로, `PATH`에서 앞에 있는 다른 Node가 있으면 설치가 그
Node의 prefix로 갑니다. `nodePath`의 `node`는 설치를 소유한 OS 사용자의 것이어야 합니다
([INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#1-open-the-local-setup-form)
1단계). 다른 사용자가 소유한 Node의 prefix에는 npm이 설치하지 못합니다.

Paperclip은 agent를 test할 때 CLI 버전이 선택한 model을 쓸 만큼 새로운지 확인합니다.

<a name="sign-in"></a>

## 로그인

- **Codex subscription**: instance home 안에서 로그인하는 방법은 [그 페이지](./codex-subscription.md)에 있습니다.
- **Codex API**: key를 설정하는 방법은 [그 페이지](./codex-api.md)에 있습니다.

<a name="models"></a>

## Adapter와 model

각 agent의 adapter type은 `codex_local`이고, model은 `adapterConfig.model`에 두며 그 옆에
`"engine": "cli"`를 두어 agent가 위에서 설치한 `codex`를 실행하게 합니다.
[INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md)의 설치 8단계대로
agent를 먼저 읽고, 그 단계가 더하는 workspace strategy와 함께 둘 다 그 `adapterConfig`에 합칩니다.
구독 로그인과 API key 모두 이 adapter에서 사용할 수 있습니다. [Paperclip Runner](https://docs.paperclip.ing/reference/adapters/paperclip-runner/)는 별도 adapter인 `paperclip_runner`로 선택합니다.
Model id는
`GET /api/companies/<company-id>/adapters/codex_local/models`에서 가져옵니다. 목록에 무엇이 더 있든
CAO에는 가장 새로운 `*-astra` id를, 나머지 모든 role에는 가장 새로운 `*-sol` id를 씁니다.

| Role | Model |
| --- | --- |
| CAO | 가장 새로운 Astra model |
| 나머지 모든 role | 가장 새로운 Sol model |

Fast mode는 끕니다. Plan의 사용량을 빨리 소진합니다. Agent를 설정한 뒤 Paperclip의 environment
test(agent의 Harness / Runtime page의 **Run test**)를 실행합니다.

Codex는 시작한 뒤 계정 plugin을 불러올 수 있으므로, Codex agent가 쓸 수 있는 skill이 Paperclip이
assign한 것만은 아닙니다.

<a name="permissions"></a>

## 권한

같은 `adapterConfig`에 `"dangerouslyBypassApprovalsAndSandbox": true`를 합칩니다. 그러면 Paperclip이
`codex`를 `--dangerously-bypass-approvals-and-sandbox`로 시작합니다. 모든 agent가 갖는
[권한 기본값](../agents-on-the-host.md#permissions)입니다. Paperclip 2026.1117.0은 이 key가 없으면
`true`로 봅니다. 그래도 값을 적어 둡니다. 설정이 agent에 보이고, 그 기본값이 바뀌어도 영향을 받지
않습니다.

`false`이면 Paperclip이 CLI를 `workspace-write` sandbox 안에서 실행합니다. 그러면 명령이 run의 folder
밖에 쓸 수 없고, WSL에서는 Windows 프로그램을 시작하지 못합니다(Codex CLI 0.172.0에서 관찰). 승인이
필요한 tool 호출은 거부됩니다. Run 중에는 답할 사람이 없기 때문입니다
([openai/codex#24135](https://github.com/openai/codex/issues/24135)). 이 설정에서는 Paperclip
Connectors 호출이 거부됩니다(Paperclip 2026.1117.0에서 관찰).

`extraArgs`에는 `--sandbox`(`-s`), `--approve-for-me`, `--add-dir`, 그리고 `sandbox_mode`나
`approval_policy`를 바꾸는 `-c`를 넣지 않습니다. Codex CLI 0.172.0은 `--approve-for-me`가 bypass와 함께 오면 시작하지
않습니다. Paperclip이 import한 agent에 붙이는 `--skip-git-repo-check`는 그대로 두어도 됩니다. Bypass만으로
CLI가 Git repository가 아닌 folder에서 실행됩니다(Codex CLI 0.172.0에서 관찰).

<a name="instruction-files"></a>

## 작업 folder 위의 지침 파일

작업 folder가 Git repository 안이면 Codex는 그 repository의 `AGENTS.md`를 불러오고, repository 위의
folder에서는 아무것도 불러오지 않습니다. Git repository 밖이면 작업 folder와 그 위의 folder들에서
`AGENTS.md`나 `AGENTS.override.md`, 그리고 `.agents/skills`를 불러옵니다(Codex CLI 0.172.0에서 관찰).
`HOME`을 바꿔도 달라지지 않습니다.

그래서 workspace와 instance directory를 어디에 두는지는
[Workspace를 두는 곳](../agents-on-the-host.md#workspaces)에 있습니다.

<a name="run-homes"></a>

## Run마다 생기는 home

AI connection을 쓰는 agent의 경우 Paperclip은 Codex run마다
`<root>/data/instances/<id>/companies/<company-id>/codex-home/skill-runtimes/<agent-id>/` 아래에,
connector skill이 있는 agent는 `codex-home/connector-runtimes/<agent-id>/` 아래에 `CODEX_HOME`을
새로 만듭니다. Folder 이름이 `<root>/tmp` 아래 run의 임시 로그인 folder에서 나오므로 다음 run은 이
folder를 다시 쓰지 않고, Paperclip은 하나도 지우지 않습니다
([paperclipai/paperclip#19723](https://github.com/paperclipai/paperclip/issues/19723), Paperclip
2026.1214.0에서도 열려 있음). 각각 run의 session과 Codex plugin cache를 담고 있어 약 50 MB이고,
그 임시 folder의 로그인 파일을 가리키는 `auth.json` link가 있습니다. Paperclip은 run이 끝나면 그
임시 folder를 지웁니다. Instance home에 로그인한 subscription이나 API key를 쓰는 agent는 run들이
다시 쓰는 home 하나를 둡니다. [Daily upkeep](../routines/daily-upkeep.md)은 `auth.json`
link가 없어진 파일을 가리키고 하루 동안 바뀐 것이 없는 home을 지웁니다.
