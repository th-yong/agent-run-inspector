[English](README.md) | 한국어

# agent-run-inspector

[![CI](https://github.com/th-yong/agent-run-inspector/actions/workflows/ci.yml/badge.svg?branch=main)](https://github.com/th-yong/agent-run-inspector/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/github/license/th-yong/agent-run-inspector)](LICENSE)
[![npm](https://img.shields.io/npm/v/agent-run-inspector)](https://www.npmjs.com/package/agent-run-inspector)
[![Node](https://img.shields.io/node/v/agent-run-inspector)](package.json)

Claude Code 와 Codex CLI 의 에이전트 실행(Orca 봇 포함)을 로컬 브라우저에서 실시간으로 보는 읽기 전용 도구입니다. 누가 누구를 불렀는지, 호출마다 비용이 얼마인지, 어디서 실패했는지 한눈에 봅니다.

![데모, 지어낸 데이터: Home 의 Work 뷰에 이 컴퓨터의 부하, 실행 중인 run, Orca 봇 여섯과 그 work item 이 보입니다. work item 카드, 그 Activity, 실행 중인 worker 가 있는 봇의 그래프와 호출 하나의 상세, Timeline 을 차례로 열고, Team 뷰에서 이전 시간으로 스크롤했다가 지금으로 돌아와 work 하나를 골라 단계를 봅니다. 마지막은 같은 일을 하는 Orca 사이드바 플러그인입니다](docs/demo.webp)

## Get started

Claude Code 와 Codex CLI 가 이미 디스크에 남기는 실행 기록을 읽습니다. 에이전트 쪽에는 아무것도 설치하지 않습니다(훅·프록시 없음). Node 22 이상이 필요합니다(`node -v`). Mac 에 없으면 `brew install node`([Homebrew](https://brew.sh))나 [nodejs.org](https://nodejs.org) 설치 파일로 설치하세요. `npm i -g` 가 `EACCES` 로 실패하면 `sudo` 대신 Homebrew 의 Node 나 [nvm](https://github.com/nvm-sh/nvm) 을 쓰세요.

### Mac: 앱으로 쓰기

```sh
npm i -g agent-run-inspector
ari service install
```

**Agent Run Inspector** 가 자체 창으로 열리고 Dock 과 메뉴 막대에 남으며, Mac 을 켜면 함께 시작됩니다. 자세한 내용은 [The Mac app](#the-mac-app) 을 보세요.

### 어디서나: 한 번 써 보기

```sh
npx agent-run-inspector
```

브라우저에서 열리고, Ctrl+C 를 누를 때까지 실행됩니다.

### 업데이트

Mac 앱이 직접 업데이트를 제안합니다(메뉴 막대 패널, 우클릭 메뉴, 화면 머리의 "Update to …"). 손으로 할 때는 패키지를 다시 설치한 뒤 서비스와 앱을 새 코드로 다시 만듭니다.

```sh
npm i -g agent-run-inspector@latest
ari service install --no-open
```

npm 업데이트 뒤에는 두 번째 명령이 꼭 필요합니다. 실행하기 전까지 서비스와 앱은 옛 버전 그대로이고, 앱은 "Rebuild App" 을 제안합니다. `--no-open` 은 창을 열지 않고 다시 시작합니다.

## What you see

- **Home**: 이 컴퓨터의 CPU·메모리·부하와 일하는 에이전트 수를 15분 그래프와 함께 보여 줍니다. 그 아래 **Live flow** 에는 실행 중인 세션마다 메인 에이전트와 그 아래에서 일하는 에이전트가 선으로 이어지고(일하는 동안 선이 움직임), 옆에는 최근 호출이 흐르는 이벤트 스트림이 있습니다. **Work | Team** 으로 세션 흐름과 [봇 사이의 일](#team-view)을 오갑니다.

  ![Home: CPU·메모리·부하·일하는 에이전트의 15분 그래프, "Add rate limiting to the login API" 실행의 실시간 흐름: backend-dev 와 test-writer 작업 중, planner 완료. 호출이 흐르는 이벤트 스트림](docs/home.png)

- **세션 목록**: 진행 중인 세션이 위, 그 아래 최근 세션. 도구와 기간으로 거르고, 제목이나 프로젝트로 찾고, **그룹**으로 묶습니다("+ New group" 후 끌어 놓거나 우클릭. `~/.config/agent-run-inspector/groups.json` 에 저장). 에이전트 팀의 팀원과 [Orca 작업자](#orca-bots)는 자기를 띄운 실행 안에 묶입니다.
- **그래프**: 에이전트마다 카드 하나, orchestrator 부터 아래로. 최근 호출, 상태, 비용, 시간, 호출 수를 보여 주고, 카드를 누르면 그 에이전트만 합산합니다.
- **타임라인**: 모든 에이전트와 호출을 한 시간축에, 턴과 컨텍스트 압축까지. 호출을 열면 상세가 보입니다.
- **합계**: 실행 전체 또는 고른 에이전트의 시간, 비용, 토큰, 모델 호출, 도구 호출, 오류.
- **실시간**: 기록에 새 줄이 생기면 새로고침 없이 1초 안팎에 보입니다. 폴링마다 파일이 바뀐 실행만 다시 읽으므로 실행 중인 세션이 수십 개여도 CPU 를 거의 쓰지 않고, Home 은 화면에 떠 있을 때만 숫자를 가져옵니다.

## Orca bots

Orca 봇은 오래 살아 있는 Claude Code 세션으로, 자기 워크트리에서 작업자를 띄우고 다른 봇에게 일을 넘깁니다. 인스펙터는 봇과 그 작업자를 한 실행으로 보여 줍니다.

- **Bot 배지**: 봇의 세션(`~/.orca/bots/<name>` 에서 실행)은 세션 목록에서 금색 **Bot** 배지와 봇 이름으로, 그래프 맨 위 카드는 "Bot · <name>" 으로 나옵니다.
- **봇 아래 작업자**: `orca orchestration worker-start` 로 띄운 작업자마다 봇 아래 카드가 생기고, `--name` 과 `--task-title`, 자기 호출·비용·상태가 보입니다. 실행의 시간·비용·토큰에는 작업자 몫이 들어갑니다.
- **봇 사이 메시지**: Home 의 Work 보기에서 봇 카드가 최근 1시간에 받은 것을 보여 줍니다(보낸 봇들, "×4 · 1h", 답하지 않은 handoff·question 은 "1 pending"). 누르면 보낸 봇별 메시지가 나옵니다. 메시지는 이벤트 스트림의 한 줄과 받은 실행 타임라인의 표시로도 나옵니다. `--redact` 는 제목을 가립니다.
- **Activity**: 작업자가 Orca 작업 항목을 다룬 실행에는 Orca 의 항목 Activity 같은 Activity 탭이 생깁니다. Orca 의 `bot-items.sqlite` 에서 읽기만 합니다.

![shop-api 라는 Orca 봇과 작업자 셋: rate-limit 과 api-docs 는 끝났고 login-tests 는 테스트를 돌리는 중. 세션 목록에는 두 번째 봇 pull-request-review 도 보인다](docs/orca-bots.png)

Home 주소에 `?bot=<name>` 을 붙이면 Work 보기로 열리고, 페이지를 열 때 한 번 그 봇의 카드로 스크롤해 포커스를 줍니다. 모르는 이름이면 아무것도 바뀌지 않습니다.

![?bot=Dev 로 연 Home 의 Work 보기: Dev 봇 카드에 포커스 테두리, Planner 와 Reviewer 에게서 온 요청 2개 대기, 꾸며 낸 데이터](docs/screenshots/readme-work-bot-dark.png)

### Team view

**Team** 은 봇 사이 일을 옆으로 스크롤하는 시간축 하나에 봇마다 한 줄씩, 팀별로 묶어 보여 줍니다. 오른쪽 끝이 지금입니다.

- **일 이름 막대**: 요청(handoff, 또는 "? " 가 붙는 question)마다 요청받은 봇의 줄에 상자가 생깁니다. 보낸 봇의 점에서 시작하고 그 일의 이름이 적히므로, 한 일의 단계는 어느 줄에서나 같은 이름으로 읽힙니다. 보낸 봇이 그 일의 메시지를 처리하다 보낸 요청, 같은 "[project] #N", "Re: …" 로 답한 요청, 한 봇이 여러 봇에게 동시에 보낸 요청은 한 일로 묶입니다. 상자는 열렸든 답을 받았든 글자만큼 폭입니다(최대 170px). 열린 요청은 봇 색 옅은 채움과 테두리, 오른쪽 끝 표시, 나이(" · 4h", 1시간부터 경고색)가 붙고, 답을 받으면 회색입니다(1분 이상 걸렸으면 " · 3m"). 붐비는 줄은 나머지를 "+N" 으로 접고, 메시지 없는 6분 이상은 좁은 "⋯14m" 띠로 접힙니다. 다른 메시지는 흐린 점입니다.
- **일 고르기**: 막대나 레인 위의 칩을 누르면(또는 Enter) 그 일의 상자에 ①②… 번호가 붙고 선으로 이어지며 나머지는 흐려지고, 레인 아래에 단계가 "✓ Back to Lead, done 13:59" 까지 나열되며 누른 상자의 카드가 옆에 붙습니다. 같은 막대나 칩을 다시 누르거나 Esc, 빈 레인을 누르면 풀립니다.
- **호버 카드**: 막대에 마우스를 올리면(또는 Tab) 카드가 뜹니다: 누가 누구에게, 상태(Working, Waiting, Done), 제목, 메시지와 답의 첫머리, 보낸 시각과 답한 시각.
- **이전 시간**: 옆으로 스크롤, 레인 끌기, ‹ ›, ← → 로 밉니다("13:52–14:52 · past"). End 나 "Back to now →" 로 돌아오며, 오른쪽 끝에서만 live 입니다. 왼쪽 끝에 가까워지면 그 앞 한 시간씩 읽고, 최대 3시간만 둡니다.

요청은 그것을 가리키는 답이나 "Re: <제목>" status 가 돌아오면 닫히고, 답이 없으면 24시간 뒤 만료됩니다. 봇 이름을 누르면 그 봇의 Work 카드로 갑니다.

![Team 보기, 꾸며 낸 데이터: 최근 1시간을 봇마다 한 줄로, 요청은 일 이름이 적힌 상자. 한 일을 골라 상자에 번호가 붙고 이어졌으며 레인 아래에 단계가 나열됨](docs/screenshots/readme-team-dark.png)

### Orca sidebar plugin

[`plugin/`](plugin/README.md) 의 플러그인은 Team 보기를 Orca 오른쪽 사이드바와 상태바("3 working · ○2 pending")에 띄웁니다: 오른쪽 끝이 지금인 이어진 시간축, 봇마다 한 줄, 옆으로 밀어(‹ ›, 끌기) 이전 시간을 봅니다. 열린 요청도 답한 요청처럼 글자 폭 블록입니다. 블록을 누르면 그 일을 골라 시트에 단계와 카드를 보여 주고, 봇 이름을 누르면 그 봇이 하는 일이 나옵니다.

Agent Run Inspector 가 서비스로 실행 중이어야 합니다. 실행 중이 아니거나 설치되지 않았으면 패널에 **Install ARI** 카드가 나오고, 돌릴 명령 두 개(`npm i -g agent-run-inspector`, 이어서 `ari service install --no-open`)를 보여 줍니다. 누르기 전에는 아무것도 실행하지 않고, `sudo` 는 쓰지 않으며, Copy 로 명령을 복사해 직접 실행할 수도 있습니다.

<img src="docs/screenshots/plugin-60m-320-dark.png" width="320" alt="Orca 사이드바 플러그인, 꾸며 낸 데이터: 이어진 시간축 위의 데모 팀, 봇마다 한 줄, 열린 요청은 색 블록과 아래 목록"> <img src="docs/screenshots/plugin-install-idle-dark.png" width="320" alt="플러그인의 Install ARI 카드: Agent Run Inspector 가 실행 중이 아님, 돌릴 명령 두 개와 Copy">

플러그인은 Orca 커뮤니티 카탈로그에 제출되어 있습니다: [orca.dev/plugins/th-yong/agent-run-inspector](https://orca.dev/plugins/th-yong/agent-run-inspector). 목록에 오르면 Orca 의 플러그인 카탈로그에서 설치하세요. 그 전에는 [`plugin/README.md`](plugin/README.md#develop) 대로 이 저장소를 클론해 불러옵니다.

## Options

| 옵션 | 하는 일 |
|---|---|
| `--port <n>` | 들을 포트 (기본: 비어 있는 포트 자동) |
| `--open[=<where>]` | 주소 열기: `auto`(기본; Orca 안이면 Orca 탭, 아니면 기본 브라우저), `orca`, `browser`, `none` |
| `--no-open` | 주소만 출력 (`--open=none` 과 같음) |
| `--root <dir>` | Claude Code projects 폴더 추가 (반복 가능) |
| `--codex-root <dir>` | Codex sessions 폴더 추가 (반복 가능) |
| `--source <name>` | `claude`, `codex`, `all` (기본: `all`) |
| `--since <age>` | 이 기간보다 새 실행만, 예: `24h`, `7d`, `30d` |
| `--redact[=strict]` | 메시지 본문 숨김 (`strict`: 더 많이 숨김) |
| `--prices <file>` | 내장 단가표를 덮어쓰는 단가표 |
| `--session <id>` | 이 세션을 바로 열기 |
| `--no-update-check` | npm 새 버전 확인 안 함 |
| `-v, --version` | 버전 출력 |
| `-h, --help` | 도움말 출력 |
| `ari roots list` | 쓰고 있는 기록 폴더 보기 |
| `ari roots add <dir>` | Claude Code 폴더 기억 (Codex 는 `--codex`) |
| `ari roots remove <dir>` | 기억한 폴더 잊기 |
| `ari service install` | macOS: 로그인할 때부터 계속 실행 ([The Mac app](#the-mac-app) 참고). 업데이트 뒤 다시 실행 |
| `ari service uninstall` | 서비스·앱·Dock 아이콘 멈추고 지우기 |
| `--no-dock` | `service install` 때 앱을 Dock 에 넣지 않음 |
| `ari open` | 실행 중인 서비스를 브라우저로 열기 |
| `ari hosts` | 원격 컴퓨터 목록, 아직 안 붙인 Orca SSH 대상 |
| `ari hosts add <name>` | 원격 컴퓨터의 기록도 보기 ([원격 컴퓨터](#remote-computers-ssh) 참고) |
| `ari hosts rename <name> <new>` | 보여 줄 이름 바꾸기 |
| `ari hosts remove <name>` | 멈추고 복사해 둔 기록 지우기 |

## Finding your logs

| 도구 | 기본 폴더 |
|---|---|
| Claude Code | `$CLAUDE_CONFIG_DIR/projects` 가 있으면 그것, 없으면 `~/.claude/projects` |
| Codex CLI | `$CODEX_HOME/sessions` 가 있으면 그것, 없으면 `~/.codex/sessions` |

기록이 다른 곳에 있으면 한 번만 더해 두세요. `~/.config/agent-run-inspector/config.json` 에 기억됩니다.

```sh
ari roots add ~/some/profile/projects
ari roots add --codex ~/some/codex/sessions
```

### Remote computers (SSH)

다른 컴퓨터에 SSH 로 붙어서도 에이전트를 돌린다면, 그 컴퓨터를 한 번 더해 두면 세션이 그 컴퓨터 이름을 달고 같은 목록에 들어오고, Home 에는 컴퓨터마다 부하 한 줄이 붙습니다. 프로젝트가 걸린 Orca SSH 대상은 세션 목록 위에서 물어봅니다("Show its logs" 또는 "Not now"). 터미널에서는:

```sh
ari hosts                       # 원격 컴퓨터, 아직 안 붙인 Orca SSH 대상
ari hosts add AZURE-GPU-SERVER  # Orca SSH 대상 이름, ~/.ssh/config 별칭, user@host[:port]
```

그 컴퓨터의 기록을 `ssh` 연결 하나로 2초마다 `rsync` 해 `~/.cache/agent-run-inspector/hosts/` 에 복사합니다. 그쪽에는 아무것도 설치하지 않고, `ssh`·`rsync` 만 있으면 됩니다(Node 필요 없음). ssh 가 묻지 않고 로그인할 수 있어야 합니다: 암호 걸린 키는 `ssh-add --apple-use-keychain ~/.ssh/<key>` 로 한 번 키체인에 넣고, `~/.ssh/config` 의 `Host *` 아래에 `UseKeychain yes` 와 `AddKeysToAgent yes` 를 두세요.

## The Mac app

`ari service install` 은 세 가지를 준비합니다.

- **백그라운드 서비스**: 로그인할 때 `http://127.0.0.1:7317/` 에서 시작됩니다(`--port <n>` 으로 변경).
- **Agent Run Inspector.app**: `~/Applications` 에 만들고 Dock 에 넣으며(`--no-dock` 으로 건너뜀) 메뉴 막대 항목도 띄웁니다. 로그인할 때는 메뉴 막대 항목만 띄웁니다. macOS 에 들어 있는 `osacompile` 로 이 Mac 에서 직접 만들므로 내려받을 것도, 개발자 서명도 없습니다.
- **1년 유지되는 로그인**: 그 주소를 북마크해도 됩니다. 탭에 "Signed out" 이 보이면 `ari open` 을 실행하세요.

**업데이트**: 앱이 한 시간마다 GitHub 의 최신 릴리스를 확인하고, npm 에서 받을 수 있게 되면 "Update to …" 를 제안합니다. 누르면 새 버전을 설치하고 다시 열립니다(1분 정도). npm 만 업데이트하고 `ari service install` 을 하지 않았으면 대신 "Rebuild App" 을 제안합니다. 손으로 하려면 [업데이트](#업데이트)를 보세요. `ari service uninstall` 이 서비스·앱·Dock 아이콘·로그인 항목을 지웁니다. 로그는 `~/Library/Logs/agent-run-inspector.log` 입니다.

### The menu bar

<img src="docs/menubar.png" width="400" alt="그룹별로 묶인 진행 중 세션 세 개가 보이는 메뉴 막대 패널: Shop API 는 test-writer 가 Bash 실행 중, Docs site 는 사용자 응답 대기, 그룹 없는 세션은 생각 중">

메뉴 막대 항목이 지금 진행 중인 세션 수를 셉니다. 누르면 세션이 그룹별로 묶인 패널이 나오고, 세션마다 지금 하는 일(도구 실행, "Thinking…", **Waiting for you**), 비용, 하위 에이전트가 보입니다. 세션을 누르면 앱 창에서 열립니다. 우클릭하면 진행 중인 세션, Open, Check for Updates, Quit 이 있는 간단한 메뉴가 나옵니다.

## Security

실행 기록에는 고객 데이터나 비밀이 있을 수 있으므로, 화면에 보이는 것 말고는 이 컴퓨터 밖으로 나가지 않습니다.

- 서버는 `127.0.0.1` 에서만 듣습니다. 실행마다 무작위 토큰을 만들어 HttpOnly·SameSite=Strict 쿠키로 바꾸고, 쿠키 없는 요청은 401 입니다. Host·Origin 헤더도 검사합니다.
- 서비스는 토큰 하나를 `~/.config/agent-run-inspector/service.json`(본인만 읽기 가능)에 두고, LaunchAgent 파일·프로세스 인자·로그에는 남기지 않습니다. Orca 플러그인은 이 토큰을 `Authorization: Bearer <token>` 으로 보내며, 이 헤더로는 Origin 헤더 없는 `GET /api/team`, `GET /api/meta`, `GET /api/system` 만 열립니다.
- 외부 요청은 업데이트 확인뿐입니다: 한 시간에 한 번 GitHub 의 이 프로젝트 최신 릴리스, 그리고 앱이 버전을 제안하기 전에 npm. CLI 확인은 `--no-update-check` 나 `ARI_NO_UPDATE_CHECK=1` 로 끕니다. CDN·웹 글꼴·텔레메트리 없음.
- 업데이트는 Update 를 누르거나 직접 명령을 실행할 때만 설치되고, 로그는 `~/Library/Logs/agent-run-inspector-update.log` 입니다.
- 원격 컴퓨터는 유일한 예외입니다: 그 기록을 사용자 자신의 ssh 로 이 컴퓨터에 **가져옵니다**. 그쪽에서는 고정 명령(`find`, `rsync`)만 돕니다.
- 읽기 전용: 기록 파일을 쓰거나 지우지 않습니다. 파일은 불투명 id 로만 찾으며 알려진 기록 폴더 안이어야 합니다.
- 보안 문제를 찾았다면 [SECURITY.md](SECURITY.md) 를 봐 주세요.

### Redaction

`--redact` 는 메시지 본문, 도구 입력 값, 과제, 명령, 오류 문구를 숨기고 길이와 키 이름만 남깁니다. `--redact=strict` 는 세션 제목, 프로젝트 이름, 브랜치, 폴더 경로까지 숨깁니다(화면 공유용).

## Cost

비용은 청구서가 아닌 추정치입니다. 모델 호출마다 내장 `prices.json`(100만 토큰당 USD, 기준일과 모델마다 출처 주소)으로 값을 매기고, 모르는 모델의 호출은 토큰만 보이며 합계에 부분 표시가 붙습니다. Claude Code 실행은 Claude Code 가 직접 기록한 합계가 있으면 그것을 쓰되, 팀원이나 Orca 작업자 세션이 들어 있는 실행은 예외입니다. `--prices <file>` 로 모델을 덮어쓰거나 더할 수 있습니다.

## Supported scope

Claude Code(메인 세션, 하위 에이전트, 에이전트 팀의 팀원, Orca 봇과 그 작업자)와 Codex CLI(0.40 ~ 0.166 롤아웃 파일). 넣지 않는 것: 에이전트 조작, 훅·프록시, 원격 접속·계정, Cursor·Gemini CLI 같은 다른 도구, 본문 검색, 내보내기, 알림.

### Known limits

- Codex 하위 에이전트는 시간으로 부모와 잇기 때문에, 여러 개가 동시에 시작하면 연결이 추정입니다.
- Claude Code 팀원은 기록 폴더가 리더와 같거나 그 아래일 때만 리더에 묶이고, 그 밖이면 별도 세션으로 나옵니다.
- 작업 폴더가 다른 실행(예: Orca 워크트리마다 하나씩)은 각각 별도 세션으로 나옵니다.
- Codex 작업자와 봇이 깨어날 때마다의 실행은 아직 따로 그리지 않습니다.

## Development

```sh
git clone https://github.com/th-yong/agent-run-inspector.git
cd agent-run-inspector
node bin/cli.js        # 또는: npm link 후 ari 실행
npm test && npm run lint
```

`node scripts/preview-team.js` 는 Home 의 Team·Work 보기를 꾸며 낸 데이터로 띄웁니다(스크린샷·리뷰용).

## Third-party assets

브랜드 아이콘은 simple-icons 15.22.0(CC0-1.0)에서 가져와 의존성 없이 인라인했고, 호출이 어느 제공사·서비스의 것인지 표시하는 데만 씁니다. 브랜드 이름과 로고의 상표는 각 회사 소유이며, 이 프로젝트는 그 회사들과 제휴하거나 보증받지 않았습니다. 가이드라인이 이런 사용을 허용하지 않는 회사의 로고는 그리지 않고 중립 기호로 대신합니다. 출처 표기, 상표 고지, 회사별 가이드라인 검토 결과는 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 에 있습니다.

## License

코드는 [MIT License](LICENSE) 를 따릅니다. 이 라이선스는 다른 회사의 브랜드 이름과 로고에는 적용되지 않습니다.

---

도움이 됐다면 [GitHub](https://github.com/th-yong/agent-run-inspector) 에 ⭐ 하나면 충분합니다.
