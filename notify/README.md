# 작업 서버 새 판 알림

<!-- 원본: 사내 PC 도구 알림 폴더 (공개본에 맞게 다시 씀) -->

작업 서버에 스토리보드나 디자인 새 판이 올라오거나, 다른 사람이 검수 건을 새로 남기면 윈도 알림을 띄우는 작은 스크립트입니다.
사내 PC 에서 10분마다 돌려 쓰던 것을, 서버 접속 부분을 빼고 변경 목록 JSON 을 설정으로 받게 바꿨습니다.

외부 패키지는 쓰지 않습니다.

## 알리는 것

- 스토리보드 새 판: `boards` 의 `storyboards/<id>` 항목 `at` 이 바뀌었거나 새로 생김
- 디자인 새 판: `boards` 의 `designs/<id>` 항목 `at` 이 바뀌었거나 새로 생김
- 검수 새 건: `events` 가운데 지난번보다 `id` 가 크고, `kind` 가 `create` 나 `link` 이며, 내 계정이 남긴 것이 아닌 건

처음 한 번은 지금 상태만 저장하고 알리지 않습니다.
바뀐 것이 없으면 기록만 남기고 끝납니다.

## 켜는 법

```
set NOTIFY_SOURCE=notify/sample-source.json
node notify/watch.mjs --dry
```

| 설정 | 뜻 | 기본값 |
|---|---|---|
| `NOTIFY_SOURCE` 또는 `--source=` | 변경 목록을 받을 곳 | 없음, 꼭 정해야 함 |
| `NOTIFY_ME` | 알리지 않을 내 계정. 검수 기록의 `by_id` 와 비교 | 없음 |
| `NOTIFY_TITLE` | 알림 제목 | 작업 서버에 새로 올라옴 |
| `NOTIFY_STATE` | 지난번 상태 파일 | `notify/state.json` |
| `NOTIFY_LOG` | 기록 파일 | `notify/log.txt` |
| `--dry` | 윈도 알림을 띄우지 않고 알릴 줄만 출력. 상태는 저장함 | 꺼짐 |

`NOTIFY_SOURCE` 는 세 가지 꼴을 받습니다.

| 꼴 | 읽는 법 |
|---|---|
| 파일 경로 | 파일을 그대로 읽음 |
| `http://` 또는 `https://` 주소 | 주소 끝에 `?since=<지난번 마지막 id>` 를 붙여 GET |
| `cmd:<명령>` | 명령을 돌려 표준 출력을 읽음. 환경 변수 `SINCE` 로 지난번 마지막 id 를 줌 |

원본이 `since` 로 걸러 주지 않아도 스크립트가 지난번 마지막 id 보다 큰 건만 다시 고릅니다.

## 변경 목록 JSON

```json
{
  "boards": {
    "storyboards/DEMO-KO-001": { "at": "2026-12-01T09:00:00.000Z", "by": "기획 담당", "name": "스토리보드 1차" },
    "designs/DEMO-KO-001": { "at": "2026-12-02T02:00:00.000Z", "by": "디자인 담당", "name": "디자인 1차" }
  },
  "events": [
    { "id": 11, "kind": "create", "at": "2026-12-02T03:00:00.000Z", "by_id": "reviewer-a", "by_name": "검수자 A", "content_id": "DEMO-KO-001", "page_no": 2 }
  ],
  "maxId": 11
}
```

`notify/sample-source.json` 이 이 꼴의 예시입니다.
`notify/source-example.cjs` 는 서버 쪽에서 이 JSON 을 만드는 예시입니다. 폴더의 `index.json` 과 SQLite 검수 기록을 읽어 표준 출력으로 냅니다. 테이블 이름은 실제 스키마에 맞게 바꿔 씁니다.

## 윈도에서 10분마다 돌리기

1. `setx NOTIFY_SOURCE <파일 경로나 주소>` 로 사용자 환경 변수를 정합니다. 필요하면 `NOTIFY_ME` 도 정합니다.
2. 작업 스케줄러에 새 작업을 만들고, 동작을 `wscript.exe "<저장소>\notify\run.vbs"`, 트리거를 10분마다 반복으로 둡니다.

`run.vbs` 는 창을 띄우지 않고 `watch.mjs` 를 돌립니다. 알림은 PowerShell 로 윈도 토스트 알림을 띄웁니다.

## 시험해 보기

```
set NOTIFY_SOURCE=notify/sample-source.json
set NOTIFY_STATE=%TEMP%\notify-state.json
set NOTIFY_LOG=%TEMP%\notify-log.txt
set NOTIFY_ME=me
node notify/watch.mjs --dry
node notify/watch.mjs --dry
```

첫 번째는 「처음」, 두 번째는 「바뀐 것 없음」이 나옵니다. 예시 파일을 복사해 `at` 을 바꾸거나 `events` 에 `id` 가 더 큰 건을 넣고 다시 돌리면 「알림:」 줄이 나옵니다.
