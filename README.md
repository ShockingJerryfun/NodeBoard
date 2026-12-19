# NodeBoard

[![CI](https://github.com/ShockingJerryfun/NodeBoard/actions/workflows/ci.yml/badge.svg)](https://github.com/ShockingJerryfun/NodeBoard/actions/workflows/ci.yml)

**NodeBoard 把 Linux 服务器的硬件拓扑、实时负载和团队预约放在同一个工作台上。** 在机柜视图里找到 GPU、内存和网卡，沿着连线查看对端，再为多台机器上的资源安排同一段实验时间。

![NodeBoard 三维拓扑，展示两台服务器的主板、扩展卡及 RDMA 和 UB 连线](docs/images/topology.png)

*截图来自隔离测试环境，节点、设备与预约均为示例数据。*

[安装与部署](docs/deployment.md) · [使用手册](docs/usage.md) · [API](skills/nodeboard/references/api.md) · [开发与测试](CONTRIBUTING.md)

## 从一台机器开始

在 Linux 上准备 Python 3.11、Node.js 24.18、npm 和 Make。已有 Node.js 版本管理器时，可使用仓库中的 `.nvmrc` 选择版本。

```sh
git clone https://github.com/ShockingJerryfun/NodeBoard.git
cd NodeBoard
make setup
make run
```

1. 首次运行时在终端设置管理员密码，打开 [127.0.0.1:18520](http://127.0.0.1:18520/)。
2. 输入 `Administrator` 和刚设置的密码。添加一个节点，选择“本机采集”，点击“保存并采集”。
3. 首个样本到达后，打开“拓扑”查看设备。普通用户用姓名和工号登记，选择资源后即可预约。

接入更多服务器时，按机柜从上到下填写名称和 IP。远端 SSH 模式使用已有的主机信任和密钥，将随包探针送到目标机执行。普通账号即可采集大部分指标，完整槽位信息可能需要额外的只读权限。也支持[管理机转发和离线安装](docs/deployment.md)。

## 从硬件定位到跨机预约

| 任务 | 在 NodeBoard 中的操作 |
| --- | --- |
| 查看设备归属 | 在机箱 3D、主板 2D 和逻辑拓扑间切换，查看 PCIe 槽位、协商位宽、NUMA 归属和 DIMM 安装情况 |
| 追踪节点互联 | 在 3D 或逻辑拓扑里按网卡类型筛选，逐口追踪线缆、查看速率与对端。桥接邻居、共享网段和仅本端接通的接口分别标识 |
| 判断资源是否可用 | 对照仪表盘的实时负载和团队日历，查看预约人、用途与结束时间 |
| 安排多机实验 | 选择多台机器上的资源，按小时预约、填写截止时间，或在甘特图拖画多个时段 |

![同一组跨机 GPU 的两个待预约时段](docs/images/schedule.png)

一次最多提交 64 个时段。任一资源发生冲突，整单退回。预约成功后可以逐段延长或释放。日历只做排期，不启动作业，也不强制锁定硬件。

## 设计与边界

- **设备识别**　Linux 探针从系统接口、固件和设备工具读取硬件事实。[板型目录](static/boards.json)只保存几何关系。缺少定位依据时，页面采用逻辑排布并标注未知信息。
- **运行开销**　默认每 10 秒采集一次，每台服务器保留最近 60 个采样点。主服务和远端探针默认各绑定一个可用逻辑 CPU。管理员可以调整主服务的绑核设置。
- **访问范围**　主服务监听回环地址，适合受信任的团队环境。普通用户自行登记身份，未接入企业身份认证。请阅读[部署与数据安全说明](SECURITY.md)。
- **接口与集成**　网页和 [Agent 客户端](skills/nodeboard/SKILL.md)共用一份 SQLite 日历。[OpenAPI 定义](backend/openapi.json)覆盖采集状态、预约、会话与环境管理。

后端使用 Python、FastAPI 和 SQLite，前端使用 Vue、TypeScript、Vite 和 Three.js。运行时资源随服务提供。

## 许可证

NodeBoard 采用 [MIT 许可证](LICENSE)。第三方组件声明见 [THIRD_PARTY.txt](THIRD_PARTY.txt)。
