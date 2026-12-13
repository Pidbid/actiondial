# 🎥 腕上快门 Action Dial

> 用 OPPO Watch S 直接控制 DJI Osmo Action 5 Pro。抬腕拍照、录像，不必每次打开手机。

Action Dial 是一个运行在 **OPPO Watch S（OWW262 / Glyphix OS）** 上的第三方应用。它通过 DJI 公开的 R SDK 蓝牙协议，直接连接 Action 5 Pro，提供拍照、录像和相机状态控制。

## ✨ 功能

- 📷 拍照
- 🎬 开始和停止录像
- 🔁 在照片和视频模式之间切换
- 🔋 显示相机电量
- ⏱️ 显示当前录像时长
- 🔗 启动后自动扫描并连接上次配对的相机
- 📶 支持 Action 5 Pro BLE 连接、配对和状态回传
- 🛡️ 录像期间锁定模式切换，降低户外误触概率

## 📱 实际运行效果

以下截图来自 466 × 466 圆形表盘模拟器中的真实应用运行画面，使用正式 Glyphix 构建包生成。

### 拍照模式

![拍照模式](docs/screenshots/photo.png)

### 视频模式

![视频模式](docs/screenshots/video.png)

### 正在录像

![正在录像](docs/screenshots/rec.png)

## ✅ 已验证环境

| 项目 | 信息 |
| --- | --- |
| 手表 | OPPO Watch S，OWW262 |
| 手表系统 | Glyphix OS，Nucleus 0.7.0-44 |
| 运行时 | 0.7.0-68 |
| 相机 | DJI Osmo Action 5 Pro |
| 协议 | DJI R SDK over BLE |
| 屏幕 | 466 × 466 圆屏 |

已在真实设备上验证以下流程。

- 手表侧载并启动应用
- 搜索 Action 5 Pro
- 蓝牙配对确认
- 自动连接已配对相机
- 拍照
- 开始和停止录像
- 相机状态与电量回传

## 🚀 安装使用

### 安装应用

1. 下载 GitHub Release 中的 `ActionDial-0.0.1.pkg`。
2. 在安卓手机上安装 OPPO 健康。
3. 使用瑰元助手连接 OPPO Watch S。
4. 选择安装应用，导入 `.pkg` 文件。
5. 安装完成后，从手表桌面打开「腕上快门」。

首次安装需要通过瑰元助手启动一次。应用成功配对相机后，后续可以直接从手表桌面打开。

### 第一次连接相机

1. 打开 Action 5 Pro。
2. 在相机设置中开启无线连接。
3. 打开手表上的「腕上快门」。
4. 等待应用搜索到相机并点击连接。
5. 相机弹出配对确认后，在相机上确认。
6. 等待手表进入拍摄界面。

### 日常使用

应用会保存上次成功连接的相机。以后从手表桌面打开后会自动扫描并连接。

如果相机更换了 BLE 地址，应用会在附近找到 DJI 相机后自动回退到信号最强的目标设备。

## 🎛️ 操作说明

| 手表界面 | 操作 |
| --- | --- |
| 照片 | 切换到拍照模式 |
| 视频 | 切换到录像模式 |
| 白色按钮 | 拍照 |
| 红色按钮 | 开始录像 |
| 浅红色按钮 | 停止录像 |
| 断开连接 | 断开当前相机 |

录像期间模式按钮会锁定，避免误切换拍摄模式。

## 🧩 技术说明

应用使用 Glyphix BLE GATT Client 连接相机。

- 服务 UUID：`FFF0`
- 相机通知特征：`FFF4`
- 手表写入特征：`FFF5`
- Action 5 Pro 设备 ID：`0xFF44`

协议处理包含 CRC16、CRC32、分片重组、重复帧恢复和混合 BLE 通知处理。`test.mjs` 覆盖配对帧、模式切换、状态解析、授权回包、拒绝回包以及 MTU 分片场景。

## 🛠️ 开发构建

环境要求。

- Node.js 22 或兼容版本
- Glyphix CLI
- Python 不参与应用构建

安装依赖并运行测试。

```bash
npm install
npm test
```

构建 `.pkg`。

```bash
npm run build
```

构建产物位于 `.glyphix-work/dist/actiondial-round/org.actiondial.remote/bundle.pkg`。

## ⚠️ 注意事项

- 本项目只适用于 Glyphix OS 设备，Android 版 OPPO Watch 不适用。
- 首次配对时需要在 Action 5 Pro 上确认配对请求。
- DJI Mimo 或其他蓝牙遥控器同时连接时，可能会占用相机蓝牙链路。
- 相机需要开机并开启无线连接。
- 本项目不是 DJI 官方应用，与 DJI 没有隶属关系。
- 户外拍摄前请先在安全环境测试连接、拍照和录像功能。

## 🔗 参考项目

- [DJI Osmo-GPS-Controller-Demo](https://github.com/dji-sdk/Osmo-GPS-Controller-Demo)
- [Glyphix OS 文档](https://docs.xfaith-tech.com/glyphix/docs/)
- [OPPO Watch S 侧载工具链](https://github.com/chengchengking/oppo-watch-s-sideload)

## 📄 许可证

协议实现和应用代码以仓库发布的许可证为准。DJI R SDK 协议参考 DJI 公开项目及其原有许可说明。
