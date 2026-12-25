// The three engines the app ships today. Versions are what the bundle actually contains where known; `bundled` is
// deliberate for the classic kernels whose version is not exposed at runtime. Host support mirrors the compatibility
// matrix: GeckoView is the Android baseline, iOS is probe-only.
export const KERNEL_MANIFESTS = {
  j2me: {
    id: 'pluotsorbet',
    label: 'Java',
    engine: 'pluotsorbet',
    runtime: 'j2me',
    version: 'bundled',
    license: { name: 'GPLv2', url: 'https://github.com/pluotsorbet/pluotsorbet' },
    hosts: { browser: 'supported', gecko: 'supported', ios: 'probe' },
    capabilities: { saveRam: true, saveState: false, audio: true, threads: false, gpu: false, netplay: true },
    limits: { maxContentBytes: 64 * 1024 * 1024, memoryHintMB: 256, bootBudgetMs: 5000 },
  },
  flash: {
    id: 'ruffle',
    label: 'Flash',
    engine: 'ruffle',
    runtime: 'flash',
    version: '0.8.0',
    license: { name: 'MIT / Apache-2.0', url: 'https://github.com/ruffle-rs/ruffle' },
    hosts: { browser: 'supported', gecko: 'supported', ios: 'probe' },
    capabilities: { saveRam: true, saveState: false, audio: true, threads: false, gpu: true, netplay: false },
    limits: { maxContentBytes: 64 * 1024 * 1024, memoryHintMB: 256, bootBudgetMs: 5000 },
  },
  mrp: {
    id: 'vmrp',
    label: '冒泡',
    engine: 'vmrp',
    runtime: 'mrp',
    version: 'bundled',
    license: { name: 'GPLv3', url: 'https://github.com/mrpyh/vmrp' },
    hosts: { browser: 'supported', gecko: 'supported', ios: 'unsupported' },
    capabilities: { saveRam: true, saveState: false, audio: true, threads: false, gpu: false, netplay: false },
    limits: { maxContentBytes: 32 * 1024 * 1024, memoryHintMB: 128, bootBudgetMs: 5000 },
  },
}

export const KERNEL_MANIFEST_LIST = Object.values(KERNEL_MANIFESTS)