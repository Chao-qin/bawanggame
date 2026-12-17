import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

test('avatar tiles are square so the icon has equal padding on every side', () => {
  const settings = read('./components/settings-page.css')
  assert.match(settings, /\.avatarPick \{[^}]*aspect-ratio: 1;/s)
})

test('the login picker uses four columns on narrow screens instead of squeezing eight', () => {
  const login = read('./components/login-page.css')
  assert.match(login, /@media \(max-width: 560px\) \{[\s\S]*?\.loginAvatars \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\); \}/)
  assert.doesNotMatch(login, /@media \(max-width: 560px\) \{[\s\S]*?\.loginAvatars \{ grid-template-columns: repeat\(8,/)
})

test('the profile picker uses four columns on narrow screens too', () => {
  const settings = read('./components/settings-page.css')
  assert.match(settings, /@media \(max-width: 560px\) \{[\s\S]*?\.avatarGrid \{ grid-template-columns: repeat\(4, minmax\(0, 1fr\)\); \}/)
})