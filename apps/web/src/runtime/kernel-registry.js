// V2 kernel registry: the three existing engines and any future core register the same manifest. It describes
// capabilities and host support; it never bundles engine code into the lobby. The runtime host consumes a manifest
// and a loader, and the state machine here keeps boot/crash/fallback reporting in one place.
export const KERNEL_HOSTS = ['browser', 'gecko', 'ios']
export const KERNEL_HOST_STATES = ['supported', 'probe', 'unsupported']
export const KERNEL_STATES = ['idle', 'loading', 'ready', 'running', 'paused', 'failed', 'destroyed']

const clean = (value, max = 200) => String(value ?? '').trim().slice(0, max)
const number = (value, fallback = 0) => (Number.isFinite(Number(value)) ? Number(value) : fallback)

function requireManifest(manifest) {
  if (!manifest || typeof manifest !== 'object') throw new Error('内核 manifest 格式错误')
  const id = clean(manifest.id, 80)
  if (!id) throw new Error('内核 manifest 缺少 id')
  const version = clean(manifest.version, 40)
  if (!version) throw new Error(`内核 ${id} 缺少版本`)
  const hosts = {}
  for (const host of KERNEL_HOSTS) {
    const state = manifest.hosts?.[host]
    hosts[host] = KERNEL_HOST_STATES.includes(state) ? state : 'unsupported'
  }
  return {
    id,
    label: clean(manifest.label, 120) || id,
    engine: clean(manifest.engine, 80) || id,
    version,
    runtime: clean(manifest.runtime, 40),
    license: {
      name: clean(manifest.license?.name, 80),
      url: clean(manifest.license?.url, 300),
      sourceOffer: clean(manifest.license?.sourceOffer, 300),
    },
    assets: (Array.isArray(manifest.assets) ? manifest.assets : []).map((asset) => ({
      type: clean(asset?.type, 40),
      url: clean(asset?.url, 500),
      sha256: clean(asset?.sha256, 80).toLowerCase(),
      bytes: Math.max(0, number(asset?.bytes)),
      version: clean(asset?.version, 40),
    })),
    hosts,
    capabilities: {
      saveRam: Boolean(manifest.capabilities?.saveRam),
      saveState: Boolean(manifest.capabilities?.saveState),
      audio: Boolean(manifest.capabilities?.audio),
      threads: Boolean(manifest.capabilities?.threads),
      gpu: Boolean(manifest.capabilities?.gpu),
      netplay: Boolean(manifest.capabilities?.netplay),
    },
    limits: {
      maxContentBytes: Math.max(0, number(manifest.limits?.maxContentBytes)),
      memoryHintMB: Math.max(0, number(manifest.limits?.memoryHintMB)),
      bootBudgetMs: Math.max(0, number(manifest.limits?.bootBudgetMs, 3000)),
    },
    health: {
      lastBootMs: Math.max(0, number(manifest.health?.lastBootMs)),
      lastError: clean(manifest.health?.lastError, 300),
      crashCount: Math.max(0, number(manifest.health?.crashCount)),
    },
  }
}

export function validateKernelManifest(manifest) {
  return requireManifest(manifest)
}

export function kernelSupportsHost(manifest, host) {
  return requireManifest(manifest).hosts[host] === 'supported'
}

/** Semantic-ish version compare for dotted numeric versions; build metadata and pre-release tags are ignored. */
export function compareKernelVersions(a, b) {
  const parts = (value) => clean(value, 40).split(/[.+-]/).map((part) => Number.parseInt(part, 10)).filter(Number.isFinite)
  const one = parts(a)
  const two = parts(b)
  for (let index = 0; index < Math.max(one.length, two.length); index += 1) {
    const left = one[index] ?? 0
    const right = two[index] ?? 0
    if (left !== right) return left - right
  }
  return 0
}

export function createKernelRegistry(manifests = []) {
  const registry = new Map()
  const register = (manifest) => {
    const value = requireManifest(manifest)
    registry.set(`${value.id}@${value.version}`, value)
    return value
  }
  const all = () => [...registry.values()]
  const registryApi = {
    register,
    get: (id, version) => (version ? registry.get(`${clean(id, 80)}@${clean(version, 40)}`) : all().find((item) => item.id === clean(id, 80)) || null),
    list: ({ runtime, host } = {}) => all().filter((item) => (!runtime || item.runtime === runtime) && (!host || item.hosts[host] !== 'unsupported')),
    /** The newest version that supports this host; 'probe' is allowed only when `allowProbe`. */
    select: ({ runtime, host = 'browser', allowProbe = false } = {}) => all()
      .filter((item) => (!runtime || item.runtime === runtime))
      .filter((item) => item.hosts[host] === 'supported' || (allowProbe && item.hosts[host] === 'probe'))
      .sort((a, b) => compareKernelVersions(b.version, a.version))[0] || null,
  }
  for (const manifest of manifests) register(manifest)
  return registryApi
}

/**
 * A kernel instance lifecycle: resolve -> load -> ready -> running/paused -> flush -> destroy, with a failure path
 * that reports the error and can be retried. `load`/`destroy`/`flush` are supplied by the host and may be async.
 */
export function createKernelLifecycle(manifest, { load, destroy, flush, report, now = () => Date.now() } = {}) {
  const kernel = requireManifest(manifest)
  let state = 'idle'
  let started = 0
  let error = ''
  const api = {
    manifest: kernel,
    state: () => state,
    error: () => error,
    async boot() {
      if (state === 'loading' || state === 'ready' || state === 'running') return api
      state = 'loading'
      started = now()
      try {
        if (!load) throw new Error('内核缺少加载器')
        await load(kernel)
        state = 'ready'
        return api
      } catch (reason) {
        state = 'failed'
        error = reason?.message || String(reason)
        report?.({ kind: 'kernel-failed', id: kernel.id, version: kernel.version, message: error, bootMs: now() - started })
        return api
      }
    },
    run() { if (state === 'ready' || state === 'paused') state = 'running'; return api },
    pause() { if (state === 'running') state = 'paused'; return api },
    async flush() { if (flush && ['ready', 'running', 'paused'].includes(state)) await flush(kernel); return api },
    async destroy() {
      if (state === 'destroyed') return api
      try { await destroy?.(kernel) } finally { state = 'destroyed' }
      return api
    },
  }
  return api
}