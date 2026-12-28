<p align="center">
  <img src="assets/repo-logo.svg" alt="used-notifier logo" width="100%">
</p>

# 🛒 중고 알리미 (used-notifier)

원하는 **제품 키워드**·**구매 지역**·**희망 금액**을 등록하면, [당근마켓](https://www.daangn.com/kr/)과
[중고나라](https://web.joongna.com)·[번개장터](https://www.bunjang.com)에 조건에 맞는 **신규 매물**이 올라올 때 **Gmail 이메일**과
**GitHub 이슈**로 알림을 보내주는 웹앱입니다.

> 예시) 제품 `가마솥`, 지역 `수원시`, 희망가 `100,000원` 을 등록 → 판매 위치가 수원이면서 제목에
> "가마솥"이 포함되고 가격이 10만원 이하인 새 매물이 당근마켓/중고나라/번개장터에 올라오면, 지정한 이메일로
> 매물 정보와 구매 링크가 도착합니다. 감시 항목마다 검색할 사이트를 선택할 수 있습니다.
>
> **무료 매물만 찾을 때:** 간편 등록 또는 감시 목록 관리에서 **🎁 무료나눔**을 체크하세요.
> 희망 금액이 자동으로 `0원`이 되고, 당근의 **나눔** 및 중고나라·번개장터의 **0원** 매물만 알립니다.
>
> **특정 동네의 모든 무료 매물을 받을 때:** 물품명(키워드)을 `모두`, 희망 금액을 `0원`으로
> 두면 제품명으로 제한하지 않고 모든 무료 매물을 알립니다. `모두`는 내부적으로 당근의 `나눔`
> 검색으로 변환됩니다. UI의 **모든 물건 알림** 또는 설정 파일의 `"allItems": true`도 같은
> 기능입니다.
>
> **지역 단위(시/구/동)에 맞게 조회합니다.** 당근의 `in=` 지역 코드는 동 단위뿐 아니라
> **구 단위**(예: `수원시-영통구-1293`)·**시 단위**(예: `수원시-4179`) 코드도 지원합니다.
> `location`에 `수원시`처럼 시를 지정하면 시 전역 코드와 확인된 구 코드를 함께 조회하고,
> `수원시영통구`처럼 구를 지정하면 구 전역 코드로 자동 조회하므로 **선택한 지역 전체**의 매물이
> 후보에 들어옵니다. 무료 전체 감시는 `나눔`과 `무료` 검색 결과도 합쳐 검색 결과 상한으로 인한
> 누락을 줄입니다. (예전에는 시/구를
> 골라도 대표 동 하나로만 조회해 그 동네 매물만 나왔습니다.) 특정 동만 보려면 `"location":
> "매탄동"`, `"daangnRegion": "매탄동-4535"`처럼 동 코드를 직접 지정하세요. `daangnRegion`에
> 여러 코드를 **콤마로** 넣으면(`"매탄동-4535, 영통동-4537"`) 각각 조회해 병합합니다. 이
> 저장소에는 **수원시 전역** 무료나눔 감시 항목이 기본 수신 이메일로 활성화되어 있습니다.
>
> **나눔 등록일 범위:** 무료나눔을 선택하면 **며칠 전까지** 입력란이 나타납니다. `0`은 오늘,
> `3`은 최근 3일 이내 등록된 매물만 이메일과 이슈로 알립니다. 비워두면 등록일 제한이 없으며,
> 범위를 지정했지만 사이트에서 등록일을 확인할 수 없는 매물은 오래된 매물 오알림을 막기 위해 제외합니다.
>
> **⚡ 30분 이내 긴급 나눔:** 무료 나눔(0원/나눔/무료) 매물 중 **등록 30분 이내**인 항목은
> 이메일 제목 맨 앞에 `[⚡ 30분 이내 긴급 나눔 N건]`으로 표시되고, 본문 최상단
> `[⚡ 30분 이내 긴급 나눔]` 전용 섹션에 일반 매물보다 먼저 표시됩니다. 5분마다 실행하려면
> [`docs/cron-job-5min-guide.md`](docs/cron-job-5min-guide.md)를 참고하세요.

---

## 🧩 한눈에 보기

감시 목록(`config/watches.json`)을 기준으로 당근마켓·중고나라·번개장터를 **검색**하고, 신규 매물만 **선별**해
**이메일·GitHub 이슈** 두 갈래로 **알림**을 보내는 단일 파이프라인입니다. GitHub Actions가
실행되면 **한 job 안에서 약 3분마다 반복 점검**하여 신규 매물을 빠르게 잡아냅니다.

```mermaid
flowchart LR
    subgraph IN["📥 입력"]
        CFG["📄 config/watches.json<br/>키워드·지역·이메일"]
        WEB1["🌐 docs/ 홈·관리자<br/>지역 드롭다운 등록"]
    end

    subgraph PIPE["🐍 check_daangn.js (Node)"]
        direction LR
        FT["📡 sources.js<br/>당근·중고나라·번개장터<br/><b>검색·파싱</b>"]
        FL["🔎 필터<br/><b>키워드+지역+희망가/무료나눔</b>"]
        DF["🆕 신규 선별<br/><b>seen 비교</b>"]
        FT --> FL --> DF
    end

    DB[("🗂️ state/seen.json<br/><b>중복 방지 상태</b>")]

    subgraph OUT["🎯 알림"]
        MAIL["✉️ mailer.js<br/>Gmail SMTP"]
        ISSUE["🐙 github.js<br/>GitHub 이슈"]
        CHAT["💬 docs/chat.html<br/>빠른 채팅 도우미"]
    end

    WEB1 --> CFG
    CFG --> FT
    ST["🌐 당근·중고나라·번개장터 검색"] --> FT
    DF <--> DB
    DF --> MAIL
    DF --> ISSUE
    MAIL --> CHAT
    ISSUE --> CHAT
    CRON["⏰ GitHub Actions<br/>실행 중 ~3분 반복"] -. "트리거" .-> PIPE

    style FT fill:#dbeafe,stroke:#3b82f6,color:#1e3a8a
    style FL fill:#fef3c7,stroke:#f59e0b,color:#78350f
    style DF fill:#e9d5ff,stroke:#a855f7,color:#581c87
    style DB fill:#dcfce7,stroke:#22c55e,color:#14532d
    style MAIL fill:#fee2e2,stroke:#ef4444,color:#7f1d1d
    style ISSUE fill:#fee2e2,stroke:#ef4444,color:#7f1d1d
    style CHAT fill:#dcfce7,stroke:#22c55e,color:#14532d
```

| 단계 | 모듈 | 한 줄 설명 |
|---|---|---|
| 🧭 **소스 레지스트리** | [`scripts/sources.js`](scripts/sources.js) | 사이트(당근/중고나라/번개장터) 등록·감시 항목별 검색 사이트 결정 |
| 📡 **검색·파싱** | [`daangn.js`](scripts/daangn.js) · [`joongna.js`](scripts/joongna.js) · [`bunjang.js`](scripts/bunjang.js) | 사이트별 검색 결과를 공통 매물 형태로 정규화 |
| 🔎 **필터** | [`scripts/daangn.js`](scripts/daangn.js) | 제목에 키워드 포함 + 지역 일치 + 희망가 이하(3개 사이트 공통 규칙) |
| 🆕 **신규 선별** | [`scripts/check_daangn.js`](scripts/check_daangn.js) | (감시 항목 × 사이트)별로 `state/seen.json`과 비교해 새 매물만 추출 |
| ✉️ **이메일** | [`scripts/mailer.js`](scripts/mailer.js) | Gmail SMTP로 사이트 테마 색상의 매물·구매 링크·빠른 채팅 버튼 발송 |
| 🐙 **이슈** | [`scripts/github.js`](scripts/github.js) | 신규 매물을 사이트별 라벨(`당근마켓-알림`·`중고나라-알림`·`번개장터-알림`) 이슈로 등록 |
| 🎨 **테마** | [`scripts/theme.js`](scripts/theme.js) · [`docs/assets/theme.js`](docs/assets/theme.js) | 사이트별 브랜드 색상(당근 주황·중고나라 녹색·번개장터 파랑)을 이메일·웹에 일관 적용 |
| 🌐 **웹 UI** | [`docs/`](docs) | 대시보드·사이트별 매물 알림·감시목록 관리·간편등록·무료나눔 등록·빠른 채팅 (GitHub Pages) |
| ⏰ **자동화** | [`daangn-alert.yml`](.github/workflows/daangn-alert.yml) | 실행되면 job 내부에서 ~3분마다 반복 점검·알림·상태 커밋 |

---

## 동작 흐름 (Operation Flow)

GitHub Actions 가 실행되면 아래 순서를 ~3분마다 반복합니다. 각 감시 항목/알림 채널은 독립적으로
실패를 흡수하므로 한 항목이 실패해도 나머지는 계속 진행됩니다.

```mermaid
sequenceDiagram
    autonumber
    participant CR as ⏰ Actions cron
    participant PP as 🐍 check_daangn.js
    participant DG as 🌐 당근·중고나라·번개장터
    participant DB as 🗂️ seen.json
    participant ML as ✉️ Gmail SMTP
    participant GH as 🐙 GitHub 이슈

    CR->>PP: ~3분마다 반복 실행
    loop 감시 항목 × 사이트마다
        PP->>DG: 키워드로 검색
        DG-->>PP: 매물 목록(제목·가격·지역·링크)
        PP->>PP: 키워드+지역+희망가 필터
        PP->>DB: 이미 본 매물 ID 조회
        DB-->>PP: seen 목록
        alt 신규 매물 있음
            PP->>ML: 매물 요약 이메일 발송(사이트 테마)
            PP->>GH: 신규 매물 이슈 등록(사이트 라벨)
            PP->>DB: seen.json 갱신
        else 신규 없음
            PP-->>PP: 건너뜀
        end
    end
    Note over DB: 워크플로가 seen.json 변경분 커밋
```

1. **검색** — `check_daangn.js`가 감시 항목마다 지정된 사이트(당근마켓·중고나라·번개장터)를 각각 검색·파싱합니다.
2. **필터** — 제목에 키워드가 있고 지역이 일치하며(미입력 시 전국), 양수 희망가는 해당 금액 이하, `0원`은 무료 매물만 남깁니다.
3. **선별** — (감시 항목 × 사이트)별로 `state/seen.json`과 비교해 아직 한 번도 알리지 않은 신규 매물만 고릅니다(한 번 알린 매물은 날짜가 바뀌어도 다시 알리지 않음).
4. **알림** — 이메일을 발송하고, 이메일 발송에 성공한 경우 GitHub 이슈도 남깁니다(발송 실패 시 기록하지 않고 다음 실행에서 재시도).
5. **기록** — 이메일 발송에 성공한 매물의 ID 를 `seen.json`에 영구 보관(계속 노출 중이면 마지막으로 본 날짜만 갱신)하고 커밋해 다음 실행 때 중복 알림을 막습니다.

---

## 데이터 플로 (Data Flow)

데이터는 **감시 설정 → 검색 결과 → 신규 매물 → 알림/상태**로 흐릅니다. `watches.json`과
`seen.json` 두 파일이 진실의 원천이며, 홈페이지·관리자는 `watches.json`을, 워크플로는
`seen.json`을 읽고 씁니다.

```mermaid
flowchart TD
    U["🙋 사용자"] -->|키워드·지역·이메일 입력| ADMIN["🌐 docs/admin.html"]
    ADMIN -->|GitHub API 커밋| CFG[("📄 config/watches.json")]

    CFG -->|감시 항목 로드| RUN["🐍 check_daangn.js"]
    SITES["🌐 당근·중고나라·번개장터<br/>검색 결과"] -->|fetch| PARSE["📡 파싱된 매물 배열"]
    RUN --> PARSE
    PARSE -->|키워드+지역+희망가 필터| MATCH["✅ 조건 일치 매물"]
    SEEN[("🗂️ state/seen.json")] -->|본 매물 ID| MATCH
    MATCH -->|seen에 없는 것| NEW["🆕 신규 매물"]

    NEW -->|HTML 이메일| EMAIL["✉️ 수신 이메일함"]
    NEW -->|이슈 본문| ISSUE["🐙 GitHub Issues"]
    NEW -->|매물 URL + 인사말 + 사이트| CHAT["💬 chat.html 딥링크"]
    NEW -->|ID 누적| SEEN

    EMAIL -.->|빠른 채팅 버튼| CHAT
    ISSUE -.->|빠른 채팅 링크| CHAT
    CHAT -.->|채팅하기| SITES

    style CFG fill:#dcfce7,stroke:#22c55e,color:#14532d
    style SEEN fill:#dcfce7,stroke:#22c55e,color:#14532d
    style NEW fill:#e9d5ff,stroke:#a855f7,color:#581c87
    style EMAIL fill:#fee2e2,stroke:#ef4444,color:#7f1d1d
    style ISSUE fill:#fee2e2,stroke:#ef4444,color:#7f1d1d
```

| 데이터 | 위치 | 역할 |
|---|---|---|
| 감시 설정 | `config/watches.json` | 키워드·지역·희망가·사이트·이메일·인사말 (홈/관리자가 기록) |
| 검색 결과 | (메모리) | 당근·중고나라·번개장터 검색 결과를 파싱한 매물 배열 |
| 신규 매물 | (메모리) | 필터 통과 & `seen`에 없는 매물 |
| 중복 방지 상태 | `state/seen.json` | (감시 항목 × 사이트)별 이미 알린 매물 ID 와 마지막으로 본 날짜 — 영구 보관 (워크플로가 커밋) |
| 알림 결과 | 이메일 / GitHub 이슈 | 매물 정보 + 구매 링크 + 빠른 채팅 도우미 |

---

## 구성

| 경로 | 설명 |
| --- | --- |
| `docs/index.html` | 대시보드(GitHub Pages). 감시 항목·최근 알림을 한눈에 표시하고 무료 감시는 **`0원(무료나눔)`**로 표시 (**회색 테마**) |
| `docs/issues.html` | 사이트별 매물 알림 목록. `?site=daangn\|joongna\|bunjang` 에 따라 **주황/녹색/파랑** 테마 |
| `docs/admin.html` | 감시 목록 관리. GitHub API로 조회·추가·수정·삭제하고, **무료나눔** 선택을 포함해 커밋 |
| `docs/add.html` | 간편 등록. 지역 드롭다운·**무료나눔** 메뉴로 감시 항목 설정 코드 생성 |
| `docs/help.html` | 도움말 |
| `docs/chat.html` | 빠른 채팅 도우미. 이메일/이슈에서 열려 인사말 복사 + 해당 사이트 매물 채팅 화면으로 이동 |
| `docs/assets/` | 공용 네비게이션(`nav.js`)·테마(`theme.js`)·GitHub 데이터(`gh-data.js`)·페이지 스크립트·스타일 |
| `config/watches.json` | 감시 목록(키워드/지역/희망가/사이트/이메일) |
| `scripts/` | 당근·중고나라·번개장터 검색·파싱·이메일·이슈 발송 Node 스크립트 |
| `state/seen.json` | 이메일로 이미 알린 매물 ID (영구 중복 방지, 워크플로가 자동 커밋) |
| `.github/workflows/daangn-alert.yml` | GitHub Actions (job 내부에서 ~3분마다 반복 점검) |

> 전체 동작은 위의 [한눈에 보기](#-한눈에-보기) · [동작 흐름](#동작-흐름-operation-flow) ·
> [데이터 플로](#데이터-플로-data-flow) 다이어그램을 참고하세요.

---

## 설정 방법

### 1. Gmail 앱 비밀번호 발급
1. 발신용 Gmail 계정에서 **2단계 인증**을 켭니다.
2. [앱 비밀번호](https://support.google.com/accounts/answer/185833)에서 16자리 비밀번호를 발급합니다.

### 2. GitHub Secrets / Variables 등록
저장소 **Settings → Secrets and variables → Actions** 에서 등록합니다.

**Secrets** 탭 (`New repository secret`) — 민감정보:

| 이름 | 값 |
| --- | --- |
| `GMAIL_APP_PASSWORD` | 위에서 발급한 앱 비밀번호(16자리) |
| `DAANGN_COOKIE` | (선택) 당근 **내 동네** 매물을 받기 위한 로그인 세션 쿠키. 아래 참고 |

**Variables** 탭 (`New repository variable`) — 비민감정보:

| 이름 | 값 |
| --- | --- |
| `GMAIL_USER` | 발신 Gmail 주소 (예: `myname@gmail.com`) |
| `MAIL_FROM_NAME` | (선택) 발신자 표시 이름 |

> ℹ️ `GMAIL_USER` 는 이메일 주소일 뿐 민감정보가 아니므로 **Variables** 에 두는 것을 권장합니다.
> 워크플로는 `vars.GMAIL_USER` 를 먼저 읽고 없으면 `secrets.GMAIL_USER` 로 폴백하므로,
> 둘 중 **어느 쪽에 등록해도** 동작합니다. `GMAIL_APP_PASSWORD` 는 반드시 **Secrets** 에 두세요.

#### 🥕 당근 "내 동네" 매물 받기

당근 웹 검색은 **지역을 지정하지 않으면 기본 지역(서초4동)** 결과만 줍니다. `location`에 시/구/동을
지정하면 그 단위에 맞는 코드로 **자동 조회**합니다(시→시 전역, 구→구 전역). `location`이 비어 있는
전국 감시나 자동 코드가 없는 지역은 서초4동 대신 수원 매탄동(`매탄동-4535`)으로 조회합니다. 특정 동만 좁혀서
보려면 `daangnRegion`에 당근 검색 URL의 `in=` 값을 직접 넣으세요(**로그인 불필요**).

1. 브라우저에서 [daangn.com 검색](https://www.daangn.com/kr/buy-sell/s/) 을 열고 왼쪽 위 **지역**을 원하는 시/구/동으로 변경
2. 아무 키워드나 검색한 뒤 주소창 URL의 `in=` 값을 복사 — 예: 동 `…?in=매탄동-4535…`, 구 `…?in=수원시-영통구-1293…`, 시 `…?in=수원시-4179…`
3. 감시 항목에 `"daangnRegion": "매탄동-4535"` 로 저장 (콤마로 여러 코드 지정 시 각각 조회해 병합: `"매탄동-4535, 영통동-4537"`)

> ⚠️ **정확한 지역 코드**가 중요합니다 — 코드가 틀리면 기본 지역(서초4동)으로 되돌아갑니다.
> 검색기는 파싱 가능한 `/kr/buy-sell/?search=…&in=<코드>` 경로로 그 지역을 직접 조회합니다.
> (신형 `/kr/buy-sell/s/` 경로는 결과가 PoW 봇 차단으로 보호돼 사용하지 않습니다.)
>
> 💡 `in=` 코드는 **시/구/동 단위** 모두 있습니다. 시/구 전체를 받고 싶으면 대표 동 코드 대신
> 시·구 코드를 쓰세요 — 동 코드 하나로 조회하면 그 동네 반경 매물만 나옵니다.

(선택) 로그인해야만 보이는 결과까지 필요하면 **로그인 세션 쿠키**를 `DAANGN_COOKIE` **Secret** 으로 추가할 수 있습니다.

1. PC 브라우저에서 [daangn.com](https://www.daangn.com/kr/buy-sell/) 에 **로그인**하고 내 동네를 확인
2. **개발자도구(F12) → Network** 에서 `buy-sell` 요청 클릭 → **Request Headers** 의 `cookie:` 값 전체 복사
3. **Secrets** 탭에 `DAANGN_COOKIE` = 복사한 쿠키값 등록

쿠키나 `in=`을 사용하더라도 응답의 실제 매물 지역은 감시 지역과 다시 대조합니다.
당근이 기본 지역으로 되돌아간 경우 다른 지역 매물을 알리지 않도록 일치하지 않는 결과는 제외합니다.
쿠키는 **민감정보**이고 로그아웃/일정 기간 후 **만료**되므로 만료 시 다시 발급해 갱신하세요.
쿠키를 등록하지 않으면 당근은 서초4동 결과만 나오므로, 다른 지역 감시는 지역 데이터가 정확한
**중고나라·번개장터**가 담당합니다.

### 3. 감시 항목 등록

**방법 A — 웹 관리자 (권장):** [관리자 페이지](https://leemgs.github.io/used-notifier/admin.html)에서
감시 항목을 **조회·추가·수정·삭제**하고 GitHub에 바로 저장합니다.
파일을 직접 편집할 필요가 없습니다.

- GitHub **Fine-grained 토큰**(이 저장소, Contents Read and write)이 필요합니다.
  [토큰 만들기](https://github.com/settings/personal-access-tokens/new)
- 토큰은 브라우저 `localStorage` 에만 저장되며 서버로 전송되지 않습니다.
  공용 PC에서는 사용 후 "토큰 삭제"를 누르세요.

**방법 B — 수동 편집:** [홈페이지](https://leemgs.github.io/used-notifier/)에서 설정 코드를 생성하거나
`config/watches.json` 을 직접 편집합니다.

```json
{
  "defaultEmail": "myname@gmail.com",
  "watches": [
    {
      "id": "gamasot-suwon",
      "keyword": "가마솥",
      "location": "수원시",
      "email": "myname@gmail.com",
      "enabled": true
    },
    {
      "id": "free-chair-all",
      "keyword": "의자",
      "location": "",
      "maxPrice": 0,
      "sites": ["daangn", "joongna", "bunjang"],
      "email": "myname@gmail.com",
      "enabled": true
    }
  ]
}
```

| 필드 | 설명 |
| --- | --- |
| `keyword` | 조회할 제품 키워드 (매물 제목에 포함되면 매칭) |
| `sites` | 검색할 사이트 배열 `["daangn","joongna","bunjang"]`. **미지정이면 전체(당근+중고나라+번개장터)** |
| `location` | 구매 가능 지역 (매물 지역/제목에 포함되면 매칭). **비우면 전국** |
| `maxPrice` | 희망 금액(원). 양수는 해당 금액 **이하**, `0`은 무료 매물(당근 **나눔**, 중고나라·번개장터 **0원**)만 알림. 가격 불명·무료배송 문구는 무료 나눔으로 보지 않음. 미지정이면 제한 없음 |
| `excludeKeywords` | 제외 키워드 배열(예: `["케이스","필름"]`). 제목에 포함되면 알리지 않음(공백·대소문자 무시) |
| `email` | 알림 수신 이메일 (없으면 `defaultEmail` 사용). **여러 명**은 배열 `["a@x.com","b@y.com"]` 또는 쉼표구분 문자열 `"a@x.com, b@y.com"` |
| `chatMessage` | 채팅 도우미에 미리 채울 인사말 (없으면 `defaultChatMessage`) |
| `enabled` | `false` 면 검사 제외 |

### 🎁 무료나눔 감시

| 구분 | 동작 |
| --- | --- |
| UI 등록 | 간편 등록·감시 목록 관리에서 **무료나눔**을 체크하면 금액 입력란이 `0`으로 바뀌고 비활성화됩니다. |
| 저장 값 | 감시 항목에 `"maxPrice": 0`으로 저장됩니다. 체크를 풀면 0원이 지워지고 일반 희망 금액을 다시 입력할 수 있습니다. |
| 필터 | 가격을 알 수 없는 매물이나 1원 이상 매물은 제외하고, 가격 값이 정확히 `0`인 매물만 통과시킵니다. |
| 사이트별 표기 | 당근마켓은 **나눔**, 중고나라·번개장터는 **0원**으로 알림에 표시됩니다. |
| 대시보드 | **감시 중인 키워드** 항목에 `0원(무료나눔)`로 표시됩니다. |

> 파일을 직접 수정할 때도 `maxPrice`를 `0`으로 설정하면 동일하게 작동합니다. `maxPrice`를
> 생략하는 것은 **금액 제한 없음**이므로 `0`과 다릅니다.

최상위 옵션: `sendEmail`(기본 true) · `createIssues`(기본 true) 로
이메일/이슈 알림을 각각 켜고 끌 수 있습니다.

### 알림 채널 (이메일 + GitHub 이슈)
신규 매물이 발견되면 **GitHub 이슈 등록**과 **이메일 발송**을 함께 수행합니다.

- **GitHub 이슈**: (감시 항목 × 사이트)별로 신규 매물 목록을 담은 이슈가 사이트 라벨
  (`당근마켓-알림`·`중고나라-알림`·`번개장터-알림`)로 생성됩니다. Actions 가 자동 제공하는
  `GITHUB_TOKEN` 을 사용하므로 별도 설정이 필요 없고, 워크플로에 `issues: write` 권한이
  포함되어 있습니다. 거래 확인 후 이슈를 닫으면 됩니다.
- **이메일**: 위 Gmail SMTP 설정 필요. 제목/버튼/배경이 사이트 브랜드 색상(당근 주황·중고나라
  녹색·번개장터 파랑)으로 표시되고, "○○에서 보기 →" 버튼이 해당 사이트 매물로 연결됩니다.

#### ⚠️ 이메일 발송 실패 시 자동 이슈 등록
Gmail SMTP 로 이메일 발송이 실패하면(예: `GMAIL_APP_PASSWORD` 미등록·오타·앱 비밀번호 만료),
그 사실을 **`이메일-발송실패` 라벨의 GitHub 이슈로 자동 등록**합니다. 이슈에는 발생 시각,
영향받은 감시 항목/사이트, 오류 메시지, 점검 체크리스트가 담깁니다(수신 이메일은 마스킹).

- 워크플로가 ~3분마다 반복 실행되므로, **같은 실패 이슈가 열려 있는 동안에는 중복 생성하지
  않습니다.** 원인을 해결한 뒤 이슈를 직접 닫으세요(자동으로 닫히지는 않습니다).
- `GITHUB_TOKEN` 만 있으면 동작하며 별도 설정이 필요 없습니다.

### 지역(location) 매칭 규칙
- **비워두면 전국** 대상으로 조회합니다 (`전국`, `전체` 입력도 동일).
- 지역을 넣으면 매물 위치/제목에 그 지역명이 포함될 때 매칭됩니다.
  행정구역 접미사를 뗀 어간도 함께 비교합니다 (`수원시` → `수원`).
- ⚠️ 당근은 매물 위치를 동 이름(예: `영통동`)만 표시하는 경우가 있어, 시 단위 입력이
  일부 매물과 매칭되지 않을 수 있습니다. 이럴 땐 동 이름으로 등록하거나 지역을 비워
  전국으로 받은 뒤 이메일/이슈에서 위치를 확인하세요.
  (`DEBUG=true` 로 실행하면 파싱/매칭 건수를 로그로 확인할 수 있습니다.)

### 빠른 채팅 도우미 (💬)
이메일/이슈의 **"💬 빠른 채팅"** 버튼을 누르면 `docs/chat.html` 도우미 페이지가 열립니다.
링크에 사이트 정보(`site=…`)가 함께 전달되어, 도우미 페이지가 **해당 사이트의 색상·문구**로
표시됩니다(구버전 링크는 매물 URL 호스트로 사이트를 자동 유추).

1. **인사말 복사** 버튼으로 미리 준비된 문구(예: "안녕하세요. 제가 구매 가능할까요?")를 복사
2. **○○ 매물에서 채팅하기** 버튼으로 해당 사이트(당근마켓/중고나라/번개장터) 매물 페이지로 이동
3. 매물의 **"채팅하기"** 를 눌러 붙여넣기 후 전송

> ⚠️ 각 중고거래 플랫폼은 로그인/메시지 전송의 완전 자동화 시 이용약관 위반과 계정 정지
> 위험이 있습니다. 그래서 이 도우미는 **인사말 복사와 채팅 화면 이동까지만** 자동화하고,
> 최종 전송은 사용자가 직접 누르도록 설계했습니다.

`CHAT_HELPER_URL` 환경변수로 도우미 페이지 주소를 바꿀 수 있습니다.
(기본값: `https://leemgs.github.io/used-notifier/chat.html`)

### 4. GitHub Pages 활성화 (홈페이지)
저장소 **Settings → Pages → Source** 를 `main` 브랜치 `/docs` 폴더로 지정하면
`https://<사용자>.github.io/used-notifier/` 에서 홈페이지가 열립니다.

### 5. 홈페이지 접속 코드 (간단 접근 제한)
홈페이지는 초대받은 사용자를 위한 정보 공간이라, 모든 페이지에 **접속 코드 게이트**가 걸려 있습니다.

- 구현: [`docs/assets/site.js`](docs/assets/site.js) 의 `initAuth()` / `unlock()`
- 설정: [`docs/config/access.json`](docs/config/access.json) 에 접속 코드의 **SHA-256 해시(`digests`)만** 저장합니다(평문 코드는 저장하지 않음).
- 동작: 입력한 코드를 브라우저에서 SHA-256으로 해시해 `digests` 중 하나와 일치하면 그 digest를 `localStorage`의 leemgs.github.io 공통 키 `leemgs_pages_access_v1`에 기록합니다(막힌 환경은 `sessionStorage`로 폴백) 페이지를 보여줍니다. 같은 origin의 다른 프로젝트 사이트와 허용 상태를 공유하므로 브라우저를 다시 열어도 유지되며, 저장된 digest가 `digests`에서 빠지면 다시 입력해야 합니다.
- 초기 접속 코드 2개가 설정돼 있습니다(평문은 저장소에 두지 않으므로 관리자에게 문의). 운영 시에는 아래 방법으로 변경하세요.

> ⚠️ 정적 사이트의 **간단한 접근 제한**이며 민감정보 보호 목적이 아닙니다. 해시가 클라이언트에 노출되므로 진짜 보안 경계로 사용하지 마세요.

#### 접속 코드 변경 방법
1. 새 코드를 정합니다.
2. SHA-256 해시를 계산합니다.
   ```bash
   node -e "const c=require('crypto');console.log(c.createHash('sha256').update('새코드').digest('hex'))"
   ```
3. `docs/config/access.json` 의 `digests` 값을 교체하고 `version` 을 올립니다.
   - `digests` 는 배열이라 코드를 여러 개 둘 수 있습니다(추가/삭제 가능).
   - 이전 코드의 digest 를 `digests` 에서 빼면 그 코드로 허용된 방문자는 새 코드를 다시 입력해야 합니다. (현재 `site.js` 는 `version` 값만으로는 허용 상태를 무효화하지 않습니다.)

---

## 로컬 테스트

```bash
cd scripts
npm install

# 이메일을 보내지 않고 검색 결과만 확인 (DRY_RUN)
DRY_RUN=true node check_daangn.js

# 무료나눔 필터·사이트별 0원 표기 포함 자동 테스트 (scripts/test/*.test.js, node:test)
npm test

# 실제 발송 테스트
GMAIL_USER=me@gmail.com GMAIL_APP_PASSWORD=xxxx node check_daangn.js
```

### 유용한 환경변수
| 변수 | 설명 |
| --- | --- |
| `DRY_RUN=true` | 이메일/이슈 발송 없이 신규 매물만 로그 출력 |
| `DEBUG=true` | 사이트별 파싱/매칭 건수를 로그로 출력 |
| `DAANGN_SEARCH_URL` | 당근마켓 검색 URL 템플릿 재정의 (`{kw}` 가 키워드로 치환) |
| `JOONGNA_SEARCH_URL` | 중고나라 검색 페이지 URL 재정의 (`{kw}` 치환) |
| `BUNJANG_SEARCH_URL` | 번개장터 검색 API URL 재정의 (`{kw}` 치환) |
| `CHAT_HELPER_URL` | 빠른 채팅 도우미 페이지 주소 재정의 |
| `MAIL_FROM_NAME` | 이메일 발신자 표시 이름 |
| `SEARCH_CONCURRENCY` | 동시에 조회할 (감시 항목 × 사이트) 수 (기본 `4`) |
| `SEEN_RETENTION_DAYS` | 양수로 주면 그 기간이 지난 `state/seen.json` 항목을 정리 (기본: 기간 제한 없음) |
| `DAANGN_RETRY` / `DAANGN_RETRY_BACKOFF_MS` | 당근 검색 재시도 횟수(기본 `2`)와 재시도 간격(기본 `1500`ms) |
| `DAANGN_COOKIE` | (선택) 당근 로그인 세션 쿠키 — 위 「당근 "내 동네" 매물 받기」 참고 |
| `GITHUB_TOKEN` / `GITHUB_REPOSITORY` / `GITHUB_API_URL` | 이슈 등록용 (Actions에서 자동 제공) |

> 지역을 지정한 감시에서 매물의 지역을 파싱하지 못하면 오알림 방지를 위해 **항상 제외**합니다(fail-closed).
> 예전 문서의 `STRICT_REGION` 환경변수는 현재 코드에서 읽지 않습니다.

---

## 참고 / 한계
- **검색 방식**: 당근마켓은 웹 검색 페이지 파싱(`scripts/daangn.js`), 중고나라는 검색 API +
  임베드 JSON 폴백(`scripts/joongna.js`), 번개장터는 공개 검색 API(`scripts/bunjang.js`)를
  사용합니다. 사이트 구조가 바뀌면 해당 모듈의 파싱 로직만 수정하면 됩니다.
- **웹 브랜드 테마**: 공용 페이지(대시보드·감시목록·간편등록·도움말)는 회색, 사이트 페이지는
  당근 주황·중고나라 녹색·번개장터 파랑으로 표시됩니다. 색상은 [`docs/assets/theme.js`](docs/assets/theme.js)
  (웹)와 [`scripts/theme.js`](scripts/theme.js)(이메일/이슈)에서 함께 정의하므로, 바꿀 때 두 파일을 맞춰 수정하세요.
- **대시보드의 GitHub API 한도**: GitHub Pages는 토큰 없이 브라우저에서 이슈를 읽으므로
  미인증 REST API 한도(60회/시간·IP)가 적용됩니다. 회사망 등 공유 IP에서는 "요청 한도를
  초과했습니다" 안내가 뜰 수 있으며, 매시각 리셋되면 자동 복구됩니다. 호출을 줄이기 위해
  이슈는 한 번에 받아 사이트별로 분류하고 결과를 3분간 세션 캐시합니다("새로고침"은 캐시 우회).
- 실행 주기(cron)는 `.github/workflows/daangn-alert.yml` 에서 조정할 수 있습니다.
  (GitHub Actions 스케줄은 부하에 따라 몇 분 지연될 수 있습니다.)
- 개인적/비상업적 용도로 사용하고, 각 사이트의 이용약관과 과도한 요청 자제를 준수하세요.
