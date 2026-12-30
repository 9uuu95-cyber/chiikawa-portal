# 산리오.zip (chiikawa-portal)

산리오 캐릭터즈 전체(헬로키티·마이멜로디·쿠로미·시나모롤·폼폼푸린·포차코·한교동·리틀트윈스타즈·우사하나·하피단부이 등)와 **신규 캐릭터**(쵸코치라·그란피니비·하피리나 프렌즈·치어리스타일즈)의 한·일·중 팝업·콜라보·신상품 발매·데뷔 일정을 한곳에서 보는 **비공식 팬 정보 사이트 v9.3.0**입니다.
산리오.zip은 팬이 운영하는 비공식 정보 사이트로, 원작자 및 권리사와 관련이 없습니다. 작품과 캐릭터의 모든 권리는 원작자와 권리사에 있으며, 권리자 요청 시 즉시 수정·삭제합니다.

## 무엇이 들어 있나

- **산리오 캐릭터즈 굿즈 캘린더** — 월간 그리드(색상 태그: 신규 캐릭터·팝업·전시·발매·특전·콜라보)와 리스트 보기 전환, 모든 일정에 공식 페이지 링크 연결, **Google 캘린더 추가**·**폰 알림(.ics, 10분 전)** 내보내기
- **캐릭터 소개 탭 (v9.3.0)** — `커뮤니티` 옆 `캐릭터 소개` 탭에서 산리오 공식 캐릭터 페이지(`sanrio.co.jp/characters/…`) 기준 31종 프로필 카드(데뷔 연도·생일·성격·특기·취미·좋아하는 음식·꿈·보물·출생/소속, 공식 이미지·공식 페이지 링크)를 시대별 필터·데뷔순/가나다순 정렬로 보고, 카드를 누르면 프로필 팝업이 열립니다.
- **다이소 산리오 신상 (v9.3.0, 최근 3개월)** — 한국 다이소 프룻프렌드 양치컵(2026-10-16)·폼폼푸린 30주년 굿즈(2026-11-04), 일본 다이소 플라모데자인(2026-11-16)·레트로(2026-12-13)를 신상품·캘린더에 반영.
- **신규 캐릭터 타임라인** — `신규 캐릭터` 필터를 선택하면 하피리나 프렌즈 시작(2026-03-25)·쵸코치라/그란피니비 데뷔 결정(2026-11-10)·치어리스타일즈 결성(2026-06-09) 등 공개·데뷔·굿즈 발매 일정을 한눈에 확인
- **상단 히어로 배너** — 다가오는·진행 중인 일정 캐러셀 (D-Day·마감일 큰 박스)
- **산리오 신상품** — 한국·일본·중국 상품 카드 (공식 페이지 링크 + `© 출처` 표기 + 공식 이미지, 로드 실패 시 자체 SVG 폴백), 국가·캐릭터·`신규 캐릭터` 필터
- **커뮤니티 게시판** — Supabase 실시간 다중 유저 글·댓글·조회·추천, 포털 소식·FAQ·예시 글, 분류(전체·베스트·인기·질문·후기)
- **직구 관부가세 계산기(숨김 뷰)** — 정가 기준 플미율·수량 입력, $150 면세 한도 게이지, 선택 상품의 **번개장터 / 메루카리 검색** 바로가기
- **KO / EN / JA / ZH 4개 국어 전환** — UI + 기본 소식·FAQ 번역 내장 + 유저 글 `🌐 번역 보기` 버튼
- 통합 검색, 모바일 반응형

## 파일 구성

```
index.html   # 사이트 전체 (HTML + CSS + JS 인라인)
sitemap.xml  # Google Search Console·Naver Search Advisor 제출용 (lastmod 2026-12-22)
robots.txt   # User-agent: * / Allow: / / Sitemap: https://sanrio-zip.9uuu95.workers.dev/sitemap.xml
README.md
```

빌드 과정이 없는 **정적 단일 파일 사이트**입니다. `index.html`만 바꾸면 바로 반영됩니다.

## Cloudflare 배포 (자동 배포)

- GitHub 저장소 `9uuu95-cyber/chiikawa-portal`의 `main` 브랜치에 커밋이 푸시되면 Cloudflare Worker `https://sanrio-zip.9uuu95.workers.dev`가 자동으로 다시 배포됩니다.
- 로컬 미리보기:

```bash
python3 -m http.server 8080
# 브라우저에서 http://localhost:8080 열기
```

## SEO 동적 페이지 (Worker, `src/worker.js`)

- `wrangler.toml`의 `run_worker_first = ["/sitemap.xml", "/post/*", "/item/*"]`로 세 경로를 Worker가 먼저 처리하고 나머지 정적 파일은 `env.ASSETS`로 넘깁니다.
- `/post/:id` — Supabase 글 또는 `index.html`의 `DEFAULT_POSTS`를 SSR HTML로 반환합니다. `Article` + `BreadcrumbList` JSON-LD와 관련 소식·상품 내부 링크 4개가 들어가고, 없는 글이면 404 + `X-Robots-Tag: noindex`입니다.
- `/item/:id` — `index.html`의 `PRODUCTS` 배열을 5분 TTL 캐시로 파싱해 상품별 SSR 페이지를 반환합니다. `<title>상품명 | 산리오.zip</title>`, `meta description`, `canonical`, `og:*`, `Product` + `BreadcrumbList` JSON-LD, 관련 상품 4~6개 내부 링크가 들어가고, 없는 상품이면 404 + `X-Robots-Tag: noindex`입니다.
- `/sitemap.xml` — 홈(`priority 1.0`) + `/post/*` 전부(`0.7`, weekly) + `/item/*` 전부(`0.8`, weekly)를 동적으로 생성합니다.
- 홈(`index.html`) `<head>`에는 `<link rel="canonical" href="https://sanrio-zip.9uuu95.workers.dev/" />`가 들어 있습니다.

## 데이터 갱신 참고

- 일정·상품·시세 데이터는 `index.html` 안의 `EVENTS`, `PRODUCTS`, `PRESETS`, `DEFAULT_POSTS`, `POST_TR`에 들어 있습니다. (2026-12-22 기준 공식 페이지·보도자료로 확인한 내용)
- `DEFAULT_POSTS` 제목은 검색어가 앞쪽에 오도록 `산리오 … — 12/30 오전 업데이트` 형식으로 작성합니다. `id`·`date`·`body` 구조는 그대로 유지합니다.
- 커뮤니티 글·댓글·추천·조회는 Supabase(`posts`, `comments` 테이블과 `inc_post_view`, `inc_post_like` RPC)에 실시간 저장됩니다.
- 시세 그래프는 조작 방지를 위해 읽기 전용이며, 정가·공개 시세 기준 참고용입니다. 실제 가격은 번개장터·메루카리 검색 링크와 공식 판매처에서 확인하세요. 가격 정보가 확인되지 않은 품목은 `가격 미확인`으로 표시됩니다.
