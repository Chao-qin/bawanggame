// What a player can learn about this device without reading a user-agent string. Pure so the page and tests share it.
export function describeDevice(input = {}) {
  const width = Math.max(0, Math.round(Number(input.width) || 0))
  const height = Math.max(0, Math.round(Number(input.height) || 0))
  const dpr = Math.max(1, Number(input.dpr) || 1)
  const pointer = input.coarse ? '触屏为主' : '指针为主'
  const orientation = width && height ? (width >= height ? '横向' : '纵向') : '未知'
  const standalone = input.standalone ? '独立窗口' : '浏览器标签页'
  const network = input.online === false ? '离线' : '在线'
  const webgl2 = input.webgl2 ? '可硬件加速' : '软件渲染'
  const storage = input.storage
    ? `已用 ${megabytes(input.storage.usage)} / 可用 ${megabytes(input.storage.quota)}`
    : '读取中…'
  return [
    { id: 'screen', label: '屏幕', value: width && height ? `${width} × ${height}` : '未知', detail: `像素比 ${dpr} · ${orientation}` },
    { id: 'input', label: '输入', value: pointer, detail: input.touch === false ? '没有触摸点' : '支持触摸' },
    { id: 'display', label: '显示方式', value: standalone, detail: input.fullscreen ? '当前全屏' : '非全屏' },
    { id: 'network', label: '网络', value: network, detail: input.saveData ? '省流模式' : '常规数据' },
    { id: 'graphics', label: '图形', value: webgl2, detail: input.wasm ? 'WebAssembly 可用' : 'WebAssembly 不可用' },
    { id: 'storage', label: '本机存储', value: storage, detail: input.persisted ? '已申请持久化' : '未申请持久化' },
    { id: 'offline', label: '离线缓存', value: input.serviceWorker ? '已接管' : '未接管', detail: input.serviceWorker ? '断网后仍可打开已缓存页面' : '首次打开需要网络' },
    { id: 'host', label: '运行宿主', value: input.host ? '应用内壳' : '浏览器页面', detail: input.host ? '由设备应用承载' : '直接打开网页' },
  ]
}

function megabytes(bytes) {
  const value = Math.max(0, Number(bytes) || 0)
  if (value >= 1024 * 1024 * 1024) return `${(value / 1024 / 1024 / 1024).toFixed(1)} GB`
  return `${(value / 1024 / 1024).toFixed(1)} MB`
}

export function deviceSnapshot(win = globalThis, nav = globalThis.navigator, storage = globalThis.navigator?.storage) {
  const media = (query) => Boolean(win.matchMedia?.(query)?.matches)
  let webgl2 = false
  try { webgl2 = Boolean(win.document?.createElement('canvas')?.getContext('webgl2')) } catch { webgl2 = false }
  return {
    width: win.innerWidth,
    height: win.innerHeight,
    dpr: win.devicePixelRatio,
    coarse: media('(pointer: coarse)'),
    touch: Number(nav?.maxTouchPoints) > 0,
    standalone: media('(display-mode: standalone)'),
    fullscreen: Boolean(win.document?.fullscreenElement),
    online: nav?.onLine !== false,
    saveData: Boolean(nav?.connection?.saveData),
    wasm: typeof win.WebAssembly === 'object',
    webgl2,
    persisted: null,
    serviceWorker: Boolean(nav?.serviceWorker?.controller),
    host: Boolean(win.__XIAOCHAO_RN_HOST__),
    storage: null,
    storageApi: storage,
  }
}