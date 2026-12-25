import { All, Controller, Inject, Module, Res } from '@nestjs/common'
import { promises as fs } from 'node:fs'
import type { ServerResponse } from 'node:http'
import { join } from 'node:path'
import { HTML5_ROOT } from '../common/project-paths.js'

type Html5Game = { file: string; name: string; description: string; icon: string | null; orientation: string; size: number }

/** The HTML5 library: one folder per game, `manifest.json` plus `index.html`. Nothing is read from outside HTML5_ROOT. */
class Html5Service {
  async list(): Promise<Html5Game[]> {
    let entries
    try { entries = await fs.readdir(HTML5_ROOT, { withFileTypes: true }) } catch { return [] }
    const games: Html5Game[] = []
    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue
      const folder = join(HTML5_ROOT, entry.name)
      try {
        const index = await fs.readFile(join(folder, 'index.html'))
        const manifest = JSON.parse(await fs.readFile(join(folder, 'manifest.json'), 'utf8')) as Record<string, unknown>
        const name = typeof manifest.name === 'string' && manifest.name.trim() ? manifest.name.trim().slice(0, 80) : entry.name
        const description = typeof manifest.description === 'string' ? manifest.description.trim().slice(0, 200) : ''
        const icon = typeof manifest.icon === 'string' && /^[\w.-]+\.(svg|png|webp)$/i.test(manifest.icon)
          ? `/html5-games/${entry.name}/${manifest.icon}`
          : null
        const orientation = manifest.orientation === 'portrait' || manifest.orientation === 'landscape' ? manifest.orientation : 'any'
        games.push({ file: `${entry.name}/index.html`, name, description, icon, orientation, size: index.byteLength })
      } catch { /* A folder without index.html/manifest.json is not a game. */ }
    }
    return games.sort((a, b) => a.name.localeCompare(b.name, 'zh-Hans-CN'))
  }
}

@Controller()
class Html5Controller {
  constructor(@Inject(Html5Service) private readonly html5: Html5Service) {}

  @All('__html5')
  async list(@Res() res: ServerResponse) {
    const games = await this.html5.list()
    res.writeHead(200, {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-cache',
      'X-Html5-Origin': (process.env.HTML5_ORIGIN ?? '').trim(),
    })
    res.end(JSON.stringify(games))
  }
}

@Module({ controllers: [Html5Controller], providers: [Html5Service] })
export class Html5Module {}