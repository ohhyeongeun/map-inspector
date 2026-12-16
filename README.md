# 지도 검수관

오픈스트리트맵(OSM) 건물 자료를 검수하는 법을 게임으로 익히고, 같은 검사 코드로 한국 도시의 건물 도형 품질을 표본 조사하는 시민과학 프로젝트예요.

- **게임**: 항공사진처럼 그린 가상의 동네에서 누락, 유령, 어긋남, 겹침, 꼬임 오류를 찾아요. 구역 8개를 마치면 수료해요.
- **실전 검사기**: 오픈스트리트맵에서 바로 불러오거나 GeoJSON을 올리면 고칠 후보를 목록으로 보여 주고, CSV와 MapRoulette용 GeoJSON으로 내보내요.
- **연구**: `research/audit.js`가 대전·청주 도심의 무작위 표본 칸을 검사해 도시별 오류율과 95% 신뢰구간을 내요. GitHub Actions가 매달 다시 돌려 결과를 `research/results/날짜/`에 쌓아요.

연구 설계는 [research/PROTOCOL.md](research/PROTOCOL.md)에 있어요.

## 실행

```bash
# 게임: index.html을 브라우저로 열거나 GitHub Pages로 배포해요.
# 조사(도시별 30칸, Node 20 이상):
node research/audit.js 30
```

## 배포 (GitHub Pages)

1. 저장소를 공개로 바꿔요. (비공개 저장소의 Pages는 유료 요금제가 필요해요.)
2. Settings → Pages에서 Source를 `Deploy from a branch`, 브랜치를 `main`, 폴더를 `/ (root)`로 정해요.
3. Settings → Actions → General에서 Workflow permissions를 `Read and write`로 두면 매달 조사 결과가 자동으로 커밋돼요. Actions 탭에서 `건물 품질 표본 조사`를 직접 실행할 수도 있어요.

## 자료와 라이선스

- 코드: MIT 라이선스 (`LICENSE`).
- 조사에 쓰는 지도 자료: © OpenStreetMap 기여자, [ODbL 1.0](https://opendatacommons.org/licenses/odbl/). 결과표를 쓸 때 이 표시를 붙여요.
- 이 프로젝트는 오픈스트리트맵에 아무것도 자동으로 올리지 않아요. 수정은 사람이 본인 계정으로 직접 해요. 카카오맵, 네이버지도 같은 상용 지도를 보고 베끼면 안 되고, 편집기가 허락한 영상만 써요.
