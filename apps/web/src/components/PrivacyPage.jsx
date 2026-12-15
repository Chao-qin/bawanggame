import { ListRow } from './ListRow.js'
import { SurfaceCard } from './SurfaceCard.js'
import { Text } from './Text.js'
import './settings-page.css'

/** L2 隐私: what this app keeps, what leaves the device, and how to erase it. No account, no advertising identifiers. */
export function PrivacyPage() {
  return <div className="settingsPage">
    <SurfaceCard padding="md">
      <Text size="label" tone="accent">隐私</Text>
      <Text as="h2" size="title">数据留在本机</Text>
      <Text size="meta" tone="muted">小潮霸王不需要账号。默认情况下，游戏、存档、游玩记录和设置都只保存在这台设备的浏览器里。</Text>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <Text as="h2" size="heading">本机保存的内容</Text>
      <ul className="privacyList">
        <li>游戏与存档：导入的游戏文件、三套运行时的存档槽与自动备份。</li>
        <li>游玩记录：打开过的游戏、次数和最近时间；不记录按键与聊天内容。</li>
        <li>个人设置：主题、毛玻璃、密度、动效、默认键盘、昵称与头像。</li>
        <li>同步码：开启云备份后保存在本机，用于取回你自己的备份。</li>
      </ul>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <Text as="h2" size="heading">会离开设备的内容</Text>
      <ul className="privacyList">
        <li>匿名使用统计：随机设备标识、打开的游戏、平台与游玩时长，用于了解哪些游戏值得维护；不含账号、昵称、存档内容和位置。可在设置里关闭。</li>
        <li>云备份（可选）：只有你主动生成同步码并上传时，备份包才会发送到本站服务器；服务器保存同步码的哈希与备份包，不保存明文同步码。</li>
        <li>本项目的服务器日志：请求时间、状态码与来源地址，用于排查故障和限流。</li>
      </ul>
      <Text size="meta" tone="muted">没有广告、没有第三方追踪脚本、不出售任何数据。</Text>
    </SurfaceCard>

    <SurfaceCard padding="md">
      <Text as="h2" size="heading">云备份的边界</Text>
      <ul className="privacyList">
        <li>每个同步码最多保留 3 份备份，单包最大 16 MiB，90 天后自动删除。</li>
        <li>删除云备份或撤销同步码后，服务器上的对应备份不再可用。</li>
        <li>在「我的 → 备份与恢复」可以删除单份备份或整个同步码。</li>
      </ul>
    </SurfaceCard>

    <SurfaceCard padding="none">
      <ListRow title="清除本机游玩记录" subtitle="在「设置 → 隐私与数据」里操作，不影响存档" />
      <ListRow title="关闭匿名统计" subtitle="在「设置 → 隐私与数据」里切换，立即停止发送" />
      <ListRow title="清除全部本机数据" subtitle="浏览器的「清除站点数据」会删除游戏、存档和设置，无法恢复" />
    </SurfaceCard>
  </div>
}