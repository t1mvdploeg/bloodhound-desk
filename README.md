<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.png">
    <img src="assets/logo-light.png" alt="Bloodhound: an ASCII-art hound with its nose to the ground, following a trail of blood drops, above the word BLOODHOUND with BLOOD in red" width="560">
  </picture>
</p>

<p align="center">
  <b>A desk for your bloodhound runs.</b><br>
  Watch a run live, read it back afterwards, and jump into any session with one click.
</p>

<p align="center">
  <a href="https://github.com/t1mvdploeg/bloodhound-desk/actions/workflows/ci.yml"><img src="https://github.com/t1mvdploeg/bloodhound-desk/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB" alt="Tauri 2">
  <img src="https://img.shields.io/badge/version-0.1.0-FA5252" alt="version 0.1.0">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
</p>

[Bloodhound](https://github.com/t1mvdploeg/bloodhound) is a Claude Code plugin where one session (the alpha) runs other sessions (packs) and checks their work. Its pane in the terminal shows the run while it goes. Bloodhound Desk is a separate desktop app for everything the pane is too small for: what needs you right now, every pack side by side, and a full report once the run is over.

![The live view: a question and a silent pack that need you, three packs with cost, pups and context](assets/live.png)

## Start

You need Node 22+, Rust (stable) and, on Windows, Windows Terminal. The buttons run PowerShell 7 (`pwsh`) when it is installed, else Windows PowerShell.

```sh
npm install
npm run tauri dev
```

It reads `~/.claude/bloodhound/` by default. Set `BLOODHOUND_HOME` to read somewhere else.

No bloodhound runs yet? Play a fake one:

```sh
npm run replay -- ./tmp/replay        # prints a BLOODHOUND_HOME to use
```

Then start the app on it with the printed path:

```powershell
$env:BLOODHOUND_HOME = '<printed path>'; npm run tauri dev
```

```sh
BLOODHOUND_HOME='<printed path>' npm run tauri dev
```

Or look at the demo data in a browser: `npm run dev`, then open `http://localhost:5190/dev.html`.

## What it shows

- **Runs**: the live run on top, the rest by day, each with its kind (build, check, research), cost and a red count when something waits for you.
- **A live run**: *Needs you* first (a pack's question, a pack that went silent, a pack that is stuck), then a card per pack with status, model, pups, cost, context and the alpha's last word, then a timeline and the log. It refreshes every two seconds.
- **A finished run**: a report. What was asked, how it ended, the findings per pack with severity, how to reproduce them and who confirmed them, the screenshots, the alpha's verdict per pack, and the run's own `report.md`.

![The report of a finished check run: stopped, six confirmed findings, parts and findings per pack](assets/report.png)

## Buttons

Each button opens a terminal or a folder. None of them write into a run.

| Button | What it does |
| --- | --- |
| Attach | `claude attach <session>` for that pack, in the pack's folder |
| Resume alpha | `claude --resume <session>` for a finished run |
| New run | `claude '/bloodhound:<kind> <goal>'` in the folder you pick |
| Open folder | the run's folder in Explorer |

## The intro

It opens with the hound walking in, nose down, sniffing out the trail, before the name types itself in. Click or press a key to skip it. With reduced motion turned on you only see the last frame.

![The last frame of the intro: the hound on the blood trail above BLOODHOUND](assets/intro.png)

## How it works

The Rust side reads the run folder (`run.json`, `alpha.json`, `pack/`, `verdicts/`, `log.md`, and each check pack's `*.findings.json` and screenshots) into one model, and tolerates fields that older runs lack. A run is live when bloodhound's `current` file names it and the alpha's heartbeat is fresh. The frontend is plain TypeScript with no framework. All text from a run is shown as text, never as HTML.

## What it does not do

- It never changes a run: no approving, stopping or messaging packs. That stays with the alpha, behind bloodhound's gates.
- The buttons only work on Windows for now. Viewing works everywhere Tauri runs.
- There is no installer yet. Run it with `npm run tauri dev`.
- Cost covers the packs only. Bloodhound does not record the alpha's own cost.

## Tests

```sh
npm test            # vitest (views, markdown, intro) and a check that no private path is in the repo
npm run test:rust   # the reader and the buttons, on sanitized example runs in fixtures/
```

## License

MIT
