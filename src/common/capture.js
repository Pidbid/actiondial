// DJI R SDK 1D04 selects a specific mode. The shutter remains a separate press.
export function selectMode(state, target, cameraId) {
  if (!state.ready || state.active || state.mode === target) return null
  if (target !== 1 && target !== 5) return null
  return cameraId.concat([target, 0, 0, 0, 0])
}

export function controls(state, pending) {
  const waiting = pending && pending.target
  const button = waiting ? '切换中' : pending ? '请稍候' :
    state.ready && state.mode === 1 ? '开始录像' : state.action
  return { button, mode: state.mode, locked: !!pending || !state.ready || state.active,
    tone: pending ? 'busy' : state.photo ? 'photo' : state.active ? 'stop' : 'video' }
}
