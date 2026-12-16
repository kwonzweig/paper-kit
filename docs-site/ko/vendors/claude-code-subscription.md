---
title: Claude Code subscription
---
<a name="claude-code-subscription"></a>

# Claude Code subscription

Claude Code subscription을 쓰는 회사를 위한 페이지입니다. 설치 agent가 instance 안에서 로그인하는
방법과 이 계정에 필요한 설정을 적었습니다. CLI 설치, adapter, model은
[Claude Code](./claude-code.md) 페이지에 있습니다.

여기의 모든 명령은 설치를 소유한 OS 사용자로 실행합니다. `<root>`는 instance directory이고,
`<root>/home`은 service가 agent에게 `HOME`으로 주는 instance home입니다.

<a name="sign-in"></a>

## Instance home 안에서 로그인

Linux에서 Claude Code는 로그인을 `~/.claude`와 `~/.claude.json`에 둡니다. `HOME`이 instance home이면
두 파일을 해당 instance에서 관리합니다. 설치 시 사용자가 선택한 계정의 skill·plugin 동기화 설정을 유지합니다.

Agent는 아래처럼 로그인을 background에서 시작하고, 사용자에게 열 페이지를 주며, 지금 이 회사를
Claude Code에 로그인시킨다고 알립니다.

`claude auth login`은 페이지 두 개를 줍니다. `BROWSER`의 명령에 넘기는 페이지는 사용자가 **Authorize**를
누르면 이 컴퓨터의 `localhost`에서 기다리는 CLI로 돌아오고, 그 클릭으로 로그인이 끝납니다. CLI가 자기
출력에 찍는 페이지("If the browser didn't open, visit: ...")는 대신 CLI의 prompt에 붙여 넣을 code로
끝납니다. 사용자에게는 앞의 것을 줍니다.

Private folder를 하나 만들고, 받은 URL을 file에 쓰기만 하는 자체 browser script와 CLI의 prompt로 가는
pipe를 둡니다. Folder는 [INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md)
설치 1단계에서 만든 private 설치 directory 안에 만듭니다. 이 block은 folder를 출력합니다.

```sh
d=$(mktemp -d -p <private setup directory>)
mkfifo -m 600 "$d/input"
cat > "$d/browser" <<'EOF'
#!/bin/sh
printf '%s\n' "$1" > "$(dirname "$0")/url"
EOF
chmod 700 "$d/browser"
echo "$d"
```

아래 명령은 `$d`를 모르는 새 shell에서 실행될 수 있습니다. `<folder>`라고 된 곳에는 출력된 folder를
적습니다.

로그인을 agent의 turn이 끝난 뒤에도 계속 실행되게 시작합니다. `wsl -d <distribution> -u <user> -- ...`처럼
명령마다 따로 호출하는 경우에도 그래야 합니다. `&`나 `setsid`로 시작한 process는 그 호출과 함께
끝납니다. Linux에서는 `systemd-run --user`가 따로 설치할 것 없이, instance의 service가 이미 쓰는 사용자
자신의 service manager 아래에서 로그인을 시작합니다. Process와 그 출력을 유지하는 방법이면 무엇이든
됩니다.

```sh
systemd-run --user --collect sh -c 'exec env -u CLAUDE_CONFIG_DIR HOME=<root>/home \
  PATH=<directory of nodePath>:/usr/local/bin:/usr/bin:/bin BROWSER=<folder>/browser \
  claude auth login <><folder>/input ><folder>/output 2>&1'
```

Service manager는 agent의 `PATH`를 넘겨주지 않으므로, 명령이 service가 agent에게 주는 `PATH`를 직접
설정합니다.

사용자에게 `<folder>/url`의 URL을 줍니다. 같은 컴퓨터의 browser는 그 `localhost`에 닿고, WSL
distribution이면 Windows의 browser도 닿습니다. 사용자가 **Authorize**를 누르면 로그인이 끝나고
process가 종료됩니다.

사용자의 browser가 다른 컴퓨터에 있어 이 컴퓨터의 `localhost`에 닿지 못하면, 대신 `<folder>/output`의
URL을 줍니다. 그 페이지에 code가 나옵니다. 사용자가 code를 agent에게 읽어 주면, agent가
`printf '%s\n' '<code>' > <folder>/input`으로 CLI의 prompt에 입력합니다.

그다음 `env -u CLAUDE_CONFIG_DIR HOME=<root>/home claude auth status`로 로그인을 확인합니다. 로그인이
끝나면 `<folder>`를 지웁니다. 다른 home의 `~/.claude`를 복사하거나 link하지 않습니다. Host 명령은
link된 로그인을 거부하고, 복사하면 그 계정을 다른 home과 공유하게 됩니다.

사용자가 로그인을 그만두면 시작한 process를 멈춥니다. `systemd-run`으로 시작했다면 `Running as unit:`
뒤에 출력된 unit 이름으로 `systemctl --user stop <unit>`을 실행하고, `<folder>`를 지웁니다.

**WSL의 Linux에서 Windows의 browser로 검증한 것:** clean install에서 실제 CLI로 이 방법대로,
입력은 pipe에서 받고 출력은 file로 보내며 `systemd-run --user` 아래에서 로그인을 시작했고, 사용자가
**Authorize**를 누르자 로그인이 끝났습니다("Login successful.").
**아직 검증하지 않은 것:** `<folder>/input`으로 입력하는 code.

<a name="macos"></a>

## macOS

Claude Code는 로그인을 `HOME` 밖인 사용자의 Keychain에 둡니다. 그러면 한 Mac의 두 회사가
Claude Code 로그인 하나를 공유할 수 있습니다. 이 내용은 Mac에서 검증하지 않았습니다.
