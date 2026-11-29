// The app: start loading runs under the intro, show the window once there is a dark page to show, then play the intro.
import { getCurrentWindow } from '@tauri-apps/api/window'
import { pickApi } from './api'
import { startApp } from './app'
import { playIntro } from './intro'

startApp(document.getElementById('app')!, pickApi())
void playIntro(document.body)
// The window starts hidden (tauri.conf.json) so no white frame shows before the page paints.
if ('__TAURI_INTERNALS__' in window) requestAnimationFrame(() => void getCurrentWindow().show())
