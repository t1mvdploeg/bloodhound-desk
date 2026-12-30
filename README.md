<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="assets/logo-dark.png">
    <img src="assets/logo-light.png" alt="Bloodhound: an ASCII-art hound with its nose to the ground, following a trail of blood drops, above the word BLOODHOUND with BLOOD in red" width="560">
  </picture>
</p>

<p align="center">
  <b>A desk for your bloodhound hunts.</b><br>
  Watch a hunt live, read it back afterwards, and jump into any session with one click.
</p>

<p align="center">
  <a href="https://github.com/t1mvdploeg/bloodhound-desk/actions/workflows/ci.yml"><img src="https://github.com/t1mvdploeg/bloodhound-desk/actions/workflows/ci.yml/badge.svg" alt="ci"></a>
  <img src="https://img.shields.io/badge/Tauri-2-24C8DB" alt="Tauri 2">
  <img src="https://img.shields.io/badge/version-0.2.2-FA5252" alt="version 0.2.2">
  <a href="LICENSE"><img src="https://img.shields.io/badge/license-MIT-blue.svg" alt="License: MIT"></a>
</p>

[Bloodhound](https://github.com/t1mvdploeg/bloodhound) is a Claude Code plugin where one session (the alpha) runs other sessions (packs) and checks their work. Its pane in the terminal shows the hunt while it goes. Bloodhound Desk is a separate desktop app for everything the pane is too small for: what needs you right now, every pack side by side, and a full report once the hunt is over.

![The live view: two packs with a question for you, three packs with cost, pups and context, and the limit meter](assets/live.png)

## Start

The app does not include the plugin: it only reads what the plugin writes. Install the plugin in Claude Code first (0.7 or later for Stop hunt and the alpha's cost):

```sh
claude plugin marketplace add t1mvdploeg/bloodhound
claude plugin install bloodhound@bloodhound
```

For the app you need Node 22+, Rust (stable) and a terminal: on Windows, Windows Terminal (the buttons run PowerShell 7 (`pwsh`) when it is installed, else Windows PowerShell); on macOS, Terminal.app (the buttons open it through `osascript`, and Finder for folders and files).

```sh
npm install
npm run tauri dev
```

It reads `~/.claude/bloodhound/` by default. Set `BLOODHOUND_HOME` to read somewhere else.

No bloodhound hunts yet? Play a fake one:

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

- **Hunts**: the live hunt on top, the rest by day, each with its kind (build, check, research), cost and a red count when something waits for you. Search by goal or id, filter by kind, state and project; the filter survives a restart.
- **A live hunt**: *Needs you* first (a pack's question, a pack that went silent, a pack that is stuck), then a card per pack with status, model, pups, cost, context and the alpha's last word, then a timeline and the log. It refreshes every two seconds.
- **A finished hunt**: a report. The outcome first (for a sniff run: ready or not ready, and which parts were checked), then the findings per pack with severity, how to reproduce them and who confirmed them, the screenshots, the alpha's verdict per pack, and the hunt's own `report.md`.
- **Costs**: spend per day and per week, per project and per hunt. The alpha's own cost is included from plugin 0.7; older hunts are marked `alpha not recorded` and count their packs only.
- **Kennel**: how many packs and pups run at once (`kennel.json`, the plugin's own limits).
- **The limit meter** in the top bar: the 5-hour and weekly usage as last measured by the plugin, `unknown since reset` when a reset passed without a new measurement.

![The report of a finished sniff run: Not ready, with the parts that were checked and the facts of the hunt](assets/report.png)

## Tray and notifications

The app lives in the tray. Its tooltip reads `Bloodhound · 1 live · 1 need you · 5-hour 41%`, and the icon gets a red dot while something waits for you. Closing the window hides it to the tray (it says so once per start); use Quit in the tray menu to end the app.

A notification appears when a pack asks a question or gets stuck (**NEEDS YOU**), and when a hunt pauses or resumes for the usage limit. Not when a hunt finishes or a pack howls. Nothing is sent for what already waited when the app started.

## Buttons

Each button opens a terminal, a folder or a file, except Stop hunt, Export and the Kennel save.

| Button | What it does |
| --- | --- |
| Attach | `claude attach <session>` for that pack, in the pack's folder |
| Resume alpha | `claude --resume <session>` for a finished hunt |
| New hunt | `claude '/bloodhound:<kind> <goal>'` in the folder you pick (`sniff code` and `sniff app` need plugin 0.18) |
| Stop hunt | asks the alpha to stop, through `~/.claude/bloodhound/stop-request.json`; it picks the request up within 30 s. A hunt whose alpha is dead opens a terminal with `/bloodhound-stop` instead |
| Export | saves the report as one standalone HTML file in your Downloads folder (`bloodhound-<id>.html`, no scripts, no network); Show in folder selects it |
| Open folder | the hunt's folder in Explorer or Finder |

## The intro

It opens with the hound walking in, nose down, sniffing out the trail, before the name types itself in. Click or press a key to skip it. With reduced motion turned on you only see the last frame.

![The last frame of the intro: the hound on the blood trail above BLOODHOUND](assets/intro.png)

## How it works

The Rust side reads each hunt's folder in `runs/` (`run.json`, `alpha.json`, `pack/`, `verdicts/`, `log.md`, and each check pack's `*.findings.json` and screenshots) into one model, and tolerates fields that older runs lack. A hunt is live when bloodhound's `current` file names it and the alpha's heartbeat is fresh. The frontend is plain TypeScript with no framework. All text from a run is shown as text, never as HTML.

## What the app writes

It never writes inside `runs/`. It writes three things only, always to a `.tmp` file first and then renamed:

- `~/.claude/bloodhound/stop-request.json` (Stop hunt) and `~/.claude/bloodhound/kennel.json` (Kennel), next to `runs/`. These two ignore `BLOODHOUND_HOME`, because the plugin only looks in the real home folder.
- the export, in `~/Downloads`.

## What it does not do

- It does not approve, message or kill packs. A stop is a request to the alpha, which cleans up behind bloodhound's gates.
- The buttons only work on Windows and macOS for now. Viewing works everywhere Tauri runs.
- Notifications may look different (or be missing) in `tauri dev` than in a built app.

## Install

There is no signed installer. Build one yourself:

```sh
npm install
npx tauri build --bundles nsis   # Windows: the installer is in src-tauri/target/release/bundle/nsis/
```

### Install on a Mac

```sh
npm install
npx tauri build
```

The app is in `src-tauri/target/release/bundle/macos/`. It is not signed, so the first time, right-click it and choose Open, or clear the quarantine flag once:

```sh
xattr -dr com.apple.quarantine "/Applications/Bloodhound Desk.app"
```

Closing the window hides the app in the menu bar; click its Dock icon or the menu bar icon to bring it back.

## Fonts

IBM Plex Sans and IBM Plex Mono, bundled under `src/fonts/` and licensed under the SIL Open Font License (`src/fonts/OFL.txt`). Nothing is loaded from a CDN.

## Tests

```sh
npm test            # vitest (views, markdown, intro, shell, costs, kennel, report) and a check that no private path is in the repo
npm run test:rust   # the reader and the buttons, on sanitized example runs in fixtures/
```

## License

MIT
