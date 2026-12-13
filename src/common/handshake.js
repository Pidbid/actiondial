import {uuid16} from './gatt.js'

// FFF4 is the only subscription on this client. Some hosts identify notifications by handle.
export function cameraNotification(rx, event) {
  if (event.characteristicUuid && uuid16(event.characteristicUuid) === 'FFF4') return true
  return !!rx.characteristicValueHandle && rx.characteristicValueHandle === event.characteristicValueHandle
}

export function enableDescriptor(rx) {
  const descriptor = (rx.descriptors || []).find(d => uuid16(d.descriptorUuid) === '2902')
  if (descriptor) descriptor.descriptorValue = new Uint8Array([1, 0]).buffer
  return descriptor
}

// An immediate receipt of our request does not grant permission. Only a camera
// command with verify_mode 2 carries the user's decision (DJI R SDK 00/19).
export function decision(payload) {
  if (payload.length < 28 || payload[26] !== 2) return 'unknown'
  if (payload[27] || (payload.length >= 29 && payload[28])) return 'denied'
  return 'allowed'
}

export function pairingTimeout(trace) {
  if (!trace.packets) return trace.other ? '通知标识未匹配' : '未收到蓝牙通知'
  if (!trace.frames) return '未解析到控制帧'
  if (trace.unrecognized) return '授权帧格式未知'
  if (trace.receipt) return '未收到授权结果'
  return '未收到配对回包'
}
