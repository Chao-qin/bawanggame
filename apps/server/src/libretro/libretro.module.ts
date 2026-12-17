import { All, Controller, Inject, Module, Res } from '@nestjs/common'
import { promises as fs } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { join } from 'node:path'
import { LIBRETRO_ROOT } from '../common/project-paths.js'

type LibretroGame = { file: string; name: string; system: string; core: string; description: string; developer: string; size: number }

/** The/__libretro catalogue lists only ROMs named by `catalog.json`. */
class LibretroService {
  async list(): Promise<LibretroGame[]> {
    let catalog: { games?: Array<Record<string, unknown>> }
    try { catalog = JSON.parse(await fs.readFile(join(LIBRETRO_ROOT, 'catalog.json'), 'utf8')) } catch { return [] }
    const games: LibretroGame[] = []
    for (const entry of catalog.games || []) {
      const file = typeof entry.file === 'string' ? entry.file : ''
      if (file.includes('..') || !/^[\w.-]+\.(nes|fds|unf|gb|gbc|gba)$/i.test(file)) continue
      try {
        const bytes = await fs.readFile(join(LIBRETRO_ROOT, file))
        games.push({
          file,
          name: typeof entry.name === 'string' && entry.name.trim() ? entry.name.trim().slice(0, 80) : file,
          system: typeof entry.system === 'string' ? entry.system.slice(0, 20) : 'nes',
          core: typeof entry.core === 'string' ? entry.core.slice(0, 20) : 'nes',
          description: typeof entry.description === 'string' ? entry.description.slice(0, 200) : '',
          developer: typeof entry.developer === 'string' ? entry.developer.slice(0, 80) : '',
          size: bytes.byteLength,
        })
      } catch { /* the catalogue names a file that is not present */ }
    }
    return games
  }
}

@Controller()
class LibretroController {
  constructor(@Inject(LibretroService) private readonly libretro: LibretroService) {}

  @All('__libretro')
  async list(@Res() res: ServerResponse) {
    const games = await this.libretro.list()
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' })
    res.end(JSON.stringify(games))
  }
}

@Module({ controllers: [LibretroController], providers: [LibretroService] })
export class LibretroModule {}