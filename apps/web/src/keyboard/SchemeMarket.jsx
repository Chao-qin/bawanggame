import { useState } from 'react'
import { Button, Toast } from 'antd-mobile'
import { createScheme, RUNTIMES, templates } from './schemes.js'
import { familyForRuntime } from './system.js'

/**
 * 「方案市场」: the four built-in starts (regular, gamepad, touch, keyboard) for every game type. Applying one creates
 * an ordinary scheme from local templates — nothing is downloaded, so it works offline.
 */
export function SchemeMarket({ defaults, onOpen }) {
  const [error, setError] = useState('')
  if (!defaults) return null
  const apply = (runtime, template) => {
    const family = familyForRuntime(runtime).id
    const result = createScheme({ runtime, game: null, gameName: '', orientation: null }, template, defaults[family], {})
    if (!result.ok) { setError(result.error || '无法创建方案'); return }
    setError('')
    Toast.show({ content: `已应用「${result.scheme.name}」，可在游戏里选择`, duration: 3000 })
    onOpen?.(result.scheme.id)
  }
  return <div className="schemeMarket">
    {error && <p className="schemeError" role="alert">{error}</p>}
    <p className="keyboardSystemNote">内置预设都在本机，不下载、不联网。应用后会生成一套可继续修改的方案；不会自动替换你已有的方案。</p>
    {RUNTIMES.map(([runtime, label]) => {
      const presets = templates(runtime, defaults[familyForRuntime(runtime).id])
      return <section className="schemeMarketGroup" key={runtime} aria-label={`${label}的预设`}>
      <header><h2>{label}</h2><span>{presets.length} 个预设</span></header>
      <div className="schemeMarketGrid">
        {presets.map((template) => <article className="schemeMarketCard" key={template.id}>
          <b>{template.name}</b>
          <small>{template.description}</small>
          <Button size="small" fill="outline" onClick={() => apply(runtime, template.id)}>应用</Button>
        </article>)}
      </div>
    </section>
    })}
  </div>
}