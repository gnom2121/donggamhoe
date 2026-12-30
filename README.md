# 동감회

카드게임 모임 정산 앱. 빌드 과정 없이 `main` 가지가 그대로 https://gnom2121.github.io/donggamhoe/ 에 올라간다.

| 파일 | 하는 일 |
|---|---|
| `index.html` | 앱 전체(모양, 정산 계산, 화면, 공유 기록). 스크립트는 번호 붙은 구획으로 나뉜다 |
| `sw.js` | 인터넷이 끊겨도 열리게 한다. `index.html`을 고치면 맨 위 판 번호를 올린다 |
| `manifest.webmanifest`, `*.png` | 휴대폰과 PC에 설치할 때 쓰는 이름과 그림 |
| `tools/claude-copy.js` | Claude에 있는 「동감회」 사본을 만든다. 사본은 손으로 고치지 않는다 |
| `tests/app.test.js` | 재발 방지 시험. 공유 서버는 흉내만 내므로 모임 기록을 건드리지 않는다 |

```
node tests/app.test.js                 # 시험(Playwright와 Chromium 필요)
node tools/claude-copy.js 사본.html    # Claude에 올릴 사본 만들기
```

기기에 저장하는 내용과 서버로 보내는 내용의 이름(`b`, `f`, `amt` 등)은 기존 기록과 구글 시트가 쓰므로 바꾸지 않는다.
