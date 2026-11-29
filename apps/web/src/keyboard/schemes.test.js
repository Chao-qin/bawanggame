import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addChord, addTrigger, builtinId, chordName, chordsOf, conflictsOf, createScheme, defaultScope, duplicateScheme, getScheme, isDefaultScheme, listSchemes,
  matchingSchemes, migrateLegacyBindings, removeScheme, removeTrigger, resetScheme, resolveScheme, saveScheme, schemeGame, SCHEMES_KEY,
  selectScheme, setDefaultScheme, templates, usesScreenKeys,
} from './schemes.js'

function environment(initial = {}) {
  const values = new Map(Object.entries(initial).map(([key, value]) => [key, typeof value === 'string' ? value : JSON.stringify(value)]))
  let events = 0
  let full = false
  return {
    storage: {
      getItem: (key) => values.get(key) ?? null,
      setItem: (key, value) => { if (full) throw new Error('QuotaExceededError'); values.set(key, value) },
    },
    target: { dispatchEvent: () => { events += 1 } },
    events: () => events,
    fill: () => { full = true },
  }
}

const DEFAULTS = { triggers: { up: [['ArrowUp'], ['button:12']], ok: [['Enter'], ['button:0']], num5: [['Digit5'], ['5'], ['Numpad5']] } }
const make = (env, patch) => saveScheme({ id: patch.name, runtime: 'j2me', triggers: {}, ...patch }, env).scheme

test('a game uses its own scheme, then the type\'s default, then the built-in one; making or editing schemes changes nothing', () => {
  const env = environment()
  const portrait = { runtime: 'j2me', game: 'a.jar', orientation: 'portrait' }
  const landscape = { ...portrait, orientation: 'landscape' }
  make(env, { name: 'general' })
  make(env, { name: 'upright', orientation: 'portrait' })
  make(env, { name: 'other-game', game: 'b.jar', orientation: 'portrait' })
  make(env, { name: 'flash', runtime: 'flash', game: 'a.jar' })
  assert.equal(resolveScheme(portrait, env).id, builtinId('j2me'))
  assert.equal(setDefaultScheme('general', true, env).ok, true)
  assert.deepEqual([portrait, landscape].map((context) => resolveScheme(context, env).id), ['general', 'general'])
  setDefaultScheme('upright', true, env)
  assert.deepEqual([portrait, landscape].map((context) => resolveScheme(context, env).id), ['upright', 'general'])
  assert.deepEqual(['upright', 'general'].map((id) => isDefaultScheme(getScheme(id, env), env)), [true, true])
  setDefaultScheme('upright', false, env)
  assert.equal(resolveScheme(portrait, env).id, builtinId('j2me'))
  make(env, { name: 'game', game: 'a.jar' })
  make(env, { name: 'game-2', game: 'a.jar' })
  assert.deepEqual(matchingSchemes(portrait, env).map((scheme) => scheme.id), ['game', 'game-2', 'upright', 'general', builtinId('j2me')])
  make(env, { name: 'game-2', game: 'a.jar' })
  assert.equal(resolveScheme(portrait, env).id, 'game', 'editing the other one does not switch to it')
  assert.equal(setDefaultScheme('game', true, env).ok, false)
})

test('the default switch says what is used: with two defaults, and when the scope of a default one changes', () => {
  const env = environment()
  const used = () => ['portrait', 'landscape'].map((orientation) => resolveScheme({ runtime: 'j2me', game: 'a.jar', orientation }, env).id)
  const on = (id) => isDefaultScheme(getScheme(id, env), env)
  const builtin = builtinId('j2me')
  make(env, { name: 'both' })
  make(env, { name: 'wide', orientation: 'landscape' })
  setDefaultScheme('both', true, env)
  setDefaultScheme('wide', true, env)
  assert.deepEqual([used(), on('both'), on('wide')], [['both', 'wide'], true, true])
  setDefaultScheme('both', false, env)
  assert.deepEqual([used(), on('both'), on('wide')], [[builtin, 'wide'], false, true])
  make(env, { name: 'wide' })
  assert.deepEqual([used(), on('wide')], [['wide', 'wide'], true], 'made for both orientations')
  make(env, { name: 'wide', orientation: 'portrait' })
  assert.deepEqual([used(), on('wide')], [['wide', builtin], true])
  make(env, { name: 'wide', game: 'b.jar' })
  assert.deepEqual([used(), on('wide')], [[builtin, builtin], false], 'a scheme of one game is nobody\'s default')
  make(env, { name: 'wide' })
  assert.deepEqual([used(), on('wide')], [[builtin, builtin], false])
})

test('editing a default scheme does not change what games use, and it is not the default of another game type', () => {
  const env = environment()
  const used = (runtime) => ['portrait', 'landscape'].map((orientation) => resolveScheme({ runtime, game: 'a.jar', orientation }, env).id)
  make(env, { name: 'both' })
  make(env, { name: 'wide', orientation: 'landscape' })
  setDefaultScheme('both', true, env)
  setDefaultScheme('wide', true, env)
  setDefaultScheme('wide', false, env)
  assert.deepEqual(used('j2me'), ['both', builtinId('j2me')])
  saveScheme({ ...getScheme('both', env), triggers: { up: [['KeyW']] }, keypad: { visible: false } }, env)
  assert.deepEqual(used('j2me'), ['both', builtinId('j2me')])
  saveScheme({ ...getScheme('both', env), runtime: 'maopao' }, env)
  assert.deepEqual([used('j2me'), used('maopao')], [Array(2).fill(builtinId('j2me')), Array(2).fill(builtinId('maopao'))])
})

test('a pick holds for its game in the orientations of its scheme, and ends when it no longer matches or is deleted', () => {
  const env = environment()
  make(env, { name: 'game', game: 'a.jar' })
  make(env, { name: 'general' })
  make(env, { name: 'wide', orientation: 'landscape' })
  const portrait = { runtime: 'j2me', game: 'a.jar', orientation: 'portrait' }
  const landscape = { ...portrait, orientation: 'landscape' }
  const used = () => [portrait, landscape].map((context) => resolveScheme(context, env).id)
  assert.equal(selectScheme(portrait, 'general', env).ok, true)
  assert.deepEqual(used(), ['general', 'general'], 'turning the screen keeps the pick')
  assert.equal(resolveScheme({ ...portrait, game: 'b.jar' }, env).id, builtinId('j2me'))
  selectScheme(landscape, 'wide', env)
  assert.deepEqual(used(), ['general', 'wide'])
  make(env, { name: 'general', orientation: 'landscape' })
  assert.deepEqual(used(), ['game', 'wide'])
  selectScheme(portrait, builtinId('j2me'), env)
  assert.deepEqual(used(), [builtinId('j2me'), builtinId('j2me')])
  selectScheme(portrait, 'game', env)
  assert.equal(removeScheme('game', env).ok, true)
  assert.deepEqual(used(), [builtinId('j2me'), builtinId('j2me')])
  make(env, { name: 'game', game: 'a.jar', orientation: 'landscape' })
  assert.equal(selectScheme(portrait, 'game', env).ok, false)
})

test('a captured chord goes to the scheme it was captured for; one too many is refused', () => {
  const env = environment()
  make(env, { name: 'fresh', triggers: null })
  assert.deepEqual(addChord('fresh', 'up', ['KeyW'], DEFAULTS, env).scheme.triggers, { ...DEFAULTS.triggers, up: [['ArrowUp'], ['button:12'], ['KeyW']] })
  make(env, { name: 'full', triggers: { up: Array.from({ length: 12 }, (_, index) => [`F${index + 1}`]) } })
  const refused = addChord('full', 'up', ['KeyW'], DEFAULTS, env)
  assert.equal(refused.ok, false)
  assert.match(refused.error, /最多/)
  assert.equal(addChord('full', 'up', ['F1'], DEFAULTS, env).ok, true, 'one it already has is no change')
  assert.equal(addChord('gone', 'up', ['KeyW'], DEFAULTS, env).ok, false)
})

test('hostile stored data is dropped piece by piece', () => {
  const env = environment({
    [SCHEMES_KEY]: {
      version: 1,
      schemes: [
        null, 'x', { id: 'no-runtime' }, { id: 'bad-runtime', runtime: 'nes' }, { id: 'builtin:evil', runtime: 'j2me' },
        {
          id: 'mixed', name: 42, runtime: 'j2me', game: 7, orientation: 'diagonal', updatedAt: 'now',
          keypad: { visible: 'yes', style: 'hologram' },
          triggers: { up: [['KeyJ', 'KeyJ'], [], 'KeyK', ['a', 'b', 'c', 'd'], [1], ['KeyJ'], ['KeyZ', 'KeyA']], fly: [['KeyF']], ok: 'Enter' },
        },
      ],
      active: { 'j2me||': 'gone' },
    },
  })
  const mixed = getScheme('mixed', env)
  assert.deepEqual(mixed, {
    id: 'mixed', name: '未命名方案', runtime: 'j2me', game: null, gameName: '', orientation: null,
    triggers: { up: [['KeyJ'], ['KeyA', 'KeyZ']] }, keypad: { visible: null, style: null }, updatedAt: 0,
  })
  assert.equal(listSchemes(env).length, 4, 'one scheme and the three built-in ones')
  for (const junk of ['{', '[]', '7', '{"schemes":{},"active":[]}']) {
    assert.deepEqual(listSchemes(environment({ [SCHEMES_KEY]: junk })).map((scheme) => scheme.id), ['j2me', 'maopao', 'flash'].map(builtinId))
  }
})

test('the old global mapping becomes the built-in scheme until it is edited or reset', () => {
  const env = environment({ 'xiaochao.input.v1.global.phone': { keyboard: { KeyJ: 'up', KeyK: 'up', KeyX: 'fly' }, gamepad: { 'button:3': 'ok' } } })
  for (const runtime of ['j2me', 'maopao']) {
    assert.deepEqual(getScheme(builtinId(runtime), env).triggers, { up: [['KeyJ'], ['KeyK']], ok: [['button:3']] })
  }
  assert.equal(getScheme(builtinId('flash'), env).triggers, null)
  saveScheme({ ...getScheme(builtinId('j2me'), env), triggers: { up: [['KeyI']] }, name: 'x', game: 'a.jar', orientation: 'portrait' }, env)
  const edited = getScheme(builtinId('j2me'), env)
  assert.deepEqual([edited.triggers, edited.name, edited.game, edited.orientation], [{ up: [['KeyI']] }, '内置默认', null, null], 'its scope and name are fixed')
  assert.equal(resetScheme(builtinId('j2me'), env).scheme.triggers, null)
  assert.equal(getScheme(builtinId('j2me'), env).triggers, null, 'a reset does not bring the old mapping back')
  assert.deepEqual(getScheme(builtinId('maopao'), env).triggers, { up: [['KeyJ'], ['KeyK']], ok: [['button:3']] }, 'the other game type keeps it')
  assert.equal(removeScheme(builtinId('j2me'), env).ok, false)
})

test('a game\'s own old mapping becomes its scheme once; the half it lacks comes from the built-in scheme', () => {
  const env = environment()
  const game = { runtime: 'j2me', game: 'a.jar', gameName: '贪吃蛇' }
  const { ok, scheme } = migrateLegacyBindings(game, { keyboard: { KeyW: 'up' } }, DEFAULTS, env)
  assert.equal(ok, true)
  assert.equal(scheme.name, '贪吃蛇（原单独映射）')
  assert.deepEqual(scheme.triggers, { up: [['KeyW'], ['button:12']], ok: [['button:0']] })
  saveScheme({ ...scheme, name: 'renamed' }, env)
  assert.equal(migrateLegacyBindings(game, { keyboard: { KeyI: 'up' } }, DEFAULTS, env).scheme.name, 'renamed')
  assert.equal(resolveScheme({ ...game, orientation: 'portrait' }, env).id, scheme.id)
})

test('a failed write changes nothing and is reported', () => {
  const env = environment()
  make(env, { name: 'kept' })
  const events = env.events()
  env.fill()
  for (const result of [
    saveScheme({ ...getScheme('kept', env), name: 'new' }, env), removeScheme('kept', env), duplicateScheme('kept', env),
    selectScheme({ runtime: 'j2me', game: null, orientation: null }, 'kept', env), migrateLegacyBindings({ runtime: 'j2me', game: 'a.jar', gameName: 'a' }, { keyboard: {} }, DEFAULTS, env),
  ]) {
    assert.equal(result.ok, false)
    assert.match(result.error, /没有保存成功/)
  }
  assert.equal(getScheme('kept', env).name, 'kept')
  assert.equal(env.events(), events)
  assert.equal(saveScheme({ id: 'x', runtime: 'j2me' }, { ...env, storage: null }).ok, false)
})

test('templates keep only their own controls and a new scheme from one is in use at once', () => {
  const env = environment()
  const byId = Object.fromEntries(templates('j2me', DEFAULTS).map((item) => [item.id, item]))
  assert.equal(byId.default.triggers, null)
  assert.deepEqual(byId.gamepad.triggers, { up: [['button:12']], ok: [['button:0']] })
  assert.deepEqual(byId.keyboard.triggers, { up: [['ArrowUp']], ok: [['Enter']], num5: [['Digit5'], ['5'], ['Numpad5']] })
  assert.deepEqual([byId.touch.triggers, byId.touch.keypad.visible, byId.gamepad.keypad.visible], [{}, true, false])
  const scope = { runtime: 'j2me', game: 'a.jar', gameName: '贪吃蛇', orientation: null }
  const first = createScheme(scope, 'gamepad', DEFAULTS, env).scheme
  assert.equal(resolveScheme({ ...scope, orientation: 'landscape' }, env).id, first.id)
  assert.deepEqual([first.name, createScheme(scope, 'gamepad', DEFAULTS, env).scheme.name], ['贪吃蛇 手柄方案', '贪吃蛇 手柄方案 2'])
  const copy = duplicateScheme(first.id, env).scheme
  assert.notEqual(copy.id, first.id)
  assert.deepEqual(copy.triggers, first.triggers)
})

test('an action takes several chords; the two spellings of a digit key are one', () => {
  let triggers = { num5: [['Digit5'], ['5']], num1: [['button:0', 'button:4']] }
  assert.deepEqual(chordsOf(triggers, 'num5').length, 1)
  assert.equal(addTrigger(triggers, 'num5', ['Digit5']), triggers)
  triggers = addTrigger(triggers, 'num1', ['screen:choice'])
  assert.deepEqual(triggers.num1, [['button:0', 'button:4'], ['screen:choice']])
  assert.equal(usesScreenKeys(triggers), true)
  assert.deepEqual(removeTrigger(triggers, 'num5', ['5']).num5, [])
  assert.equal(chordName(['button:0', 'button:4']), 'LB + A')
  assert.equal(chordName(['num1', 'screen:back']), '屏幕 右软键 + num1')
  assert.deepEqual(conflictsOf('j2me', addTrigger(triggers, 'ok', ['button:4', 'button:0']), 'ok', ['button:0', 'button:4']), ['1'])
})

test('a JAR installed in the browser is another game than the server\'s file of the same name', () => {
  assert.equal(schemeGame({ file: 'a.jar' }), 'a.jar')
  assert.equal(schemeGame({ file: 'a.jar', local: true }), 'local:a.jar')
})

test('where a scheme is the one used by default', () => {
  const options = environment()
  const builtin = getScheme('builtin:flash', options)
  assert.equal(defaultScope(builtin, options), 'both')
  const portrait = createScheme({ runtime: 'flash', game: null, gameName: '', orientation: 'portrait' }, 'touch', DEFAULTS, { ...options, name: ' 我的方案 ' }).scheme
  assert.equal(portrait.name, '我的方案')
  assert.equal(defaultScope(portrait, options), null)
  setDefaultScheme(portrait.id, true, options)
  assert.equal(defaultScope(portrait, options), 'portrait')
  assert.equal(defaultScope(builtin, options), 'landscape')
  setDefaultScheme('builtin:flash', true, options)
  assert.equal(defaultScope(portrait, options), null)
  assert.equal(defaultScope(builtin, options), 'both')
})
