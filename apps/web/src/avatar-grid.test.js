import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const read = (path) => readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8')

test('avatar tiles are square so the icon has equal padding on every side', () => {
  const settings = read('./components/settings-page.css')
  assert.match(settings, /\.avatarPick \{[^}]*aspect-ratio: 1;/s)
})

test('both avatar pickers use six columns on narrow screens', () => {
  const login = read('./components/login-page.css')
  const settings = read('./components/settings-page.css')
  assert.match(login, /@media \(max-width: 560px\) \{[\s\S]*?\.loginAvatars \{ grid-template-columns: repeat\(6, minmax\(0, 1fr\)\); \}/)
  assert.match(settings, /@media \(max-width: 560px\) \{[\s\S]*?\.avatarGrid \{ grid-template-columns: repeat\(6, minmax\(0, 1fr\)\); \}/)
  assert.doesNotMatch(login, /@media \(max-width: 560px\) \{[\s\S]*?\.loginAvatars \{ grid-template-columns: repeat\(8,/)
})