import './picker-preload.ts'
import './icon-preload.ts'
import './activity.ts'
import './peek-preload.ts'
import './across-preload.ts'
import './media-preload.ts'
import './extract.ts'
import { ipcRenderer } from 'electron'
import type { Login } from './shared.ts'

// Runs in the isolated world. No bridge or access to vault storage.
if (process.isMainFrame)
  ipcRenderer.on('fill', (_event, token: string, login: Login & { password: string }) => {
    function fill() {
      if (location.protocol !== 'https:' || location.origin !== login.origin || window !== window.top)
        return false
      const visible = (el: HTMLInputElement) =>
        !el.disabled &&
        !el.readOnly &&
        el.checkVisibility({
          checkOpacity: true,
          checkVisibilityCSS: true,
        }) &&
        el.getBoundingClientRect().width > 0 &&
        el.getBoundingClientRect().height > 0
      const fields = [...document.querySelectorAll<HTMLInputElement>('input[type="password" i]')].filter(
        visible,
      )
      const password = fields[0]
      const form = password?.form
      if (fields.length !== 1 || !form || password.autocomplete.includes('new-password')) return false
      if (form.method !== 'post' || new URL(form.action || location.href).origin !== login.origin)
        return false
      if (form.querySelector('[formaction], [formmethod]')) return false
      const username = [...form.querySelectorAll<HTMLInputElement>('input')].find(
        (input) => input.form === form && ['email', 'text', 'tel'].includes(input.type) && visible(input),
      )
      if (username) username.value = login.username
      password.value = login.password
      for (const field of [username, password]) {
        field?.dispatchEvent(new Event('input', { bubbles: true }))
        field?.dispatchEvent(new Event('change', { bubbles: true }))
      }
      return true
    }
    let success = false
    try {
      success = fill()
    } finally {
      ipcRenderer.send('fill-result', token, success)
    }
  })
