# 치이카와 포털 (chiikawa-portal)

치이카와(ちいかわ) 한·일·중 굿즈 정보를 한곳에서 보는 **비공식 팬 정보 사이트 프로토타입 v3**입니다.
공식 브랜드·판매처와 무관하며, 일정·가격·세액은 참고용입니다.

## 무엇이 들어 있나

- **한·일·중 굿즈 캘린더** — 월간 그리드(색상 태그: 사전예약·발매·팝업·재입고·콜라보)와 리스트 보기 전환, 일정별 **Google 캘린더 추가**·**폰 알림(.ics, 10분 전)** 내보내기
- **상단 히어로 배너** — 다가오는 일정 캐러셀
- **한·일·중 신상품** — 국가(한국·일본·중국) 및 최애 캐릭터 필터
- **커뮤니티 게시판** — 글쓰기·댓글·좋아요 데모(현재 브라우저 `localStorage` 저장)
- **플미·직구 관부가세 계산기** — 시세 추이 그래프, 수량 입력, 미국 $150 면세 한도 게이지
- **정품·가품 구별 체크리스트**
- 통합 검색, 카테고리 탭(홈/캘린더/신상품/커뮤니티/플미·관세/정품체크), 모바일 반응형, 자체 SVG 캐릭터 로고

## 파일 구성

```
index.html   # 사이트 전체 (HTML + CSS + JS 인라인, 외부 CDN 의존 없음)
README.md
```

빌드 과정이 없는 **정적 단일 파일 사이트**입니다. `index.html`만 바꾸면 바로 반영됩니다.

## Cloudflare Pages 배포 (자동 배포)

1. Cloudflare 대시보드 → **Workers & Pages** → **Create** → **Pages** → **Connect to Git**
2. GitHub 저장소 `9uuu95-cyber/chiikawa-portal` 선택, 프로덕션 브랜치 `main`
3. 빌드 설정
   - Framework preset: **None**
   - Build command: *(비워 둠)*
   - Build output directory: `/` (루트)
4. **Save and Deploy**

이후 `main` 브랜치에 커밋이 푸시될 때마다 Cloudflare Pages가 자동으로 다시 배포합니다.
루트의 `index.html`을 그대로 서빙하므로 별도 설정 파일(`wrangler.toml`, `_redirects` 등)은 필요하지 않습니다.

### Cloudflare Workers(정적 자산)로 배포하는 경우

이미 Workers 프로젝트에 정적 자산으로 직접 업로드하고 있다면, 대시보드의 **새 배포(직접 업로드)** 에 이 저장소의 `index.html`을 올리거나, Git 연동(Workers Builds)으로 같은 저장소를 연결해 **빌드 명령 없이** 배포하면 됩니다.

### 로컬 미리보기

```bash
python3 -m http.server 8080
# 브라우저에서 http://localhost:8080 열기
```

## 데이터 갱신 참고

- 일정·상품·시세 예시 데이터는 `index.html` 안의 `EVENTS`, 상품 목록, `DEFAULT_POSTS` 등에 들어 있습니다.
- 커뮤니티 글·댓글·좋아요는 브라우저 `localStorage`에만 저장되는 데모입니다. 여러 사용자가 함께 쓰려면 Cloudflare D1 또는 Supabase(무료) 같은 백엔드를 연결하면 됩니다.

## 고지

- 치이카와 포털은 **비공식 팬 정보 사이트**이며 공식 브랜드와 무관합니다.
- 상품 이미지·시세·세액은 참고용이며, 실제 일정과 금액은 각 공식 채널과 관세청에서 확인하세요.
