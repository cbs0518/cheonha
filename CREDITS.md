# 사용한 에셋과 출처

게임 코드, 규칙, 대사는 이 프로젝트에서 새로 만들었습니다. 그림과 소리는 아래 모델로 직접 생성했고,
기존 게임·만화·음악을 참고 자료로 넣지 않고 글로 적은 설명만으로 만들었습니다.
외부 코드 라이브러리는 PeerJS(MIT) 하나입니다.

## 그림 — Animagine XL 4.0 으로 생성

모델: **Animagine XL 4.0** (Cagliostro Research Lab), 라이선스 CreativeML Open RAIL++-M.

| 폴더 | 내용 |
|---|---|
| `portraits/` | 장수 15명의 초상. `<id>.jpg` 기본, `_angry` 공격, `_hurt` 피격, `_smile` 기쁨, `_down` 쓰러짐. 표정은 기본 그림에서 얼굴만 바꾼 것(img2img) |
| `art/` | 장수 정보 화면에 쓰는 큰 초상 (위 기본 초상과 같은 그림) |
| `cardimg/` | 카드 17종의 그림 |
| `bg/` | 전장 배경 5곳 (적벽·장판교·관도·오장원·낙양), 사람 없이 풍경만 |
| `board.jpg` | 테이블 판 |

모든 인물은 성인이며, 선정적인 요소는 넣지 않았습니다.

## 소리 — Stable Audio Open 1.0 으로 생성

모델: **Stable Audio Open 1.0** (Stability AI), 라이선스 Stability AI Community License.
"Powered by Stability AI" — 개인 사용이나 연 매출 100만 달러 이하 사용에 한해 무료입니다.

- `sounds/` 효과음 36개: 앞뒤 무음을 자르고 크기를 맞췄습니다.

## 배경 음악 — Silverman Sound Studios (CC BY 4.0)

`sounds/bgm.mp3`: "Imperial China Cinematic" — 출처 표시: silvermansound.com (https://www.silvermansound.com)
라이선스: Creative Commons Attribution 4.0 (https://creativecommons.org/licenses/by/4.0/). 음량만 맞췄습니다.

## 예전 카드 그림 — 명대 판화 (퍼블릭 도메인, 지금은 쓰지 않음)

`cardart/` 는 처음에 쓰던 카드 그림으로, Wikimedia Commons의 퍼블릭 도메인 판화
(『무비지(武備志)』 1621, 『본초강목(本草綱目)』 1603년판, 『삼국지통속연의』 명대 판본 삽화)에서
그림 부분만 오려 낸 것입니다.

## 온라인 연결 — PeerJS (MIT 라이선스)

https://peerjs.com — `vendor/peerjs.min.js` (1.5.5). WebRTC 연결을 쉽게 해 주는 라이브러리입니다.
Copyright (c) 2015 Michelle Bu and Eric Zhang. 라이선스 전문은 `vendor/peerjs.LICENSE`.
처음 서로 찾을 때만 PeerJS 공개 중개 서버(0.peerjs.com)를 쓰고, 게임 데이터는 기기끼리 직접 오갑니다.

## 인용 문구

장수 소개의 문구는 『삼국지』(진수)·『삼국지연의』(나관중) 등 옛 문헌의 구절과 고사를 우리말로 옮기거나 다듬은 것입니다.
