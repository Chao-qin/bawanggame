import { describe, expect, it } from 'vitest'
import { normalizeShareRoute, ShareRouteError } from '../src/shares/share-route.js'

const route = '/play/j2me/%E4%BB%99%E5%89%91.jar?tab=j2me&name=%E4%BB%99%E5%89%91&src=store&id=12'

describe('normalizeShareRoute', () => {
  it('keeps a canonical play route and orders its fields', () => {
    expect(normalizeShareRoute(route)).toBe(route)
    expect(normalizeShareRoute('/play/flash/uuid-1?code=ab-12&src=flash&name=Flash&tab=flash'))
      .toBe('/play/flash/uuid-1?tab=flash&name=Flash&src=flash&code=AB-12')
  })

  it('reduces an absolute share URL to its hash route and never keeps a foreign origin', () => {
    expect(normalizeShareRoute(`https://bawanggame.asia/#${route}`)).toBe(route)
    expect(normalizeShareRoute(`https://evil.example/play/j2me/a.jar?src=jar`)).toBe('/play/j2me/a.jar?src=jar')
    expect(normalizeShareRoute(`#${route}`)).toBe(route)
  })

  it('refuses local bytes, unknown fields and foreign protocols', () => {
    const invalid = (value: unknown) => {
      try { normalizeShareRoute(value) } catch (error) { return (error as ShareRouteError).field }
    }
    expect(invalid('/play/j2me/a.jar?src=jar&local=1')).toBe('local')
    expect(invalid('/play/j2me/a.jar?src=jar&room=1')).toBe('room')
    expect(invalid('/play/unknown/a.jar?src=jar')).toBe('kind')
    expect(invalid('/play/j2me/a.jar?src=ftp')).toBe('src')
    expect(invalid('/play/j2me/a.jar?src=jar&url=javascript%3Aalert(1)')).toBe('url')
    expect(invalid('/play/j2me/a.jar?src=jar&id=123456789')).toBe('id')
    expect(invalid('/play/j2me/a.jar?src=jar&tab=nope')).toBe('tab')
    expect(invalid(`/play/j2me/a.jar?src=jar&name=${'x'.repeat(121)}`)).toBe('name')
    expect(invalid('/play/j2me/%E0%A4%A.jar?src=jar')).toBe('file')
    expect(invalid('/play/j2me/a.jar?src=jar&src=store&id=1')).toBe('src')
    expect(invalid(42)).toBe('route')
    expect(invalid('')).toBe('route')
  })

  it('requires the field each recoverable source needs', () => {
    const invalid = (value: string) => {
      try { normalizeShareRoute(value) } catch (error) { return (error as ShareRouteError).field }
    }
    expect(invalid('/play/j2me/a.jar?src=store')).toBe('id')
    expect(invalid('/play/flash/a.swf?src=flash')).toBe('code')
    expect(invalid('/play/flash/a.swf?src=swf')).toBe('url')
    expect(normalizeShareRoute('/play/j2me/a.jar?src=jar')).toBe('/play/j2me/a.jar?src=jar')
    expect(normalizeShareRoute('/play/flash/a.swf?src=swf&url=https%3A%2F%2Fgames.example%2Fa.swf'))
      .toBe('/play/flash/a.swf?src=swf&url=https%3A%2F%2Fgames.example%2Fa.swf')
  })

  it('is idempotent for its own output', () => {
    const once = normalizeShareRoute(`https://bawanggame.asia/#${route}`)
    expect(normalizeShareRoute(once)).toBe(once)
  })
})
