import { PullToRefresh } from 'antd-mobile'
import { useState } from 'react'
import { hasTouchInput } from '../responsive.js'

// A mouse has the pages' 刷新 button; without touch the gesture would answer its drags.
const TOUCH = hasTouchInput()

/** One tab's page, which stays mounted, and its own pull to refresh. `onRefresh` resolves to whether it worked. */
export function RefreshablePane({ hidden, onRefresh, children }) {
  const [failed, setFailed] = useState(false)
  return <div className="pane" hidden={hidden}>
    <PullToRefresh disabled={!TOUCH} threshold={35} completeDelay={700} onRefresh={async () => setFailed(!(await onRefresh()))}
      renderText={(status) => ({ pulling: '下拉刷新', canRelease: '松开刷新', refreshing: '正在刷新…', complete: failed ? '刷新失败' : '已刷新' })[status]}>
      {children}
    </PullToRefresh>
  </div>
}
