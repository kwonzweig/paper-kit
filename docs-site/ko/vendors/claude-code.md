---
title: Claude Code
---
<a name="claude-code"></a>

# Claude Code

Claude Code 계정을 쓰는 회사를 위한 페이지입니다. 설치 agent가 Claude Code CLI를 설치하고 adapter,
model, 권한 설정을 정하는 방법을 적었습니다. 이것은 모든 Claude Code 계정이 함께 씁니다. 한 계정에만 필요한 것은
그 계정의 페이지에 있습니다. Adapter 자체는 Paperclip의
[Claude Code adapter](https://docs.paperclip.ing/reference/adapters/claude-code/) 페이지가 기준입니다.

여기의 모든 명령은 설치를 소유한 OS 사용자로 실행합니다. `<root>`는 instance directory이고,
`<root>/home`은 service가 agent에게 `HOME`으로 주는 instance home입니다.

<a name="install"></a>

## CLI 설치

Service는 host config의 `nodePath`가 있는 directory, 그다음 `/usr/local/bin`, `/usr/bin`, `/bin`
(macOS에서는 `/opt/homebrew/bin`도) 순서의 `PATH`로 agent를 실행합니다. 그 `PATH`가 찾는 곳에 CLI를
설치합니다. 같은 Node를 `PATH` 맨 앞에 두고 설치합니다.

```sh
PATH="<directory of nodePath>:$PATH" npm install -g @anthropic-ai/claude-code
<directory of nodePath>/claude --version
```

npm은 자기를 실행한 `node`의 prefix에 설치하므로, `PATH`에서 앞에 있는 다른 Node가 있으면 설치가 그
Node의 prefix로 갑니다. `nodePath`의 `node`는 설치를 소유한 OS 사용자의 것이어야 합니다
([INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md#1-open-the-local-setup-form)
1단계). 다른 사용자가 소유한 Node의 prefix에는 npm이 설치하지 못합니다.

<a name="sign-in"></a>

## 로그인

- **Claude Code subscription**: instance home 안에서 로그인하는 방법은 [그 페이지](./claude-code-subscription.md)에 있습니다.
- **Claude Code API**: key를 설정하는 방법은 [그 페이지](./claude-code-api.md)에 있습니다.

<a name="models"></a>

## Adapter와 model

각 agent의 adapter type은 `claude_local`이고, model은 `adapterConfig.model`에 두며 그 옆에
`"engine": "cli"`를 두어 agent가 위에서 설치한 `claude`를 실행하게 합니다.
[INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md)의 설치 8단계대로
agent를 먼저 읽고, 그 단계가 더하는 workspace strategy와 함께 둘 다 그 `adapterConfig`에 합칩니다.
구독 로그인과 API key 모두 이 adapter에서 사용할 수 있습니다. [Paperclip Runner](https://docs.paperclip.ing/reference/adapters/paperclip-runner/)는 별도 adapter인 `paperclip_runner`로 선택합니다.
Model id는
`GET /api/companies/<company-id>/adapters/claude_local/models`에서 가져옵니다. 목록에 무엇이 더 있든
CAO에는 가장 새로운 `claude-fable-*` id를, 나머지 모든 role에는 가장 새로운 `claude-opus-*` id를
씁니다.

| Role | Model |
| --- | --- |
| CAO | 가장 새로운 Fable model |
| 나머지 모든 role | 가장 새로운 Opus model |

Agent를 설정한 뒤 Paperclip의 environment test(agent의 Harness / Runtime page의 **Run test**, 또는
`{"agentId": "<id>", "adapterConfig": <그 agent의 adapterConfig>}`로
`POST /api/companies/<company-id>/adapters/claude_local/test-environment`)를 실행합니다.
`"status": "pass"`와 `claude_hello_probe_passed` check가 나오면 통과입니다. `"status": "warn"`에
`claude_hello_probe_auth_required`가 있으면 instance home에 로그인이 없다는 뜻이고, 실패한 test입니다.
이 check의 hint는 `claude login`을 실행하라고 하지만, 대신
[Claude Code subscription](./claude-code-subscription.md#sign-in)에 적힌 대로 `HOME=<root>/home`과
`claude auth login`으로 로그인합니다.

<a name="permissions"></a>

## 권한

같은 `adapterConfig`에 `"dangerouslySkipPermissions": true`를 합칩니다. 그러면 Paperclip이 `claude`를
`--dangerously-skip-permissions`로 시작합니다. 모든 agent가 갖는
[권한 기본값](../agents-on-the-host.md#permissions)입니다. Paperclip 2026.1117.0은 이 key가 없으면
`true`로 봅니다. 그래도 값을 적어 둡니다. 설정이 agent에 보이고, 그 기본값이 바뀌어도 영향을 받지
않습니다. `--permission-mode` 같은 권한 argument와 `--add-dir`는 `extraArgs`에 넣지 않습니다.

<a name="instruction-files"></a>

## 작업 folder 위의 지침 파일

Claude Code는 작업 folder와 그 위의 모든 folder에서 `CLAUDE.md`와 `CLAUDE.local.md`를 불러옵니다
([How CLAUDE.md files load](https://code.claude.com/docs/en/memory#how-claude-md-files-load)). 그
folder들에서 `.claude/CLAUDE.md`와 `.claude/rules/`도 불러오고, 작업 folder가 Git repository 안이 아닐
때는 `.claude/skills`, `.claude/commands`, `.claude/agents`도 불러옵니다(Claude Code 2.1.332에서 관찰).
`HOME`을 바꿔도 달라지지 않습니다.

Agent가 AI connection(agent의 `runtimeConfig`가 가리키는, Paperclip에 저장한 계정)으로 실행되면
Paperclip은 CLI를 `--setting-sources user`로 시작합니다. 그때는 위 파일을 하나도 불러오지 않고,
workspace 자신의 파일도 불러오지 않습니다(Paperclip 2026.1117.0과 Claude Code 2.1.332에서 관찰).

그래서 workspace와 instance directory를 어디에 두는지는
[Workspace를 두는 곳](../agents-on-the-host.md#workspaces)에 있습니다.
