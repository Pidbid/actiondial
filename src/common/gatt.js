// Retain the original Glyphix objects for GATT operations. Normalize only for comparisons.
export function uuid16(value) {
  if (typeof value === 'number') return value.toString(16).toUpperCase()
  const s = value.trim().toUpperCase().replace(/[{}-]/g, '').replace(/^0X/, '')
  if (s.length === 4) return s
  if (/^0{28}[0-9A-F]{4}$/.test(s)) return s.slice(-4)
  if (/^0000[0-9A-F]{4}(00001000800000805F9B34FB)?$/.test(s)) return s.slice(4, 8)
  // Some BLE stacks serialize the full 128-bit Bluetooth base UUID least significant byte first.
  if (/^FB349B5F8000008000100000[0-9A-F]{4}0000$/.test(s)) return s.slice(26, 28) + s.slice(24, 26)
  return s
}

export function inspectServices(services) {
  const queue = services.slice()
  const ids = []
  let missing = '未找到 FFF0'
  let details = ids
  for (let i = 0; i < queue.length; i++) {
    const service = queue[i]
    const id = uuid16(service.serviceUuid)
    ids.push(id.slice(0, 8))
    for (const child of service.includeServices || []) {
      if (queue.indexOf(child) < 0) queue.push(child)
    }
    if (id !== 'FFF0') continue
    const chars = service.characteristics || []
    const rx = chars.find(c => uuid16(c.characteristicUuid) === 'FFF4')
    const tx = chars.find(c => uuid16(c.characteristicUuid) === 'FFF5')
    if (rx && tx) return { rx, tx }
    if (rx || tx || details === ids) {
      missing = rx ? '缺少 FFF5' : tx ? '缺少 FFF4' : 'FFF0 缺收发特征'
      details = chars.map(c => uuid16(c.characteristicUuid).slice(0, 8))
    }
  }
  if (!ids.length) return { title: '服务列表为空', info: '发现 0 个服务' }
  return { title: missing, info: details.length ? details.slice(0, 3).join(' ') : '发现 0 个特征' }
}

// An early GATT snapshot may only contain GAP/GATT or an empty FFF0.
// Never combine characteristics from different services or discovery passes.
export async function discover(read, active) {
  const delays = [0, 600, 1400]
  let last
  for (let i = 0; i < delays.length; i++) {
    if (delays[i]) await new Promise(done => setTimeout(done, delays[i]))
    if (!active()) return
    const services = await read(i + 1)
    if (!active()) return
    last = inspectServices(services)
    if (last.rx) return last
    for (const s of services) {
      console.info('GATT ' + (i + 1) + ' ' + s.serviceUuid + ' ' + (s.characteristics || []).map(c => c.characteristicUuid).join(','))
    }
  }
  return last
}

// ATT writes spend three bytes on the opcode and attribute handle.
export async function writeFrame(frame, mtu, write) {
  const limit = mtu - 3
  if (frame.byteLength <= limit) return write(frame)
  for (let start = 0; start < frame.byteLength; start += limit) {
    if (!await write(frame.slice(start, start + limit))) return false
  }
  return true
}
