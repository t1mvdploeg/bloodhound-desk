// intro.html: plays only the intro, for screenshots (?intro=0.35 freezes it) and for timing it by eye.
import { playIntro } from './intro'

playIntro(document.body).then(() => {
  document.body.textContent = 'intro done; reload to play again'
  document.body.style.cssText = 'color:#9aa1a9;font:14px ui-monospace,monospace;padding:16px'
})
