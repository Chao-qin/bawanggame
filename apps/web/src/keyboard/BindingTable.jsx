import { Button } from 'antd-mobile'
import { actionLabel, controlName, controlsFor } from './system.js'

/** What a new binding takes over: 「X 原来用于「上」，现在改为「下」」, or '' when the control was free. */
export function bindingNotice(family, previousBindings, action, control) {
  const previous = previousBindings?.[control]
  if (!previous || previous === action) return ''
  return `「${controlName(control)}」原来用于「${actionLabel(family, previous)}」，现在改为「${actionLabel(family, action)}」`
}

/**
 * The key and gamepad bindings of one family's actions, shared by the 「键盘」 page (the global choice) and a game's
 * 按键映射: one row per action with what the keyboard and the gamepad press for it, 设置 to capture the next key or
 * gamepad control, and 清除.
 */
export function BindingTable({ family, actions, bindings, capturing, disabled = false, status, notice, onCapture, onCancel, onClear }) {
  const capturingLabel = capturing ? actionLabel(family, capturing) : ''
  return <div className="bindingTable">
    <div className={capturing ? 'bindingStatus bindingStatusActive' : 'bindingStatus'} role="status">
      <span>{capturing ? `请按下要用作「${capturingLabel}」的键盘按键或手柄按键…` : notice || status}</span>
      {capturing && <Button size="mini" fill="outline" onClick={onCancel}>取消</Button>}
    </div>
    <div className="bindingRows">
      {actions.map(([action, label]) => <div className={capturing === action ? 'bindingRow bindingRowActive' : 'bindingRow'} key={action}>
        <strong className="bindingAction">{label}</strong>
        <span className="bindingControls">
          <span title={controlsFor(bindings.keyboard, action)}><em>键盘</em>{controlsFor(bindings.keyboard, action)}</span>
          <span title={controlsFor(bindings.gamepad, action)}><em>手柄</em>{controlsFor(bindings.gamepad, action)}</span>
        </span>
        <span className="bindingButtons">
          <Button size="small" fill="outline" disabled={disabled} onClick={() => onCapture(action)} aria-label={`设置「${label}」的按键或手柄映射`}>
            {capturing === action ? '等待' : '设置'}
          </Button>
          <Button size="small" fill="none" disabled={disabled} onClick={() => onClear(action)} aria-label={`清除「${label}」的映射`}>清除</Button>
        </span>
      </div>)}
    </div>
  </div>
}
