import assert from 'node:assert/strict'
import test from 'node:test'
import { keyUnits } from './hit-test.js'
import { cornerClearance, cornerIconLayout, FLASH_FOUR_LANDSCAPE, FLASH_FOUR_PORTRAIT, FLASH_LANDSCAPE, FLASH_PORTRAIT, FLASH_SIX_LANDSCAPE, FLASH_SIX_PORTRAIT, getLayout, KEYBOARD_LAYOUTS, layoutGroup, RETRO_GB_LANDSCAPE, RETRO_GB_PORTRAIT, RETRO_GBA_LANDSCAPE, RETRO_GBA_PORTRAIT, RETRO_NES_LANDSCAPE, RETRO_NES_PORTRAIT, RETRO_SIX_LANDSCAPE, RETRO_SIX_PORTRAIT, T9_LANDSCAPE, T9_PORTRAIT, T9_PORTRAIT_DIGITS } from './layouts.js'

test('exports every keyboard layout with required key counts', () => {
  assert.deepEqual(KEYBOARD_LAYOUTS.map(({ id }) => id), [
    'full-size', 'tkl', '75-percent', '60-percent', 'dpad-abxy', 'numpad',
    't9-portrait', 't9-landscape', 'flash-portrait', 'flash-landscape', 'flash-four-portrait', 'flash-four-landscape',
    'flash-six-portrait', 'flash-six-landscape',
    'retro-nes-portrait', 'retro-nes-landscape', 'retro-gb-portrait', 'retro-gb-landscape',
    'retro-gba-portrait', 'retro-gba-landscape', 'retro-six-portrait', 'retro-six-landscape',
  ])
  assert.deepEqual(KEYBOARD_LAYOUTS.map(({ keys }) => keys.length), [
    104, 87, 82, 61, 8, 17, 17, 17, 3, 3, 5, 5, 7, 7,
    8, 8, 8, 8, 10, 10, 12, 12,
  ])
})

const RUNTIME_ACTIONS = ['up', 'down', 'left', 'right', 'ok', 'choice', 'back', 'ret', 'clear', 'star', 'pound',
  'num0', 'num1', 'num2', 'num3', 'num4', 'num5', 'num6', 'num7', 'num8', 'num9']
const overlaps = (a, b) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height
// A corner key's box surrounds part of the wheel, but only the area outside its arc is a key, so those two shapes
// never really overlap. Every other pair still has to stay clear of each other.
const solidOverlap = (a, b) => {
  const wheelAndCorner = (x, y) => x.shape === 'wheel' && y.shape === 'corner'
  return wheelAndCorner(a, b) || wheelAndCorner(b, a) ? false : overlaps(a, b)
}
const actionsOf = (keys) => keys.flatMap((item) => keyUnits(item).map(({ value }) => value))

test('T9 presets drive every runtime action exactly once, with no overlapping keys', () => {
  for (const id of [T9_PORTRAIT, T9_LANDSCAPE]) {
    const layout = getLayout(id)
    assert.equal(layout.type, 'phone')
    assert.deepEqual(actionsOf(layout.keys).sort(), [...RUNTIME_ACTIONS].sort(), `${id} actions`)
    const wheel = layout.keys.filter(({ shape }) => shape === 'wheel')
    assert.equal(wheel.length, 1, `${id}: one direction wheel`)
    assert.equal(wheel[0].width, wheel[0].height, `${id}: the wheel is round`)
    assert.deepEqual(wheel[0].wheel, { up: 'up', down: 'down', left: 'left', right: 'right', center: 'ok' })
    for (const [index, a] of layout.keys.entries()) {
      for (const b of layout.keys.slice(index + 1)) assert.ok(!solidOverlap(a, b), `${id}: ${a.id} overlaps ${b.id}`)
    }
  }
  const digits = getLayout(T9_PORTRAIT).keys.filter(({ value }) => /^num\d$|^star$|^pound$/.test(value))
  assert.deepEqual(digits.map(({ label }) => label).join(''), '123456789*0#', 'digits read like a phone')
  assert.equal(digits.find(({ value }) => value === 'num7').secondaryLegend, 'pqrs')
})

test('T9 halves: navigation above the digits in portrait, left of them with room for the screen in landscape', () => {
  const extent = (keys) => ({
    left: Math.min(...keys.map(({ x }) => x)), right: Math.max(...keys.map(({ x, width }) => x + width)),
    top: Math.min(...keys.map(({ y }) => y)), bottom: Math.max(...keys.map(({ y, height }) => y + height)),
  })
  for (const id of [T9_PORTRAIT, T9_LANDSCAPE]) {
    const layout = getLayout(id)
    const nav = layoutGroup(layout, 'nav').keys
    const numpad = layoutGroup(layout, 'numpad').keys
    assert.equal(nav.length + numpad.length, layout.keys.length, `${id}: every key is in a half`)
    assert.deepEqual(actionsOf(nav).sort(), ['back', 'choice', 'clear', 'down', 'left', 'ok', 'ret', 'right', 'up'])
  }
  const portrait = getLayout(T9_PORTRAIT)
  assert.ok(extent(layoutGroup(portrait, 'nav').keys).bottom <= extent(layoutGroup(portrait, 'numpad').keys).top)
  const portraitWheel = portrait.keys.find(({ shape }) => shape === 'wheel')
  assert.equal(portraitWheel.width, 4.2, 'the wheel takes the room the four function keys gave up')
  assert.ok(portraitWheel.width / 7.4 > 0.55, 'the wheel spans more than half the keypad width')
  assert.deepEqual(
    ['choice', 'back', 'ret', 'clear'].map((id) => portrait.keys.find((key) => key.id === id).y),
    [0, 0, 2.2, 2.2], 'end/clear keys sit beside the wheel instead of taking their own row',
  )
  const topKeys = ['choice', 'back'].map((id) => portrait.keys.find((key) => key.id === id))
  const bottomKeys = ['ret', 'clear'].map((id) => portrait.keys.find((key) => key.id === id))
  const cornerGap = bottomKeys[0].y - (topKeys[0].y + topKeys[0].height)
  assert.ok(cornerGap > 0 && cornerGap <= 0.11, 'the upper and lower function keys nearly meet')
  const digits = layoutGroup(portrait, 'numpad').keys
  const digitHeight = extent(digits).bottom - extent(digits).top
  const navBottom = extent(layoutGroup(portrait, 'nav').keys).bottom
  assert.ok(extent(digits).top - navBottom <= 0.2, 'digits start right under the navigation area')
  // The bigger wheel must not squeeze the digits: same key size and pitch as before it grew.
  assert.deepEqual([T9_PORTRAIT_DIGITS.width, T9_PORTRAIT_DIGITS.height, T9_PORTRAIT_DIGITS.stepX, T9_PORTRAIT_DIGITS.stepY], [2.4, 0.8, 2.5, 0.9])
  assert.ok(digits.every(({ width, height }) => width === 2.4 && height === 0.8), 'digit keys keep their size')
  assert.ok(digitHeight > 3.3, 'four digit rows')
  // The portrait keypad deliberately spans a phone-width design (7.4 units, not 5) so the uniform canvas scale
  // fills the box instead of leaving side gutters. The wheel stays round and centred in that wider layout.
  const digitWidth = extent(digits).right - extent(digits).left
  assert.ok(digitWidth > 7, 'portrait digits span the full width instead of leaving empty side gutters')
  assert.equal(portraitWheel.x + portraitWheel.width / 2, digitWidth / 2, 'the wheel stays centred in the wider keypad')
  assert.equal(portraitWheel.width, portraitWheel.height, 'the widened keypad keeps the wheel circular')
  const landscape = getLayout(T9_LANDSCAPE)
  assert.ok(extent(layoutGroup(landscape, 'numpad').keys).left - extent(layoutGroup(landscape, 'nav').keys).right >= 2, 'a gap for the game screen')
  assert.ok(extent(layoutGroup(landscape, 'nav').keys).bottom < 2.8, 'landscape navigation half is shorter too')
})

test('T9 function keys are four arc-cut corners around a wheel that dominates the navigation half', () => {
  for (const id of [T9_PORTRAIT, T9_LANDSCAPE]) {
    const layout = getLayout(id)
    const wheel = layout.keys.find(({ shape }) => shape === 'wheel')
    const cx = wheel.x + wheel.width / 2
    const cy = wheel.y + wheel.height / 2
    const corners = layout.keys.filter(({ shape }) => shape === 'corner')
    assert.equal(corners.length, 4, `${id}: four corner function keys`)
    assert.deepEqual(new Set(corners.map(({ corner }) => corner)),
      new Set(['top-left', 'top-right', 'bottom-left', 'bottom-right']))
    for (const key of corners) {
      assert.equal(key.arc.cx, cx, `${id}/${key.id}: arc shares the wheel centre`)
      assert.equal(key.arc.cy, cy, `${id}/${key.id}: arc shares the wheel centre`)
      assert.ok(key.arc.radius > wheel.width / 2, `${id}/${key.id}: the arc leaves a gap around the wheel`)
      const innerX = key.corner.includes('left') ? key.x + key.width : key.x
      const innerY = key.corner.startsWith('top') ? key.y + key.height : key.y
      const outerX = key.corner.includes('left') ? key.x : key.x + key.width
      const outerY = key.corner.startsWith('top') ? key.y : key.y + key.height
      assert.ok(Math.hypot(innerX - cx, innerY - cy) < key.arc.radius, `${id}/${key.id}: inner corner is cut away`)
      assert.ok(Math.hypot(outerX - cx, outerY - cy) > key.arc.radius, `${id}/${key.id}: outer corner remains`)
    }
    const nav = layoutGroup(layout, 'nav').keys
    const navHeight = Math.max(...nav.map(({ y, height }) => y + height))
    const navWidth = Math.max(...nav.map(({ x, width }) => x + width))
    assert.ok(wheel.height / navHeight > 0.75, `${id}: the wheel owns most of the navigation height`)
    assert.ok(navHeight / navWidth < 1.5, `${id}: the navigation half is compact`)
  }
})

test('physical keyboards expose six rows and QWERTY alpha sequences', () => {
  for (const id of ['full-size', 'tkl', '75-percent', '60-percent']) {
    const layout = getLayout(id)
    assert.ok(layout, `${id} exists`)
    const alpha = layout.keys.filter(({ block }) => block === 'alpha')
    assert.deepEqual(
      ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'].map((letters) =>
        alpha.filter(({ row, value }) => row === ({ QWERTYUIOP: 2, ASDFGHJKL: 3, ZXCVBNM: 4 })[letters] && value.startsWith('Key'))
          .map(({ label }) => label).join('')),
      ['QWERTYUIOP', 'ASDFGHJKL', 'ZXCVBNM'],
    )
  }
})

test('all layout keys have unique identity and finite positive geometry', () => {
  for (const layout of KEYBOARD_LAYOUTS) {
    const ids = layout.keys.map(({ id }) => id)
    assert.equal(new Set(ids).size, ids.length, `${layout.id} key IDs are unique`)
    for (const item of layout.keys) {
      assert.ok(item.id && item.label !== undefined && item.value, `${layout.id} key metadata`)
      assert.ok(Number.isFinite(item.x) && Number.isFinite(item.y), `${item.id} position`)
      assert.ok(item.width > 0 && item.height > 0, `${item.id} dimensions`)
      assert.ok(item.block, `${item.id} block`)
    }
  }
})

test('physical legends and values use conventional US ANSI identifiers', () => {
  const full = getLayout('full-size')
  const find = (id) => full.keys.find((item) => item.id === id)
  assert.deepEqual([find('digit1').label, find('digit1').value, find('digit1').secondaryLegend], ['1', 'Digit1', '!'])
  assert.deepEqual([find('key-q').label, find('key-q').value], ['Q', 'KeyQ'])
  assert.equal(find('backslash').label, '\\')
  assert.equal(find('space').value, 'Space')
  assert.equal(find('shift-left').value, 'ShiftLeft')
  assert.equal(find('shift-right').value, 'ShiftRight')
  assert.equal(find('control-left').value, 'ControlLeft')
  assert.equal(find('control-right').value, 'ControlRight')
})

test('physical block membership matches each keyboard class', () => {
  const blocks = (id) => new Set(getLayout(id).keys.map(({ block }) => block))
  assert.deepEqual(blocks('full-size'), new Set(['function', 'alpha', 'navigation', 'arrows', 'numpad']))
  assert.deepEqual(blocks('tkl'), new Set(['function', 'alpha', 'navigation', 'arrows']))
  assert.deepEqual(blocks('75-percent'), new Set(['function', 'alpha', 'navigation', 'arrows']))
  assert.deepEqual(blocks('60-percent'), new Set(['alpha']))
})

test('ANSI widths, row spacing, staggering, and key bounds are valid', () => {
  for (const id of ['full-size', 'tkl', '75-percent', '60-percent']) {
    const layout = getLayout(id)
    const byId = (keyId) => layout.keys.find((item) => item.id === keyId)
    const expectedWidths = {
      backspace: 2, tab: 1.5, 'caps-lock': 1.75, 'shift-left': 2.25, enter: 2.25, space: 6.25,
    }
    for (const [keyId, width] of Object.entries(expectedWidths)) assert.equal(byId(keyId).width, width, `${id} ${keyId}`)
    if (id !== '60-percent') assert.equal(byId('shift-right').width, 2.75)
    else assert.equal(byId('shift-right').width, 2.25)

    const alpha = layout.keys.filter(({ block }) => block === 'alpha')
    for (let row = 1; row <= 5; row++) {
      assert.ok(alpha.some((item) => item.row === row), `${id} row ${row}`)
      assert.equal(Math.min(...alpha.filter((item) => item.row === row).map(({ y }) => y)), row)
      const rowKeys = alpha.filter((item) => item.row === row).sort((a, b) => a.x - b.x)
      for (let index = 1; index < rowKeys.length; index++) {
        assert.ok(rowKeys[index].x >= rowKeys[index - 1].x + rowKeys[index - 1].width, `${id} row ${row} overlap`)
      }
    }
    for (const [row, stagger] of [[2, 0.25], [3, 0.5], [4, 0.75]]) {
      assert.equal(Math.min(...alpha.filter((item) => item.row === row).map(({ x }) => x)), stagger)
    }
    const blocks = new Map()
    for (const item of layout.keys) {
      const bounds = blocks.get(item.block) || { left: Infinity, right: -Infinity }
      bounds.left = Math.min(bounds.left, item.x)
      bounds.right = Math.max(bounds.right, item.x + item.width)
      blocks.set(item.block, bounds)
    }
    for (let index = 1; index < ['alpha', 'navigation', 'arrows', 'numpad'].length; index++) {
      const left = blocks.get(['alpha', 'navigation', 'arrows', 'numpad'][index - 1])
      const right = blocks.get(['alpha', 'navigation', 'arrows', 'numpad'][index])
      if (left && right) assert.ok(right.left - left.right >= 0.5, `${id} block spacing`)
    }
  }
  const full = getLayout('full-size')
  assert.ok(Math.min(...full.keys.filter(({ block }) => block === 'numpad').map(({ x }) => x)) >
    Math.max(...full.keys.filter(({ block }) => ['navigation', 'arrows'].includes(block)).map(({ x, width }) => x + width)))
})

test('60% layout keeps Esc on the number row', () => {
  const sixty = getLayout('60-percent')
  const escape = sixty.keys.find(({ id }) => id === 'escape')
  const numberRow = sixty.keys.filter(({ row }) => row === 1)
  assert.equal(escape.y, 1)
  assert.ok(numberRow.includes(escape))
  assert.equal(numberRow.find(({ id }) => id === 'grave').x, 1)
})

test('controller values and numeric keypad values match their contracts', () => {
  assert.deepEqual(getLayout('dpad-abxy').keys.map(({ value }) => value).sort(), [
    'ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'KeyA', 'KeyB', 'KeyX', 'KeyY',
  ])
  assert.deepEqual(getLayout('numpad').keys.map(({ value }) => value), [
    'NumLock', 'Divide', 'Multiply', 'Subtract', 'Digit7', 'Digit8', 'Digit9', 'Digit4', 'Digit5',
    'Digit6', 'Digit1', 'Digit2', 'Digit3', 'Enter', 'Digit0', 'Decimal',
  ].toSpliced(7, 0, 'Add'))
  const numpad = getLayout('numpad')
  const add = numpad.keys.find(({ id }) => id === 'add')
  const enter = numpad.keys.find(({ id }) => id === 'numpad-enter')
  const zero = numpad.keys.find(({ id }) => id === 'numpad0')
  const decimal = numpad.keys.find(({ id }) => id === 'decimal')
  assert.ok(Math.abs(add.x - 3.6) < 1e-9 && add.y === 1.2 && add.height === 2.2)
  assert.ok(Math.abs(enter.x - 3.6) < 1e-9 && Math.abs(enter.y - 3.6) < 1e-9 && enter.height === 2.2)
  assert.ok(zero.width === 2 && Math.abs(decimal.x - 2.4) < 1e-9 && Math.abs(decimal.y - 4.8) < 1e-9)
})

test('T9 corner icons centre on the visible sliver and stay clear of the wheel arc', () => {
  for (const id of [T9_PORTRAIT, T9_LANDSCAPE]) {
    const layout = getLayout(id)
    const corners = layout.keys.filter(({ shape }) => shape === 'corner')
    assert.deepEqual(corners.map(({ icon }) => icon).sort(), ['back', 'check', 'clear', 'end'])
    const anchors = []
    for (const key of corners) {
      const { x, y, size, cx, cy, indicator, anchor } = cornerIconLayout(key)
      assert.ok(x >= 0 && y >= 0 && x + size <= key.width + 1e-9 && y + size <= key.height + 1e-9,
        `${id}/${key.id}: icon stays inside the key box`)
      const left = key.corner.endsWith('left')
      const top = key.corner.startsWith('top')
      const nearX = left ? x + size : x
      const nearY = top ? y + size : y
      assert.ok(Math.hypot(nearX - (key.arc.cx - key.x), nearY - (key.arc.cy - key.y)) >= key.arc.radius - 1e-9,
        `${id}/${key.id}: the icon clears the arc gap`)
      assert.ok(Math.abs(indicator.x + indicator.width / 2 - cx) < 1e-9,
        `${id}/${key.id}: indicator follows the icon centre`)
      assert.ok(indicator.y + indicator.height <= y + 1e-9, `${id}/${key.id}: indicator above the icon`)
      // Visual centre, not the box's geometric centre: the icon sits where the visible part of the key is deepest,
      // checked against an independent, finer search of the same shape.
      let deepest = 0
      for (let i = 0; i <= 300; i++) {
        for (let j = 0; j <= 300; j++) deepest = Math.max(deepest, cornerClearance(key, (key.width * i) / 300, (key.height * j) / 300))
      }
      assert.ok(cornerClearance(key, cx, cy) >= deepest * 0.9, `${id}/${key.id}: icon sits at the visual centre of the visible part`)
      const boxCentreDepth = cornerClearance(key, key.width / 2, key.height / 2)
      assert.ok(cornerClearance(key, cx, cy) >= boxCentreDepth, `${id}/${key.id}: never less centred than the box centre`)
      anchors.push([anchor.x + key.x, anchor.y + key.y])
    }
    const wheel = layout.keys.find(({ shape }) => shape === 'wheel')
    const wheelCx = wheel.x + wheel.width / 2
    const wheelCy = wheel.y + wheel.height / 2
    for (const [ax, ay] of anchors) {
      assert.ok(anchors.some(([bx, by]) => Math.abs((ax + bx) / 2 - wheelCx) < 1e-6 && Math.abs((ay + by) / 2 - wheelCy) < 1e-6),
        `${id}: icon anchor ${ax},${ay} is mirrored about the wheel`)
    }
  }
})

test('the original gamepad keeps its wheel and A / B', () => {
  for (const id of [FLASH_PORTRAIT, FLASH_LANDSCAPE]) {
    const layout = getLayout(id)
    assert.equal(layout.type, 'controller')
    assert.deepEqual(layout.keys.map(({ id: keyId }) => keyId), ['flash-dpad', 'flash-b', 'flash-a'])
    const wheel = layout.keys.find(({ shape }) => shape === 'wheel')
    assert.deepEqual(wheel.wheel, { up: 'ArrowUp', down: 'ArrowDown', left: 'ArrowLeft', right: 'ArrowRight', center: 'Enter' })
    assert.equal(wheel.width, wheel.height)
    assert.deepEqual(layout.keys.filter(({ group }) => group === 'actions').map(({ label, value }) => [label, value]), [['B', 'KeyX'], ['A', 'Space']])
    for (const [index, a] of layout.keys.entries()) {
      for (const b of layout.keys.slice(index + 1)) assert.ok(!solidOverlap(a, b), `${id}: ${a.id} overlaps ${b.id}`)
    }
  }
})

test('the four-key gamepad adds a non-overlapping A / B / X / Y diamond', () => {
  for (const id of [FLASH_FOUR_PORTRAIT, FLASH_FOUR_LANDSCAPE]) {
    const layout = getLayout(id)
    assert.deepEqual(layout.keys.map(({ id: keyId }) => keyId), ['flash-dpad', 'flash-a', 'flash-b', 'gamepad-x', 'gamepad-y'])
    const wheel = layout.keys.find(({ shape }) => shape === 'wheel')
    assert.equal(wheel.width, wheel.height)
    assert.equal(wheel.width, 3.6)
    assert.equal(wheel.group, 'nav')
    assert.deepEqual(layout.keys.filter(({ group }) => group === 'actions').map(({ value }) => value), ['Space', 'KeyX', 'KeyZ', 'KeyC'])
    assert.deepEqual(layout.keys.filter(({ group }) => group === 'actions').map(({ label }) => label), ['A', 'B', 'X', 'Y'])
    for (const action of layout.keys.filter(({ group }) => group === 'actions')) assert.equal(action.radius, action.width / 2)
    for (const [index, a] of layout.keys.entries()) {
      for (const b of layout.keys.slice(index + 1)) assert.ok(!solidOverlap(a, b), `${id}: ${a.id} overlaps ${b.id}`)
    }
  }
})

test('classic-console pads cover NES, GB / GBC, GBA and a six-button pad without overlaps', () => {
  const expected = {
    [RETRO_NES_PORTRAIT]: { nav: 4, actions: 4, values: ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Enter', 'KeyV', 'KeyX', 'KeyZ'] },
    [RETRO_GB_PORTRAIT]: { nav: 4, actions: 4, values: ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Enter', 'KeyV', 'KeyX', 'KeyZ'] },
    [RETRO_GBA_PORTRAIT]: { nav: 5, actions: 5, values: ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Enter', 'KeyE', 'KeyQ', 'KeyV', 'KeyX', 'KeyZ'] },
    [RETRO_SIX_PORTRAIT]: { nav: 5, actions: 7, values: ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp', 'Enter', 'KeyA', 'KeyE', 'KeyQ', 'KeyS', 'KeyV', 'KeyX', 'KeyZ'] },
  }
  for (const [portraitId, rule] of Object.entries(expected)) {
    const landscapeId = portraitId.replace('-portrait', '-landscape')
    const layout = getLayout(portraitId)
    assert.equal(getLayout(landscapeId).keys, layout.keys, `${landscapeId} reuses the console pad`)
    assert.equal(layout.type, 'controller')
    const nav = layoutGroup(layout, 'nav').keys
    const actions = layoutGroup(layout, 'actions').keys
    assert.equal(nav.length, rule.nav, `${portraitId} nav keys`)
    assert.equal(actions.length, rule.actions, `${portraitId} action keys`)
    assert.deepEqual(layout.keys.map(({ value }) => value).sort(), rule.values)
    assert.deepEqual(nav.filter(({ id }) => id.startsWith('console-')).map(({ value }) => value).sort(),
      ['ArrowDown', 'ArrowLeft', 'ArrowRight', 'ArrowUp'], `${portraitId}: four direction keys`)
    assert.ok(layout.keys.some(({ id }) => id === 'gamepad-select'), `${portraitId} has Select`)
    assert.ok(layout.keys.some(({ id }) => id === 'gamepad-start'), `${portraitId} has Start`)
    for (const [index, a] of layout.keys.entries()) {
      for (const b of layout.keys.slice(index + 1)) assert.ok(!solidOverlap(a, b), `${portraitId}: ${a.id} overlaps ${b.id}`)
    }
  }
  const gba = getLayout(RETRO_GBA_PORTRAIT)
  assert.deepEqual(['gamepad-l', 'gamepad-r'].map((id) => gba.keys.find((key) => key.id === id).value), ['KeyQ', 'KeyE'])
  const six = getLayout(RETRO_SIX_PORTRAIT)
  assert.deepEqual(['gamepad-x', 'gamepad-y', 'flash-a', 'flash-b'].map((id) => six.keys.find((key) => key.id === id).value), ['KeyS', 'KeyA', 'KeyZ', 'KeyX'])
  assert.equal(getLayout(RETRO_GB_PORTRAIT).keys.some(({ id }) => id === 'gamepad-l'), false, 'GB / GBC has no shoulder buttons')
})

test('the six-key gamepad adds start and select above the diamond', () => {
  for (const id of [FLASH_SIX_PORTRAIT, FLASH_SIX_LANDSCAPE]) {
    const layout = getLayout(id)
    assert.deepEqual(layout.keys.map(({ id: keyId }) => keyId), ['flash-dpad', 'flash-a', 'flash-b', 'gamepad-x', 'gamepad-y', 'gamepad-start', 'gamepad-select'])
    const actions = layout.keys.filter(({ group }) => group === 'actions')
    assert.equal(actions.length, 6)
    assert.deepEqual(actions.map(({ value }) => value), ['Space', 'KeyX', 'KeyZ', 'KeyC', 'Enter', 'Escape'])
    const start = actions.find(({ id: keyId }) => keyId === 'gamepad-start')
    const select = actions.find(({ id: keyId }) => keyId === 'gamepad-select')
    assert.deepEqual([start.label, start.width, start.height], ['开始', 1.3, 1.2])
    assert.deepEqual([select.label, select.width, select.height], ['选择', 1.3, 1.2])
    assert.ok(start.y + start.height < layout.keys.find(({ id: keyId }) => keyId === 'gamepad-x').y, `${id}: start clears X`)
    assert.ok(select.x >= start.x + start.width, `${id}: start and select do not overlap`)
    for (const [index, a] of layout.keys.entries()) {
      for (const b of layout.keys.slice(index + 1)) assert.ok(!solidOverlap(a, b), `${id}: ${a.id} overlaps ${b.id}`)
    }
  }
})
