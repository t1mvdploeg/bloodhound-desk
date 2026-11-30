// intro.html: plays only the intro, for screenshots (?intro=300 freezes it at 300 ms) and for timing it by eye.
import { playIntro } from './intro'

const counts = new Promise<{ total: number; live: number }>((ok) => setTimeout(() => ok({ total: 3, live: 1 }), 300))
playIntro(document.body, counts).then(() => {
  document.body.textContent = 'intro done; reload to play again'
  document.body.style.cssText = 'color:#9aa1a9;font:14px ui-monospace,monospace;padding:16px'
})
