---
title: Codex API
---
<a name="codex-api"></a>

# Codex API

Codex API key를 쓰는 회사를 위한 페이지입니다. 설치 agent가 key를 설정하는 방법을 적었습니다. CLI 설치,
adapter, model은 [Codex](./codex.md) 페이지에 있습니다.

<a name="sign-in"></a>

## Key 설정

사용자가 API key를 회사의 Paperclip secret으로 넣고, agent가 각 Codex agent의 환경에 `OPENAI_API_KEY`로
설정합니다. Paperclip이 이를 자기가 관리하는 그 agent의 home에 씁니다.
