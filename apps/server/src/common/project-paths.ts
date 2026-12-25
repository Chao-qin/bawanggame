import { basename, dirname, join, resolve } from 'node:path'

const parent = resolve(import.meta.dirname, '../..')
const serverRoot = basename(parent) === 'dist' ? dirname(parent) : parent

export const PROJECT_ROOT = resolve(serverRoot, '../..')
// Server-side JAR games are gitignored local assets. JARS_DIR lets a worktree or deployment reuse a shared directory.
export const JARS_ROOT = resolve(process.env.JARS_DIR || join(PROJECT_ROOT, 'games', 'jar'))
export const HTML5_ROOT = join(PROJECT_ROOT, 'games', 'html5')
export const LIBRETRO_ROOT = join(PROJECT_ROOT, 'games', 'libretro')
export const WEB_ROOT = join(PROJECT_ROOT, 'public')
export const MRP_ROOT = join(PROJECT_ROOT, 'maopao-revival', 'vendor', 'vmrp.github.io')
export const J2ME_ROOT = join(PROJECT_ROOT, 'runtime', 'j2me')
export const MRP_RUNTIME_ROOT = join(PROJECT_ROOT, 'runtime', 'mrp')
