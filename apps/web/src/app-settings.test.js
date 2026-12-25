import assert from 'node:assert/strict'
import test from 'node:test'
import { APP_SETTING_KEYS, applyAppSettings, readAppSettings } from './app-settings.js'

function storage(initial = {}) {
  const values = new Map(Object.entries(initial))
  return { getItem: (key) => values.get(key) ?? null, setItem: (key, value) => values.set(key, value) }
}

test('reads only the portable settings keys', () => {
  const value = storage({
    'xiaochao.theme.v1': 'dark',
    'xiaochao.input.schemes.v2': '{"scheme":"a"}',
    'xiaochao-device-id': 'not-portable',
  })
  assert.deepEqual(readAppSettings(value), {
    'xiaochao.theme.v1': 'dark',
    'xiaochao.input.schemes.v2': '{"scheme":"a"}',
  })
})

test('applies known string settings and ignores the rest', () => {
  const value = storage()
  const applied = applyAppSettings({ 'xiaochao.glass.v1': 'off', 'xiaochao-device-id': 'no', 'xiaochao.theme.v1': 7 }, { storage: value, win: null })
  assert.equal(applied, 1)
  assert.equal(value.getItem('xiaochao.glass.v1'), 'off')
  assert.equal(value.getItem('xiaochao-device-id'), null)
  assert.ok(APP_SETTING_KEYS.includes('xiaochao.glass.v1'))
})