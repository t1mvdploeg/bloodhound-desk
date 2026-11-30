// The app: start loading runs under the intro, show the window once there is a dark page to show, then play the intro.
import { getCurrentWindow } from '@tauri-apps/api/window'
import { pickApi } from './api'
import { startApp } from './app'
import { playIntro } from './intro'

const api = pickApi()
startApp(document.getElementById('app')!, api)
void playIntro(document.body, api.listRuns().then((r) => ({ total: r.length, live: r.filter((x) => x.state === 'live').length })))
// The window starts hidden (tauri.conf.json) so no white frame shows before the page is there.
// Not in requestAnimationFrame: macOS runs no frames for a hidden window, so it would never show.
if ('__TAURI_INTERNALS__' in window) void getCurrentWindow().show()
