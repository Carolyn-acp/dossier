// Dark / soft theme switch. The choice is saved in localStorage and applied as
// <html data-theme="dark|soft">; colours come from the tokens in src/assets/main.css.
// index.html applies the saved theme before Vue loads, so pages never flash the wrong theme.
import { ref, watch } from 'vue'

export type Theme = 'dark' | 'soft'
export const THEME_KEY = 'dossier.theme'

function initialTheme(): Theme {
  const attr = document.documentElement.dataset.theme
  return attr === 'soft' ? 'soft' : 'dark'
}

// Module-level so every component shares one value.
const theme = ref<Theme>(initialTheme())

watch(theme, (value) => {
  document.documentElement.dataset.theme = value
  try {
    localStorage.setItem(THEME_KEY, value)
  } catch {
    // storage unavailable (private mode): the theme still applies for this visit
  }
})

export function useTheme() {
  const toggle = () => {
    theme.value = theme.value === 'dark' ? 'soft' : 'dark'
  }
  return { theme, toggle }
}
