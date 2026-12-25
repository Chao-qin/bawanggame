import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const read = (path) => readFileSync(new URL(path, import.meta.url), 'utf8')

const declaration = (declarations, property) => (declarations.match(new RegExp(`${property}\\s*:\\s*([^;]+)`)) || [])[1]?.trim()
const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** Every rule of one selector, in file order. */
const rules = (css, selector) => [...css.matchAll(new RegExp(`${escape(selector)}\\s*\\{([^}]*)\\}`, 'g'))].map((match) => match[1])

test('the store card button centres its label inside its own touch box', () => {
  const css = read('./bplus.css')
  // The compact CTA is a pill of its own size: without centring, the label sits at the top of the box.
  const pill = rules(css, '.storeGrid .storeCard .downloadButton').find((rule) => /border-radius:\s*999px/.test(rule))
  assert.ok(pill, 'missing the compact store CTA rule')
  assert.equal(declaration(pill, 'display'), 'inline-flex')
  assert.equal(declaration(pill, 'align-items'), 'center')
  assert.equal(declaration(pill, 'justify-content'), 'center')
  assert.equal(declaration(pill, 'line-height'), '1')
  // A tap target, not a 32px chip.
  assert.equal(rules(css, '.storeGrid .storeCard .downloadButton').map((rule) => declaration(rule, 'min-height')).find(Boolean), '44px')
})

test('the desktop shell is a 232px rail beside a 952px column, 40px apart', () => {
  const css = read('./bplus.css')
  const shell = rules(css, '.appShell.bplus').find((rule) => /display:\s*grid/.test(rule) && /952px/.test(rule))
  assert.ok(shell, 'missing the desktop shell grid')
  assert.equal(declaration(shell, '--bplus-rail-width'), '232px')
  assert.equal(declaration(shell, '--bplus-rail-gap'), '40px')
  assert.equal(declaration(shell, '--bplus-content-width'), '952px')
  assert.equal(declaration(shell, 'grid-template-columns'), 'var(--bplus-rail-width) minmax(0, var(--bplus-content-width))')
  assert.equal(declaration(shell, 'column-gap'), 'var(--bplus-rail-gap)')
  assert.equal(declaration(shell, 'max-width'), '1320px')
  assert.equal(declaration(shell, 'padding-inline'), '48px')
})

test('the tablet shell uses an 84px icon rail and three covers per row', () => {
  const css = read('./bplus.css')
  const shell = rules(css, '.appShell.bplus').find((rule) => /display:\s*grid/.test(rule) && /84px/.test(rule))
  assert.ok(shell, 'missing the tablet shell grid')
  assert.equal(declaration(shell, '--bplus-rail-width'), '84px')
  assert.equal(declaration(shell, '--bplus-rail-gap'), '20px')
  const shelf = rules(css, '.appShell.bplus .bplusShelf').find((rule) => /repeat\(3/.test(rule))
  assert.ok(shelf, 'missing the tablet recommendation grid')
  assert.equal(declaration(shelf, 'grid-template-columns'), 'repeat(3, minmax(0, 1fr))')
})

test('the desktop rail owns the brand and is a column, not a floating phone bar', () => {
  const css = read('./bplus.css')
  const brand = rules(css, '.appShell.bplus .brand').find((rule) => /grid-column:\s*1/.test(rule))
  assert.ok(brand, 'the brand must sit in the rail')
  assert.equal(declaration(brand, 'grid-row'), '1')
  const rail = rules(css, '.appShell.bplus .bplusNav').find((rule) => /grid-row:\s*2/.test(rule))
  assert.ok(rail, 'the destinations must fill the rail under the brand')
  assert.equal(declaration(rail, 'position'), 'static')
  assert.equal(declaration(rail, 'border-radius'), '0')
})

test('deep pages keep the rail and align with the lobby content column', () => {
  const css = read('./components/sub-page.css')
  assert.match(css, /\.subPage \{\s*position: fixed;/s)
  assert.match(css, /padding-left: calc\(max\(0px, \(100vw - 1320px\) \/ 2\) \+ 320px\);/)
  assert.match(css, /padding-left: 126px;/)
})

test('a hidden shell is display:none even when the desktop grid is active', () => {
  const css = read('./bplus.css')
  assert.match(css, /\.appShell\.bplus\[hidden\] \{ display: none; \}/)
})

test('phones keep the bottom bar and short landscape puts the bar after the content', () => {
  const css = read('./bplus.css')
  assert.match(css, /@media \(max-width: 767px\) \{[\s\S]*?\.bplusNav \{/)
  assert.match(css, /@media \(max-height: 599px\) and \(orientation: landscape\) \{[\s\S]*?\.appShell\.bplus \.bplusNav \{ order: 3; \}/)
})

test('daily and weekly share a desktop row, and the rail adds 存档中心/设置', () => {
  const css = read('./bplus.css')
  const pulse = rules(css, '.appShell.bplus .bplusPulse').find((rule) => /auto-fit/.test(rule))
  assert.ok(pulse, 'missing the desktop pulse row')
  assert.equal(declaration(pulse, 'grid-template-columns'), 'repeat(auto-fit, minmax(280px, 1fr))')
  assert.match(css, /\.appShell\.bplus \.bplusNavExtra \{ display: grid; \}/)
})

test('desktop recommendations are a five-column grid, not a shelf', () => {
  const rule = rules(read('./bplus.css'), '.appShell.bplus .bplusShelf').find((body) => /repeat\(5/.test(body))
  assert.ok(rule, 'missing the desktop recommendation grid')
  assert.equal(declaration(rule, 'grid-template-columns'), 'repeat(5, minmax(0, 1fr))')
})

test('the profile page starts one card gap below the app bar', () => {
  const profile = rules(read('./bplus.css'), '.bplusProfile').map((rule) => declaration(rule, 'padding-top')).find(Boolean)
  // The design value in docs/superpowers/specs/2026-12-16-app-navigation-and-layout.md: content starts on the same
  // 12px rhythm as the cards, and does not stick to the app bar.
  assert.equal(profile, '12px')
})

test('search controls keep the 44px touch target everywhere', () => {
  const css = read('./bplus.css')
  for (const selector of ['.searchScopes button', '.searchRecent button', '.searchRecent .searchClearRecent', '.searchSuggest button', '.searchEmptyActions button', '.storeHeadSearch .storeSearchSubmit']) {
    assert.equal(rules(css, selector).map((rule) => declaration(rule, 'min-height')).find(Boolean), '44px', `${selector} must keep a 44px hit box`)
  }
})

test('search clear and store retry controls extend their hit area to 44px', () => {
  const css = read('./bplus.css')
  assert.match(css, /\.bplusSearchClear::after \{[^}]*inset:\s*-5px/)
  assert.match(css, /\.searchStoreGo::before \{[^}]*inset:\s*-4px/)
  assert.match(css, /\.searchStoreRow:not\(\.isFailed\) \.searchStoreGo::after \{[^}]*content:\s*'›'/)
})

test('the phone bar treats every destination as the same ordinary item', () => {
  const css = read('./bplus.css')
  const nav = read('./components/BPlusNav.jsx')
  assert.doesNotMatch(css, /isCenter|bplusNavShape|bplusNavBay/)
  assert.doesNotMatch(nav, /isCenter|navShapePath|bplusNavShape|bplusNavBay|data-ripple-target/)
  assert.doesNotMatch(nav, /useLayoutEffect|ResizeObserver/)
  assert.match(css, /\.appShell\.bplus \.bplusNavItem\.isActive \{ background: rgb\(255 255 255 \/ \.64\); color: var\(--ui-accent\); \}/)
  assert.match(css, /@media \(max-width: 767px\)[\s\S]*?\.appShell\.bplus \.bplusNavItem \.bplusNavLabel \{ display: block; overflow: hidden; max-width: 100%; font-size: 9px;/)
})

test('the library SearchBar keeps one focus frame on its rounded input box', () => {
  const css = read('./bplus.css')
  const inputFocus = rules(css, '.library .search .adm-input-element:focus-visible').find((rule) => /outline:\s*none/.test(rule))
  assert.ok(inputFocus, 'the nested SearchBar input must not draw a second focus outline')
  assert.equal(declaration(inputFocus, 'box-shadow'), 'none')
})

test('Discover uses the same store page and masonry cards for every tab', () => {
  const app = read('./App.jsx')
  const discover = read('./components/BPlusHome.jsx')
  const router = read('./router.jsx')
  assert.ok(app.includes('Object.keys(SYSTEMS)'))
  assert.doesNotMatch(app, /bplusPlatformStores/)
  assert.match(app, /<BPlusDiscover initialStore=\{route\.store\} localVersion=\{localVersion\}/)
  assert.doesNotMatch(app, /经典主机/)
  assert.match(app, /<Library kind=\{id\} onPlay=\{startGame\} onOpenStore=/)
  assert.match(discover, /import \{ FlashStore, JavaStore \} from '\.\/Stores\.jsx'/)
  assert.match(discover, /role="tablist" aria-label="游戏平台"/)
  assert.match(discover, /STORE_TABS.map.*role="tab".*aria-selected/)
  assert.match(discover, /useEmblaCarousel\(\{[\s\S]*watchDrag:/)
  assert.match(discover, /<MemoFlashStore active=\{storeTab === 'flash-store'\}[^>]*layout="masonry"/)
  assert.match(discover, /<MemoJavaStore[^>]*layout="masonry"/)
  assert.match(discover, /className=\{`bplusDiscoverSwiper\$\{staticTabs \? ' isStatic' : ''\}`\} ref=\{staticTabs \? undefined : storeViewportRef\}/)
  assert.match(discover, /readStaticStoreTabs/)
  assert.match(discover, /return resolved === 'tablet' \|\| resolved === 'desktop'/)
  assert.doesNotMatch(discover, /更多平台目录/)
  assert.match(discover, /DIRECTORY_TABS.map/)
  assert.match(discover, /<CatalogStore kind=\{id\} refresher=\{refresher\} onPlay=\{onPlay\} \/>/)
  assert.doesNotMatch(discover, /import \{ Library \}|<Library /)
  assert.match(discover, /SYSTEMS\[id\] \? <MemoHomebrewStore platform=\{id\.toUpperCase\(\)\} localVersion=\{localVersion\} onLocalChange=\{onLocalChange\} refresher=\{refresher\} onPlay=\{onPlay\} layout="masonry"/)
  assert.match(discover, /<MemoJavaStore[^>]*onPlay=\{onPlay\}/)
  assert.match(discover, /<MemoFlashStore[^>]*onPlay=\{onPlay\}/)
  assert.match(discover, /<MemoFlashStore active=/)
  assert.match(discover, /<MemoJavaStore localVersion=/)
  assert.match(discover, /const MemoFlashStore = memo\(FlashStore\)/)
  assert.match(discover, /const MemoJavaStore = memo\(JavaStore\)/)
  assert.match(discover, /const MemoHomebrewStore = memo\(HomebrewStore\)/)
  assert.match(discover, /const MemoHeroCarousel = memo\(BPlusHeroCarousel\)/)
  assert.match(discover, /duration: 18/)
  assert.doesNotMatch(discover, /storeSwiper\?\.scrollTo\(storeIndex\(storeTab\)\)/)
  assert.doesNotMatch(discover, /新上架|<RefreshablePane/)
  assert.match(app, /\.bplusDiscoverSwiper, \[data-no-swipe\]/)
  assert.match(app, /className="bplusGlobalSearch"/)
  assert.doesNotMatch(discover, /storeStickySearch/)
  assert.doesNotMatch(read('./components/Stores.jsx'), /storeSearchEntry/)
  assert.doesNotMatch(read('./components/Library.jsx'), /librarySearchEntry/)
  assert.doesNotMatch(read('./components/Library.jsx'), /搜索游戏/)
  const css = read('./bplus.css')
  assert.match(css, /\.bplusGlobalSearch \{/)
  assert.match(css, /\.bplusGlobalSearchText, \.bplusGlobalSearchKey \{ display: none; \}/)
  assert.match(css, /\.appShell\.bplus \.bplusGlobalSearchText \{[\s\S]*?display: inline;/)
  assert.match(css, /\.appShell\.bplus \.bplusHeaderCluster \{ flex: 1 1 auto; min-width: 0; justify-content: flex-end; \}/)
  assert.match(css, /\.bplusDiscover \.storePageDiscovery \{ padding-top: 12px; \}/)
  assert.match(css, /\.bplusDiscover \.storeHead:not\(\.storeHeadQuiet\) \.storeHeadCount \{[\s\S]*?display: flex;/)
  assert.doesNotMatch(css, /\.homebrewSearchForm/)
  assert.match(css, /\.storeGrid\.storeMasonry\s*\{[\s\S]*--store-columns:\s*2/)
  assert.doesNotMatch(app, /bplusTopSearch|bplusSearchIcon|bplusHeaderAvatar/)
  assert.match(css, /is-discover-page \.main \{ width: 100%; min-width: 0; max-width: 100%; box-sizing: border-box; \}/)
  const catalog = read('./components/CatalogStore.jsx')
  assert.match(catalog, /<StorePage[^>]*layout="masonry"/)
  assert.match(catalog, /<StoreGameEntry/)
  assert.match(catalog, /action=\{\{ label: '启动', play: true/)
  assert.doesNotMatch(read('./components/Stores.jsx'), /storeIntroText|intro=\{<p/)
  assert.match(read('./components/Stores.jsx'), /leading=\{!store\.appliedQuery \? <StoreActionCard key="flash-direct-link" title="直链添加"/)
  assert.match(read('./components/HomebrewStore.jsx'), /layout=\{layout\}/)
  assert.match(read('./components/GameEntry.jsx'), /play \? <PlayOutline/)
  assert.match(css, /\.bplusDiscoverSlide\[aria-hidden="true"\] \{ height: 0; pointer-events: none; overflow-x: clip; overflow-y: visible; \}/)
  assert.match(css, /\.bplusDiscoverSlide\[aria-hidden="true"\] \.storeCard \{ box-shadow: none; \}/)
  assert.match(css, /\.storeMasonry \.storeCard\.adm-card,[\s\S]*?transition: box-shadow var\(--ui-motion-fast\) var\(--ui-ease-standard\);/)
  assert.match(css, /\.bplusDiscoverSwiper\.isStatic \.bplusDiscoverSwiperTrack \{ display: block; transform: none !important; touch-action: auto; \}/)
  assert.match(css, /\.bplusDiscoverSwiper\.isStatic \.bplusDiscoverSlide\[aria-hidden="false"\] \{ height: auto; overflow: visible; pointer-events: auto; \}/)
  assert.match(css, /width: clamp\(70px, 46%, 108px\);/)
  assert.doesNotMatch(css, /body\.viewport-mobile \.storeRefresh/)
  assert.match(read('./components/Stores.jsx'), /const showRefresh = !catalog\.offline && !hasTouchInput\(\)/)
  assert.match(read('./components/Stores.jsx'), /\{showRefresh && <button type="button" className="storeRefresh"/)
  assert.match(read('./components/RefreshablePane.jsx'), /const TOUCH = hasTouchInput\(\)/)
  assert.match(css, /\.bplusDiscover \.storeHeadQuiet \{ display: none; \}/)
  assert.match(read('./components/Stores.jsx'), /storeHead\$\{hasHeadActions \? '' : ' storeHeadQuiet'\}/)
  assert.match(read('./components/Stores.jsx'), /const hasHeadActions = Boolean\(appliedQuery \|\| actions \|\| \(!catalog\.offline && filters\) \|\| showRefresh\)/)
  assert.doesNotMatch(read('./components/HomebrewStore.jsx'), /storeIntroText|来源 <a href="https:\/\/hh\.gbdev\.io\/"/)
  assert.doesNotMatch(read('./components/CatalogStore.jsx'), /storeIntroText|const INTRO/)
  assert.match(read('./components/GameEntry.jsx'), /export function StoreActionCard/)
  assert.match(read('./components/GameEntry.jsx'), /storeCardStartOverlay/)
  assert.match(read('./components/HomebrewStore.jsx'), /recordPlay\(installed\); onPlay\?\.\(installed\)/)
  assert.match(read('./components/Stores.jsx'), /recordPlay\(installed\); onPlay\?\.\(installed\)/)
  assert.match(read('./components/BPlusSearch.jsx'), /searchWelcome/)
  assert.match(read('./components/BPlusSearch.jsx'), /searchSuggest/)
  assert.match(read('./components/Stores.jsx'), /<NoticeToast notice=\{message\}/)
  assert.match(read('./components/Library.jsx'), /<NoticeToast notice=\{notice\}/)
  assert.match(read('./components/ListView.jsx'), /\{leading\}\{items\.map\(children\)\}/)
  assert.match(read('./components/BPlusHome.jsx'), /const staticTabs = useStaticStoreTabs/)
  assert.match(catalog, /recordPlay\(game\)/)
  assert.match(catalog, /import \{ recordPlay \} from '\.\.\/cloud\.js'/)
  assert.match(css, /\.bplusDiscover \.bplusCarouselViewport \{ width: 100%; min-width: 0; \}/)
  assert.match(css, /\.bplusDiscover \.storePageDiscovery \{[^}]*min-width: 0; max-width: 100%/)
  assert.doesNotMatch(router, /'flash-store', 'store'/)
})


test('the store masonry skips rewriting identical positions', () => {
  const masonry = read('./components/StoreMasonry.jsx')
  assert.match(masonry, /card\.getBoundingClientRect\(\)\.height/)
  assert.match(masonry, /if \(card\.style\.left !== left\) card\.style\.left = left/)
  assert.match(masonry, /if \(wall\.style\.height !== nextHeight\) wall\.style\.height = nextHeight/)
})

test('primary tabs share one top-bar title and one content rhythm on desktop and tablets', () => {
  const app = read('./App.jsx')
  const css = read('./bplus.css')
  assert.match(app, /\{lobbyTab && <h1 className="bplusPageTitle">游戏库<\/h1>\}/)
  assert.match(app, /\{netplayPage && <h1 className="bplusPageTitle">联机大厅<\/h1>\}/)
  assert.match(app, /\{circlePage && <h1 className="bplusPageTitle">游戏圈<\/h1>\}/)
  assert.match(app, /\{profilePage && <h1 className="bplusPageTitle">我的<\/h1>\}/)
  const blocks = [...css.matchAll(/@media \(min-width: 768px\) and \(max-width: 1023px\) and \(min-height: 600px\)\s*\{([\s\S]*?)\n\}/g)].map((m) => m[1])
  const desktop = css.slice(css.indexOf('@media (min-width: 1024px) and (min-height: 600px)'))
  for (const block of [blocks[0] || '', desktop]) {
    assert.match(block, /\.appShell\.bplus \.bplusPageTitle\s*\{[\s\S]*?grid-column: 2;[\s\S]*?grid-row: 1;/)
    assert.match(block, /\.appShell\.bplus \.nlHead,\s*\n\s*\.appShell\.bplus \.circleHead \{ display: none; \}/)
    assert.match(block, /\.appShell\.bplus \.bplusHome,\s*\n\s*\.appShell\.bplus \.bplusPlatforms,\s*\n\s*\.appShell\.bplus \.nlPage,\s*\n\s*\.appShell\.bplus \.circlePage \{ padding-top: 12px; \}/)
  }
})
