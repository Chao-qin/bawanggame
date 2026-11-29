import { Button } from 'antd-mobile'
import { useRef } from 'react'

/** A button that opens the device's file picker. */
export function FilePicker({ children, fill, ...inputProps }) {
  const input = useRef(null)
  return (
    <>
      <Button className="upload" size="small" fill={fill} disabled={inputProps.disabled} onClick={() => input.current?.click()}>{children}</Button>
      <input {...inputProps} type="file" ref={input} hidden />
    </>
  )
}
