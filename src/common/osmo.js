// DJI R SDK, version 0. Transport bytes and payload integers are little-endian.
function crc(bytes, end, poly) {
  let sum = 0x3aa3
  for (let n = 0; n < end; ++n) {
    sum ^= bytes[n]
    for (let i = 0; i < 8; ++i) sum = (sum >>> 1) ^ ((sum & 1) ? poly : 0)
  }
  return sum >>> 0
}

export function packet(seq, cmd, payload, type = 2) {
  const len = 18 + payload.length
  const buf = new ArrayBuffer(len)
  const bytes = new Uint8Array(buf)
  const view = new DataView(buf)
  bytes[0] = 0xaa
  view.setUint16(1, len, true)
  bytes[3] = type
  view.setUint16(8, seq, true)
  view.setUint16(10, crc(bytes, 10, 0xa001), true)
  bytes[12] = cmd >> 8
  bytes[13] = cmd & 255
  bytes.set(payload, 14)
  view.setUint32(len - 4, crc(bytes, len - 4, 0xedb88320), true)
  return buf
}

// A notification may contain only part of a frame, or several frames.
export function decoder(receive, stats = {}) {
  const bytes = new Uint8Array(1024)
  const view = new DataView(bytes.buffer)
  let count = 0, expected = 0
  stats.aa = stats.telemetry = stats.header = stats.bad = stats.total = 0
  stats.longest = stats.restart = stats.declared = 0
  function discard(n) {
    expected = 0
    while (n < count && bytes[n] !== 0xaa) n++
    count -= n
    for (let j = 0; j < count; j++) bytes[j] = bytes[n+j]
  }
  return function feed(buffer) {
    const input = buffer instanceof Uint8Array ? buffer : new Uint8Array(buffer)
    stats.total += input.length
    stats.longest = Math.max(stats.longest, input.length)
    // A valid fresh header on a notification boundary supersedes a truncated frame.
    if (count && input.length >= 14 && input[0] === 0xaa && input[4] === 0 &&
        (input[1] | ((input[2] & 3) << 8)) >= 18 &&
        crc(input, 10, 0xa001) === (input[10] | (input[11] << 8))) {
      stats.restart++
      count = expected = 0
    }
    if (input[0] === 0x55) {
      stats.telemetry++
      // A complete DUML notification may interrupt a fragmented R SDK reply.
      if (input.length >= 13 && (input[1] | ((input[2] & 3) << 8)) === input.length) return
    }
    for (let i = 0; i < input.length; i++) {
      if (input[i] === 0xaa) stats.aa++
      if (!count && input[i] !== 0xaa) continue
      bytes[count++] = input[i]
      while (count >= 12) {
        if (!expected) {
          const size = view.getUint16(1, true) & 0x3ff
          if (size < 18 || bytes[4] || crc(bytes,10,0xa001) !== view.getUint16(10,true)) {
            discard(1)
            continue
          }
          expected = size
          stats.header++
        }
        const len = expected
        if (count >= 14 && bytes[12] === 0 && bytes[13] === 0x19) stats.declared = Math.max(stats.declared, len)
        if (count < len) break
        if (crc(bytes,len-4,0xedb88320) !== view.getUint32(len-4,true)) {
          stats.bad++
          discard(1)
          continue
        }
        receive(view.getUint16(8,true), bytes[12]*256 + bytes[13],
          !!(bytes[3] & 32), bytes.subarray(14,len-4))
        discard(len)
      }
    }
  }
}

export function isCamera(result) {
  const a = new Uint8Array(result.data)
  for (let i = 0; i < a.length && a[i]; i += a[i] + 1) {
    if (a[i] >= 6 && a[i+1] === 255 && a[i+2] === 0xaa && a[i+3] === 8 && a[i+6] === 0xfa) return true
  }
  return /^(osmo|dji[ _-]?action|action[ _-]?[456])/i.test(result.deviceName || '')
}

export function pairing(identity, known, pin) {
  const payload = new Uint8Array(33)
  payload.set(identity.slice(0, 4))
  payload[4] = 6
  payload.set(identity.slice(4), 5)
  payload[26] = known ? 0 : 1
  payload[27] = pin & 255
  payload[28] = pin >> 8
  return payload
}

export function status(p) {
  if (p.length < 30) return null
  const photo = p[0] === 5 || p[0] === 0x3f
  const active = p[1] === 3
  const secs = p[5] + 256 * p[6]
  const time = Math.floor(secs / 60) + ':' + (secs % 60 < 10 ? '0' : '') + secs % 60
  const mode = {0:'慢动作',1:'视频',2:'延时',5:'拍照',10:'运动延时',40:'超级夜景'}[p[0]] || '模式 ' + p[0]
  const battery = p.length > 37 && p[37] <= 100 ? '  ·  ' + p[37] + '%' : ''
  const ready = (p[1] === 0 || p[1] === 1 || p[1] === 5) && !p[29]
  return { mode: p[0], sleep: p[28] === 3, active, ready, photo,
    title: mode + battery,
    info: active ? (photo ? '拍摄中' : '录制中  ' + time) :
      p[29] ? '正在切换' : p[1] === 5 ? '预录中' : ready ? '已连接' : '相机忙',
    action: active ? (photo ? '拍摄中' : '停止录制') : !ready ? '请稍候' : photo ? '拍照' : '拍录键' }
}
