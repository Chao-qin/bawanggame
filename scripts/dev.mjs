import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../', import.meta.url))
const pnpm = process.platform === 'win32' ? 'pnpm.cmd' : 'pnpm'

const specs = [
  { name: 'web', command: pnpm, args: ['--filter', '@xiaochao/web', 'dev'] },
  { name: 'server', command: pnpm, args: ['--filter', '@xiaochao/server', 'dev'] },
  { name: 'relay', command: 'go', args: ['-C', 'apps/relay', 'run', '-buildvcs=false', '.'] },
]

const children = []
let remaining = specs.length
let stopping = false
let exitCode = 0

function alive(child) {
  return child.exitCode === null && child.signalCode === null
}

function terminate(signal = 'SIGTERM') {
  if (stopping) return
  stopping = true
  for (const child of children) {
    if (alive(child)) child.kill(signal)
  }
  const timer = setTimeout(() => {
    for (const child of children) {
      if (alive(child)) child.kill('SIGKILL')
    }
  }, 3000)
  timer.unref()
}

for (const spec of specs) {
  const child = spawn(spec.command, spec.args, {
    cwd: root,
    env: process.env,
    stdio: 'inherit',
    shell: process.platform === 'win32',
  })
  children.push(child)
  child.on('error', error => {
    console.error(`[dev] failed to start ${spec.name}: ${error.message}`)
    exitCode = 1
    terminate()
  })
  child.on('close', (code, signal) => {
    if (!stopping) {
      exitCode = code ?? (signal ? 1 : 0)
      terminate()
    }
    remaining -= 1
    if (remaining === 0) process.exit(exitCode)
  })
}

process.on('SIGINT', () => {
  exitCode = 130
  terminate('SIGINT')
})
process.on('SIGTERM', () => {
  exitCode = 143
  terminate('SIGTERM')
})
