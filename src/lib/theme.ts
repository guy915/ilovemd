/**
 * Light or dark mode. The page follows the visitor's system until they choose with the button in
 * the header. `data-theme` on <html> is the only thing that styles look at.
 */

export type Theme = 'light' | 'dark'

const THEME_KEY = 'theme'

/** The browser's own bar, in the colour of the header */
const BAR_COLOURS: Record<Theme, string> = { light: '#ffffff', dark: '#141c31' }

/** Runs in <head> before the first paint, so that the page never flashes in the wrong mode */
export const THEME_SCRIPT = `(function(){var q=matchMedia('(prefers-color-scheme: dark)'),c=${JSON.stringify(BAR_COLOURS)};
function s(){var t;try{t=localStorage.getItem('${THEME_KEY}')}catch(e){}
if(t!=='light'&&t!=='dark')t=q.matches?'dark':'light';
document.documentElement.dataset.theme=t;
var m=document.querySelector('meta[name=theme-color]');if(m)m.content=c[t]}
s();q.addEventListener('change',s);addEventListener('storage',s)})()`

export function currentTheme(): Theme {
  return document.documentElement.dataset.theme === 'dark' ? 'dark' : 'light'
}

export function setTheme(theme: Theme): void {
  document.documentElement.dataset.theme = theme
  document.querySelector('meta[name=theme-color]')?.setAttribute('content', BAR_COLOURS[theme])
  try {
    localStorage.setItem(THEME_KEY, theme)
  } catch {
    // Storage is blocked: the choice lasts until the page is left
  }
}
