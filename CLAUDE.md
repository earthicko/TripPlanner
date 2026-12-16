# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## 소통
- 사용자와의 대화와 보고는 모두 한국어 존댓말로, 정중하게 한다. 사용자의 질문이나 전제를 지적·훈계하는 말투("짚을 점이 있다" 등)를 쓰지 않는다.

## 커밋 규칙
- 커밋은 사용자가 요청할 때만 한다.
- 제목은 `<Prefix>: <요약>` 형식으로 쓴다. 요약은 한국어로 50자 안팎, 끝에 마침표를 찍지 않는다.
  - 예: `Feat: 스카이스캐너 가져오기 추가`, `Fix: 스카이스캐너 총액을 1인 가격으로 계산하던 문제 수정`
- 제목 아래 한 줄을 비우고, 본문에 무엇을 왜 바꿨는지 적는다. 본문은 필요할 때만 쓴다.
- 커밋 하나에는 성격이 같은 변경만 담는다. 성격이 다른 변경이 섞여 있으면 커밋을 나눈다.

| Prefix | 용도 |
| --- | --- |
| `Feat` | 새 기능 |
| `Fix` | 버그 수정 |
| `Refactor` | 동작 변화 없는 코드 구조 개선 |
| `Perf` | 성능 개선 |
| `Style` | 포맷·세미콜론 등 동작과 무관한 코드 스타일 변경 |
| `Design` | UI·CSS 등 화면 디자인 변경 |
| `Test` | 테스트 추가·수정 |
| `Docs` | 문서(README, CLAUDE.md, 주석) 변경 |
| `Build` | 빌드 설정, 의존성 추가·변경 (package.json 등) |
| `Chore` | 그 밖의 잡일 (설정 파일, 스크립트, .gitignore 등) |
| `Revert` | 이전 커밋 되돌리기 |

## 환경
- Node 22는 nvm으로 설치되어 있고 `.bashrc`에 등록되지 않았다. Bash 명령 앞에 `export PATH=$HOME/.nvm/versions/node/v22.24.0/bin:$PATH`가 필요하다.
- WSL2(Ubuntu). 사용자는 Windows의 Firefox로 `http://localhost:3000`에 접속한다.

## 명령
```bash
npm run dev                      # 개발 서버
npm run build && npm start       # 운영 모드 (사용자가 주로 쓰는 방식)
npm test                         # Vitest 전체 (TRIP_DB=":memory:"로 실행됨)
npx vitest run tests/import.test.ts        # 파일 하나
npx vitest run -t "스카이스캐너"            # 이름으로 테스트 하나
npm run typecheck                # tsc --noEmit
npx eslint src tests scripts
npm run extension:lint           # web-ext lint (Firefox 확장)
```
변경 후 확인 순서: typecheck → eslint → vitest → `next build`. 확장을 바꿨다면 `extension:lint`와 `node --check extension/*.js`도 실행한다.

환경 변수: `TRIP_DB`(기본 `data/trip.db`), `LOG_LEVEL`(기본 info), `CRAWL_DEBUG=1`(숙소 크롤링 원본을 `data/debug/`에 저장), `CRAWL_HEADFUL=1`.

## 아키텍처
여행 계획 웹앱. Next.js 15 App Router 하나로 화면과 API를 모두 제공하고, 로컬 SQLite(better-sqlite3 + Drizzle)에 저장한다. 계획 하나는 4단계 탭(기본 정보 → 항공권 → 숙소 → 결과)으로 편집한다.

### 데이터 수집은 소스마다 방식이 다르다
- **항공권(네이버 항공권, 스카이스캐너): Firefox 확장으로 가져오기.** 서버는 이 사이트들을 크롤링하지 않는다.
  1. 앱에서 "○○에서 열기"를 누르면 `POST /api/plans/[id]/import-session`이 가져오기 세션(30분)을 만들고, 계획 조건으로 만든 검색 URL(`naverUrl`/`skyscannerUrl`)을 새 탭에 연다.
  2. `extension/background.js`가 `webRequest.filterResponseData`로 검색 API 응답을 페이지에 그대로 넘기면서 사본을 모아 `POST /api/import`로 보낸다. 요청에는 `X-TripPlanner-Extension: 1` 헤더가 필요하고, CORS는 `moz-extension://` 출처만 허용한다.
  3. `src/lib/flightImport.ts`는 다음 순서로 처리한다.
     - 페이지 URL을 `parseSearchUrl`로 해석한다.
     - 활성 세션을 찾고, 없으면 조건이 같은 계획을 찾는다.
     - 조건이 다르면 409와 사유를 돌려준다.
     - 맞으면 `parseNaver`/`parseSkyscanner`로 변환해 저장한다. 세션의 첫 가져오기는 기존 결과를 교체하고, 이후는 id 기준으로 병합한다. 원본은 `data/debug/import-<source>-latest.json`에 남는다.
  4. 화면(`FlightImportPanel`)은 세션이 열려 있는 동안 목록을 주기적으로 다시 불러온다.
- **숙소(Booking.com, Airbnb): 서버에서 Playwright(Chromium)로 자동 크롤링.**
  - `src/lib/search.ts`의 `refreshStays`가 실행한다.
  - `src/lib/rateLimit.ts`가 `crawl_runs` 테이블로 사이트별 1분에 한 번을 강제한다. 이 제한은 모든 계획이 공유한다.
- 캡차나 봇 차단을 우회하는 기능은 넣지 않는다(사용자와 합의한 원칙).

### 파서와 가격 규칙 (`src/lib/crawl/`)
- 파서는 순수 함수이고, `tests/fixtures/`의 실제 응답 일부로 테스트한다.
- **네이버**: SSE(`data:` 줄) 응답이다. 운임은 `fareType` "A01"(일반 성인, 세금 포함)을 쓴다. Playwright로 받은 본문이 깨지는 문제(mojibake)는 `repairMojibake`로 복구한다.
- **스카이스캐너**: `price.raw`는 **검색 인원 전체 총액**이다. `totalPrice`는 그 값을 그대로 쓰고, `pricePerPerson`은 인원으로 나눈 반올림 값이다. `computeCost`는 총액과 1인가×인원의 차이가 인원 수(원) 이하이면 총액을 쓴다.
- **숙소 가격**: 1인 1박 가격 = 방 가격 합 ÷ 총인원. 인원 문자열 `"2,4"`는 방마다의 인원이다(`src/lib/rooms.ts`).
- 선택한 항공권·숙소는 선택 당시 값으로 계획에 복사해 저장한다. 그래서 결과를 다시 받아도 선택은 남는다.

### 서버 공통
- **DB**: 테이블은 `src/lib/db/index.ts`의 `BOOTSTRAP_SQL`로 만든다. 스키마를 바꿀 때는 `schema.ts`와 이 SQL을 함께 고친다. 마이그레이션 도구는 쓰지 않는다.
- **API**: 라우트 핸들러는 `withLog()`(`src/lib/apiLog.ts`)로 감싸 요청 한 줄 로그를 남긴다. 주기적으로 반복되는 GET은 `{quietGet:true}`로 debug 수준에 남긴다.
- **로그**: `src/lib/log.ts`를 쓴다. `console.*`는 직접 쓰지 않는다.
- **순환 import 방지**: 검색 조건 계산(`flightQueryFor`/`stayQueryFor`)은 `src/lib/queries.ts`에 있다. `search.ts`와 `flightImport.ts`가 둘 다 쓰기 때문에 분리해 두었다.
- **서버 시작 로그**: `src/instrumentation.ts`가 서버 시작 시 DB를 열고 시작 로그를 남긴다.

### Firefox 확장 (`extension/`, Manifest V2)
- 임시 설치(`about:debugging` → "임시 부가 기능 로드")로 쓴다. 확장 파일을 바꾸면 사용자가 "다시 로드"를 눌러야 반영된다.
- 순수 로직은 `extension/lib.js`(전역 `TripLib`, Node에서는 `require`)에 모아 두고 Vitest로 테스트한다.
  - 브라우저 API를 객체 메서드로 부르면 안 된다. 예를 들어 `{set: setTimeout}`처럼 넘겨 호출하면 Firefox에서 TypeError가 난다. 이 문제는 Node 테스트에서 드러나지 않는다.
- 가로챌 API URL은 `lib.js`의 `API_PATTERNS`에 있다. 사이트 구조가 바뀌면 이곳과 파서를 고친다.
- `app-bridge.js`가 앱 페이지에 `data-tripplanner-ext="1"`을 단다. 이 표식이 없으면 앱이 설치 안내를 보여 준다.
