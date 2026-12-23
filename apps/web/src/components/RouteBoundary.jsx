import { Component } from 'react'
import { reloadPage } from '../runtime/refresh-guard.js'

/**
 * Last line of defence for a lazy page whose chunk was replaced by a deploy or lost with the cache: React would
 * otherwise unmount the shell and leave a blank screen with no way back.
 */
export class RouteBoundary extends Component {
  state = { failed: false }

  static getDerivedStateFromError() {
    return { failed: true }
  }

  componentDidCatch(error) {
    console.error('Page failed to load', error)
  }

  render() {
    if (!this.state.failed) return this.props.children
    return <div className="routeFailure" role="alert">
      <strong>页面没有加载出来</strong>
      <span>可能是更新后还载入着旧文件。刷新一次即可继续，本机存档不会丢失。</span>
      <div>
        <button type="button" onClick={() => reloadPage(window)}>重新加载</button>
      </div>
    </div>
  }
}