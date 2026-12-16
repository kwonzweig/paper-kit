---
title: Codex subscription
---
<a name="codex-subscription"></a>

# Codex subscription

Codex subscription을 쓰는 회사를 위한 페이지입니다. 설치 agent가 instance 안에서 로그인하는 방법을
적었습니다. CLI 설치, adapter, model은 [Codex](./codex.md) 페이지에 있습니다.

여기의 모든 명령은 설치를 소유한 OS 사용자로 실행합니다. `<root>`는 instance directory이고,
`<root>/home`은 service가 agent에게 `HOME`으로 주는 instance home입니다.

<a name="sign-in"></a>

## Instance home 안에서 로그인

Codex는 로그인을 `CODEX_HOME`에 두며 기본값은 `~/.codex`입니다. `HOME`이 instance home이면
`<root>/home/.codex`, 즉 instance 안입니다. 이 설정에서 Paperclip의 Codex adapter는 해당 로그인을 사용해 직원별 Codex home을 준비합니다.

Agent는 [INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md) 설치 7단계대로
`env -u CODEX_HOME HOME=<root>/home codex login`을 시작하고, 사용자에게 열 로그인 페이지만 주며, 지금 이
회사를 Codex에 로그인시킨다고 알립니다.

`env -u CODEX_HOME HOME=<root>/home codex login status`로 로그인을 확인합니다. 다른 home의 `~/.codex`를
복사하거나 link하지 않습니다. Host 명령은 link된 로그인 directory를 거부하고, 복사하면 그 계정을 다른
home과 공유하게 됩니다.
