import { dispatchHapticMessage } from './haptics'

describe('dispatchHapticMessage', () => {
  const createVibration = () => ({ vibrate: jest.fn<void, [number]>(), cancel: jest.fn<void, []>() })

  it.each([
    ['wrong message type', { type: 'other', payload: { duration: 24 } }],
    ['missing payload', { type: 'haptic' }],
    ['missing duration', { type: 'haptic', payload: {} }],
    ['string duration', { type: 'haptic', payload: { duration: '24' } }],
    ['non-finite duration', { type: 'haptic', payload: { duration: Number.NaN } }],
    ['zero duration', { type: 'haptic', payload: { duration: 0 } }],
    ['negative duration', { type: 'haptic', payload: { duration: -1 } }],
  ])('ignores %s', (_name, message) => {
    const vibration = createVibration()

    expect(dispatchHapticMessage(message, vibration)).toBe(false)
    expect(vibration.vibrate).not.toHaveBeenCalled()
  })

  it.each([
    [1, 8],
    [8, 8],
    [24, 24],
    [40, 40],
    [41, 40],
  ])('bounds %i ms to %i ms', (input, expected) => {
    const vibration = createVibration()

    expect(dispatchHapticMessage({ type: 'haptic', payload: { duration: input } }, vibration)).toBe(true)
    expect(vibration.vibrate).toHaveBeenCalledTimes(1)
    expect(vibration.vibrate).toHaveBeenCalledWith(expected)
  })

  it('dispatches rapid accepted messages in order without canceling an earlier pulse', () => {
    const calls: number[] = []
    const vibration = { vibrate: (duration: number) => calls.push(duration), cancel: () => calls.push(0) }

    expect(dispatchHapticMessage({ type: 'haptic', payload: { duration: 24 } }, vibration)).toBe(true)
    expect(dispatchHapticMessage({ type: 'haptic', payload: { duration: 8 } }, vibration)).toBe(true)

    expect(calls).toEqual([24, 8])
  })

  it.each([
    [1, 1],
    [1200.4, 1200],
    [5000, 5000],
    [60000, 5000],
  ])('lets a game vibrate %d ms for %d ms', (input, expected) => {
    const vibration = createVibration()

    expect(dispatchHapticMessage({ type: 'haptic', payload: { duration: input, game: true } }, vibration)).toBe(true)
    expect(vibration.vibrate.mock.calls).toEqual([[expected]])
    expect(vibration.cancel).not.toHaveBeenCalled()
  })

  it('stops a game vibration at duration 0, which a key haptic never does', () => {
    const vibration = createVibration()

    expect(dispatchHapticMessage({ type: 'haptic', payload: { duration: 0, game: true } }, vibration)).toBe(true)
    expect(vibration.cancel).toHaveBeenCalledTimes(1)
    expect(dispatchHapticMessage({ type: 'haptic', payload: { duration: 0 } }, vibration)).toBe(false)
    expect(vibration.cancel).toHaveBeenCalledTimes(1)
    expect(vibration.vibrate).not.toHaveBeenCalled()
  })

  it.each([
    ['game is not a boolean', { duration: 900, game: 'yes' }, [[40]]],
    ['game is off', { duration: 900, game: false }, [[40]]],
    ['a non-finite game duration', { duration: Number.POSITIVE_INFINITY, game: true }, []],
  ])('keeps the key limits when %s', (_name, payload, expected) => {
    const vibration = createVibration()

    dispatchHapticMessage({ type: 'haptic', payload }, vibration)
    expect(vibration.vibrate.mock.calls).toEqual(expected)
    expect(vibration.cancel).not.toHaveBeenCalled()
  })
})
