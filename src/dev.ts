// The app without the intro, for checking views: dev.html?theme=light|dark#run=<id> (or #new).
import { pickApi } from './api'
import { startApp } from './app'

const theme = new URLSearchParams(location.search).get('theme')
if (theme === 'light' || theme === 'dark') document.documentElement.dataset.theme = theme
startApp(document.getElementById('app')!, pickApi())
