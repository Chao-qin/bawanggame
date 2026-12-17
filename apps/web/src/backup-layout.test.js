import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const css = readFileSync(fileURLToPath(new URL('./components/settings-page.css', import.meta.url)), 'utf8')

test('backup cards share one spacing rhythm and equal-width action rows', () => {
  assert.match(css, /\.backupPage \{ max-width: 680px; \}/)
  assert.match(css, /\.backupPanel \{ display: grid; align-content: start; gap: 8px; \}/)
  assert.match(css, /\.backupActions \{[^}]*grid-template-columns: repeat\(2, minmax\(0, 1fr\)\);/s)
  assert.match(css, /\.backupActions \.adm-button \{ width: 100%; min-height: 44px; \}/)
  assert.match(css, /\.backupPrimaryAction \.adm-button \{ min-height: 46px; \}/)
  assert.match(css, /\.backupActionRow \.adm-button \{ width: 100%; min-height: 44px; \}/)
})

test('the sync-code join is one row and stacks only on very narrow screens', () => {
  assert.match(css, /\.cloudJoin \{[^}]*grid-template-columns: minmax\(0, 1fr\) auto;/s)
  assert.match(css, /@media \(max-width: 360px\) \{[\s\S]*?\.cloudJoin \{ grid-template-columns: 1fr; \}[\s\S]*?\.cloudJoinButton \{ width: 100%; \}/)
})