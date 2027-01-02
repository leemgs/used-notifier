# used-notifier docs

> GitHub Pages로 게시되는 **중고 알리미** 웹앱 폴더입니다. 페이지 6개가 공용 JS 모듈로 감시 목록(`config/watches.json`)과 알림 이슈를 읽고 쓰며, 5분 트리거 설정 안내서 1편이 함께 있습니다.

## 한눈에 보기

| 항목 | 값 | 근거 |
|---|---|---|
| HTML 페이지 | 6개 — 대시보드 · 매물 알림 · 감시 목록 관리 · 간편 등록 · 도움말 · 빠른 채팅 | `docs/*.html` |
| JS 모듈 | 11개 | `docs/assets/*.js` |
| 안내 문서 | 1편 — [cron-job-5min-guide.md](cron-job-5min-guide.md) | `docs/*.md` |
| 설정 데이터 | 1개 — `config/access.json` (접속 코드의 SHA-256 해시만 저장, 평문 없음) | `assets/site.js` 주석 |
| 읽는 데이터 | `config/watches.json`(raw), GitHub Issues API | `assets/gh-data.js` |
| 쓰는 데이터 | `config/watches.json` (GitHub Contents API로 커밋) | `assets/admin.js` |
| 갱신 워크플로 | `daangn-alert.yml` — `schedule */30 * * * *` + `workflow_dispatch` | `.github/workflows/daangn-alert.yml` |
| 사이트 라벨 | 3개 — `당근마켓-알림` · `중고나라-알림` · `번개장터-알림` | `assets/gh-data.js` |

## 구조 지도

```mermaid
flowchart LR
    subgraph PAGES["📄 페이지"]
        IDX["index.html 대시보드"]
        ISS["issues.html 매물 알림"]
        ADM["admin.html 감시 목록 관리"]
        ADD["add.html 간편 등록"]
        HELP["help.html 도움말"]
        CHAT["chat.html 빠른 채팅"]
    end
    subgraph JS["🧩 assets/*.js"]
        COMMON["theme.js · site.js · nav.js (공용)"]
        GHD["gh-data.js"]
        DASH["dashboard.js"]
        ISJ["issues.js"]
        ADJ["admin.js + watch-list.js + regions.js"]
        APP["app.js + regions.js"]
        CJS["chat.js"]
    end
    subgraph DATA["🗂️ 데이터"]
        WJ[("config/watches.json")]
        GI[("GitHub Issues")]
        AJ[("docs/config/access.json")]
    end
    IDX --> DASH --> GHD
    ISS --> ISJ --> GHD
    GHD -->|"읽기 raw"| WJ
    GHD -->|"읽기 API"| GI
    ADM --> ADJ -->|"Contents API 읽기/커밋"| WJ
    ADD --> APP -->|"설정 코드 생성 · 복사"| WJ
    CHAT --> CJS
    COMMON -->|"접속 코드 게이트"| AJ
    WF["⚙️ daangn-alert.yml"] -->|"읽기"| WJ
    WF -->|"이슈 등록"| GI
    CRON["⏰ cron-job.org 5분"] -.->|"workflow_dispatch"| WF
```

*`theme.js`·`site.js`는 모든 페이지에서, `nav.js`는 chat.html을 뺀 5개 페이지에서 불러옵니다(각 HTML의 `<script src>` 기준). 워크플로 쪽 자세한 흐름은 루트 [README](../README.md)의 다이어그램을 보세요.*

## 데이터 흐름

```mermaid
sequenceDiagram
    participant U as 🙋 사용자
    participant A as admin.html
    participant C as config/watches.json
    participant W as daangn-alert.yml
    participant I as GitHub Issues
    participant D as index.html / issues.html
    U->>A: 감시 항목 추가·수정 (Fine-grained 토큰)
    A->>C: GitHub Contents API로 커밋
    W->>C: 감시 항목 로드
    W->>I: 신규 매물 이슈 등록 (사이트 라벨)
    D->>C: raw 파일 읽기
    D->>I: Issues API 읽기 (토큰 없음)
    D-->>U: 감시 항목 · 최근 알림 표시
    I-->>U: 💬 빠른 채팅 링크 → chat.html
```

## 페이지 맵

| 페이지 | 제목 | 불러오는 페이지 전용 JS | 하는 일 |
|---|---|---|---|
| [index.html](index.html) | 🛒 중고 알리미 · 대시보드 | `gh-data.js`, `dashboard.js` | 감시 목록 + 매물 알림 이슈 요약 |
| [issues.html](issues.html) | 🔔 매물 알림 | `gh-data.js`, `issues.js` | 알림 이슈 목록 필터·검색, `?site=daangn\|joongna\|bunjang` 테마 |
| [admin.html](admin.html) | ⚙️ 감시 목록 관리 | `regions.js`, `watch-list.js`, `admin.js` | `config/watches.json` 조회·추가·수정·삭제 후 커밋 |
| [add.html](add.html) | ➕ 간편 등록 | `regions.js`, `app.js` | 지역 드롭다운으로 감시 항목 설정 코드 생성 · 복사 |
| [help.html](help.html) | ❓ 도움말 | — | 사용 안내 |
| [chat.html](chat.html) | 💬 빠른 채팅 도우미 | `chat.js` | 인사말 복사 + 해당 사이트 매물로 이동 (http(s) URL만 허용) |

## 기능 카드

| | 기능 | 설명 |
|---|---|---|
| 🧭 | 행정구역 선택 | `regions.js` — 시/도 → 시/군/구 → 읍/면/동 3단계 데이터로 표준 지역명 저장 |
| 🎨 | 사이트별 테마 | `theme.js` — 공용 페이지는 회색, 사이트별 페이지는 브랜드 색 |
| 🔐 | 접속 코드 게이트 | `site.js` — 입력 코드를 브라우저에서 해시해 `access.json`의 digest와 비교 (간단한 접근 제한, 보안 경계 아님) |
| 🔑 | 관리자 토큰 | `admin.js` — 토큰은 브라우저 `localStorage`에만 저장, "토큰 삭제" 제공 |
| ⏱️ | 5분 트리거 | [cron-job-5min-guide.md](cron-job-5min-guide.md) — cron-job.org에서 `workflow_dispatch` 호출 |

## 문서 카탈로그

| 문서 | 무엇을 담았나 | 날짜 | 읽을 때 |
|---|---|---|---|
| [cron-job-5min-guide.md](cron-job-5min-guide.md) | Fine-grained PAT 만들기 → dispatches API 확인 → cron-job.org 5분 등록 → 응답 코드별 문제 해결 | — | 알림을 5분 간격으로 받고 싶을 때 |

## 어디서부터 읽을까

1. **무엇이 감시되고 있나:** [대시보드](index.html)를 엽니다.
2. **감시 항목 바꾸기:** [감시 목록 관리](admin.html)(토큰 필요) 또는 [간편 등록](add.html)(설정 코드만 생성).
3. **알림을 더 자주 받기:** [cron-job-5min-guide.md](cron-job-5min-guide.md)의 "설정 순서" 그림대로 진행합니다.
4. **전체 파이프라인 이해:** 루트 [README](../README.md)의 한눈에 보기 · 동작 흐름 · 데이터 플로.

> [!NOTE]
> 워크플로 파일 머리 주석은 "30분마다 1회 실행(단발성 점검)"이라고 적고 있고, 루트 README는 "job 안에서 약 3분마다 반복"이라고 적고 있습니다. 실행 방식은 `daangn-alert.yml`이 기준입니다.
