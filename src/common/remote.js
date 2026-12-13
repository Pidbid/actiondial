import ble from '@system.bluetooth.ble'
import storage from '@system.storage'
import {selectMode, controls} from './capture.js'
import {decoder, packet, pairing, isCamera, status} from './osmo.js'
import {discover, writeFrame} from './gatt.js'
import {cameraNotification, enableDescriptor, decision, pairingTimeout} from './handshake.js'

let current
function check(code, step) {
  if (code !== 0) throw Error(step + ' / ' + code)
}
function identity() {
  let id = storage.get('remote')
  if (!id) {
    // Persistent app-local ID and locally administered address, not a phone MAC.
    id = []
    for (let i = 0; i < 10; ++i) id.push(Math.floor(Math.random() * 256))
    id[4] = (id[4] | 2) & 254
    storage.set('remote', id)
  }
  return id
}
export function disconnect() {
  if (current) current.end('已断开')
}
export function remote(render, auto = false) {
  disconnect()
  const cameras = []
  let index = 0, seq = 0, client, scanning = false, foundId, notifyId, stateId, tx
  const autoConnect = auto && storage.get('camera')
  function address(value) {
    return String(value || '').toUpperCase().replace(/[^0-9A-F]/g, '')
  }
  let timer, phase, last, updated, pending, id, selected, pairSeq, mtu, pin
  const trace = { packets: 0, frames: 0, other: 0, cccd: '-' }
  let cameraId, noticeUntil = 0
  const session = { main, more, end, mode: target => key(target) }
  current = session
  function show(title, info, button, alt = '') {
    if (current === session) render(title, info, button, alt)
  }
  function cancelDeadline() {
    // Glyphix reports invalid handles when clearTimeout receives undefined.
    if (timer != null) {
      clearTimeout(timer)
      timer = null
    }
  }
  function deadline(ms, task) {
    cancelDeadline()
    timer = setTimeout(() => {
      timer = null
      if (current === session) run(task)
    }, ms)
  }
  async function run(task) {
    try { await task() } catch (e) {
      console.error(String(e))
      if (current === session) end((e.message || String(e)).slice(0, 17))
    }
  }
  async function stopScan() {
    if (foundId != null) {
      ble.unsubscribeBLEDeviceFind(foundId)
      foundId = null
    }
    if (scanning) {
      scanning = false
      check(await ble.stopBLEScan(), '停止扫描')
    }
  }
  function end(reason, title = 'ACTION  5  PRO') {
    if (current !== session) return
    cancelDeadline()
    show(title, reason, '重新搜索')
    current = null
    phase = 'ended'
    stopScan().catch(e => console.error(String(e)))
    if (client) {
      if (notifyId != null) client.unsubscribeBLECharacteristicChange(notifyId)
      if (stateId != null) client.unsubscribeBLEConnectionStateChange(stateId)
      const closing = client.close ? client.close() : client.disconnect()
      closing.catch(e => console.error(String(e)))
    }
  }
  function add(result) {
    if (!isCamera(result)) return
    const found = cameras.findIndex(c => c.deviceId === result.deviceId)
    if (found < 0) cameras.push(result)
    else cameras[found] = result
    if (autoConnect && address(result.deviceId) === address(autoConnect) && phase === 'scan') {
      selected = result
      run(async () => { await stopScan(); await connect() })
    }
  }
  async function scan() {
    phase = 'scan'
    show('BLUETOOTH', autoConnect ? '正在连接上次相机' : '请保持相机开机', '搜索中…', '取消')
    if (!ble || !ble.startBLEScan) return end('系统未开放 BLE')
    deadline(12000, () => end('扫描超时'))
    foundId = ble.subscribeBLEDeviceFind(add)
    check(await ble.startBLEScan(), '扫描失败')
    scanning = true
    if (current !== session) return stopScan()
    const results = await ble.getBLEScanResults()
    if (current !== session) return
    results.forEach(add)
    deadline(4500, async () => {
      await stopScan()
      if (current !== session) return
      if (!cameras.length) return end(autoConnect ? '未找到上次相机' : '未发现相机')
      cameras.sort((a,b) => b.rssi - a.rssi)
      // A privacy-enabled camera may advertise with a new address. In auto mode,
      // fall back to the strongest DJI camera instead of waiting for the old address.
      if (autoConnect) {
        selected = cameras[0]
        return run(connect)
      }
      choose()
    })
  }
  function choose() {
    phase = 'choose'
    selected = cameras[index]
    show((selected.deviceName || 'Osmo').slice(0, 15), selected.deviceId.slice(-8) + '  ' + selected.rssi + ' dBm',
      '连接相机', cameras.length > 1 ? '下一台' : '重新搜索')
  }
  async function send(cmd, body, type = 2, number = ++seq & 65535) {
    if (current !== session) return
    await writeFrame(packet(number, cmd, body, type), mtu, async part => {
      if (current !== session) return false
      tx.characteristicValue = part
      check(await client.writeCharacteristicValue(tx, tx.properties.writeNoResponse ? 2 : 1), '写入失败')
      return true
    })
  }
  async function connect() {
    phase = 'connect'
    show('BLUETOOTH', '正在连接相机', '连接中…', '取消')
    deadline(15000, () => end('蓝牙连接超时'))
    client = ble.createGattClientDevice(selected.deviceId)
    stateId = client.subscribeBLEConnectionStateChange(e => {
      if (e.state === 0) end('蓝牙断开 / ' + e.reason)
    })
    check(await client.connect(), '连接失败')
    if (current !== session) return
    phase = 'discover'
    deadline(12000, () => end('服务发现超时'))
    const result = await discover(attempt => {
      show('GATT  ' + attempt + '/3', '正在读取相机服务', '连接中…', '取消')
      return client.getServices()
    }, () => current === session)
    if (current !== session) return
    if (!result.rx) return end(result.info, result.title)
    const rx = result.rx
    tx = result.tx
    show('FFF0  已找到', '正在协商蓝牙包长', '连接中…', '取消')
    deadline(8000, () => end('MTU 协商超时'))
    mtu = await client.getBLEMtuSize()
    if (current !== session) return
    if (mtu < 54) {
      const code = await client.setBLEMtuSize(185)
      if (current !== session) return
      console.info('PAIR MTU request=' + code)
      if (code === 0) await new Promise(done => setTimeout(done, 400))
      if (current !== session) return
    }
    show('FFF0  已找到', '正在订阅相机通知', '连接中…', '取消')
    deadline(10000, () => end('订阅通知超时'))
    const feed = decoder((n, cmd, ack, data) => {
      if (current !== session) return
      if (phase === 'pair') {
        trace.frames++
        if (cmd === 0x19) console.info('PAIR seq=' + n + ' ack=' + ack + ' size=' + data.length + ' mode=' + data[26])
      }
      run(() => receive(n, cmd, ack, data))
    }, trace)
    notifyId = client.subscribeBLECharacteristicChange(c => {
      if (current !== session) return
      if (!cameraNotification(rx, c)) {
        if (!trace.other++) console.info('PAIR unexpected UUID ' + c.characteristicUuid)
        return
      }
      const value = c.characteristicValue
      if (phase === 'pair') {
        trace.packets++
        if (trace.packets <= 4) {
          const head = new Uint8Array(value).subarray(0, 4)
          console.info('PAIR FFF4 bytes=' + value.byteLength + ' head=' + head.join(','))
        }
      }
      feed(value)
    })
    check(await client.setCharacteristicChangeNotification(rx, true), '订阅失败')
    if (current !== session) return
    // Register the local callback and enable notifications at the peripheral.
    // Some runtimes manage the CCCD internally and do not expose it to apps.
    const cccd = enableDescriptor(rx)
    if (cccd) {
      trace.cccd = await client.writeDescriptorValue(cccd)
      if (current !== session) return
    }
    console.info('PAIR CCCD=' + trace.cccd)
    mtu = await client.getBLEMtuSize()
    if (current !== session) return
    if (!(mtu >= 23)) return end('MTU 无效 / ' + mtu)
    id = identity()
    trace.aa = trace.telemetry = trace.header = trace.bad = trace.total = 0
    trace.longest = trace.restart = trace.declared = 0
    pin = 1000 + Math.floor(Math.random() * 9000)
    phase = 'pair'
    show('请在相机上确认', '配对码  ' + pin, '等待授权', '取消')
    deadline(35000, () => {
      const counts = 'C' + trace.cccd + '  N' + trace.packets + '  F' + trace.frames
      console.info('PAIR timeout ' + counts + ' MTU=' + mtu)
      if (trace.packets && !trace.frames) {
        console.info('PAIR RX ' + JSON.stringify(trace))
        end('R' + trace.restart + '  E' + trace.bad,
          trace.total ? 'M' + mtu + '  L' + trace.longest + '  D' + trace.declared : '通知内容为空')
      } else end(counts, pairingTimeout(trace))
    })
    pairSeq = (seq + 1) & 65535
    const alreadyPaired = address(storage.get('camera')) === address(selected.deviceId)
    await send(0x19, pairing(id, alreadyPaired, pin))
  }
  async function receive(n, cmd, ack, p) {
    if (phase === 'pair' && cmd === 0x19) {
      if (ack) {
        if (n !== pairSeq || p.length < 5) return
        if (p[4]) return end('配对出错 / ' + p[4])
        trace.receipt = true
        show('相机已应答', '配对码  ' + pin, '等待授权', '取消')
        return
      }
      const result = decision(p)
      if (result === 'unknown') {
        trace.unrecognized = true
        return
      }
      if (result === 'denied') return end('相机拒绝配对')
      cameraId = [p[0],p[1],p[2],p[3]]
      phase = 'reply'
      show('相机已授权', '正在回复相机', '确认中…', '取消')
      deadline(6000, () => end('授权应答写入超时'))
      await send(0x19, id.slice(0,4).concat([0,0,0,0,0]), 0x20, n)
      if (current !== session) return
      phase = 'sync'
      storage.set('camera', selected.deviceId)
      show('已配对', '正在同步状态', '同步中…', '断开')
      deadline(6500, () => end('未收到相机状态'))
      await send(0x1d05, [3,20,0,0,0,0])
    } else if ((phase === 'sync' || phase === 'live') && cmd === 0x1d02) {
      const next = status(p)
      if (!next) return
      if (next.sleep) return end('请唤醒相机')
      phase = 'live'
      last = next
      updated = Date.now()
      deadline(4000, () => end('状态中断，请重连'))
      if (pending && pending.target) {
        if (last.mode === pending.target) pending = null
        else if (updated - pending.at > 4000) return failed()
      } else if (pending && updated - pending.at > 1200) pending = null
      paint()
    } else if (phase === 'live' && ack && pending && cmd === pending.cmd && n === pending.seq && p[0]) {
      failed()
    }
  }
  function failed() {
    pending = null
    noticeUntil = Date.now() + 1800
    paint()
  }
  function paint() {
    const ui = controls(last,pending)
    render(last.title, Date.now() < noticeUntil ? '操作未确认' : last.info, ui.button, '', ui)
  }
  function key(target) {
    if (phase !== 'live' || pending) return
    if (Date.now() - updated > 2000) return end('状态过期，请重连')
    if (!last.ready && !(!target && last.active && !last.photo)) return
    const body = target ? selectMode(last,target,cameraId) : [1,1,0,0]
    if (!body) return
    noticeUntil = 0
    const cmd = target ? 0x1d04 : 0x11
    pending = {cmd,target,seq: (seq + 1) & 65535, at: Date.now()}
    paint()
    run(() => send(cmd, body))
  }
  function main() {
    if (phase === 'choose') run(connect)
    else if (phase === 'live') key()
    else if (!phase) run(scan)
  }
  function more() {
    if (phase === 'live') return
    else if (phase === 'choose' && cameras.length > 1) {
      index = (index + 1) % cameras.length
      choose()
    }     else if (phase === 'choose') {
      cameras.length = 0
      run(scan)
    } else if (phase === 'scan') {
      end('已取消')
    } else end('已取消')
  }
  return session
}
