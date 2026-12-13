import assert from 'node:assert/strict'
import {selectMode,controls} from './src/common/capture.js'
import {cameraNotification, enableDescriptor, decision, pairingTimeout} from './src/common/handshake.js'
import {discover, inspectServices, uuid16, writeFrame} from './src/common/gatt.js'
import {packet, decoder, pairing, status, isCamera} from './src/common/osmo.js'
const fixture = Buffer.from('AA330002000000000100982F00197856341206383456789ABC00000000000000000000000000000000FE1F00000000796C667C','hex')
const identity = [120,86,52,18,56,52,86,120,154,188]
assert.deepEqual(Buffer.from(packet(1,25,pairing(identity,true,8190))),fixture)
assert.equal(pairing(identity,false,1234)[26],1)
const mode = Buffer.from('AA1B000100000000050057EE1D04000033FF0A01473936F4FAE1D0','hex')
assert.deepEqual(Buffer.from(packet(5,0x1d04,[0,0,51,255,10,1,71,57,54],1)),mode)
const frames = []
const feed = decoder((n,c,ack,p) => frames.push([n,c,ack,p.length]))
const damaged = Buffer.from(fixture)
damaged[14] ^= 1
feed(damaged)
feed([170,88,55])
feed(fixture.subarray(0,12))
feed(Buffer.concat([fixture.subarray(12),mode]))
assert.deepEqual(frames,[[1,25,false,33],[5,0x1d04,false,9]])
assert.equal(isCamera({data:[2,1,6,6,255,170,8,0,0,250]}),true)
assert.equal(isCamera({data:[6,255,170,8,0,0,0]}),false)
const p = new Uint8Array(38)
p[0]=1; p[1]=3; p[5]=65; p[37]=88
assert.equal(status(p).info,'录制中  1:05')
assert.equal(status(p).action,'停止录制')
p[0]=5; p[1]=1
assert.equal(status(p).action,'拍照')
p[28]=3
assert.equal(status(p).sleep,true)
console.log('DJI vectors, packet reassembly, CRC rejection, advertising and camera status passed')

const rx = {characteristicUuid:'0000fff4-0000-1000-8000-00805f9b34fb'}
const tx = {characteristicUuid:'0xFFF5'}
const camera = {serviceUuid:'0xFFF0', characteristics:[rx,tx]}
const gap = {serviceUuid:'1800', characteristics:[]}
for (const serviceUuid of ['fff0', 65520, '0xFFF0', '0000FFF0',
  '{0000FFF0-0000-1000-8000-00805F9B34FB}', 'fb349b5f8000008000100000f0ff0000']) {
  assert.deepEqual(inspectServices([{...camera,serviceUuid}]), {rx,tx})
}
assert.equal(uuid16('0xfff4'),'FFF4')
assert.equal(inspectServices([{...gap,includeServices:[camera]}]).tx,tx)
assert.equal(inspectServices([{...camera,serviceUuid:'abcdfff0-1111-2222-3333-444455556666'}]).rx,undefined)
assert.equal(inspectServices([]).title,'服务列表为空')
assert.equal(inspectServices([gap]).info,'1800')
assert.equal(inspectServices([{...camera,characteristics:[rx]}]).title,'缺少 FFF5')
assert.equal(inspectServices([{...camera,characteristics:[tx]}]).title,'缺少 FFF4')
assert.equal(inspectServices([{...camera,characteristics:[rx]}, {...camera,characteristics:[tx]}]).rx,undefined)
const snapshots = [[], [gap,{...camera,characteristics:[]}], [gap,camera]]
const [late, absent, cancelled] = await Promise.all([
  discover(n => snapshots[n-1], () => true),
  discover(() => [gap], () => true),
  discover(() => { throw Error('cancelled discovery attempted read') }, () => false)
])
assert.deepEqual(late,{rx,tx})
assert.deepEqual(absent,{title:'未找到 FFF0',info:'1800'})
assert.equal(cancelled,undefined)
const handshake = packet(1,25,pairing(identity,true,8190))
for (const [mtu,sizes] of [[23,[20,20,11]],[53,[50,1]],[54,[51]],[185,[51]]]) {
  const chunks=[]
  await writeFrame(handshake,mtu,part => {chunks.push(Buffer.from(part)); return true})
  assert.deepEqual(chunks.map(part => part.length),sizes)
  assert.deepEqual(Buffer.concat(chunks),fixture)
}
let sent=0
assert.equal(await writeFrame(handshake,23,() => {sent++; return false}),false)
assert.equal(sent,1)
console.log('GATT matching, delayed discovery, cancellation and ATT fragmentation passed')

const notify = {...rx,characteristicValueHandle:31,descriptors:[
  {descriptorUuid:'2901'}, {descriptorUuid:'00002902-0000-1000-8000-00805f9b34fb'}
]}
const descriptor = enableDescriptor(notify)
assert.equal(descriptor,notify.descriptors[1])
assert.deepEqual([...new Uint8Array(descriptor.descriptorValue)],[1,0])
assert.equal(enableDescriptor(rx),undefined)
assert.equal(cameraNotification(notify,{characteristicValueHandle:31}),true)
assert.equal(cameraNotification(rx,{characteristicUuid:'0xfff4'}),true)
assert.equal(cameraNotification(rx,tx),false)
const replies=[]
const incoming=decoder((seq,cmd,ack,body)=>{
  if (cmd===0x19 && !ack) replies.push([seq,decision(body)])
})
const approved=new Uint8Array(33)
approved[0]=0x44; approved[1]=0xff; approved[26]=2
const denied=approved.slice(); denied[27]=1
const stream=Buffer.concat([
  Buffer.from(packet(1,0x19,[68,255,0,0,0,0,0,0,0],0x20)),
  Buffer.from([0x55,13,4,0xaa,0,0,0,0,0,0,0,0,0]),
  Buffer.from(packet(99,0x19,approved.subarray(0,28))),
  Buffer.from(packet(100,0x19,denied)),
  Buffer.from(packet(101,0x19,approved)),
])
for(let i=0;i<stream.length;i+=20) incoming(stream.subarray(i,i+20))
assert.deepEqual(replies,[[99,'allowed'],[100,'denied'],[101,'allowed']])
assert.equal(decision(approved.subarray(0,27)),'unknown')
assert.equal(decision(pairing(identity,false,3456)),'unknown')
assert.equal(pairingTimeout({packets:0}),'未收到蓝牙通知')
assert.equal(pairingTimeout({packets:2,frames:0}),'未解析到控制帧')
assert.equal(pairingTimeout({packets:2,frames:1,receipt:true}),'未收到授权结果')
console.log('FFF4 notification, CCCD, split approval, rejection and pairing diagnostics passed')
const stats = {}, recovered=[]
const recover=decoder((seq,cmd,ack,p)=>recovered.push([seq,decision(p)]),stats)
const grant=new Uint8Array(packet(17,25,approved))
recover(grant.slice(0,20))
recover(grant)
recover(grant.slice(0,20))
for(let i=0;i<3271;i++) recover(new Uint8Array([85,13,4,0,0,0,0,0,0,0,0,0,0]))
recover(grant.slice(20))
assert.deepEqual(recovered,[[17,'allowed'],[17,'allowed']])
assert.equal(stats.restart,1)
assert.equal(stats.bad,0)
assert.equal(stats.telemetry,3271)
console.log('Truncated frame recovery and interleaved telemetry passed')
const truncated={}, accepted=[]
const replay=decoder((n,c,a,p)=>accepted.push(decision(p)),truncated)
const first=grant.slice(0,20)
for(let i=0;i<1569;i++) replay(first)
assert.equal(truncated.total,31380)
assert.equal(truncated.header,1569)
assert.equal(truncated.restart,1568)
assert.equal(truncated.longest,20)
assert.equal(truncated.declared,51)
assert.deepEqual(accepted,[])
replay(grant.slice(20,40)); replay(grant.slice(40))
assert.deepEqual(accepted,['allowed'])
replay(damaged)
assert.equal(truncated.bad,1)
const cameraId=[68,255,0,0]
const captureState=new Uint8Array(38)
captureState[0]=1;captureState[1]=1
const video=status(captureState)
assert.deepEqual(selectMode(video,5,cameraId),[68,255,0,0,5,0,0,0,0])
assert.equal(controls(video,{target:5}).button,'切换中')
captureState[0]=5
const photo=status(captureState)
assert.equal(controls(photo).button,'拍照')
assert.equal(selectMode(photo,5,cameraId),null)
assert.equal(selectMode(photo,1,cameraId)[4],1)
captureState[0]=1;captureState[1]=3
assert.equal(selectMode(status(captureState),5,cameraId),null)
assert.equal(controls(status(captureState)).button,'停止录制')
