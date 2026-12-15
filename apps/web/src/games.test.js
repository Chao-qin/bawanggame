import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { bundledFlashForStoreCode, bundledFlashWithoutCopies, FLASH_GAMES, localCopyOfBundled, matchesBundledFlash } from './flash-games.js'

const gold = FLASH_GAMES.find((game) => game.file === 'gold-miner.swf')
const storeCopy = { sourceUrl: 'https://example.test/__flash/download/1GYM-20M5-TTD3' }

test('the bundled Gold Miner carries its store code and hash', () => {
  assert.ok(gold)
  assert.equal(gold.storeCode, '1GYM-20M5-TTD3')
  assert.equal(gold.sha256, '0c3d410285d69a36022f652b0c28e5c5f6d56b6112d6c77500c9b09387122eeb')
  assert.equal(bundledFlashForStoreCode('1GYM-20M5-TTD3'), gold)
  assert.equal(bundledFlashForStoreCode('1gym-20m5-ttd3'), gold)
  assert.equal(bundledFlashForStoreCode(''), undefined)
  assert.equal(bundledFlashForStoreCode('unknown'), undefined)
})

test('every bundled Flash game ships a local icon', () => {
  const icons = new Set()
  for (const game of FLASH_GAMES) {
    assert.match(game.iconUrl, /^\/flash-icons\/[a-z0-9-]+\.svg$/)
    icons.add(game.iconUrl)
    const icon = readFileSync(new URL(`../public${game.iconUrl}`, import.meta.url), 'utf8')
    assert.match(icon, /^<svg\b/)
    assert.match(icon, /width="512"/)
    assert.match(icon, /height="512"/)
    assert.match(icon, /viewBox="0 0 512 512"/)
  }
  assert.equal(icons.size, FLASH_GAMES.length)
})

test('a local store copy replaces the bundled card and is recognized as the same game', () => {
  assert.equal(matchesBundledFlash(gold, storeCopy), true)
  // The store resolves codes without case, and a file import stores its hash in dedupeKey instead of a source address.
  assert.equal(matchesBundledFlash(gold, { sourceUrl: 'https://example.test/__flash/download/1gym-20m5-ttd3' }), true)
  assert.equal(matchesBundledFlash(gold, { sourceUrl: '', dedupeKey: `sha256:${gold.sha256}` }), true)
  assert.equal(matchesBundledFlash(gold, { sourceUrl: '', dedupeKey: 'sha256:0000' }), false)
  assert.equal(matchesBundledFlash(gold, { sourceUrl: 'https://example.test/__flash/download/other' }), false)
  assert.equal(matchesBundledFlash(FLASH_GAMES.find((game) => game.file === 'fruit-madness.swf'), storeCopy), false)
  const imported = { sourceUrl: '', dedupeKey: `sha256:${gold.sha256}` }
  // A copy added from another address keeps its persisted hash: same bytes, same game.
  const remote = { sourceUrl: 'https://other.test/gold-miner.swf', dedupeKey: 'url:https://other.test/gold-miner.swf', sha256: gold.sha256 }
  assert.equal(matchesBundledFlash(gold, remote), true)
  // A record with a different hash is not the bundled game, whatever address or dedupeKey it claims.
  assert.equal(matchesBundledFlash(gold, { sourceUrl: 'https://evil.test/__flash/download/1GYM-20M5-TTD3', sha256: 'deadbeef' }), false)
  assert.equal(matchesBundledFlash(gold, { sourceUrl: '', dedupeKey: `sha256:${gold.sha256}`, sha256: 'deadbeef' }), false)
  assert.deepEqual(bundledFlashWithoutCopies([imported]), bundledFlashWithoutCopies([storeCopy]))
  assert.deepEqual(bundledFlashWithoutCopies([remote]), bundledFlashWithoutCopies([storeCopy]))
  assert.equal(localCopyOfBundled({ file: gold.file }, [storeCopy]), storeCopy)
  assert.equal(localCopyOfBundled({ file: gold.file }, []), undefined)
  assert.equal(localCopyOfBundled({ file: 'fruit-madness.swf' }, [storeCopy]), undefined)
  const visible = bundledFlashWithoutCopies([storeCopy])
  assert.equal(visible.includes(gold), false)
  assert.equal(visible.length, FLASH_GAMES.length - 1)
  assert.deepEqual(bundledFlashWithoutCopies([]), FLASH_GAMES)
})
