---
title: Daily upkeep
---
<a name="daily-upkeep"></a>

# Daily upkeep

매일 script가 회사의 끝난 run이 이 컴퓨터에 남긴 것을 지우고, 회사를 내 Google Drive에 복사합니다. AI를
쓰지 않습니다. Paperclip이 **Upkeep** 직원과 **Daily upkeep**
[routine](https://docs.paperclip.ing/guides/projects-workflow/routines/)으로 실행하고, run마다 자기
Task에 결과를 적습니다.

문제가 생기면 그 Task가 나에게 오고 무엇이 문제인지 적혀 있습니다. 나머지 일은 그대로 끝내며, 다음 run이
성공하면 그 Task를 닫습니다.

<a name="rules"></a>

## 지우는 것, 복사하는 것, 남기는 것

| 대상 | 규칙 |
| --- | --- |
| Agent의 CLI가 run 하나를 위해 만든 folder([Codex](../vendors/codex.md#run-homes)) | Run이 끝나고 하루 뒤에 지웁니다. |
| Run의 log | 30일이 지나면 지웁니다. Task와 comment는 남습니다. |
| npm이 내려받은 파일 | 30일이 지나면 지웁니다. 필요하면 npm이 다시 받습니다. |
| Database | 매일 백업합니다. Google Drive에 복사하면 이 디스크에는 최신 database 백업 하나를 남깁니다. 복사에 실패하면 이 디스크에서 마지막으로 database 백업에 성공한 날을 포함해 7일간 하루에 하나씩 보관합니다. |
| Google Drive의 일일 백업 | Database, agent의 지침, skill, 회사의 ASM checkout과 그 기록을 담습니다. 백업이 완성된 최신 날짜를 포함해 7일치를 남깁니다. 같은 날 routine을 다시 실행하면 그날 처음 완성된 사본을 유지합니다. |
| 첨부파일 | Task에서 열 수 있도록 회사의 첨부파일을 이 디스크에 둡니다. 당일 백업을 완성하기 전에 Google Drive로 복사하며, Drive에만 있는 파일도 보관합니다. |
| 남은 공간 | 이 디스크나 Windows의 C: drive가 20 GB보다, Google Drive가 2 GB보다 적게 남으면 Task가 나에게 옵니다. |

복사하지 않는 것: agent의 로그인, 회사의 [secret](https://docs.paperclip.ing/reference/api/secrets/)을 여는
key, project folder. Code는 자기 Git repository에 둡니다.

<a name="drive"></a>

## 사본의 위치

로그인한 Google Drive의 `Paperclip/<company name>/`에 있습니다.

| Folder | 내용 |
| --- | --- |
| `2026-12-16/` | 그날의 `database.sql.gz`와 `files.tar.gz`. |
| `attachments/` | 모든 첨부파일. `<company id>/issues/<Task id>/`에 있습니다. |

회사의 instance는 자기가 만든 파일만 볼 수 있고, Drive의 다른 파일은 보지 못합니다.

이 디스크에 첨부파일이 없으면 Google Drive에서 해당 Task의 folder를 확인합니다. 아래 명령으로 파일을
이 디스크에 다시 복사할 수 있습니다.

```sh
rclone --config "<root>/home/.config/rclone/rclone.conf" copy \
  "drive:Paperclip/<company name>/attachments/<company id>/issues/<Task id>" \
  "<root>/data/instances/<id>/data/storage/<company id>/issues/<Task id>"
```

<a name="psql"></a>

## PostgreSQL client 설치

백업을 확인하거나 복구할 때 `psql`로 database 사본을 읽습니다. macOS에서는 `brew install libpq`로
[Homebrew의 libpq](https://formulae.brew.sh/formula/libpq)를 설치합니다. Debian이나 Ubuntu에서는 WSL도
같은 방법으로 `postgresql-client`를 설치합니다. Paper Kit은 `PATH`와 Homebrew의 기본 libpq 경로에서
`psql`을 찾습니다. 다른 위치에 설치했다면 `scripts/restore.mjs`를 실행할 때 `PAPERCLIP_PSQL_PATH`에
`psql`의 절대 경로를 지정합니다.

<a name="setup"></a>

## 설정

새 회사는 설치가 모두 해 줍니다. Daily upkeep이 없는 회사라면 Paper Kit checkout에서 다음을 실행합니다.
Paperclip이 그 checkout에서 script를 실행하므로 checkout은 그 자리에 계속 둡니다.

1. [rclone](https://rclone.org/install/)을 공식 사이트에서 설치합니다. Linux 배포판의 package는 몇 년 전
   것일 수 있습니다. 회사는 `/usr/local/bin`, `/usr/bin`, Paperclip을 실행하는 `node`의 folder, macOS의
   `/opt/homebrew/bin`에서 rclone을 찾습니다.
2. Google은 사람마다 자기 client를 쓰게 합니다. 사용자가 사본을 둘 Google 계정으로
   [Personal mode](https://console.cloud.google.com/auth/overview/personal)를 열고 **Desktop app**을 골라
   계속한 뒤 JSON 파일을 내려받습니다. Google의 심사는 없고, 그 계정만 이 client를 쓸 수 있습니다.
   Browser는 파일을 사용자의 다운로드 folder에 저장합니다. Mac에서는 `~/Downloads`이고, browser가
   Windows에서 실행되는 WSL에서는 `/mnt/c` 아래의 `Users/<Windows user>/Downloads`입니다.
3. 회사를 로그인시킵니다. 명령이 링크를 보여 주고, 사용자가 열어서 접근을 허용할 때까지 기다립니다.

   ```sh
   node scripts/drive.mjs sign-in --root <root> --client <JSON file>
   ```

   WSL처럼 rclone이 browser를 직접 열 수 없는 컴퓨터에서는
   `ERROR : Failed to open browser automatically (exec: "xdg-open": executable file not found in $PATH)`도
   출력되지만 로그인은 계속 기다립니다. 그 출력에 있는 `http://127.0.0.1:53682/auth?...` 링크를 사용자의
   browser에서 엽니다.

   같은 사용자의 다른 회사도 같은 파일을 쓸 수 있고, 로그인은 회사마다 따로 합니다. 이 회사의 로그인이
   끝나면 직접 만든 파일 사본만 지우고, 내려받은 파일은 모든 회사가 로그인한 뒤에 지워도 된다고 사용자에게
   한 줄로 알립니다.
4. Upkeep을 설치합니다. 명령이 한 번 실행하고 결과를 기다립니다. 첨부파일이 많은 회사는 몇 시간이 걸릴 수
   있습니다. 멈춘(paused) 회사에서는 Paperclip이 아무것도 실행하지 않으므로 명령이 upkeep을 직접 하고,
   routine은 회사가 다시 active가 되면 시작합니다.

   ```sh
   node scripts/daily-upkeep.mjs install --root <root> --company <company id> \
     --drive "drive:Paperclip/<company name>" --asm <ASM checkout>
   ```

   그다음부터 매일 09:00에 실행합니다. `--time 22:30`으로 다른 시각을 정합니다. 설정을 바꿀 때는 명령을 다시
   실행합니다.
5. [PostgreSQL client](#psql)로 사본을 확인합니다. 임시 database에 복구해 내용을 센 뒤 그 database를
   지웁니다.

   ```sh
   node scripts/restore.mjs check --root <root> --drive "drive:Paperclip/<company name>"
   ```

비밀번호를 바꾼 경우처럼 Google이 로그인을 끝냈다면 Task가 알려 줍니다. `--client` 없이 3번을 다시
실행합니다.

<a name="restore"></a>

## 회사 되살리기

백업을 복구하기 전에 [PostgreSQL client](#psql)를 설치합니다.

1. [INSTALL.md](https://github.com/kwonzweig/paper-kit/blob/main/INSTALL.md)의 1, 2단계를 하고
   회사를 만들기 전에 멈춥니다.
2. 위처럼 Google Drive에 로그인합니다. 같은 Google project의 client여야 합니다. 다른 project의 client는
   사본을 보지 못합니다.
3. 회사의 secret을 여는 key를 보관해 두었다면 `<root>/data/instances/<id>/secrets/master.key`에 놓고
   service를 재시작합니다. Key가 없어도 회사는 돌아오지만 secret은 다시 입력해야 합니다.
4. 복구합니다. `--day 2026-12-16`은 최신 대신 그날의 사본을 씁니다.

   ```sh
   node scripts/restore.mjs restore --root <root> --drive "drive:Paperclip/<company name>"
   ```

5. 회사는 agent, Task, 기록, skill, routine과 함께 paused 상태로 돌아옵니다. WSL에서는 Board 로그인도
   database와 함께 돌아옵니다. 원래 회사의 로그인을 쓰고, 로그인이 없던 회사라면
   [WSL 안의 Board 로그인](../manage-existing-company.md#wsl-sign-in)의 `/board-claim/` 링크를 씁니다. Agent 계정에 로그인하고
   GitHub를 다시 연결한 뒤, 위의 `install` 명령을 실행하고 회사를 active로 바꿉니다.
