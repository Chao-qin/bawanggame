// Key schemes: which controls press each virtual key, for a game type (required), one game and one screen orientation
// (both optional). Stored in localStorage; every function takes its storage, like runtime/keypad-prefs.js.
//   triggers  { [action]: string[][] }: any one chord presses the action, a chord needs all of its 1–3 controls held.
//             null: the engine's defaults (runtime/j2me/input-mapping.js owns them)
//   keypad    { visible, style }: pins the on-screen keypad while the scheme is active; null follows the 「键盘」 page
import { actionLabel, controlName, familyForRuntime, MAX_CHORD } from './system.js'
import { KEYPAD_FAMILIES } from '../runtime/keypad-prefs.js'

export const SCHEMES_KEY = 'xiaochao.input.schemes.v1'
export const SCHEMES_EVENT = 'xiaochao:schemes'
export const RUNTIMES = Object.freeze([['j2me', 'J2ME'], ['maopao', '冒泡社区'], ['flash', 'Flash']].map(Object.freeze))
const MAX_CHORDS = 12
const MAX_SCHEMES = 200
const MAX_NAME = 30
const ORIENTATIONS = ['portrait', 'landscape']

const isMap = (value) => Boolean(value) && typeof value === 'object' && !Array.isArray(value)
const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '')
const familyId = (runtime) => familyForRuntime(runtime)?.id || 'phone'

export const runtimeLabel = (runtime) => RUNTIMES.find(([id]) => id === runtime)?.[1] || ''
export const builtinId = (runtime) => `builtin:${runtime}`
export const isBuiltin = (scheme) => scheme.id === builtinId(scheme.runtime)

/** The game a scheme is for, as the player names it: a JAR installed in this browser is not the server's file. */
export const schemeGame = (game) => (game.local ? `local:${game.file}` : game.file)

// A digit key is bound by code (Digit5) and by character ('5'); both spellings are one physical key.
const canonical = (control) => (/^\d$/.test(control) ? `Digit${control}` : control)
/** Equal for chords of the same physical controls. */
export const chordKey = (chord) => chord.map(canonical).sort().join(' ')

/** The chord as it is said: shoulder buttons, modifiers and soft keys before the key they combine with. */
export function chordParts(chord) {
  const weight = (control) => (/^(button:[4-7]|(Shift|Control|Alt|Meta)(Left|Right)|screen:(choice|back))$/.test(control) ? 0 : 1)
  return [...chord].sort((a, b) => weight(a) - weight(b))
}

export const chordName = (chord, options) => chordParts(chord).map((control) => controlName(control, options)).join(' + ')

/** An action's chords, one per physical combination (Digit5 and '5' read the same). */
export function chordsOf(triggers, action) {
  return [...new Map((triggers?.[action] || []).map((chord) => [chordKey(chord), chord])).values()]
}

function normalizeChord(value) {
  if (!Array.isArray(value)) return null
  if (!value.every((control) => typeof control === 'string' && control.length > 0 && control.length <= 40)) return null
  const chord = [...new Set(value)].sort()
  return chord.length >= 1 && chord.length <= MAX_CHORD ? chord : null
}

/** Unknown actions, empty, oversized and repeated chords dropped; null (the defaults) stays null. */
export function normalizeTriggers(runtime, value) {
  if (!isMap(value)) return null
  const triggers = {}
  for (const [action] of familyForRuntime(runtime)?.actions || []) {
    if (!Object.hasOwn(value, action) || !Array.isArray(value[action])) continue
    const chords = value[action].map(normalizeChord).filter(Boolean)
    const unique = [...new Map(chords.map((chord) => [chord.join(' '), chord])).values()].slice(0, MAX_CHORDS)
    if (unique.length) triggers[action] = unique
  }
  return triggers
}

export function addTrigger(triggers, action, chord) {
  const own = triggers[action] || []
  if (own.some((item) => chordKey(item) === chordKey(chord))) return triggers
  return { ...triggers, [action]: [...own, chord] }
}

export function removeTrigger(triggers, action, chord) {
  return { ...triggers, [action]: (triggers[action] || []).filter((item) => chordKey(item) !== chordKey(chord)) }
}

/** The other actions that the same chord presses, as labels. */
export function conflictsOf(runtime, triggers, action, chord) {
  const key = chordKey(chord)
  const family = familyForRuntime(runtime)
  return family.actions.filter(([other]) => other !== action && (triggers?.[other] || []).some((item) => chordKey(item) === key))
    .map(([other]) => actionLabel(family.id, other))
}

/** Whether the triggers use on-screen keys as controls. */
export const usesScreenKeys = (triggers) => Object.values(triggers || {}).some((chords) => chords.some((chord) => chord.some((control) => control.startsWith('screen:'))))

function normalizeScheme(value) {
  if (!isMap(value)) return null
  const id = text(value.id, 500)
  const runtime = RUNTIMES.find(([name]) => name === value.runtime)?.[0]
  if (!id || !runtime || (id.startsWith('builtin:') && id !== builtinId(runtime))) return null
  const builtin = id === builtinId(runtime)
  // Compared with the running game's file name, so it is kept as it is.
  const game = !builtin && typeof value.game === 'string' && value.game.length <= 400 ? value.game : ''
  const keypad = isMap(value.keypad) ? value.keypad : {}
  return {
    id,
    name: builtin ? '内置默认' : text(value.name, MAX_NAME) || '未命名方案',
    runtime,
    game: game || null,
    gameName: game ? text(value.gameName, 120) || game : '',
    orientation: !builtin && ORIENTATIONS.includes(value.orientation) ? value.orientation : null,
    triggers: normalizeTriggers(runtime, value.triggers),
    keypad: {
      visible: typeof keypad.visible === 'boolean' ? keypad.visible : null,
      style: KEYPAD_FAMILIES[familyId(runtime)].styles.includes(keypad.style) ? keypad.style : null,
    },
    updatedAt: Number.isFinite(value.updatedAt) ? value.updatedAt : 0,
  }
}

function readJson(storage, key) {
  try { return JSON.parse(storage?.getItem(key) || 'null') } catch { return null }
}

/** Flat bindings (control → action) as triggers. */
function bindingTriggers(...maps) {
  const triggers = {}
  for (const [control, action] of maps.flatMap((map) => Object.entries(map))) {
    if (typeof action === 'string') triggers[action] = [...(Object.hasOwn(triggers, action) ? triggers[action] : []), [control]]
  }
  return triggers
}

/** The built-in scheme of a game type that was never edited: the key mapping the 「键盘」 page kept before schemes. */
function firstBuiltin(runtime, storage) {
  const legacy = readJson(storage, `xiaochao.input.v1.global.${familyId(runtime)}`)
  const triggers = isMap(legacy?.keyboard) && isMap(legacy?.gamepad) ? bindingTriggers(legacy.keyboard, legacy.gamepad) : null
  return normalizeScheme({ id: builtinId(runtime), runtime, triggers })
}

function readStore(storage) {
  const saved = readJson(storage, SCHEMES_KEY)
  const schemes = new Map()
  for (const value of Array.isArray(saved?.schemes) ? saved.schemes.slice(0, MAX_SCHEMES) : []) {
    const scheme = normalizeScheme(value)
    if (scheme) schemes.set(scheme.id, scheme)
  }
  for (const [runtime] of RUNTIMES) {
    if (!schemes.has(builtinId(runtime))) schemes.set(builtinId(runtime), firstBuiltin(runtime, storage))
  }
  const active = isMap(saved?.active) ? Object.entries(saved.active).filter(([, id]) => schemes.has(id)) : []
  return { version: 1, schemes: [...schemes.values()], active: Object.fromEntries(active) }
}

// `ok: false`: nothing was changed (storage full or blocked) and the caller has to say so.
function writeStore(store, { storage, target }, scheme = null) {
  try {
    if (!storage) throw new Error('no storage')
    storage.setItem(SCHEMES_KEY, JSON.stringify(store))
  } catch {
    return { ok: false, error: '没有保存成功：设备存储空间不足，或浏览器禁止了本站保存数据。', scheme: null }
  }
  try { target?.dispatchEvent?.(new CustomEvent(SCHEMES_EVENT)) } catch {}
  return { ok: true, error: '', scheme }
}

const environment = ({ storage = globalThis.localStorage, target = globalThis } = {}) => ({ storage, target })
const refused = (error) => ({ ok: false, error, scheme: null })

/** Every scheme: the built-in one of each game type first, then the most recently changed. */
export function listSchemes(options) {
  return readStore(environment(options).storage).schemes.sort((a, b) => isBuiltin(b) - isBuiltin(a) || b.updatedAt - a.updatedAt)
}

export const getScheme = (id, options) => listSchemes(options).find((scheme) => scheme.id === id) || null

/** Adds the scheme or replaces the one with its id. */
export function saveScheme(value, options) {
  const env = environment(options)
  const store = readStore(env.storage)
  const index = store.schemes.findIndex((item) => item.id === value?.id)
  // Two changes within a millisecond still have an order.
  const latest = Math.max(0, ...store.schemes.map((item) => item.updatedAt))
  const scheme = normalizeScheme({ ...value, updatedAt: Math.max(Date.now(), latest + 1) })
  if (!scheme) return refused('方案内容不完整，没有保存。')
  if (index < 0 && store.schemes.length >= MAX_SCHEMES) return refused('方案数量已达上限，请先删除不用的方案。')
  if (index < 0) store.schemes.push(scheme)
  else store.schemes[index] = scheme
  return writeStore(store, env, scheme)
}

export function removeScheme(id, options) {
  const env = environment(options)
  const store = readStore(env.storage)
  const scheme = store.schemes.find((item) => item.id === id)
  if (!scheme || isBuiltin(scheme)) return refused('内置方案不能删除。')
  store.schemes = store.schemes.filter((item) => item.id !== id)
  store.active = Object.fromEntries(Object.entries(store.active).filter(([, value]) => value !== id))
  return writeStore(store, env)
}

export const newSchemeId = () => `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

export function duplicateScheme(id, options) {
  const source = getScheme(id, options)
  if (!source) return refused('方案已不存在。')
  return saveScheme({ ...source, id: newSchemeId(), name: `${source.name.slice(0, MAX_NAME - 3)} 副本` }, options)
}

/** Back to the default keys; the built-in scheme also stops pinning the on-screen keypad. */
export function resetScheme(id, options) {
  const source = getScheme(id, options)
  if (!source) return refused('方案已不存在。')
  return saveScheme({ ...source, triggers: null, keypad: isBuiltin(source) ? null : source.keypad }, options)
}

const matches = (scheme, { runtime, game = null, orientation = null }) => scheme.runtime === runtime
  && (scheme.game === null || scheme.game === game)
  && (scheme.orientation === null || scheme.orientation === orientation)
const specificity = (scheme) => (isBuiltin(scheme) ? -1 : (scheme.game ? 2 : 0) + (scheme.orientation ? 1 : 0))
const slotOf = ({ runtime, game = null, orientation = null }) => `${runtime}|${game || ''}|${orientation || ''}`

/** The schemes a game can use in an orientation, most specific first (then most recently changed); built-in last. */
export function matchingSchemes(context, options) {
  return listSchemes(options).filter((scheme) => matches(scheme, context))
    .sort((a, b) => specificity(b) - specificity(a) || b.updatedAt - a.updatedAt)
}

/** The scheme in use: the player's own pick while it still matches, else the most specific one, else the built-in. */
export function resolveScheme(context, options) {
  const candidates = matchingSchemes(context, options)
  const picked = readStore(environment(options).storage).active[slotOf(context)]
  return candidates.find((scheme) => scheme.id === picked) || candidates[0] || null
}

export function selectScheme(context, id, options) {
  const env = environment(options)
  const store = readStore(env.storage)
  const scheme = store.schemes.find((item) => item.id === id)
  if (!scheme || !matches(scheme, context)) return refused('这个方案不适用于当前游戏。')
  store.active[slotOf(context)] = id
  return writeStore(store, env, scheme)
}

const isGamepad = (chord) => chord.every((control) => /^(button|axis):/.test(control))
const isKeyboard = (chord) => chord.every((control) => !/^(button|axis|screen):/.test(control))

/** What a new scheme can start from; `defaults` are the engine's (InputMapping.family(id).defaults). */
export function templates(runtime, defaults) {
  const only = (keep) => Object.fromEntries(Object.entries(defaults?.triggers || {})
    .map(([action, chords]) => [action, chords.filter(keep)]).filter(([, chords]) => chords.length))
  return [
    { id: 'default', name: '默认', description: '键盘、手柄和屏幕按键都能用', triggers: null, keypad: { visible: null, style: null } },
    { id: 'gamepad', name: '手柄', description: '只响应手柄，隐藏屏幕键盘', triggers: only(isGamepad), keypad: { visible: false, style: null } },
    { id: 'touch', name: '触屏', description: '只用屏幕键盘', triggers: {}, keypad: { visible: true, style: null } },
    {
      id: 'keyboard', name: '键盘', triggers: only(isKeyboard), keypad: { visible: false, style: null },
      description: runtime === 'flash' ? '按键直接输入游戏，隐藏屏幕键盘' : '只响应实体键盘，隐藏屏幕键盘',
    },
  ]
}

/** A new scheme from a template, saved. `scope`: { runtime, game, gameName, orientation }. */
export function createScheme(scope, templateId, defaults, options) {
  const template = templates(scope.runtime, defaults).find((item) => item.id === templateId)
  const taken = new Set(listSchemes(options).map((scheme) => scheme.name))
  const base = `${scope.gameName ? `${scope.gameName.slice(0, MAX_NAME - 8)} ` : ''}${template.name}方案`
  let name = base
  for (let index = 2; taken.has(name); index += 1) name = `${base} ${index}`
  return saveScheme({ ...scope, id: newSchemeId(), name, triggers: template.triggers, keypad: template.keypad }, options)
}

/** A game's own key mapping from before schemes, as a scheme of that game. A half it does not have (keyboard or
 *  gamepad) followed the shared mapping, so it comes from the built-in scheme. Safe to repeat. */
export function migrateLegacyBindings({ runtime, game, gameName }, legacy, defaults, options) {
  const id = `legacy:${runtime}:${game}`
  const existing = getScheme(id, options)
  if (existing) return { ok: true, error: '', scheme: existing }
  const base = getScheme(builtinId(runtime), options).triggers || defaults?.triggers || {}
  const half = (map, keep) => (isMap(map) ? bindingTriggers(map)
    : Object.fromEntries(Object.entries(base).map(([action, chords]) => [action, chords.filter(keep)])))
  const keyboard = half(legacy.keyboard, isKeyboard)
  const gamepad = half(legacy.gamepad, (chord) => !isKeyboard(chord))
  const triggers = {}
  for (const action of Object.keys({ ...keyboard, ...gamepad })) triggers[action] = [...(keyboard[action] || []), ...(gamepad[action] || [])]
  const suffix = '（原单独映射）'
  return saveScheme({ id, name: `${gameName.slice(0, MAX_NAME - suffix.length)}${suffix}`, runtime, game, gameName, triggers }, options)
}
