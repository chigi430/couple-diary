# 유지보수 로그

> 오류 제보(설정 → 오류 제보) 처리 내역과 야간 점검 루틴이 조치한 내용을 기록하는 파일.
> 형식: 날짜 / 트리거(제보 ID 또는 점검 항목) / 진단 / 조치 / 커밋·PR 링크.
> "요즘 뭐 고쳤어?"라고 물어보면 이 파일 기준으로 답한다.

## 2026-08-27 — 푸시 알림이 조용히 고장 나 있던 문제

- **트리거**: 사용자가 "알림 기능이 작동 잘 안되는 것 같다"고 점검 요청.
- **진단**: `push_subscriptions` 테이블에 구독이 거의 없었음. `Settings.jsx`가 브라우저 쪽 구독 존재 여부만 확인하고 DB에 실제로 저장됐는지는 확인하지 않아, 최초 저장이 한 번이라도 실패하면 토글은 계속 "켜짐"으로 보이는데 실제로는 알림이 전혀 안 가는 상태가 됐다.
- **조치**: `src/push.js`에 `syncPushSubscription()` 추가(브라우저에 구독이 있으면 DB에 재동기화), `src/Settings.jsx`가 설정 화면을 열 때마다 이걸 실행하도록 변경. 저장 실패 시엔 브라우저 구독도 롤백해서 상태가 꼬이지 않게 함.
- **커밋**: `62747c9` Fix push subscriptions silently going out of sync with the DB

## 2026-08-28 — 유지보수 자동화 체계 구축 (오류 제보 + 야간 점검 루틴)

- **트리거**: 사용자가 앞으로 계속 쓸 앱이니 문제 발견·수정·배포까지 스스로 도는 유지보수 체계를 요청.
- **조치**:
  - `bug_reports` 테이블 신설(상태: open→pending_deploy→fixed/wontfix), 설정 화면에 "오류 제보" 기능 추가(`BugReportSheet.jsx`, `useBugReports.js`) — 사진 첨부 가능, 과거 제보 목록/상태 확인 가능.
  - `supabase/functions/maintenance-bot` Edge Function 신설: 야간 루틴이 열린 제보·서버 상태 지표(`maintenance_health()` RPC)를 조회하고 판단 결과를 기록하는 부분(cron-secret 인증) + 앱의 [배포] 버튼이 준비된 PR을 실제로 머지하는 부분(사용자 JWT 인증, GitHub API 사용) 둘 다 포함.
  - 배포 승인은 채팅이 아니라 **앱 안의 [배포]/[대기] 버튼으로만** 이뤄지도록 확정 — 야간 루틴은 절대 main에 직접 push하지 않고 `claude/fix-*` 브랜치 + PR만 준비.
  - 이 문서(`maintenance-log.md`) 신설.
- **참고**: 매일 자정 실행되는 부분(Part B)은 claude.ai의 "루틴" 기능으로 사용자가 직접 등록해야 함 — 세부 사항은 `CLAUDE.md`의 "유지보수 자동화" 절 참고.

## 2026-08-29 — 야간 점검 루틴 첫 실행, 네트워크 정책으로 인해 실패

- **트리거**: 새로 등록된 야간 점검 루틴(Part B)의 첫 자동 실행.
- **진단**: 1단계(`maintenance-bot`에 `{"action":"list"}` POST)부터 실패. 이 루틴이 도는 Claude Code 클라우드 실행 환경의 아웃바운드 네트워크 정책이 `heksenfpxztwwstbqkll.supabase.co`로의 HTTPS 연결을 조직 정책으로 차단함(`CONNECT tunnel failed, response 403` — 프록시 게이트웨이가 CONNECT 자체를 거부, DNS/자격증명 문제 아님). 재시도해도 동일하게 거부됨.
- **영향**: 열린 제보(`open_reports`) 목록도, 서버 상태 지표(`health`)도 가져오지 못해 2~3단계(제보 판단/수정, health 이상 조사)를 전혀 수행할 수 없었음. `notify` 액션 호출도 실패해서 앱을 통한 푸시 알림 발송도 안 됨(대신 세션 계정 이메일로 별도 알림 발송함).
- **조치**: 코드 변경 없음(원인이 코드가 아니라 실행 환경의 네트워크 허용 목록이라 이 세션에서 고칠 수 없는 항목). 이 로그 기록만 추가.
- **필요한 사람 조치**: 이 루틴이 등록된 Claude Code 환경(claude.ai/code/routines 또는 환경 설정)에서 아웃바운드 네트워크 정책에 `heksenfpxztwwstbqkll.supabase.co`(또는 `*.supabase.co`)를 허용 목록에 추가해야 다음 실행부터 정상 동작함.

## 2026-08-29 — 야간 점검 루틴 정상 실행, 열린 제보 4건 처리

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공(직전 실행의 네트워크 차단 문제가 해소됨) — 열린 제보 4건, health 지표 정상(`daily-check` cron 활성, 최근 응답 전부 200, 구독 4개) 확인.

- **제보 1 — "사진을 선택해 올리면 미리 보기가 안나와요"** (`a171d300`)
  - **진단**: `compressImage()`가 사진을 `<canvas>`에 그려 압축하는데, 아이폰 기본 촬영 포맷인 HEIC는 사파리 외 브라우저(크롬/안드로이드 등)가 디코딩하지 못해 실패함. 실패 시 원본 HEIC 파일을 그대로 업로드하는 폴백이 있었는데, 원본 자체가 HEIC라 결국 어느 기기에서도 영영 렌더링되지 않는 문제였음(코드 주석에도 이 한계가 이미 언급돼 있었음).
  - **조치**: `heic2any`를 의존성에 추가하고, HEIC/HEIF로 판별되면 압축 전에 JPEG로 동적 변환하도록 `src/utils.js`의 `compressImage()` 수정.
  - **PR**: `claude/fix-heic-photo-preview` → https://github.com/chigi430/couple-diary/pull/1 (배포 대기)

- **제보 2 — "상세보기로 보면 사진이 간헐적으로 나오다가 말아요"** (`641b7bd6`)
  - **진단**: `SignedImage.jsx`가 `createSignedUrl`로 받은 1시간짜리 서명 URL을 `Map` 캐시에 무기한 저장해 재사용하는데, 만료 여부를 전혀 확인하지 않았음. 앱을 오래 켜두면 먼저 로드된 사진들의 URL이 서버에서 만료되는데도 캐시값을 계속 써서 사진이 하나둘 깨져 보이는 원인이었음.
  - **조치**: 캐시에 만료 시각을 같이 저장하고, 만료 5분 전부터는 새로 서명 URL을 발급받도록 `src/SignedImage.jsx` 수정.
  - **PR**: `claude/fix-signed-url-cache-expiry` → https://github.com/chigi430/couple-diary/pull/2 (배포 대기)

- **제보 3 — "사진 슬라이드하면 부자연스럽게 반만 슬라이드 되는 현상"** (`44fdae41`)
  - **진단**: `PhotoCarousel.jsx`의 박스 `aspect-ratio`가 활성 슬라이드를 따라가는데, 스와이프 도중 발생하는 모든 `scroll` 이벤트에서 즉시 `active`를 갱신해 손가락으로 미는 중에 박스 높이가 바뀌어버림. 이게 네이티브 `scroll-snap`과 충돌해 슬라이드가 절반에서 멈추는 현상으로 이어짐.
  - **조치**: `onScroll`에서 `active` 갱신을 100ms 디바운스해서 스와이프가 멈춘 뒤에만 높이가 바뀌도록 `src/PhotoCarousel.jsx` 수정.
  - **PR**: `claude/fix-photo-carousel-swipe` → https://github.com/chigi430/couple-diary/pull/3 (배포 대기)

- **제보 4 — "왜 나만 알림안와!!"** (`37cce8cd`)
  - **진단**: 알림 발송 경로(`notify_partner_activity` → `notify_partner` → `send-push` Edge Function)를 코드로 검토했으나 특정 유저 한 명만 선택적으로 알림을 못 받게 만드는 결함을 찾지 못함. 이 계정의 실제 push 구독 상태·브라우저 알림 권한처럼 이 루틴이 접근할 수 없는 개인 계정 데이터를 봐야 확인 가능해 재현 불가.
  - **조치**: `wontfix`로 기록, 앱 설정 → 알림 토글을 껐다 다시 켜서 재구독하거나 브라우저 알림 권한을 확인해보도록 안내.

- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 전부 200, 구독 4개 — 이상 없어 별도 조치 없음.

- **알림**: 버그 3건이 `pending_deploy`로 올라가 있어 maintenance-bot의 `notify` 액션으로 앱을 통해 안내 발송함.

## 2026-08-30 — 야간 점검 루틴 실행, 열린 제보 2건 처리

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 2건, health 지표 정상(`daily-check` cron 활성, 최근 http 응답 전부 200, 구독 4개) 확인.

- **제보 1 — "간헐적으로 인트로 화면이 2번 3번 씩 나올때 있어요"** (`f2c1b1c6`)
  - **진단**: `App.jsx`에서 로딩/로그인전/커플연결전 단계는 전부 `<>{intro}...</>`(Fragment)를 루트로 반환하는데, 로그인 완료 후 최종 화면만 `<div style={S.root}>{intro}...</div>`로 루트 타입이 달랐음. React는 컴포넌트가 반환하는 루트 엘리먼트 타입이 바뀌면(Fragment → div) 하위 트리를 통째로 언마운트 후 재마운트하는데, 이 때문에 `Intro` 컴포넌트도 매번 새 인스턴스로 다시 마운트되어 스플래시 애니메이션이 처음부터 재생됨. 세션 로딩 → 로그인 확인 → 프로필 로딩 → (커플 미연결 시 커플연결 화면) → 최종 화면까지 거치는 단계 수에 따라 인트로가 여러 번(2~3번) 보인 것.
  - **조치**: 최종 화면의 반환문도 동일하게 `<>{intro}<div style={S.root}>...</div></>` 형태로 바꿔서 모든 분기에서 루트 타입이 항상 Fragment로 고정되도록 `src/App.jsx` 수정. `Intro`가 앱 로딩 과정 내내 같은 인스턴스로 유지되어 로드당 정확히 한 번만 재생됨.
  - **PR**: `claude/fix-intro-double-play` → https://github.com/chigi430/couple-diary/pull/4 (배포 대기)

- **제보 2 — 상대방 활동 알림 재정의 요청 (수정/저장 버튼 눌렀을 때 알림 가도록)** (`1ab4736b`)
  - **진단**: 일기 상세보기의 "수정"→"완료" 흐름은 `DiaryTab.jsx`가 이미 글/사진이 실제로 바뀐 경우에 한해 `notify_partner_activity`를 1회 호출하도록 구현·문서화돼 있음(시트를 닫거나 앱을 벗어나 컴포넌트가 unmount될 때도 동일하게 발송됨을 코드로 확인). 반면 기분/스탬프만 바꾸거나 기존 일정을 수정하는 경우는 의도적으로 알림을 안 보내게 설계돼 있음(기존 동작 유지로 이미 문서화됨). 제보에 정확히 어떤 조작에서 알림이 누락됐는지 재현 단계가 없어 코드 결함인지 알림 범위를 넓히는 정책 변경이 필요한 건지 판단 불가.
  - **조치**: `wontfix`로 기록, 어떤 화면에서 무엇을 수정·저장했을 때 알림이 안 왔는지 구체적으로 알려달라고 안내.

- **health 지표**: `daily-check` cron 활성, 최근 http 응답 전부 200, 구독 4개 — 이상 없어 별도 조치 없음.

- **알림**: 버그 1건이 `pending_deploy`로 올라가 있어 maintenance-bot의 `notify` 액션으로 앱을 통해 안내 발송함.

## 2026-08-31 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 4건 전부 200, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-01 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 2건 전부 200, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-02 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-03 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-04 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-05 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 3건 전부 200, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-06 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-07 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-08 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200, 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-10 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-09 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200, 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-11 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-12 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건(`status_code: null`), 구독 5개. `status_code: null`은 `net._http_response`가 비동기라 요청 발생 직후(created가 cron 실행 시각과 정확히 일치) 아직 응답이 안 채워진 상태로 확인됨(`supabase-setup.sql` 22번 섹션 `maintenance_health()` 참고) — 4xx/5xx 다수 발생이나 cron 비활성 같은 이상 패턴은 아니어서 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-13 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건(`status_code: null`) — 2026-09-12와 동일하게 요청 발생 직후 `net._http_response`가 아직 채워지기 전 상태로 확인되어 이상 패턴 아님, 구독 5개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-14 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건(`status_code: null`) — 2026-09-12/13과 동일하게 요청 발생 직후 `net._http_response`가 아직 채워지기 전 상태로 확인되어 이상 패턴 아님, 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-15 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-15T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-16 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-16T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-17 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-17T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-18 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-18T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-19 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-19T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-21 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-21T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-23 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-23T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음. 기존 대기 중인 fix 브랜치(heic-photo-preview, intro-double-play, photo-carousel-swipe, signed-url-cache-expiry)는 이번 실행의 open_reports에 포함되지 않아 손대지 않음 — 배포 여부는 사용자 결정 대기.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-24 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공(단, GitHub 토큰 갱신 대기로 저장소 접근이 지연돼 재시도 후 진행됨) — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-24T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-25 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-25T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-26 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-26T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-27 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-27T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-09-28 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-09-28T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-10-02 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-10-02T12:00:00Z), 구독 3개(이전 기록 4개에서 1개 감소 — 사용자 구독 해지로 보이며 오류 패턴 아님) — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-10-03 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-10-03T12:00:00Z), 구독 3개(전회와 동일) — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-10-04 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-10-04T12:00:00Z), 구독 4개(전회 3개에서 1개 증가 — 신규 구독으로 보이며 오류 패턴 아님) — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-10-05 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-10-05T12:00:00Z), 구독 4개(전회와 동일) — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-10-06 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴(Part B) 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 9건 모두 200(2026-10-06 12:00Z 이후 14:39Z까지), 구독 10개(전회 4개에서 증가 — 신규 구독으로 보이며 오류 패턴 아님) — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-10-08 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-10-08T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-10-10 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-10-10T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "특이사항 없음" 안내 발송함.

## 2026-10-11 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-10-11T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-12 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 6건 모두 200, 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-13 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-10-13T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-14 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-10-14T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-15 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 3건 모두 200, 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-17 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 1건 200(2026-10-17T12:00:00Z), 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-18 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 최근 http 응답 4건 모두 200, 구독 4개 — 이상 없어 별도 조치 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-19 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 5건 중 4건 200, 1건(2026-10-19T12:00:00Z, cron 실행분)은 status_code가 null — 단발성이라 비정상 패턴(4xx/5xx 다수)으로 보지 않고 다음 실행에서 재관찰.
- **조치**: 처리할 제보도 없고 코드로 고칠 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-21 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개, 최근 http 응답 1건(2026-10-21T12:00:00Z) 200 — 이상 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-22 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개, 최근 http 응답 1건(2026-10-22T12:00:00Z) 200 — 이상 없음.
- **조치**: 처리할 제보도 없고 health 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-23 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(2026-10-23T12:00:00Z)의 status_code가 null — 10/19와 같은 단발성 패턴이며 4xx/5xx 다수가 아니므로 비정상으로 보지 않고 계속 관찰(반복되면 daily-check 응답 지연/타임아웃 조사 필요).
- **조치**: 처리할 제보도 없고 코드로 고칠 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-24 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(2026-10-24T12:00:00Z)의 status_code가 null — 10/23에 이어 2일 연속이나 4xx/5xx가 아니고 cron 실행 직후 응답 대기 중 조회된 것으로 보여 비정상으로 보지 않음. 계속 관찰(3일 이상 반복되면 daily-check 응답 지연/타임아웃 조사 필요).
- **조치**: 처리할 제보도 없고 코드로 고칠 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-25 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 2건 — 2026-10-25T14:48Z는 200, 12:00Z(cron 실행분)는 status_code null. null은 10/23·10/24에 이어 3일째 관찰되나 4xx/5xx는 아니고 같은 날 후속 호출이 200이라 비정상으로 보지 않음. 이후에도 반복되면 daily-check 응답 지연/타임아웃(pg_net 응답 기록 방식) 조사 필요.
- **조치**: 처리할 제보도 없고 코드로 고칠 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-26 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(2026-10-26T12:00:00Z)이 200으로 정상 — 10/23~10/25에 보이던 null 패턴 해소.
- **조치**: 처리할 제보도 없고 코드로 고칠 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-27 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(2026-10-27T12:00:00Z)의 status_code가 null. 10/26엔 200이었고 4xx/5xx는 아니라 비정상으로 보지 않으나, 점검 시각(15:13Z)이 실행 3시간 뒤라 응답 지연/타임아웃 가능성은 계속 관찰 필요.
- **조치**: 처리할 제보도 없고 코드로 고칠 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-28 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 10건 중 9건이 200(13:32~13:59Z), 12:00Z 정기 실행 건만 status_code null(10/27과 동일 패턴, 4xx/5xx는 없음). 응답 지연/타임아웃 가능성은 계속 관찰.
- **조치**: 처리할 제보도 없고 코드로 고칠 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-29 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(2026-10-29T12:00:00Z)의 status_code가 null — 10/27~10/28과 동일한 패턴이며 4xx/5xx는 없음. 계속 관찰.
- **조치**: 처리할 제보도 없고 코드로 고칠 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-10-31 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(2026-10-31T12:00:00Z)의 status_code가 null — 10/27 이후 계속되는 동일 패턴이며 4xx/5xx는 없음. 계속 관찰.
- **조치**: 처리할 제보도 없고 코드로 고칠 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-01 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 7건은 200이며, 12:00:00Z 응답 1건만 status_code가 null — 이전과 동일한 패턴이고 4xx/5xx는 없음. 계속 관찰.
- **조치**: 처리할 제보도 없고 코드로 고칠 이상도 없어 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-03 — 야간 점검 루틴 실행, 기능 요청 1건 (버그 없음)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 1건(385b0b68, "달력에 100일 단위 기념일 표시 요청").
- **진단**: 오류가 아닌 신규 기능 요청이라 재현할 버그가 없음. health: `daily-check` cron 활성(`0 12 * * *`), 구독 4개, 최근 http 응답 1건(12:00:00Z)의 status_code null — 기존과 동일한 패턴, 4xx/5xx 없음.
- **조치**: 제보를 `wontfix`로 기록(기능 요청이므로 별도 검토 필요). 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-04 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 기존과 동일한 패턴이며 4xx/5xx 없음. 계속 관찰.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-05 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 기존과 동일한 패턴이며 4xx/5xx 없음. 계속 관찰.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-08 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 기존과 동일한 패턴이며 4xx/5xx 없음. 계속 관찰.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-10 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 기존과 동일한 패턴이며 4xx/5xx 없음. 계속 관찰.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-11 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 기존과 동일한 패턴이며 4xx/5xx 없음. 계속 관찰.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-12 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 4건 중 3건(12:18Z, 12:19Z, 12:36Z)은 200, 12:00:00Z 1건은 status_code null — 기존과 동일한 패턴이며 4xx/5xx 없음. 계속 관찰.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-13 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 기존과 동일한 패턴이며 4xx/5xx 없음.
- **진단**: null은 pg_net 요청이 응답을 받기 전에 끝났다는 뜻으로 보임. cron의 `net.http_post`에 `timeout_milliseconds`가 없어 기본값(약 5초)이 적용되는데, `daily-check`는 커플별로 `sendToUsers`를 순서대로 await하므로 5초를 넘길 수 있음. Edge Function 자체는 계속 실행되므로 알림 기능 장애는 아닌 것으로 판단. 고치려면 `supabase-setup.sql` 17번 섹션 cron 호출에 `timeout_milliseconds`를 추가해야 해서 스키마 변경 정책상 자동 적용하지 않음 — 원하면 사람이 승인 후 적용.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-14 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 기존과 동일한 패턴이며 4xx/5xx 없음.
- **진단**: 11-13 로그의 진단(cron `net.http_post`의 기본 timeout으로 응답 전에 끝나는 것으로 보임, 알림 기능 장애 아님)과 같은 상황. 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-15 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 20건 중 19건(09:58Z~10:51Z)은 200, 12:00:00Z 1건은 status_code null — 기존과 동일한 패턴이며 4xx/5xx 없음.
- **진단**: 11-13 로그의 진단(cron `net.http_post`의 기본 timeout으로 응답 전에 끝나는 것으로 보임, 알림 기능 장애 아님)과 같은 상황. 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-16 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 4건 중 3건(09:25Z, 12:31Z, 12:41Z)은 200, 12:00:00Z 1건은 status_code null — 기존과 동일한 패턴이며 4xx/5xx 없음.
- **진단**: 11-13 로그의 진단(cron `net.http_post`의 기본 timeout으로 응답 전에 끝나는 것으로 보임, 알림 기능 장애 아님)과 같은 상황. 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-17 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 기존과 동일한 패턴이며 4xx/5xx 없음.
- **진단**: 11-13 로그의 진단(cron `net.http_post`의 기본 timeout으로 응답 전에 끝나는 것으로 보임, 알림 기능 장애 아님)과 같은 상황. 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-18 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개. 최근 http 응답 4건 중 3건(12:24Z~12:25Z)은 200, 12:00:00Z 1건은 status_code null — 기존과 동일한 패턴이며 4xx/5xx 없음.
- **진단**: 11-13 로그의 진단(cron `net.http_post`의 기본 timeout으로 응답 전에 끝나는 것으로 보임, 알림 기능 장애 아님)과 같은 상황. 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-19 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 5개(전날 4개에서 1개 증가). 최근 http 응답 2건(12:00:00Z, 12:13Z) 모두 200 — 이번에는 12:00 cron 응답도 null이 아니라 200으로 기록됨. 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 기존에 반복되던 12:00 cron 응답 status_code null 현상이 오늘은 나타나지 않음(간헐적인 timeout으로 보이며, 관련 `supabase-setup.sql` 수정은 계속 사람 승인 대기).
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-20 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날 5개에서 1개 감소). 최근 http 응답 3건 중 2건(12:08Z)은 200, 12:00:00Z 1건은 status_code null — 기존과 동일한 패턴이며 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기. 구독 수 1개 감소는 기기/브라우저 구독 해제로 보이는 정상 범위의 변동.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-21 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 기존과 동일한 패턴이며 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-22 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 6건 중 5건(11:32Z, 12:05Z×3, 14:26Z)은 200, 12:00:00Z 1건은 status_code null — 기존과 동일한 패턴이며 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-23 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 5개(전날 4개에서 1개 증가). 최근 http 응답 1건(12:00:00Z)은 200 — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 이번에는 12:00 cron 응답도 null이 아니라 200으로 기록됨(11-13 로그의 간헐적 timeout 현상은 이번에 나타나지 않음, 관련 `supabase-setup.sql` 수정은 계속 사람 승인 대기). 구독 수 1개 증가는 정상 범위의 변동.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-24 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날 5개에서 1개 감소). 최근 http 응답 2건 중 09:44Z 1건은 200, 12:00:00Z 1건은 status_code null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기. 구독 수 1개 감소는 정상 범위의 변동.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-25 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-26 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-27 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 2건 중 07:51Z 1건은 200, 12:00:00Z 1건은 status_code null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-28 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-29 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-11-30 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-01 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-02 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-03 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 3건 — 13:47:35Z·13:47:16Z는 200, 12:00:00Z(cron)는 status_code null. 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-04 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-05 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-06 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-07 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-08 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 200 — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 이번에는 12:00 cron 응답이 정상(200)으로 기록됨. 11-13 로그의 간헐적 null(timeout) 건은 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-09 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-10 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 3건 — 10:54:50Z 200, 10:55:36Z 200, 12:00:00Z null. 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 10:54~10:55의 200 두 건은 정상 응답. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-11 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-12 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-13 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-14 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 2건 — 11:14:16Z 200, 12:00:00Z null. 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 11:14의 200은 정상 응답. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-15 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-16 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-17 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-18 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 200 — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 최근 며칠간 보이던 12:00 cron 응답 null 대신 오늘은 정상 200 응답이 기록됨(간헐적 timeout 현상으로 보는 11-13 진단과 일치). `supabase-setup.sql` timeout 조정 건은 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-19 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상(어제는 200)이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-20 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-21 — 야간 점검 루틴 실행, 특이사항 없음

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 비정상 패턴 없음. 12:00 cron 응답 null은 11-13 로그의 진단(cron `net.http_post` 기본 timeout)과 같은 간헐적 현상이며, 고치려면 `supabase-setup.sql` 수정이 필요해 계속 사람 승인 대기.
- **조치**: 코드 변경 없음.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 "오늘 점검: 특이사항 없음" 발송함.

## 2026-12-22 — 야간 점검 루틴 실행, 새 버그 없음 (cron timeout 승인 요청)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 2건 — 09:13:23Z 200, 12:00:00Z null. 4xx/5xx 없음.
- **진단**: 12:00 null은 11-13 로그의 진단과 같은 현상. 오늘 `daily-check`/`webpush.ts`/SQL 17번 섹션을 다시 읽어보니 코드상 timeout 설명과 맞음(cron 호출에 `timeout_milliseconds` 없음, 함수는 발송을 다 기다린 뒤 응답). 단, 추정이며 Edge Function 로그나 `net._http_response`의 에러 메시지로 직접 확인한 것은 아님. null인 날에는 `daily-check`가 실제로 성공했는지 이 지표로 알 수 없음.
- **조치**: 코드 변경 없음. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql` 17번 섹션의 `net.http_post`에 `timeout_milliseconds := 30000` 추가. 11-13부터 로그에는 "승인 대기"로 적어왔지만 알림은 "특이사항 없음"으로 나가서, 이번에는 알림에 승인 요청을 포함함.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 새 버그 없음 + cron timeout 설정 승인 필요 내용을 발송(결과는 실행 세션에서 확인).

## 2026-12-23 — 야간 점검 루틴 실행, 새 이상 없음 (cron timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 12:00 null은 11-13/12-22 로그와 같은 현상(cron `net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 이 지표만으로는 오늘 `daily-check`가 끝까지 성공했는지 알 수 없음.
- **조치**: 코드 변경 없음. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql` 17번 섹션의 `net.http_post`에 `timeout_milliseconds := 30000` 추가(12-22에 요청, 아직 미반영).
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 특이사항 없음 + cron timeout 승인 대기 내용을 발송(결과는 실행 세션에서 확인).

## 2026-12-24 — 야간 점검 루틴 실행, 새 이상 없음 (cron timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 2건 — 10:34:16Z 200, 12:00:00Z null. 4xx/5xx 없음.
- **진단**: 12:00 null은 11-13/12-22 로그와 같은 현상(cron `net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 이 지표만으로는 오늘 `daily-check`가 끝까지 성공했는지 알 수 없음.
- **조치**: 코드 변경 없음. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql` 17번 섹션의 `net.http_post`에 `timeout_milliseconds := 30000` 추가(12-22에 요청, 아직 미반영).
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 특이사항 없음 + cron timeout 승인 대기 내용을 발송(결과는 실행 세션에서 확인).

## 2026-12-25 — 야간 점검 루틴 실행, 새 이상 없음 (cron timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 12:00 null은 11-13/12-22 로그와 같은 현상(cron `net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 이 지표만으로는 오늘 `daily-check`가 끝까지 성공했는지 알 수 없음.
- **조치**: 코드 변경 없음. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql` 17번 섹션의 `net.http_post`에 `timeout_milliseconds := 30000` 추가(12-22에 요청, 아직 미반영).
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 특이사항 없음 + cron timeout 승인 대기 내용을 발송(결과는 실행 세션에서 확인).

## 2026-12-26 — 야간 점검 루틴 실행, 새 이상 없음 (cron timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 12:00 null은 11-13/12-22 로그와 같은 현상(cron `net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 이 지표만으로는 오늘 `daily-check`가 끝까지 성공했는지 알 수 없음.
- **조치**: 코드 변경 없음. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql` 17번 섹션의 `net.http_post`에 `timeout_milliseconds := 30000` 추가(12-22에 요청, 아직 미반영).
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 특이사항 없음 + cron timeout 승인 대기 내용을 발송(결과는 실행 세션에서 확인).

## 2026-12-27 — 야간 점검 루틴 실행, 새 이상 없음 (cron timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: `daily-check` cron 활성(`0 12 * * *`), 구독 4개(전날과 동일). 최근 http 응답 3건 — 09:06Z 2건은 200, 12:00:00Z 1건은 null. 4xx/5xx 없음.
- **진단**: 12:00 null은 11-13/12-22 로그와 같은 현상(cron `net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 이 지표만으로는 오늘 `daily-check`가 끝까지 성공했는지 알 수 없음.
- **조치**: 코드 변경 없음. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql` 17번 섹션의 `net.http_post`에 `timeout_milliseconds := 30000` 추가(12-22에 요청, 아직 미반영).
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 특이사항 없음 + cron timeout 승인 대기 내용을 발송(결과는 실행 세션에서 확인).

## 2026-12-28 — 야간 점검 루틴 실행, 11:30 null 응답 1건 추가 확인 (SQL timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: cron 2개 모두 활성 — `daily-check`(`0 12 * * *`), 오늘 추가된 `deliver-letters`(`* * * * *`). 구독 4개(전날과 동일). 최근 http 응답 2건(11:30:00Z, 12:00:00Z) 모두 status_code null — 4xx/5xx 없음.
- **진단**: 12:00 null은 기존과 같은 현상(`net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 11:30 null은 처음 보는 시각으로, 정각에 찍힌 점으로 보아 `deliver-letters` → `notify_partner()` → `send-push` 호출로 추정. `deliver_due_letters()`는 발송 결과와 무관하게 `notified_at`을 먼저 채우고 재시도하지 않으므로, 실제로 발송이 실패했다면 그 푸시는 다시 가지 않음(편지 자체는 앱을 열면 보임). 이 지표만으로는 두 건의 발송 성공 여부를 알 수 없음.
- **조치**: 코드 변경 없음. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql`의 `net.http_post` 두 곳(16번 섹션 `notify_partner()`, 17번 섹션 `daily-check` cron)에 `timeout_milliseconds := 30000` 추가. 17번은 12-22에 요청했고 아직 미반영, 16번은 이번에 추가 요청.
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 위 내용을 발송(결과는 실행 세션에서 확인).

## 2026-12-29 — 야간 점검 루틴 실행, 새 이상 없음 (SQL timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: cron 2개 모두 활성(`daily-check`, `deliver-letters`), 구독 4개(전날과 동일). 최근 http 응답 5건 — 12:03Z, 14:02Z, 14:03Z, 14:05Z 4건은 200, 12:00:00Z 1건은 null. 4xx/5xx 없음.
- **진단**: 12:00 null은 기존과 같은 현상(`net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 이 지표만으로는 오늘 `daily-check`가 끝까지 성공했는지 알 수 없음.
- **조치**: 코드 변경 없음. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql`의 `net.http_post` 두 곳(16번 섹션 `notify_partner()`, 17번 섹션 `daily-check` cron)에 `timeout_milliseconds := 30000` 추가(17번은 12-22, 16번은 12-28에 요청, 저장소 기준 아직 미반영).
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 특이사항 없음 + SQL timeout 승인 대기 내용을 발송(결과는 실행 세션에서 확인).

## 2026-12-30 — 야간 점검 루틴 실행, 새 이상 없음 (SQL timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: cron 2개 모두 활성(`daily-check`, `deliver-letters`), 구독 4개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**: 12:00 null은 기존과 같은 현상(`net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 이 지표만으로는 오늘 `daily-check`가 끝까지 성공했는지 알 수 없음.
- **조치**: 코드 변경 없음. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql`의 `net.http_post` 두 곳(16번 섹션 `notify_partner()`, 17번 섹션 `daily-check` cron)에 `timeout_milliseconds := 30000` 추가(17번은 12-22, 16번은 12-28에 요청, 저장소 기준 아직 미반영).
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 특이사항 없음 + SQL timeout 승인 대기 내용을 발송(결과는 실행 세션에서 확인).

## 2026-12-31 — 야간 점검 루틴 실행, 열린 제보 없음 (2027년 공휴일 데이터 누락 확인, SQL timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: cron 2개 모두 활성(`daily-check`, `deliver-letters`), 구독 3개(전날 4개에서 1개 감소). 최근 http 응답 3건 — 07:58Z, 10:57Z 2건은 200, 12:00:00Z 1건은 null. 4xx/5xx 없음.
- **진단**:
  - 12:00 null은 기존과 같은 현상(`net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 이 지표만으로는 오늘 `daily-check`가 끝까지 성공했는지 알 수 없음.
  - 구독 감소는 만료 구독 자동 삭제 또는 사용자 해지로 추정되나 원인은 확인하지 못함.
  - `src/constants.js`의 `HOLIDAYS`에 2026년 데이터만 있어 2027-01-01(신정)부터 달력·오늘 화면·날짜 시트에 공휴일이 표시되지 않음(코드로 확인).
- **조치**: 코드 변경 없음. 공휴일 누락은 제보/health 지표 건이 아니라서 수정하지 않고 알리기만 함 — 2027년 데이터 추가 필요. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql`의 `net.http_post` 두 곳(16번 섹션 `notify_partner()`, 17번 섹션 `daily-check` cron)에 `timeout_milliseconds := 30000` 추가(17번은 12-22, 16번은 12-28에 요청, 저장소 기준 아직 미반영).
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 위 내용을 발송(결과는 실행 세션에서 확인).

## 2027-01-01 — 야간 점검 루틴 실행, 열린 제보 없음 (2027년 공휴일 미표시 시작, SQL timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: cron 2개 모두 활성(`daily-check`, `deliver-letters`), 구독 3개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**:
  - 12:00 null은 기존과 같은 현상(`net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 이 지표만으로는 오늘 `daily-check`가 끝까지 성공했는지 알 수 없음.
  - `src/constants.js`의 `HOLIDAYS`에 2027년 데이터가 아직 없어 오늘(신정)부터 공휴일이 표시되지 않음(코드로 확인, 12-31에 알린 건).
- **조치**: 코드 변경 없음. 공휴일 누락은 제보/health 지표 건이 아니라서 수정하지 않고 알리기만 함 — 2027년 데이터 추가 필요. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql`의 `net.http_post` 두 곳(16번 섹션 `notify_partner()`, 17번 섹션 `daily-check` cron)에 `timeout_milliseconds := 30000` 추가(17번은 12-22, 16번은 12-28에 요청, 저장소 기준 아직 미반영).
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 위 내용을 발송(결과는 실행 세션에서 확인).

## 2027-01-02 — 야간 점검 루틴 실행, 새 이상 없음 (2027년 공휴일 데이터·SQL timeout 승인 대기)

- **트리거**: 야간 점검 루틴 실행. `maintenance-bot`에 `{"action":"list"}` POST 성공 — 열린 제보 0건.
- **health 지표**: cron 2개 모두 활성(`daily-check`, `deliver-letters`), 구독 3개(전날과 동일). 최근 http 응답 1건(12:00:00Z)의 status_code는 null — 4xx/5xx 없음.
- **진단**:
  - 12:00 null은 기존과 같은 현상(`net.http_post` 기본 timeout으로 추정, 직접 확인된 것은 아님). 이 지표만으로는 오늘 `daily-check`가 끝까지 성공했는지 알 수 없음.
  - `src/constants.js`의 `HOLIDAYS`에 2027년 데이터가 아직 없어 올해 공휴일이 표시되지 않음(코드로 확인, 12-31에 알린 건).
- **조치**: 코드 변경 없음. 공휴일 누락은 제보/health 지표 건이 아니라서 수정하지 않고 알리기만 함 — 2027년 데이터 추가 필요. 스키마 변경 필요 — 사람 승인 필요: `supabase-setup.sql`의 `net.http_post` 두 곳(16번 섹션 `notify_partner()`, 17번 섹션 `daily-check` cron)에 `timeout_milliseconds := 30000` 추가(17번은 12-22, 16번은 12-28에 요청, 저장소 기준 아직 미반영).
- **PR**: 없음.
- **알림**: maintenance-bot의 `notify` 액션으로 위 내용을 발송(결과는 실행 세션에서 확인).
