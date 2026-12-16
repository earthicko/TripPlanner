# TripPlanner

여행 계획을 만들고 관리하는 반응형 웹앱입니다. 방 단위 인원, 일정, 공항을 입력하고, 항공권과 숙소를 크롤링해 고른 뒤, 1인당 정산 금액을 표로 확인합니다.
모든 계획은 로컬 SQLite DB(`data/trip.db`)에 저장됩니다.

> 개인 로컬 사용 전용입니다. 아래 [리스크](#리스크)를 먼저 읽어 주세요.

## 기능

| 단계 | 내용 |
| --- | --- |
| 0. 계획 관리 | 계획 생성, 목록, 열기(편집), 삭제. 편집 내용은 자동 저장됩니다. |
| 1. 기본 입력 | 인원(`6`, `2,4`, `2,2,2`처럼 방별 인원을 쉼표로 구분), 달력으로 출국일·귀국일 지정, 출발·도착 공항 IATA 코드(자동완성) |
| 2. 항공권 | 출국편·귀국편 이륙 시간대를 지정해 왕복 항공권 목록을 보고 하나를 선택. 네이버 항공권과 스카이스캐너에서 **사용자가 직접 검색한 결과를 Firefox 확장 프로그램으로 가져옵니다** |
| 3. 숙소 | 지도(Leaflet + OpenStreetMap)에서 목표 지점 선택, 최대 거리, 1인 1박 가격대. Booking.com과 Airbnb 크롤링 |
| 4. 결과 | 총 합계, 1인당(1/N, 원 단위 올림), 항목별 금액, 1인 부담액 중 항목별 비중 표 |

### 1인 1박 가격 계산
`(방별 1박 가격의 합) ÷ 총원 ≤ 가격대`인 숙소만 표시합니다.
예를 들어 인원이 `2,4`이고 4인실이 20만 원, 2인실이 10만 원이면 30만 원 ÷ 6명 = 1인 5만 원입니다. 가격대가 4만 원이면 이 숙소는 제외됩니다.

- **Booking.com**: 방 크기(2인, 4인 등)마다 "객실 1개" 조건으로 따로 검색합니다. 모든 방 크기 검색에 나온 숙소만 남기고, 그 숙소의 방 가격을 더합니다.
- **Airbnb**: 방 단위가 아닌 집 전체 단위로 예약하므로 "총원 수용 + 침실 수 ≥ 방 개수" 조건으로 검색합니다. 숙소의 총액을 박 수로 나눠 1박 가격으로 씁니다.

## 실행

Node.js 22 이상이 필요합니다.

```bash
npm install
npx playwright install chromium        # 숙소(Booking.com·Airbnb) 크롤링용 브라우저
# Linux/WSL에서 Chromium 실행에 필요한 시스템 라이브러리 (sudo 필요)
sudo apt-get install -y libnss3 libnspr4 libasound2t64   # 또는: sudo npx playwright install-deps chromium

npm run build && npm start             # http://localhost:3000
# 개발 모드: npm run dev
```

| 환경 변수 | 설명 |
| --- | --- |
| `TRIP_DB` | DB 파일 경로 (기본 `data/trip.db`) |
| `LOG_LEVEL` | `debug` / `info`(기본) / `warn` / `error` |
| `CRAWL_DEBUG=1` | 숙소 크롤링 원본 응답을 `data/debug/`에 저장합니다. 사이트 구조가 바뀌었을 때 파서를 고치는 데 씁니다. |
| `CRAWL_HEADFUL=1` | 숙소 크롤링을 브라우저 창을 띄워 실행합니다. 화면이 있어야 하고, 캡차를 자동으로 풀지는 않습니다. |

테스트: `npm test` (Vitest). 크롤러 파서는 `tests/fixtures/`의 실제 응답 일부(2026-12 수집)로 검사합니다. 확장 검사: `npm run extension:lint`.

## 로그
`npm start` 출력에 INFO 로그가 한 줄씩 찍힙니다.

```
2026-12-16 23:14:14.728 INFO  [server] TripPlanner 시작 logLevel=info crawlDebug=false node=v22.24.0
2026-12-16 23:14:14.733 INFO  [db] SQLite 준비 완료 file=/…/data/trip.db plans=3
2026-12-16 23:14:17.561 INFO  [import] 가져오기 세션 시작: 네이버 항공권 plan=… session=1
2026-12-16 23:14:17.636 INFO  [import] 확장 프로그램 데이터 수신 source=naver bodies=1 kb=2210 page="https://flight.naver.com/…"
2026-12-16 23:14:17.642 INFO  [import] 네이버 항공권 200건 저장 plan="도쿄" total=200 replaced=true
2026-12-16 23:14:17.642 INFO  [http] POST /api/import status=200 ms=7
```

| 범위 | 내용 |
| --- | --- |
| `server`, `db` | 서버 시작, DB 경로·계획 수 |
| `http` | API 요청마다 메서드·경로·상태·소요 시간. 화면이 주기적으로 다시 불러오는 GET(항공권 목록, 공항 자동완성)은 `debug` 수준 |
| `plan` | 계획 생성·수정(바뀐 필드 이름)·삭제 |
| `import` | 항공권 가져오기 세션, 확장 데이터 수신, 저장 건수, 거부 사유 |
| `crawl` | 숙소 크롤링 시작·완료(건수·소요 시간)·1분 제한·차단·오류 |

## 항공권: Firefox 확장 프로그램으로 가져오기
네이버 항공권과 스카이스캐너는 자동 크롤링 대신 **사용자가 Firefox로 직접 검색한 결과**를 가져옵니다. 직접 만든 확장 프로그램(`extension/`)이 이 일을 합니다.

### 동작 방식
1. 앱의 항공권 단계에서 **"네이버 항공권에서 열기" / "스카이스캐너에서 열기"**를 누릅니다. 앱의 조건(구간·날짜·인원)으로 검색한 사이트가 새 탭에 열리고, 앱은 30분 동안 결과를 기다립니다.
2. 결과가 화면에 나타나면 확장 프로그램이 그 페이지가 받은 검색 결과 응답의 **사본**을 앱(`POST /api/import`)으로 보냅니다.
   - 네이버: `flight-api.naver.com/flight/international/searchFlights`
   - 스카이스캐너: `www.skyscanner.co.kr/g/…`
   - Firefox의 `webRequest.filterResponseData`로 응답을 페이지에 그대로 전달하면서 복사하므로, 사이트의 동작은 바뀌지 않습니다.
3. 페이지 오른쪽 아래에 "TripPlanner · N건 저장" 같은 알림이 뜨고, 앱의 목록이 자동으로 갱신됩니다.
4. 캡차가 나오면 직접 풀면 됩니다. 사이트에서 날짜·인원 등을 바꾸면 계획과 맞지 않아 저장하지 않고 이유를 보여 줍니다.

### 설치 (임시 설치)
1. Firefox 주소창에 `about:debugging#/runtime/this-firefox`를 입력합니다.
2. "임시 부가 기능 로드…"를 누르고 `extension/manifest.json`을 고릅니다.
   - WSL에 있는 저장소는 Windows 파일 선택 창에서 `\\wsl.localhost\Ubuntu\home\<사용자>\…\TripPlanner\extension`으로 열 수 있습니다.
   - 열리지 않으면 Windows 폴더로 복사합니다: `npm run extension:export -- /mnt/c/Users/<이름>/TripPlanner-extension`
3. **Firefox를 다시 시작하면 1~2를 다시 해야 합니다.** 확장이 로드되지 않으면 앱의 항공권 단계에 안내가 표시됩니다.
4. 앱 주소가 `http://localhost:3000`이 아니면 `about:addons` → TripPlanner → 설정에서 바꿉니다("연결 테스트"로 확인).

최근에 받은 원본은 소스별로 `data/debug/import-<source>-latest.json`에 저장됩니다. 파서 확인용이며 매번 덮어씁니다.

## 숙소 크롤링 정책
- **사이트마다 1분에 한 번**만 크롤링합니다. 모든 계획이 이 제한을 공유하며, 기준은 `crawl_runs` 테이블에 기록됩니다. 제한 중에는 갱신 버튼에 남은 시간이 표시되고, API는 `429`를 돌려줍니다.
- 한 소스가 실패하거나 차단되어도 다른 소스의 결과는 그대로 보여줍니다. 실패한 소스에는 원본 사이트 검색 링크를 띄웁니다.
- 마지막으로 성공한 결과는 DB에 캐시됩니다. 거리·가격 조건을 바꿀 때는 다시 크롤링하지 않고 캐시를 다시 걸러냅니다.
- 선택한 항공권과 숙소는 선택 당시 값으로 계획에 저장되어, 다시 갱신해도 사라지지 않습니다.
- 캡차나 봇 차단을 우회하는 기능은 넣지 않았습니다.

## 소스별 동작 현황 (2026-12-16)

| 소스 | 방식 | 상태 |
| --- | --- | --- |
| 네이버 항공권 | Firefox 확장 | 서버 쪽 처리(파싱·저장)는 실제 응답 fixture로 검증했습니다. 실제 Firefox에서의 확장 동작은 사용자 확인이 필요합니다. 일반 성인 운임(A01, 세금·유류할증료 포함)을 쓰고, 특정 카드 결제 조건 운임은 쓰지 않습니다. |
| 스카이스캐너 | Firefox 확장 | ✅ 동작 (2026-12-16 확인). 응답의 `price.raw`는 **검색 인원 전체 총액**이라 인원으로 나눠 1인 가격을 구하고, 합계에는 사이트 총액을 그대로 씁니다. |
| Booking.com | 자동 크롤링 | ✅ 동작. 검색 결과의 상태 JSON과 GraphQL 응답에서 좌표와 숙박 총액(KRW)을 읽습니다. |
| Airbnb | 자동 크롤링 | ✅ 동작. 검색 페이지의 상태 JSON에서 좌표와 총액(할인가 우선)을 읽습니다. |

## 리스크
1. **이용약관**: 네 사이트 모두 약관에서 자동 수집을 금지합니다. 1분 제한과 개인 사용으로 부담을 줄였을 뿐, 법적 위험이나 계정·IP 차단 위험은 남아 있습니다. 공개 서버에 배포하지 마세요.
2. **봇 차단**: 항공권은 사용자가 직접 보는 페이지의 데이터를 쓰므로 자동 크롤링보다 차단 위험이 훨씬 낮습니다. 다만 약관상 "자동 수집"으로 해석될 여지는 남습니다. 숙소 자동 크롤링은 언제든 차단될 수 있습니다.
3. **구조 변경**: 이 앱은 각 사이트의 내부 API와 페이지 구조에 의존합니다. 구조가 바뀌면 해당 소스가 "결과 0건"이나 오류를 냅니다.
   - 항공권: API 주소가 바뀌면 `extension/lib.js`의 `API_PATTERNS`를, 응답 형식이 바뀌면 `src/lib/crawl/naverFlight.ts`·`skyscanner.ts`의 파서를 고칩니다. `data/debug/import-*-latest.json`을 참고하세요.
   - 숙소: `CRAWL_DEBUG=1`로 받은 응답을 보고 `src/lib/crawl/booking.ts`·`airbnb.ts`를 고칩니다.
4. **가격 정확도**: 크롤링 시점의 표시 가격입니다. Booking은 "추가 요금이 발생할 수 있습니다"라고 표시하며 세금·수수료가 빠져 있을 수 있습니다. Booking에서 방 크기별 가격을 합한 값은 실제로 그 객실 조합을 함께 예약할 수 있다는 보장이 없습니다. 예를 들어 `2,2,2`는 2인실 1개의 가격을 3번 더한 값입니다. 항공 가격은 성인 기준이며 환율 변환은 하지 않습니다.
5. **확장 임시 설치**: Firefox를 다시 시작할 때마다 다시 로드해야 합니다. 영구 설치하려면 Mozilla 비공개(unlisted) 서명이 필요합니다.
6. **장소 검색**: 지도 위 장소 검색은 OpenStreetMap Nominatim을 사용자의 브라우저에서 직접 호출합니다(검색 버튼을 누를 때 1회).

## 구조
```
src/app/            페이지와 API 라우트 (/api/plans, /api/plans/[id]/flights|stays|import-session, /api/import, /api/health, /api/airports)
src/components/     UI (PlanEditor, BasicInfoForm, FlightSearch, StaySearch, MapPicker, ResultSummary)
src/lib/            rooms·geo·cost(순수 로직), plans(CRUD), rateLimit, search(크롤링 실행·필터)
src/lib/crawl/      사이트별 파서. 숙소는 Playwright 구동부 포함
src/lib/flightImport.ts  확장이 보낸 항공권 결과 처리 (검색 주소 해석, 세션 연결, 저장)
src/lib/log.ts      INFO 로그
extension/          Firefox 확장 (manifest V2, background.js가 응답 사본을 앱으로 전송)
src/data/airports.json  OurAirports 공개 데이터에서 뽑은 공항 목록 (주요 공항은 한글명 포함)
```
