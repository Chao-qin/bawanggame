// Key schemes: what every key does, for a game type (required), one game and one screen orientation (both optional).
// Stored in localStorage; every function takes its storage, like runtime/keypad-prefs.js.
//   triggers  { [target]: string[][] }: which controls press a key of the game (a phone action, or for Flash a keyboard
//             code): any one chord does, a chord needs all of its 1–3 controls held. null: the engine's defaults
//             (runtime/j2me/input-mapping.js owns them)
//   keys      { [on-screen keyboard]: { [key id]: target } }: the drawn keys that press something else than usual
//   keypad    { visible, style }: pins the on-screen keypad while the scheme is active; null follows the 「键盘」 page
import { byNativeOrder } from './native-keys.js'
import { codeTriggers, oldFlashKeys, oldGameId, OLD_SCHEMES_KEY, readOld, upgradeFlash } from './scheme-upgrade.js'
import { controlName, familyForRuntime, isTarget, keypadUnitIds, MAX_CHORD, targetLabel } from './system.js'
import { before, RUNTIME_NAMES } from '../names.js'
import { KEYPAD_FAMILIES } from '../runtime/keypad-prefs.js'
import { browserStorage } from '../storage.js'

export const SCHEMES_KEY = 'xiaochao.input.schemes.v2'
export const SCHEMES_EVENT = 'xiaochao:schemes'
export const RUNTIMES = Object.freeze(Object.entries(RUNTIME_NAMES).map(Object.freeze))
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

/** Unknown targets, empty, oversized and repeated chords dropped; null (the defaults) stays null. */
export function normalizeTriggers(runtime, value) {
  if (!isMap(value)) return null
  const triggers = {}
  for (const target of Object.keys(value)) {
    if (!isTarget(familyId(runtime), target) || !Array.isArray(value[target])) continue
    const chords = value[target].map(normalizeChord).filter(Boolean)
    const unique = [...new Map(chords.map((chord) => [chord.join(' '), chord])).values()]
    if (unique.length) triggers[target] = unique
  }
  return triggers
}

/** Unknown keyboards, keys and targets dropped. */
function normalizeKeys(runtime, value) {
  const keys = {}
  for (const keypad of KEYPAD_FAMILIES[familyId(runtime)].styles) {
    if (!isMap(value) || !Object.hasOwn(value, keypad) || !isMap(value[keypad])) continue
    const own = Object.entries(value[keypad]).filter(([unit, target]) => keypadUnitIds(keypad).has(unit) && isTarget(familyId(runtime), target))
    if (own.length) keys[keypad] = Object.fromEntries(own)
  }
  return keys
}

/** `keys` with drawn keys of one keyboard set to targets ({ [key id]: target }); null gives a key back its own. */
export function withKeys(keys, keypad, patch) {
  const own = { ...keys[keypad], ...patch }
  return { ...keys, [keypad]: Object.fromEntries(Object.entries(own).filter(([, target]) => target)) }
}

/** The targets a scheme's triggers have rows for: a phone's every key, for Flash the ones something presses. */
export function triggerTargets(runtime, triggers) {
  const family = familyForRuntime(runtime)
  return family.actions ? family.actions.map(([id]) => id) : Object.keys(triggers || {}).filter((target) => triggers[target].length).sort(byNativeOrder)
}

/** What each key of a physical keyboard presses by itself, as the engine's keyboardBindings(). */
export function keyboardBindings(triggers) {
  const bindings = {}
  for (const [target, chords] of Object.entries(triggers || {})) {
    for (const chord of chords) if (chord.length === 1 && isKeyboard(chord)) bindings[chord[0]] ||= target
  }
  return bindings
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
  return Object.keys(triggers || {}).filter((other) => other !== action && triggers[other].some((item) => chordKey(item) === key))
    .map((other) => targetLabel(familyId(runtime), other))
}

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
    keys: normalizeKeys(runtime, value.keys),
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

/** The key mapping the 「键盘」 page kept for a family before schemes, as triggers. */
function oldTriggers(family, storage) {
  const legacy = readJson(storage, `xiaochao.input.v1.global.${family}`)
  return isMap(legacy?.keyboard) && isMap(legacy?.gamepad) ? bindingTriggers(legacy.keyboard, legacy.gamepad) : null
}

/** Whether a Flash game has a mapping of its own from before schemes (the engine's legacyBindings). */
function hasOldMapping(storage, file) {
  try {
    const own = readJson(storage, `xiaochao.input.v1.${encodeURIComponent(`flash:${file}`)}`)
    return isMap(own?.keyboard) || isMap(own?.gamepad)
  } catch { return false } // a name that cannot be one
}

/** The Flash built-in scheme as an older version stored it. */
const oldBuiltin = (storage) => {
  const stored = readOld(storage, OLD_SCHEMES_KEY)?.schemes
  return (Array.isArray(stored) && stored.find((item) => item?.id === builtinId('flash'))) || { triggers: oldTriggers('flash', storage) }
}

/** The built-in scheme of a game type that was never edited. */
function firstBuiltin(runtime, storage) {
  const scheme = { id: builtinId(runtime), runtime, triggers: oldTriggers(familyId(runtime), storage) }
  return runtime === 'flash' ? upgradeFlash(scheme, oldFlashKeys(storage).of(null)) : scheme
}

function parseStore(saved, storage) {
  const schemes = new Map()
  for (const value of Array.isArray(saved?.schemes) ? saved.schemes : []) {
    const scheme = normalizeScheme(value)
    if (scheme) schemes.set(scheme.id, scheme)
  }
  for (const [runtime] of RUNTIMES) {
    if (!schemes.has(builtinId(runtime))) schemes.set(builtinId(runtime), normalizeScheme(firstBuiltin(runtime, storage)))
  }
  const active = isMap(saved?.active) ? Object.entries(saved.active).filter(([, id]) => schemes.has(id)) : []
  return { version: 2, schemes: [...schemes.values()], active: Object.fromEntries(active) }
}

/** The store as it is before the first change: what an older version stored, with the keys a Flash game's actions sent
 *  made part of its schemes. A game that had keys of its own gets its own copy of each shared scheme it uses. */
function upgradedStore(storage) {
  const old = readOld(storage, OLD_SCHEMES_KEY)
  const stored = Array.isArray(old?.schemes) ? old.schemes : []
  const flashKeys = oldFlashKeys(storage)
  const store = parseStore({ ...old, schemes: stored.map((scheme) => (scheme?.runtime === 'flash' ? upgradeFlash(scheme, flashKeys.of(scheme.game)) : scheme)) }, storage)
  const shared = JSON.stringify(flashKeys.of(null))
  for (const file of flashKeys.games) {
    const codes = flashKeys.of(file)
    // One with a mapping from before schemes gets it as its scheme when it starts (migrateLegacyBindings).
    if (JSON.stringify(codes) === shared || hasOldMapping(storage, file)) continue
    const game = oldGameId(file)
    const used = ORIENTATIONS.map((orientation) => ({ runtime: 'flash', game, orientation })).map((context) => [context, resolveIn(store, context)])
    for (const [context, scheme] of used) {
      if (scheme.game) continue
      const id = `flash-keys:${game}:${scheme.id}`
      if (!store.schemes.some((item) => item.id === id)) {
        const gameName = file === game ? file.replace(/\.swf$/i, '') : '本机游戏'
        const source = stored.find((item) => item?.id === scheme.id) || oldBuiltin(storage)
        const copy = { ...source, id, runtime: 'flash', name: unusedName(`${gameName.slice(0, MAX_NAME - 10)}（原按键）`, store.schemes), game, gameName, orientation: scheme.orientation, updatedAt: scheme.updatedAt }
        store.schemes.push(normalizeScheme(upgradeFlash(copy, codes)))
      }
      store.active[slotOf(context)] = id
    }
  }
  return store
}

function readStore(storage) {
  const saved = readJson(storage, SCHEMES_KEY)
  return isMap(saved) ? parseStore(saved, storage) : upgradedStore(storage)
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

const environment = ({ storage = browserStorage(), target = globalThis } = {}) => ({ storage, target })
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
  // Two changes within a millisecond still have an order in the list.
  const latest = Math.max(0, ...store.schemes.map((item) => item.updatedAt))
  const scheme = normalizeScheme({ ...value, updatedAt: Math.max(Date.now(), latest + 1) })
  if (!scheme) return refused('方案内容不完整，没有保存。')
  if (index < 0 && store.schemes.length >= MAX_SCHEMES) return refused('方案数量已达上限，请先删除不用的方案。')
  const previous = store.schemes[index]
  if (index < 0) store.schemes.push(scheme)
  else store.schemes[index] = scheme
  // A default scheme stays it in the orientations it is given, without taking one over from another scheme; it is not one
  // of another game type or of a single game. Any other edit leaves what is used alone.
  if (previous && (scheme.game || scheme.runtime !== previous.runtime)) clearDefault(store, scheme.id)
  else if (previous && scheme.orientation !== previous.orientation && clearDefault(store, scheme.id)) {
    for (const slot of slotsFor(scheme, { runtime: scheme.runtime })) store.active[slot] ||= scheme.id
  }
  return writeStore(store, env, scheme)
}

/** What is asked before a scheme is deleted. */
export const removeQuestion = (scheme) => `删除方案「${scheme.name}」？${scheme.game ? '' : `${before('其他', runtimeLabel(scheme.runtime))}也不能再用它。`}`

export function removeScheme(id, options) {
  const env = environment(options)
  const store = readStore(env.storage)
  const scheme = store.schemes.find((item) => item.id === id)
  if (!scheme || isBuiltin(scheme)) return refused('内置方案不能删除。')
  store.schemes = store.schemes.filter((item) => item.id !== id)
  store.active = Object.fromEntries(Object.entries(store.active).filter(([, value]) => value !== id))
  return writeStore(store, env)
}

// What every 「恢复默认」 of a scheme undoes; the floating keypad's place is the family's (runtime/keypad-prefs.js).
export const RESET_NOTE = '改过的按键会丢失；浮空键盘回到默认的位置和大小，同类游戏共用这个位置。'

export const newSchemeId = () => `s-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`

/** `base`, or the first of 「base 2」, 「base 3」… that no scheme has yet. */
export const freeName = (base, options) => unusedName(base, listSchemes(options))

function unusedName(base, schemes) {
  const taken = new Set(schemes.map((scheme) => scheme.name))
  const named = (suffix) => `${base.slice(0, MAX_NAME - suffix.length).trim()}${suffix}`
  let name = named('')
  for (let index = 2; taken.has(name); index += 1) name = named(` ${index}`)
  return name
}

export function duplicateScheme(id, options) {
  const source = getScheme(id, options)
  if (!source) return refused('方案已不存在。')
  return saveScheme({ ...source, id: newSchemeId(), name: freeName(`${source.name.slice(0, MAX_NAME - 5)} 副本`, options) }, options)
}

/** Adds a captured chord to the scheme it was captured for, as that scheme is now (`defaults`: the engine's). */
export function addChord(id, action, chord, defaults, options) {
  const scheme = getScheme(id, options)
  if (!scheme) return refused('方案已不存在。')
  const triggers = scheme.triggers || defaults?.triggers || {}
  const next = addTrigger(triggers, action, chord)
  if (next === triggers) return { ok: true, error: '', scheme }
  if (next[action].length > MAX_CHORDS) return refused(`一个键最多有 ${MAX_CHORDS} 种按法，请先移除不用的。`)
  return saveScheme({ ...scheme, triggers: next }, options)
}

/** Back to the default keys, drawn and physical; the built-in scheme also stops pinning the on-screen keypad. */
export function resetScheme(id, options) {
  const source = getScheme(id, options)
  if (!source) return refused('方案已不存在。')
  return saveScheme({ ...source, triggers: null, keys: {}, keypad: isBuiltin(source) ? null : source.keypad }, options)
}

const matches = (scheme, { runtime, game = null, orientation = null }) => scheme.runtime === runtime
  && (scheme.game === null || scheme.game === game)
  && (scheme.orientation === null || scheme.orientation === orientation)
const specificity = (scheme) => (isBuiltin(scheme) ? -1 : (scheme.game ? 2 : 0) + (scheme.orientation ? 1 : 0))
const slotOf = ({ runtime, game = null, orientation = null }) => `${runtime}|${game || ''}|${orientation || ''}`

// Oldest first among equals, so editing a scheme or adding another one never changes what a game uses.
function matching(store, context) {
  return store.schemes.filter((scheme) => matches(scheme, context)).sort((a, b) => specificity(b) - specificity(a))
}

/** The schemes a game can use in an orientation, most specific first (then in the order they were made); built-in last. */
export function matchingSchemes(context, options) {
  return matching(readStore(environment(options).storage), context)
}

/** The scheme in use: the player's pick for this game while it still matches, else a scheme made for this game, else the
 *  game type's default (setDefaultScheme), else the built-in one. */
export const resolveScheme = (context, options) => resolveIn(readStore(environment(options).storage), context)

function resolveIn(store, context) {
  const candidates = matching(store, context)
  const at = (slot) => candidates.find((scheme) => scheme.id === store.active[slot])
  return at(slotOf(context)) || candidates.find((scheme) => scheme.game) || at(slotOf({ ...context, game: null }))
    || candidates.find(isBuiltin) || null
}

// A pick of a scheme for both orientations holds in both.
const slotsFor = (scheme, context) => (scheme.orientation ? [scheme.orientation] : ORIENTATIONS).map((orientation) => slotOf({ ...context, orientation }))

export function selectScheme(context, id, options) {
  const env = environment(options)
  const store = readStore(env.storage)
  const scheme = store.schemes.find((item) => item.id === id)
  if (!scheme || !matches(scheme, context)) return refused('这个方案不适用于当前游戏。')
  for (const slot of slotsFor(scheme, context)) store.active[slot] = id
  return writeStore(store, env, scheme)
}

const isDefaultSlot = (slot) => slot.split('|')[1] === ''

function clearDefault(store, id) {
  const slots = Object.keys(store.active).filter((slot) => isDefaultSlot(slot) && store.active[slot] === id)
  for (const slot of slots) delete store.active[slot]
  return slots.length > 0
}

/** Whether games of its type that have neither a pick nor a scheme of their own use this scheme, in either orientation
 *  (another default one may have the other). */
export function isDefaultScheme(scheme, options) {
  const { active } = readStore(environment(options).storage)
  return Object.keys(active).some((slot) => isDefaultSlot(slot) && active[slot] === scheme.id)
}

/** Whether some game resolves to this scheme now: picked for one game, its own scheme, or the type's default. A scheme
 *  that exists but is superseded by another one of the same game is not in use. */
export function isSchemeInUse(scheme, options) {
  if (!scheme) return false
  const store = readStore(environment(options).storage)
  const picked = Object.entries(store.active).some(([slot, id]) => {
    if (id !== scheme.id) return false
    const [runtime, game, orientation] = slot.split('|')
    return matches(scheme, { runtime, game: game || null, orientation: orientation || null })
  })
  if (picked) return true
  // A game's own scheme is used without being picked, unless another scheme of that game wins the pick or the order.
  if (!scheme.game) return false
  return (scheme.orientation ? [scheme.orientation] : ORIENTATIONS)
    .some((orientation) => resolveIn(store, { runtime: scheme.runtime, game: scheme.game, orientation })?.id === scheme.id)
}

/** Where games of its type that have neither a pick nor a scheme of their own use this scheme: 'both' orientations, one
 *  of them, or null. */
export function defaultScope(scheme, options) {
  const used = ORIENTATIONS.filter((orientation) => resolveScheme({ runtime: scheme.runtime, orientation }, options)?.id === scheme.id)
  return used.length === 2 ? 'both' : used[0] || null
}

/** Makes a scheme for every game of its type the default one (in its orientation), or stops it being that. */
export function setDefaultScheme(id, on, options) {
  const env = environment(options)
  const store = readStore(env.storage)
  const scheme = store.schemes.find((item) => item.id === id)
  if (!scheme || scheme.game) return refused('只有适用于所有游戏的方案可以设为默认。')
  clearDefault(store, id)
  if (on) for (const slot of slotsFor(scheme, { runtime: scheme.runtime })) store.active[slot] = id
  return writeStore(store, env, scheme)
}

const isGamepad = (chord) => chord.every((control) => /^(button|axis):/.test(control))
const isKeyboard = (chord) => chord.every((control) => !/^(button|axis|screen):/.test(control))

/** What a new scheme can start from; `defaults` are the engine's (InputMapping.family(id).defaults). */
export function templates(runtime, defaults) {
  const only = (keep) => Object.fromEntries(Object.entries(defaults?.triggers || {})
    .map(([action, chords]) => [action, chords.filter(keep)]).filter(([, chords]) => chords.length))
  // A Flash game reads the keyboard itself, whatever the scheme says.
  const flash = runtime === 'flash'
  return [
    { id: 'default', name: '常规', description: '键盘、手柄和屏幕按键都能用', triggers: null, keypad: { visible: null, style: null } },
    { id: 'gamepad', name: '手柄', description: flash ? '手柄操作，隐藏屏幕键盘；键盘按键直接输入游戏' : '只响应手柄，隐藏屏幕键盘', triggers: only(isGamepad), keypad: { visible: false, style: null } },
    { id: 'touch', name: '触屏', description: flash ? '屏幕键盘操作；键盘按键直接输入游戏' : '只用屏幕键盘', triggers: {}, keypad: { visible: true, style: null } },
    {
      id: 'keyboard', name: '键盘', triggers: only(isKeyboard), keypad: { visible: false, style: null },
      description: flash ? '按键直接输入游戏，隐藏屏幕键盘' : '只响应实体键盘，隐藏屏幕键盘',
    },
  ]
}

/** A new scheme from a template, saved. `scope`: { runtime, game, gameName, orientation }; `options.name`: what the player
 *  calls it, or a name is made up. */
export function createScheme(scope, templateId, defaults, options) {
  const template = templates(scope.runtime, defaults).find((item) => item.id === templateId)
  const name = text(options?.name, MAX_NAME) || freeName(`${scope.gameName ? `${scope.gameName.slice(0, MAX_NAME - 8)} ` : ''}${template.name}方案`, options)
  return saveScheme({ ...scope, id: newSchemeId(), name, triggers: template.triggers, keypad: template.keypad }, options)
}

/** A game's own key mapping from before schemes, as a scheme of that game. A half it does not have (keyboard or
 *  gamepad) followed the shared mapping, so it comes from the built-in scheme. Safe to repeat. */
export function migrateLegacyBindings({ runtime, game, gameName }, legacy, defaults, options) {
  const id = `legacy:${runtime}:${game}`
  const existing = getScheme(id, options)
  if (existing) return { ok: true, error: '', scheme: existing }
  const { storage } = environment(options)
  const codesOf = oldFlashKeys(storage).of
  const codes = runtime === 'flash' ? codesOf(game) : null
  const current = getScheme(builtinId(runtime), options)
  // A Flash built-in scheme that is as it was stored has the keys this game's actions sent, not every game's.
  const asStored = (game) => normalizeTriggers('flash', upgradeFlash(oldBuiltin(storage), codesOf(game)).triggers)
  const unchanged = codes && JSON.stringify(current.triggers) === JSON.stringify(asStored(null))
  const base = (unchanged ? asStored(game) : current.triggers) || defaults?.triggers || {}
  const named = (map) => (codes ? codeTriggers(bindingTriggers(map), codes) : bindingTriggers(map))
  const half = (map, keep) => (isMap(map) ? named(map)
    : Object.fromEntries(Object.entries(base).map(([action, chords]) => [action, chords.filter(keep)])))
  const keyboard = half(legacy.keyboard, isKeyboard)
  const gamepad = half(legacy.gamepad, (chord) => !isKeyboard(chord))
  const triggers = {}
  for (const action of Object.keys({ ...keyboard, ...gamepad })) triggers[action] = [...(keyboard[action] || []), ...(gamepad[action] || [])]
  const suffix = '（原单独映射）'
  const scheme = { id, name: `${gameName.slice(0, MAX_NAME - suffix.length)}${suffix}`, runtime, game, gameName }
  return saveScheme({ ...(codes && upgradeFlash(scheme, codes)), ...scheme, triggers }, options)
}
