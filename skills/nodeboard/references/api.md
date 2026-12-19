# NodeBoard v1

默认入口为 `http://127.0.0.1:18520/api/v1`。本机经已有连接访问。机器可读定义见 `GET /api/v1/openapi.json`。接口返回 JSON。客户端仅用 Python 标准库。

| 方法 | 相对路径 | 结果 |
|---|---|---|
| GET | `/session` | 当前用户的姓名及管理员标志，未登录时 user 为 null |
| POST | `/login` | 普通用户提交 name 和 staff，管理员提交 name 和 password |
| POST | `/profile` | 更新个人姓名 name 和可选的工号 staff |
| POST | `/logout` | 退出当前会话，正文为 `{}` |
| GET | `/admin/nodes` | 管理员读取有序节点清单及 revision |
| POST | `/admin/nodes` | 管理员提交 revision 和 nodes，保留现有 id，新节点省略 id，保存后自动采集 |
| POST | `/admin/password` | 管理员提交 current 和 new 更新密码 |
| GET | `/state` | 服务器时间 at、采样周期 interval、节点 nodes、已配置或双端 LLDP 匹配的互联 links、日程 bookings |
| GET | `/availability?start=…&end=…` | 资源键 key、能否登记 bookable、冲突单号 conflicts、断链 down、离线 offline、冲突预约。GPU 附带最近采样，CPU 组附带可预约的核 |
| GET | `/reservations` | 有效及近期预约。本人释放的记录保留 released 时间 |
| POST | `/reservations` | 申请一笔，返回 id |
| POST | `/reservations/batch` | 一次提交多个时段，按输入顺序返回 ids |
| POST | `/reservations/{id}/extend` | 结束时间增加一小时，正文为 `{}` |
| POST | `/reservations/{id}/release` | 取消或提前释放，正文为 `{}` |

管理员设置可包含顶层 `serviceCpu`，指定服务端的逻辑 CPU。发送 null 恢复自动选择，省略时保持原值。远端 SSH 节点可指定 `sshUser`，空字符串沿用 SSH 默认配置。本机和远端 SSH 可用 `dmiSudo` 启用已有只读授权。请勿提交服务器密码或私钥。

状态中的 `service` 和可选的 `metrics.probe` 分别表示主服务和远端探针。字段 `cpu` 是绑定的逻辑 CPU，`cpuPercent` 是本进程占单核的百分比，`rssMiB` 是进程常驻内存。值为 null 表示尚未确认。

节点的 `metrics.stamp` 使用 Unix 秒。`rx`、`tx`、`diskRead`、`diskWrite` 的单位是字节每秒，网口的 `rxTotal` 和 `txTotal` 是累计字节数。整机内存按 MemAvailable、NUMA 域内存按 MemFree 计算。指标为空或采集离线时，实际负载未知。查询可预约时段应读取 `availability`，并在执行任务前核实实际负载。

节点的 `metrics.board` 包含板型、槽位、已识别的 PCI 功能、各 NUMA 内存域和物理磁盘。`dimms[].bytes` 为 0 表示明确空槽，为 null 表示未知。`gpus[]` 和 `ports[]` 的 `connector` 指向同一快照的 `board.slots` 下标，0 也是有效下标。`memoryNodes` 是依据距离与容量确定的最近内存域，没有依据时为空。预约使用 `metrics.resources` 里的实际资源键。槽号、盘名或固件邻近域都不能直接作为预约键。

`metrics.ports[].controller` 标明 UB 控制器编号，`physicalPorts` 中的 `index` 和 `state` 分别表示控制器端口号和本端链路状态。板型目录中的 `panel` 定义外部开口顺序。`nominalMbps` 是 UBSE 接口标称速率，`capacityMbps` 表示速率能力。字段缺失时保持未知。仅当两个在线节点互为唯一的 `local` 和 `peer` 且两端均为 UP 时，才能据此识别 UB 邻接。物理端口和控制器编号不能用作预约键。

`links[]` 的 UB 记录可同时包含 `fromPort`、`toPort`，分别对应两端的物理口 `index`。识别多条线时应同时比较资源键和端口号。缺少这对字段时仅能定位设备。

`metrics.ports[]` 可包含物理口名 `portName`、RDMA 链路层 `linkLayer`、协商速率 `speed`（Mb/s）与收发速率 `rx`、`tx`（B/s）。`bridge.id` 和 `bridge.port` 是本机 LLDP 缓存中桥接设备与邻居端口的匿名匹配标识。桥接设备相同、地址前缀相同或本端链路正常都不足以确认两个节点物理直连。

登录时从标准输入提供 `{"name":"示例用户","staff":"DEMO001"}`。客户端保存浏览器之外的独立登录会话。默认目录为 `~/.local/state/nodeboard`，可用 `NODEBOARD_STATE` 指定专用目录。会话有效期 12 小时，普通用户身份由本人登记。工号不会通过接口返回。

直接调用时先登录并保留服务返回的 Cookie，后续请求携带登录会话。命令行写入使用 `Content-Type: application/json`、`X-NodeBoard-Client: agent` 和唯一的 `Idempotency-Key`。预约申请使用当前登录身份，正文仅包含用途、资源及时间。

示意申请单使用虚构节点。客户端接受 ISO 8601 或整数，HTTP 请求体只接受 Unix 秒。

```json
{
  "purpose": "双节点通信验证",
  "keys": ["a:nv0", "b:nv0", "a:numa0/cpu36", "a:pmu"],
  "start": "2030-01-01T09:00:00+08:00",
  "end": "2030-01-01T11:00:00+08:00"
}
```

立即预约可省略 start，传入 end，或用 `durationMinutes` 单独指定 1 至 10080 分钟。服务端在提交时确定起点。时长与起止时间不能同时传入。

多段申请使用一个 purpose 和 1 至 64 项 slots，每项各含 keys、start、end。客户端的 apply 自动选择批量接口。任一时段发生冲突则整单回滚。成功后按原顺序返回每一段的预约 ID，可分别延长或释放。

```json
{
  "purpose": "分时验证",
  "slots": [
    {"keys": ["a:nv0", "b:nv0"], "start": "2030-01-01T09:00:00+08:00", "end": "2030-01-01T10:00:00+08:00"},
    {"keys": ["a:nv0"], "start": "2030-01-01T14:00:00+08:00", "end": "2030-01-01T16:00:00+08:00"}
  ]
}
```

起点限未来 90 天内。为容忍填写表单的时间，过去 5 分钟内的起点会顺延到服务端当前时刻。单次最长 7 天，最多 128 项。冲突使用半开区间，首尾相接可以预约。键中的节点前缀取自 `nodes[].id`。端口必须采用接口原样返回的完整键。

状态 400 表示字段错误，401 表示未登录、登录过期或密码错误，403 表示权限不足、归属不符或记录已结束，409 表示时段冲突、资源不可用或请求编号复用，503 表示暂时不可用。命令行将 HTTP 码放在 `status` 中，成功退出 0。状态 0 表示尚未得到可用回执。
