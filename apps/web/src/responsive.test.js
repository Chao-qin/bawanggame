import test from 'node:test'
import assert from 'node:assert/strict'
import { desktopSiteOnPhone, hasTouchInput, viewportMode } from './responsive.js'

test('a phone keeps the phone layout in landscape', () => {
  assert.equal(viewportMode(393, 851, true), 'mobile')
  assert.equal(viewportMode(851, 393, true), 'mobile')
  assert.equal(viewportMode(932, 430, true), 'mobile')
  assert.equal(viewportMode(320, 568, true), 'compact')
})

test('tablets and desktop windows are still chosen by width', () => {
  assert.equal(viewportMode(1024, 768, true), 'desktop')
  assert.equal(viewportMode(820, 1180, true), 'tablet')
  assert.equal(viewportMode(1180, 820, true), 'desktop')
  assert.equal(viewportMode(900, 500, false), 'tablet')
  assert.equal(viewportMode(1365, 500, false), 'desktop')
  assert.equal(viewportMode(700, 900, false), 'mobile')
})

function fakeWindow({ innerWidth, screenWidth, screenHeight, coarse }) {
  return { innerWidth, screen: { width: screenWidth, height: screenHeight }, matchMedia: (q) => ({ matches: q === '(pointer: coarse)' && coarse }) }
}

test('a phone with 「桌面版网站」 on is detected', () => {
  assert.equal(desktopSiteOnPhone(fakeWindow({ innerWidth: 980, screenWidth: 360, screenHeight: 640, coarse: true })), true)
})

test('normal phones, tablets and desktops are not flagged', () => {
  assert.equal(desktopSiteOnPhone(fakeWindow({ innerWidth: 360, screenWidth: 360, screenHeight: 640, coarse: true })), false)
  assert.equal(desktopSiteOnPhone(fakeWindow({ innerWidth: 851, screenWidth: 851, screenHeight: 393, coarse: true })), false)
  assert.equal(desktopSiteOnPhone(fakeWindow({ innerWidth: 1180, screenWidth: 820, screenHeight: 1180, coarse: true })), false)
  assert.equal(desktopSiteOnPhone(fakeWindow({ innerWidth: 1365, screenWidth: 390, screenHeight: 844, coarse: false })), false)
})


test('touch capability covers ontouchstart and maxTouchPoints devices', () => {
  assert.equal(hasTouchInput({ navigator: { maxTouchPoints: 0 } }), false)
  assert.equal(hasTouchInput({ ontouchstart: null, navigator: { maxTouchPoints: 0 } }), true)
  assert.equal(hasTouchInput({ navigator: { maxTouchPoints: 5 } }), true)
  assert.equal(hasTouchInput(null), false)
})
