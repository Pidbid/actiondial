import ble from '@system.bluetooth.ble'
import storage from '@system.storage'
import {decoder, packet, pairing, isCamera, status} from './osmo.js'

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
  disconnect()
  const cameras = []
  let index = 0, seq = 0, client, scanning = false, foundId, notifyId, stateId, tx
  current = session
  function show(title, info, button, alt = '') {
    if (current === session) render(title, info, button, alt)
  }
  function deadline(ms, task) {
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
    if (current !== session) return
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
  }
  async function scan() {
    phase = 'scan'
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
      cameras.sort((a,b) => b.rssi - a.rssi)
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
    if (current !== session) return
    notifyId = client.subscribeBLECharacteristicChange(c => {
    })
    check(await client.setCharacteristicChangeNotification(rx, true), '订阅失败')
    if (current !== session) return
    id = identity()
    phase = 'pair'
    show('请在相机上确认', '配对码  ' + pin, '等待授权', '取消')
  }
  async function receive(n, cmd, ack, p) {
    if (phase === 'pair' && cmd === 0x19) {
      if (ack) {
        return
      }
      await send(0x19, id.slice(0,4).concat([0,0,0,0,0]), 0x20, n)
      if (current !== session) return
      storage.set('camera', selected.deviceId)
      show('已配对', '正在同步状态', '同步中…', '断开')
      deadline(6500, () => end('未收到相机状态'))
    } else if ((phase === 'sync' || phase === 'live') && cmd === 0x1d02) {
      const next = status(p)
      if (!next) return
      if (next.sleep) return end('请唤醒相机')
      phase = 'live'
      last = next
      updated = Date.now()
      deadline(4000, () => end('状态中断，请重连'))
    }
  }
    if (phase !== 'live' || pending) return
    if (Date.now() - updated > 2000) return end('状态过期，请重连')
  }
  function main() {
    if (phase === 'choose') run(connect)
  }
  function more() {
    else if (phase === 'choose' && cameras.length > 1) {
      index = (index + 1) % cameras.length
      choose()
  }
  return session
}
