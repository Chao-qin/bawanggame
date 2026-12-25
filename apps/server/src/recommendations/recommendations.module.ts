import { All, Controller, Inject, Injectable, Module, Req, Res } from '@nestjs/common'
import type { IncomingMessage, ServerResponse } from 'node:http'
import { requestUrl, sendJson } from '../common/http-response.js'
import { FlashModule } from '../flash/flash.module.js'
import { FlashService } from '../flash/flash.module.js'
import { JavaModule } from '../java/java.module.js'
import { JavaService } from '../java/java.module.js'

type Recommendation = {
  kind: 'flash' | 'j2me'
  file: string
  name: string
  vendor: string
  desc: string
  size: number
  iconUrl: string | null
  local: false
  src: 'flash' | 'store'
  storeCode?: string
  sourceId?: string
}

const FLASH_PICKS = [
  { query: '魔域2.3', match: ['魔域2.3', '魔域23'] },
  { query: '黄金矿工', match: ['黄金矿工'] },
  { query: '炎龙传说2', match: ['炎龙传说2', '炎龙传说二'] },
  { query: '闪客快打3中文版', match: ['闪客快打3中文版'] },
]
const JAVA_PICKS = ['拳皇98', '魂斗罗4', '超级玛丽', '三国志']
const normalize = (text: string) => text.replace(/[\s·]/g, '').toLowerCase()

@Injectable()
export class RecommendationsService {
  constructor(
    @Inject(FlashService) private readonly flash: FlashService,
    @Inject(JavaService) private readonly java: JavaService,
  ) {}

  async list(): Promise<Recommendation[]> {
    const flashTasks = FLASH_PICKS.map(async ({ query, match }) => {
      const catalog = await this.flash.catalog({ query, page: 1 }, false)
      const candidates = catalog.games || []
      const game = candidates.find((item) => match.some((name) => normalize(item.name) === normalize(name)))
        || candidates.find((item) => match.some((name) => normalize(item.name).includes(normalize(name))))
      if (!game?.code) return null
      return {
        kind: 'flash' as const, file: game.code, name: game.name, vendor: 'Flash 商城', desc: '精选 Flash 经典游戏',
        size: game.size || 0, iconUrl: game.coverUrl, local: false as const, src: 'flash' as const, storeCode: game.code,
      }
    })
    const javaTasks = JAVA_PICKS.map(async (query) => {
      const catalog = await this.java.catalog({ page: 1, query, category: '', force: false })
      const games = catalog.games || []
      const needle = normalize(query)
      const game = games.find((item) => normalize(item.name) === needle)
        || games.find((item) => normalize(item.name).startsWith(needle))
        || games[0]
      if (!game?.id) return null
      return {
        kind: 'j2me' as const, file: String(game.id), name: game.name, vendor: 'Java 商城', desc: '在线 Java 经典游戏',
        size: 0, iconUrl: null, local: false as const, src: 'store' as const, sourceId: String(game.id),
      }
    })
    const results = await Promise.allSettled([...flashTasks, ...javaTasks])
    return results.flatMap((result) => result.status === 'fulfilled' && result.value ? [result.value] : [])
  }
}

@Controller()
class RecommendationsController {
  constructor(@Inject(RecommendationsService) private readonly recommendations: RecommendationsService) {}

  @All('__recommendations')
  async list(@Req() req: IncomingMessage, @Res() res: ServerResponse) {
    if (req.method === 'OPTIONS') return res.writeHead(204, { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Methods': 'GET, OPTIONS' }).end()
    try {
      sendJson(res, 200, { games: await this.recommendations.list() })
    } catch (error) {
      sendJson(res, 502, { error: 'recommendations_unavailable' }, error)
    }
  }
}

@Module({ imports: [FlashModule, JavaModule], controllers: [RecommendationsController], providers: [RecommendationsService] })
export class RecommendationsModule {}
