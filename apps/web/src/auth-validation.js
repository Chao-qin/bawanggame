export const USERNAME_MIN = 3
export const USERNAME_MAX = 20
export const PASSWORD_MIN = 8
export const PASSWORD_MAX = 128

const USERNAME = /^[a-z0-9_]+$/

/** Usernames are case-insensitive; the client sends the lower-case form the server stores. */
export function normalizeUsername(value) {
  return String(value ?? '').trim().toLowerCase()
}

export function usernameProblem(value) {
  const username = normalizeUsername(value)
  if (!username) return '请填写用户名'
  if (!USERNAME.test(username)) return '用户名只能用字母、数字和下划线'
  if (username.length < USERNAME_MIN || username.length > USERNAME_MAX) return `用户名要 ${USERNAME_MIN}–${USERNAME_MAX} 位`
  return ''
}

export function passwordProblem(value) {
  const password = String(value ?? '')
  const size = Array.from(password).length
  if (!size) return '请填写密码'
  if (size < PASSWORD_MIN) return `密码至少 ${PASSWORD_MIN} 位`
  if (size > PASSWORD_MAX) return `密码最多 ${PASSWORD_MAX} 位`
  return ''
}

export function passwordConfirmationProblem(password, confirmation) {
  const confirm = String(confirmation ?? '')
  if (!confirm) return '请再次输入密码'
  if (String(password ?? '') !== confirm) return '两次输入的密码不一致'
  return ''
}
