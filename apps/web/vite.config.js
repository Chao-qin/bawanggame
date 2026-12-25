import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import legacy from '@vitejs/plugin-legacy'
import UnoCSS from 'unocss/vite'
import { readFileSync } from 'node:fs'

// The APK's new-version popup (src/updates.js) compares this with the newest published release from /api/notices.
const appVersion = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version
// The 关于 page shows when this build was made; it is not a version and never compared.
const buildTime = new Date().toISOString()

const apiTarget = `http://127.0.0.1:${process.env.API_PORT || process.env.PORT || 8080}`
const relayTarget = `http://127.0.0.1:${process.env.RELAY_PORT || 8097}`

// 构建产物部署到小潮霸王项目根目录，由 Node 服务直接提供 React PWA 首页。
// 模拟器内核资源在站点根路径，开发时代理到 8080。
const proxyTargets = [
  '/__sync',
  '/collect',
  '/api',
  '^/s(?:/|$)',
  '/__icon',
  '/__jars',
  '/__html5',
  '/__libretro',
  '/__homebrew',
  '/__52java',
  '/__flash',
  '/__recommendations',
  '/ruffle',
  '/flash',
  '/dasong',
  '/jar',
  '/maopao',
  '/compat.html',
  '/emulatorjs',
  '/libretro-games',
  '/java',
  '/style',
  '/config',
  '/bld',
  '/libs',
  '/index.js',
  '/files.js',
  '/touchpad.js',
  '/keypad-canvas.js',
  '/touch-layout.js',
  '/keymap.js',
  '/layout.js',
  '/mrp-runtime.js',
  '/panel.js',
  '/screen.js',
  '/ui-feedback.js',
  '/runtime-extras.js',
  '/runtime/j2me',
  '/runtime/mrp',
  '/debug-graphics.js',
  '/debug-native.js',
  '/btroom.js',
]

export default defineConfig({
  root: '.',
  base: '/',
  define: { 'import.meta.env.VITE_APP_VERSION': JSON.stringify(appVersion), __BUILD_TIME__: JSON.stringify(buildTime) },
  build: {
    outDir: 'dist',
    emptyOutDir: true,
  },
  plugins: [
    react(),
    UnoCSS(),
    legacy({
      targets: [
        'last 2 Chrome versions',
        'last 2 Firefox versions',
        'last 2 Safari versions',
        'last 2 Edge versions',
        'last 2 ChromeAndroid versions',
      ],
      renderLegacyChunks: true,
      polyfills: true,
      modernPolyfills: true,
    }),
  ],
  server: {
    host: '0.0.0.0',
    port: Number(process.env.WEB_PORT || 5173),
    strictPort: true,
    proxy: {
      ...Object.fromEntries(proxyTargets.filter((p) => p !== '/dasong').map((p) => [p, apiTarget])),
      '/__bt': { target: apiTarget, ws: true },
      '/__play': { target: relayTarget, ws: true },
      '/__lobby': { target: relayTarget, ws: true },
      '/dasong': {target: 'http://127.0.0.1:8091', changeOrigin: true, rewrite: (path) => path.replace(/^\/dasong/, '')},
    },
  },
})
