---
title: Disk cleanup
---
<a name="disk-cleanup"></a>

# Disk cleanup

CAO가 일주일에 한 번, 회사의 작업이 Paperclip 자체 folder 밖에 남긴 것을 지웁니다. 닫힌 Task의 clone과 작업
folder, test stack의 container·volume·image, 임시 파일입니다. Paperclip folder 안은
[Daily upkeep](./daily-upkeep.md)이 맡습니다. 이
[routine](https://docs.paperclip.ing/guides/projects-workflow/routines/)은 Paper Kit repository의
`company/tasks/disk-cleanup/TASK.md`입니다.

CAO는 회사의 cleanup folder만 보고, 다음은 남깁니다.

- 실행 중인 process, service, container, project workspace가 쓰는 것
- Push하지 않은 작업이 있는 checkout
- 백업, database dump, service가 되돌아갈 수 있는 release
- 권한을 바꿔야만 지울 수 있는 것
- 이 회사의 닫힌 Task와 연결할 수 없는 것
- 이름으로 보아 secret이 든 파일이 있는 것. 그런 파일은 열지 않습니다.

Run마다 지운 것, Board가 정하도록 남긴 것, 전후의 남은 디스크 공간을 자기 Task에 적습니다.

<a name="setup"></a>

## 설정

설치할 때 일요일 10:00에 실행하도록 켭니다. Routine 설명 끝의 이 줄이 cleanup folder를 정합니다.

```text
Cleanup folders: <folder>, <folder>
```

설치는 회사의 agent가 작업하는 `<root>/home`을 적습니다. 이 회사만 작업하는 folder만 더합니다. 회사에 전용
OS 사용자가 있으면 그 사용자의 home을 적을 수 있습니다. macOS처럼 instance가 사람의 login으로 실행되면 그
사람의 home은 적지 않습니다.

`node scripts/import.mjs routines --replace disk-cleanup`은 이 줄을 유지합니다.
