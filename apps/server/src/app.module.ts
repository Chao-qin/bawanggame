import { Module } from '@nestjs/common'
import { HomebrewModule } from './homebrew/homebrew.module.js'
import { AssetsModule } from './assets/assets.module.js'
import { CircleModule } from './circle/circle.module.js'
import { AccountModule } from './account/account.module.js'
import { FlashModule } from './flash/flash.module.js'
import { Html5Module } from './html5/html5.module.js'
import { JarsModule } from './jars/jars.module.js'
import { JavaModule } from './java/java.module.js'
import { NoticesModule } from './notices/notices.module.js'
import { RealtimeModule } from './realtime/realtime.module.js'
import { IceModule } from './realtime/ice.module.js'
import { LibretroModule } from './libretro/libretro.module.js'
import { ReportingModule } from './reporting/reporting.module.js'
import { SeoModule } from './seo/seo.module.js'
import { SharesModule } from './shares/shares.module.js'
import { SyncModule } from './sync/sync.module.js'
import { RecommendationsModule } from './recommendations/recommendations.module.js'

// Routes register in import order; AssetsModule holds the catch-all route and must stay last.
@Module({ imports: [HomebrewModule, ReportingModule, NoticesModule, CircleModule, AccountModule, JavaModule, FlashModule, RecommendationsModule, Html5Module, JarsModule, RealtimeModule, IceModule, LibretroModule, SeoModule, SharesModule, SyncModule, AssetsModule] })
export class AppModule {}
