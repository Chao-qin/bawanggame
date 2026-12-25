import test from 'node:test'
import assert from 'node:assert/strict'
import {
  addChord, addTrigger, builtinId, keyboardBindings, chordName, chordsOf, conflictsOf, createScheme, defaultScope, duplicateScheme, getScheme, isDefaultScheme, isSchemeInUse, listSchemes,
  matchingSchemes, migrateLegacyBindings, removeScheme, removeTrigger, resetScheme, resolveScheme, saveScheme, schemeGame, SCHEMES_KEY,
  selectScheme, setDefaultScheme, templates, triggerTargets, withKeys,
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

test('a scheme says whether a game uses it, not only whether it is the default', () => {
  const env = environment()
  const shared = make(env, { name: 'shared' })
  const game = make(env, { name: 'game', game: 'a.jar' })
  assert.deepEqual([isSchemeInUse(shared, env), isSchemeInUse(game, env)], [false, true], 'a game\'s only scheme is used without a pick')
  setDefaultScheme('shared', true, env)
  assert.equal(isSchemeInUse(shared, env), true, 'the type default is in use')
  const second = make(env, { name: 'second', game: 'b.jar' })
  selectScheme({ runtime: 'j2me', game: 'b.jar', orientation: 'portrait' }, 'shared', env)
  assert.deepEqual([isSchemeInUse(shared, env), isSchemeInUse(second, env)], [true, false], 'a picked shared scheme supersedes the game\'s own one')
  saveScheme({ ...second, game: 'c.jar' }, env)
  assert.equal(isSchemeInUse(getScheme('second', env), env), true, 'its own game uses it again')
  assert.equal(isSchemeInUse(null, env), false)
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
          keys: { gamepad: { 'flash-a': 'num0', 'flash-b': 'Enter', constructor: 'ok', nope: 'ok' }, hologram: { a: 'ok' }, classic: { choice: 'ok' }, t9: 'x' },
          triggers: { up: [['KeyJ', 'KeyJ'], [], 'KeyK', ['a', 'b', 'c', 'd'], [1], ['KeyJ'], ['KeyZ', 'KeyA']], fly: [['KeyF']], ok: 'Enter' },
        },
      ],
      active: { 'j2me||': 'gone' },
    },
  })
  const mixed = getScheme('mixed', env)
  assert.deepEqual(mixed, {
    id: 'mixed', name: '未命名方案', runtime: 'j2me', game: null, gameName: '', orientation: null,
    triggers: { up: [['KeyJ'], ['KeyA', 'KeyZ']] }, keys: { gamepad: { 'flash-a': 'num0' } }, keypad: { visible: null, style: null }, updatedAt: 0,
  })
  assert.equal(listSchemes(env).length, 6, 'one scheme and the five built-in ones')
  for (const junk of ['{', '[]', '7', '{"schemes":{},"active":[]}']) {
    assert.deepEqual(listSchemes(environment({ [SCHEMES_KEY]: junk })).map((scheme) => scheme.id), ['j2me', 'maopao', 'flash', 'libretro', 'html5'].map(builtinId))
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

const OLD = 'xiaochao.input.schemes.v1'
const FLASH_KEYS = 'xiaochao.flashKeys.v1'
const inFlash = (env, game) => ['portrait', 'landscape'].map((orientation) => resolveScheme({ runtime: 'flash', game, orientation }, env))

test('stored schemes are taken over: phone ones as they are, Flash ones with the keys their actions sent', () => {
  const env = environment({
    [OLD]: {
      version: 1,
      schemes: [
        { id: 'phone', name: 'p', runtime: 'j2me', triggers: { ok: [['KeyJ']] }, keypad: { visible: false, style: 'gamepad' }, updatedAt: 5 },
        { id: 'web', name: 'w', runtime: 'flash', triggers: { a: [['button:0'], ['button:4', 'screen:b']], b: [['KeyK']], up: [['button:12']] }, updatedAt: 6 },
      ],
      active: { 'flash||portrait': 'web', 'j2me||landscape': 'phone' },
    },
  })
  assert.deepEqual([getScheme('phone', env).triggers, getScheme('phone', env).keypad], [{ ok: [['KeyJ']] }, { visible: false, style: 'gamepad' }])
  const web = getScheme('web', env)
  assert.deepEqual([web.triggers, web.keys], [{ Space: [['button:0'], ['button:4', 'screen:b']], KeyX: [['KeyK']], ArrowUp: [['button:12']] }, {}])
  assert.deepEqual(inFlash(env, 'x.swf').map(({ id }) => id), ['web', builtinId('flash')])
  assert.equal(getScheme(builtinId('flash'), env).triggers, null)
  saveScheme({ ...web, keys: withKeys(web.keys, 'gamepad', { 'flash-a': 'Numpad0' }) }, env)
  assert.deepEqual(getScheme('web', env).keys, { gamepad: { 'flash-a': 'Numpad0' } })
  assert.equal(resolveScheme({ runtime: 'j2me', game: 'a.jar', orientation: 'landscape' }, env).id, 'phone', 'the first change writes everything')
})

test('the keys every web game sent become the shared schemes\' keys, drawn and physical', () => {
  const env = environment({ [FLASH_KEYS]: { '*': { directions: 'wasd', a: 'KeyZ', ok: 'nonsense' } } })
  const { triggers, keys } = getScheme(builtinId('flash'), env)
  assert.deepEqual(triggers, {
    KeyZ: [['button:0'], ['button:2']], KeyX: [['button:1'], ['button:3']], Enter: [['button:9']],
    KeyW: [['button:12'], ['axis:1:-']], KeyS: [['button:13'], ['axis:1:+']], KeyA: [['button:14'], ['axis:0:-']], KeyD: [['button:15'], ['axis:0:+']],
  })
  assert.deepEqual(keys, {
    gamepad: { 'flash-dpad:up': 'KeyW', 'flash-dpad:down': 'KeyS', 'flash-dpad:left': 'KeyA', 'flash-dpad:right': 'KeyD', 'flash-a': 'KeyZ' },
    t9: { 'dpad:up': 'KeyW', 'dpad:down': 'KeyS', 'dpad:left': 'KeyA', 'dpad:right': 'KeyD', choice: 'KeyZ' },
  })
})

test('a game with keys of its own gets its own copy of each scheme it uses, and keeps its own schemes', () => {
  const local = 'b1e2c3d4-0000-4000-8000-000000000000'
  const env = environment({
    [OLD]: {
      version: 1,
      schemes: [
        { id: 'wide', name: 'w', runtime: 'flash', orientation: 'landscape', triggers: { a: [['KeyJ']] }, updatedAt: 1 },
        { id: 'own', name: 'o', runtime: 'flash', game: 'own.swf', triggers: { b: [['KeyK']] }, updatedAt: 2 },
      ],
      active: { 'flash||landscape': 'wide' },
    },
    [FLASH_KEYS]: { 'a.swf': { a: 'KeyC' }, [local]: { b: 'ShiftLeft' }, 'own.swf': { b: 'KeyD' }, 'same.swf': { a: 'Space' } },
  })
  const [upright, wide] = inFlash(env, 'a.swf')
  assert.deepEqual([upright.game, upright.orientation, upright.triggers.KeyC, upright.keys.gamepad], ['a.swf', null, [['button:0'], ['button:2']], { 'flash-a': 'KeyC' }])
  assert.deepEqual([wide.game, wide.orientation, wide.triggers], ['a.swf', 'landscape', { KeyC: [['KeyJ']] }])
  assert.deepEqual(inFlash(env, `local:${local}`).map(({ game, triggers }) => [game, Object.keys(triggers).includes('ShiftLeft')]), [[`local:${local}`, true], [`local:${local}`, false]])
  assert.deepEqual(inFlash(env, 'own.swf').map(({ id, triggers }) => [id, triggers]), Array(2).fill(['own', { KeyD: [['KeyK']] }]))
  assert.deepEqual(inFlash(env, 'same.swf').map(({ id }) => id), [builtinId('flash'), 'wide'])
  const before = listSchemes(env)
  saveScheme({ ...getScheme('own', env), name: 'renamed' }, env)
  assert.deepEqual(listSchemes(env).map(({ id }) => id).sort(), before.map(({ id }) => id).sort(), 'written once, nothing is made twice')
})

test('a web game\'s mapping from before schemes names the keys its actions sent', () => {
  const env = environment({ [FLASH_KEYS]: { 'a.swf': { a: 'KeyC' } }, 'xiaochao.input.v1.flash%3Aa.swf': { keyboard: { KeyJ: 'a' } } })
  assert.equal(inFlash(env, 'a.swf')[0].id, builtinId('flash'), 'no copy: its own scheme is about to be made')
  const { scheme } = migrateLegacyBindings({ runtime: 'flash', game: 'a.swf', gameName: 'A' }, { keyboard: { KeyJ: 'a' } }, { triggers: { Space: [['button:0']] } }, env)
  assert.deepEqual([scheme.triggers, scheme.keys.gamepad], [{ KeyC: [['KeyJ'], ['button:0'], ['button:2']], KeyX: [['button:1'], ['button:3']], Enter: [['button:9']], ArrowUp: [['button:12'], ['axis:1:-']], ArrowDown: [['button:13'], ['axis:1:+']], ArrowLeft: [['button:14'], ['axis:0:-']], ArrowRight: [['button:15'], ['axis:0:+']] }, { 'flash-a': 'KeyC' }])
})

test('damaged old storage loses only what is damaged', () => {
  const bad = environment({
    [OLD]: { schemes: [...[7, {}, true].map((game, index) => ({ id: `x${index}`, runtime: 'flash', game })), { id: 'good', runtime: 'j2me', name: 'g' }] },
    [FLASH_KEYS]: { '\ud800': { a: 'KeyC' }, __proto__x: 7, 'a.swf': { a: 'KeyC' } },
  })
  assert.ok(getScheme('good', bad))
  assert.equal(getScheme('x0', bad).game, null)
  assert.equal(inFlash(bad, 'a.swf')[0].keys.gamepad['flash-a'], 'KeyC')
  assert.equal(saveScheme({ ...getScheme('good', bad), name: 'h' }, bad).ok, true)
})

test('a game without keys of its own, also as an empty entry, sends every game\'s', () => {
  const env = environment({ [FLASH_KEYS]: { '*': { a: 'KeyC' }, 'h.swf': null } })
  assert.equal(inFlash(env, 'h.swf')[0].id, builtinId('flash'))
  assert.deepEqual(listSchemes(env).map(({ id }) => id).sort(), ['j2me', 'maopao', 'flash', 'libretro', 'html5'].map(builtinId).sort())
})

test('the copies of several games can be told apart', () => {
  const ids = [1, 2, 3].map((digit) => `b1e2c3d4-0000-4000-8000-00000000000${digit}`)
  const env = environment({ [FLASH_KEYS]: Object.fromEntries(ids.map((id) => [id, { a: 'KeyC' }])) })
  assert.deepEqual(listSchemes(env).filter(({ game }) => game).map(({ name }) => name).sort(), ['本机游戏（原按键）', '本机游戏（原按键） 2', '本机游戏（原按键） 3'])
})

test('a mapping that was dropped leaves nothing that counts as one', () => {
  for (const left of ['{}', '[]', '7', '{"keyboard":null}']) {
    const env = environment({ [FLASH_KEYS]: { 'a.swf': { a: 'KeyC' } }, 'xiaochao.input.v1.flash%3Aa.swf': left })
    assert.equal(inFlash(env, 'a.swf')[0].keys.gamepad['flash-a'], 'KeyC', left)
  }
})

test('actions that sent one key keep all their triggers, and screen controls stay apart', () => {
  const many = (prefix) => Array.from({ length: 9 }, (_, index) => [`${prefix}${index}`])
  const env = environment({
    [OLD]: { schemes: [{ id: 'x', runtime: 'flash', triggers: { a: many('Digit'), ok: many('Numpad'), b: [['screen:a', 'screen:ok']] } }] },
    [FLASH_KEYS]: { '*': { a: 'Enter' } },
  })
  const { triggers } = getScheme('x', env)
  assert.equal(triggers.Enter.length, 18)
  assert.deepEqual(triggers.KeyX, [['screen:a', 'screen:ok']])
})

test('an upgrade past the limit on new schemes keeps every scheme', () => {
  const env = environment({
    [OLD]: { schemes: Array.from({ length: 195 }, (_, index) => ({ id: `s${index}`, runtime: 'j2me' })) },
    [FLASH_KEYS]: Object.fromEntries(Array.from({ length: 60 }, (_, index) => [`g${index}.swf`, { a: 'KeyC' }])),
  })
  const before = listSchemes(env).length
  assert.equal(before, 195 + 5 + 60)
  assert.equal(saveScheme({ ...getScheme('s0', env), name: 'n' }, env).ok, true)
  assert.equal(listSchemes(env).length, before)
  assert.equal(inFlash(env, 'g59.swf')[0].keys.gamepad['flash-a'], 'KeyC')
  assert.match(saveScheme({ id: 'new', runtime: 'j2me' }, env).error, /上限/)
})

test('a copy for a game has everything its scheme had, also when the game had picked it or is installed here', () => {
  const local = 'b1e2c3d4-0000-4000-8000-000000000000'
  const env = environment({
    [OLD]: {
      schemes: [
        { id: 'pad', runtime: 'flash', triggers: { a: [['KeyJ']] }, keypad: { visible: false, style: 't9' }, updatedAt: 1 },
        { id: 'own', runtime: 'flash', game: `local:${local}`, triggers: { a: [['KeyJ']] }, updatedAt: 2 },
        { id: 'first', runtime: 'flash', game: 'a.swf', triggers: {}, updatedAt: 3 },
      ],
      active: { 'flash|a.swf|portrait': 'pad', 'flash|a.swf|landscape': 'pad' },
    },
    [FLASH_KEYS]: { 'a.swf': { a: 'KeyC' }, [local]: { a: 'KeyD' } },
    'xiaochao.input.v1.global.flash': { keyboard: { KeyQ: 'a' }, gamepad: {} },
  })
  const [picked, landscape] = inFlash(env, 'a.swf')
  assert.deepEqual([picked.triggers, picked.keypad, landscape.id], [{ KeyC: [['KeyJ']] }, { visible: false, style: 't9' }, picked.id], 'the pick of a shared scheme, not the game\'s own one')
  assert.deepEqual(inFlash(env, `local:${local}`)[0].triggers, { KeyD: [['KeyJ']] })
  assert.deepEqual(getScheme(builtinId('flash'), env).triggers, { Space: [['KeyQ']] })
  const other = environment({ [FLASH_KEYS]: { 'b.swf': { a: 'KeyC' } }, 'xiaochao.input.v1.global.flash': { keyboard: { KeyQ: 'a' }, gamepad: {} } })
  assert.deepEqual(inFlash(other, 'b.swf')[0].triggers, { KeyC: [['KeyQ']] })
})

test('the half a web game\'s old mapping lacks comes from the built-in scheme as it is now', () => {
  const env = environment({ [FLASH_KEYS]: { 'a.swf': { a: 'KeyC' } } })
  saveScheme({ ...getScheme(builtinId('flash'), env), triggers: { Enter: [['button:6']] } }, env)
  const { scheme } = migrateLegacyBindings({ runtime: 'flash', game: 'a.swf', gameName: 'A' }, { keyboard: { KeyJ: 'a' } }, DEFAULTS, env)
  assert.deepEqual(scheme.triggers, { KeyC: [['KeyJ']], Enter: [['button:6']] })
})

test('only a key by itself says what a drawn letter key is on a phone', () => {
  assert.deepEqual(keyboardBindings({ up: [['KeyW', 'KeyQ'], ['KeyW'], ['button:0']], ok: [['KeyW'], ['screen:ok']] }), { KeyW: 'up' })
})

test('「恢复默认」 gives every key back, drawn and physical', () => {
  const env = environment()
  make(env, { name: 'x', triggers: { up: [['KeyJ']] }, keys: { gamepad: { 'flash-a': 'num0' } } })
  const { triggers, keys } = resetScheme('x', env).scheme
  assert.deepEqual([triggers, keys], [null, {}])
  assert.deepEqual(withKeys({ gamepad: { 'flash-a': 'num0' } }, 'gamepad', { 'flash-a': null, 'flash-b': 'ok' }), { gamepad: { 'flash-b': 'ok' } })
})

test('a phone has a row for every key, a web game for the keys in use', () => {
  assert.equal(triggerTargets('j2me', {}).length, 21)
  assert.deepEqual(triggerTargets('flash', { KeyX: [['button:1']], ArrowUp: [['button:12']], Enter: [] }), ['ArrowUp', 'KeyX'])
})
