import assert from 'node:assert/strict'
import test from 'node:test'
import { normalizeUsername, passwordProblem, usernameProblem } from './auth-validation.js'

test('usernames are lower-cased and trimmed before they are checked', () => {
  assert.equal(normalizeUsername('  Achao_1 '), 'achao_1')
  assert.equal(usernameProblem('  Achao_1 '), '')
  assert.equal(usernameProblem('a b'), '用户名只能用字母、数字和下划线')
  assert.equal(usernameProblem('ab'), '用户名要 3–20 位')
  assert.equal(usernameProblem('a'.repeat(21)), '用户名要 3–20 位')
  assert.equal(usernameProblem(''), '请填写用户名')
  assert.equal(usernameProblem('名字'), '用户名只能用字母、数字和下划线')
})

test('passwords are measured in characters and never trimmed', () => {
  assert.equal(passwordProblem('12345678'), '')
  assert.equal(passwordProblem('  pass '), '密码至少 8 位')
  assert.equal(passwordProblem('  pass  '), '')
  assert.equal(passwordProblem(''), '请填写密码')
  assert.equal(passwordProblem('密码12345678'), '')
  assert.equal(passwordProblem('x'.repeat(129)), '密码最多 128 位')
})