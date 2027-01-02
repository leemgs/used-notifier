# ⏱️ cron-job.org 로 5분마다 당근 알림 실행하기

GitHub Actions의 기본 `schedule` cron은 부하에 따라 수십 분씩 지연되거나 누락될 수 있습니다.
특히 **나눔(무료) 매물은 금방 나가므로**, [cron-job.org](https://cron-job.org)에서 5분마다
`workflow_dispatch` API를 호출해 워크플로를 제때 깨워 줍니다.

- 대상 저장소: `leemgs/used-notifier`
- 대상 워크플로 파일: `.github/workflows/daangn-alert.yml`
- `daangn-alert.yml`에는 **이미 `workflow_dispatch:` 트리거가 선언되어 있습니다**(`dry_run`, `debug` 입력 포함).
  따라서 워크플로 파일을 수정할 필요가 없습니다.
- 기존 GitHub 스케줄(`*/30 * * * *`)은 그대로 백업으로 남고, 외부에서 5분마다 깨우면
  `concurrency.group: daangn-alert`(`cancel-in-progress: true`) 덕분에 겹쳐도 안전합니다.

## 실행 경로 한눈에 보기

| 경로 | 주기 (설정값) | 역할 |
|---|---:|---|
| GitHub Actions 기본 스케줄 | 30분 | 기존 백업 경로 |
| 외부 cron-job.org | 5분 | workflow_dispatch 요청 |
| 겹치는 실행 | 별도 주기 없음 | 동일 concurrency 그룹으로 중복 실행 관리 |

위의 주기는 설정값이지 정시 실행을 보장하는 측정값이 아닙니다. 설정 순서는 **권한 제한 → API 확인 → 외부 스케줄 등록 → 실행 결과 확인**입니다. PAT는 설명과 테스트에 복사하지 말고 원문의 안전 수칙을 따릅니다.

### 핵심 값

| 항목 | 값 | 근거 (이 문서) |
|---|---|---|
| 외부 트리거 주기 | 5분 (`*/5 * * * *`) | 3절 4 |
| 백업 스케줄 | 30분 (`*/30 * * * *`) | 머리말 |
| 호출 방식 | `POST` …`/actions/workflows/daangn-alert.yml/dispatches` | 2절 |
| 성공 응답 | HTTP 204 No Content | 2절 |
| 토큰 권한 | Fine-grained PAT · `leemgs/used-notifier`만 · `Actions: Read and write` | 1절 |
| cron-job.org 헤더 | 4개 | 3절 6 |
| 문제 해결 사례 | 5가지 (401 · 403 · 404 · 422 · 204인데 실행 없음) | 4절 |

### 전체 흐름

```mermaid
sequenceDiagram
    autonumber
    participant CJ as ⏰ cron-job.org (5분마다)
    participant API as 🐙 GitHub REST API
    participant WF as ⚙️ daangn-alert.yml
    participant SCH as 🕒 GitHub schedule (30분)
    CJ->>API: POST dispatches + Bearer PAT, body ref main
    API-->>CJ: 204 No Content
    API->>WF: workflow_dispatch 실행
    SCH->>WF: 기존 백업 실행
    Note over WF: concurrency group daangn-alert, cancel-in-progress true → 겹치면 이전 실행 취소
    WF-->>WF: 점검 · 알림 · 상태 커밋
```

### 설정 순서

```mermaid
flowchart LR
    A["1 Fine-grained PAT 만들기 - Actions Read and write"] --> B["2 curl로 API 확인 - 204"]
    B --> C["3 cron-job.org 등록 - POST · 헤더 4개 · 본문 ref main"]
    C --> D["Test run - 204"]
    D --> E["Actions 탭에서 실행 확인"]
    D -->|"204가 아님"| F["4 문제 해결 표"]
```

---

## 1. Fine-grained PAT 만들기 (권한 최소화)

1. GitHub 오른쪽 위 프로필 → **Settings** → **Developer settings**
   → **Personal access tokens** → **Fine-grained tokens** → **Generate new token**.
2. 입력값:
   - **Token name**: 예) `used-notifier-cronjob-5min`
   - **Expiration**: 원하는 기간(예: 90일). 만료 전에 새 토큰으로 교체하세요.
   - **Resource owner**: `leemgs`
   - **Repository access**: **Only select repositories** → `leemgs/used-notifier` **만** 선택
   - **Repository permissions**:
     - **Actions**: **Read and write** ← 필수
     - (`Metadata: Read-only`는 자동 선택)
3. **Generate token** 후 한 번만 보여 주는 `github_pat_...` 값을 복사합니다.
   저장소 파일이나 채팅에는 절대 커밋하지 말고 cron-job.org의 헤더 값으로만 넣으세요.

> classic PAT를 쓴다면 `repo` + `workflow` 스코프가 필요하지만, 위처럼 fine-grained PAT로
> `used-notifier` 저장소의 `Actions: Read and write`만 주는 편이 안전합니다.

---

## 2. 호출할 GitHub API

```http
POST https://api.github.com/repos/leemgs/used-notifier/actions/workflows/daangn-alert.yml/dispatches
Authorization: Bearer <FINE_GRAINED_PAT>
Accept: application/vnd.github+json
X-GitHub-Api-Version: 2022-11-28
Content-Type: application/json

{"ref":"main"}
```

- 성공하면 **HTTP 204 No Content**(본문 없음)를 반환합니다.
- `ref`는 필수이며 `"main"`을 사용합니다.
- 기본 입력값(`dry_run=false`, `debug=false`)으로 실제 점검·알림이 실행됩니다.
- (선택) 드라이런으로 먼저 확인하려면 본문을 이렇게 보냅니다:
  ```json
  {"ref":"main","inputs":{"dry_run":"true","debug":"true"}}
  ```

### 터미널에서 미리 테스트(선택)

```bash
curl -i -X POST \
  -H "Accept: application/vnd.github+json" \
  -H "Authorization: Bearer $GITHUB_FINE_GRAINED_PAT" \
  -H "X-GitHub-Api-Version: 2022-11-28" \
  -H "Content-Type: application/json" \
  -d '{"ref":"main"}' \
  https://api.github.com/repos/leemgs/used-notifier/actions/workflows/daangn-alert.yml/dispatches
```

응답 첫 줄이 `HTTP/2 204`이면 정상입니다.

---

## 3. cron-job.org 에서 5분마다 실행 설정

> [!IMPORTANT]
> 놓치기 쉬운 두 곳: **Request method를 POST로 바꾸기**(기본값 GET)와 **Authorization 헤더의 `Bearer ` 접두어**.

| ☐ | 항목 | 넣을 값 |
|:-:|---|---|
| ☐ | Title | 예) `used-notifier 5분 트리거` |
| ☐ | URL | `…/repos/leemgs/used-notifier/actions/workflows/daangn-alert.yml/dispatches` |
| ☐ | Schedule | Every 5 minutes 또는 `*/5 * * * *` |
| ☐ | Method | POST |
| ☐ | Headers | `Authorization` · `Accept` · `X-GitHub-Api-Version` · `Content-Type` |
| ☐ | Body | `{"ref":"main"}` |
| ☐ | Notifications (선택) | 실패 시 이메일 |
| ☐ | Save → Test run | 204 확인 |

1. [cron-job.org](https://cron-job.org) 로그인 → **Create cronjob**.
2. **Title**: 예) `used-notifier 5분 트리거`
3. **URL**: 아래 주소를 그대로 입력
   ```
   https://api.github.com/repos/leemgs/used-notifier/actions/workflows/daangn-alert.yml/dispatches
   ```
4. **Execution schedule**:
   - **Every 5 minutes**를 선택하거나, **User-defined / Expert mode**에서
     ```
     */5 * * * *
     ```
     를 입력합니다.
   - 시간대(Timezone)는 `Asia/Seoul`로 두어도 되며, 5분 간격이라 동작에는 영향이 없습니다.
5. **Request method**: **POST** 로 변경 (cron-job.org 기본값은 GET이라 반드시 바꿔야 합니다.)
6. **Headers**(Custom headers) 4개 추가:

   | 이름 | 값 |
   |---|---|
   | `Authorization` | `Bearer github_pat_여기에_복사한_토큰` |
   | `Accept` | `application/vnd.github+json` |
   | `X-GitHub-Api-Version` | `2022-11-28` |
   | `Content-Type` | `application/json` |

7. **Request body**: `POST` 본문에 아래를 입력
   ```json
   {"ref":"main"}
   ```
8. **Notifications**(선택): 실패했을 때 이메일 알림을 켜 두면 토큰 만료/권한 문제를 바로 알 수 있습니다.
9. **Save** 후 **Test run**을 눌러 실행합니다.
   - 응답이 **204**이면 성공입니다.
   - GitHub 저장소의 **Actions** 탭에서 방금 시작된 `당근마켓 신규 매물 알림` 실행을 확인할 수 있습니다.

---

## 4. 문제 해결

```mermaid
flowchart TD
    R{"Test run 응답 코드"} -->|"204"| OK{"Actions 탭에 실행이 보이나?"}
    OK -->|"예"| DONE["✅ 완료"]
    OK -->|"아니오"| ACT["워크플로가 Active인지 확인, 몇 초 기다리기"]
    R -->|"401"| E401["PAT 오타 · 만료 · Bearer 접두어 누락"]
    R -->|"403"| E403["Actions Read and write 권한 · 저장소 선택 확인"]
    R -->|"404"| E404["저장소명 · 워크플로 파일명 · 토큰 접근 권한 확인"]
    R -->|"422"| E422["본문 ref main 확인"]
```

| 응답/증상 | 원인과 해결 |
|---|---|
| `401 Unauthorized` | PAT 값 오타, 만료, `Bearer ` 접두어 누락 |
| `403 Forbidden` | Fine-grained PAT에 `Actions: Read and write` 권한이 없거나 저장소가 `leemgs/used-notifier`로 선택되지 않음 |
| `404 Not Found` | 저장소명/워크플로 파일명 오타(`daangn-alert.yml`), 또는 토큰이 해당 저장소에 접근 권한 없음 |
| `422 Unprocessable Entity` | `ref`가 없거나 존재하지 않는 브랜치(본문에 `{"ref":"main"}` 확인) |
| 204인데 실행이 안 보임 | Actions 탭에서 `당근마켓 신규 매물 알림` 워크플로가 **Active** 상태인지 확인, GitHub 반영에 몇 초 걸릴 수 있음 |

- **30분 이내 긴급 나눔**은 이메일 제목과 최상단 `[⚡ 30분 이내 긴급 나눔]` 섹션에 표시됩니다.
  5분 트리거로 실행 주기가 짧아질수록 나눔 매물을 놓칠 확률이 줄어듭니다.
- 토큰이 노출되었다고 판단되면 GitHub에서 해당 PAT를 즉시 **Revoke**하고 cron-job.org 헤더를 새 값으로 교체하세요.
