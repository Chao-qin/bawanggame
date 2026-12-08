import { Popover } from 'antd-mobile'
import { QuestionCircleOutline } from 'antd-mobile-icons'
import './hint.css'

/**
 * A field's explanation behind a `?`, instead of a line that is always on screen. Tapping opens a popover portalled to
 * the body, so it is not clipped by the sheet it sits in; the text is not in the DOM until then.
 */
export function Hint({ children, label = '说明' }) {
  return <Popover content={<div className="uiHintContent">{children}</div>} trigger="click" placement="top" mode="light">
    <button type="button" className="uiHintButton" aria-label={label}>
      <QuestionCircleOutline aria-hidden="true" />
    </button>
  </Popover>
}
