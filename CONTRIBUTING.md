# 开发与测试

## 建立开发环境

使用 Python 3.11、Node.js 24.18、npm 和 Make。从仓库根目录执行下列命令。

```sh
make dev-setup
make verify
```

`make dev-setup` 创建虚拟环境，安装 Python 与前端依赖，并下载 Playwright Chromium。Linux 如缺少浏览器系统库，可使用 Playwright 的 `install --with-deps chromium` 安装。已有 Chrome 时也可手动安装依赖并指定浏览器。

```sh
python3.11 -m venv .venv
.venv/bin/python -m pip install -r requirements-quality.txt
npm ci
PLAYWRIGHT_CHANNEL=chrome make verify
```

| 命令 | 范围 |
| --- | --- |
| `make check` | Ruff 规则和格式 |
| `make test` | 探针、日历、账号、API 与打包测试 |
| `make build` | Vue 类型检查、样式与生产构建 |
| `make e2e` | 构建后，在独立的本机端口 18529 运行浏览器测试 |
| `make verify` | 依次执行静态检查、Python 测试和浏览器测试 |
| `make package` | 构建后生成 `dist/NodeBoard.zip`，包含部署说明、前端产物、后端及命令行客户端 |

浏览器测试使用临时 SQLite 数据库和合成采样数据。无需 SSH、GPU、管理员账号或生产环境。测试完成后临时数据库会自动清理。

## 本地联调

先运行 `make build`。用独立配置和状态目录启动开发后端，另开终端启动具备热更新的前端。

```sh
.venv/bin/python -B app.py --port 18521 --config nodes.dev.local.json --state state/dev
```

```sh
NODEBOARD_PORT=18521 npm run dev
```

开发页的写入会落到所连接后端的日历。请保留独立端口和状态目录。服务启动及采集权限说明见[部署指南](docs/deployment.md)。

## 代码路径

| 位置 | 职责 |
| --- | --- |
| `app.py`、`backend/api_routes/` | 进程入口、页面与 HTTP API |
| `backend/services/`、`backend/db/` | 登录会话、节点采集、排期规则、事务和持久化 |
| `backend/probe.py` | 可经 SSH 独立运行的 Linux 探针，只依赖 Python 标准库及目标机已有工具 |
| `frontend/app/`、`frontend/shared/` | 路由、全局状态、类型和通用组件 |
| `frontend/features/` | 账号、仪表盘、预约和拓扑功能 |
| `frontend/features/topology/model/`、`scene/` | 设备归属、板型匹配、链路证据、三维建模与拾取 |
| `static/boards.json`、`static/css/` | 板型几何与界面样式 |
| `skills/nodeboard/` | Agent 操作说明和 Python 客户端 |

## 提交变更

- 新板型只在目录中描述几何关系。设备是否存在、端口连接状态和 NUMA 归属依赖采样结果。用测试覆盖缺失信息、未知板型和采集变化，避免依赖特定主机地址。
- 调整设备 ID、预约冲突或接口字段时，一并检查前端类型、[OpenAPI](backend/openapi.json)、[接口约定](skills/nodeboard/references/api.md)和命令行行为。
- 为可观察行为补充测试。涉及拓扑或排期交互时，在浏览器中验证。截图和样本使用虚构的节点、地址和身份。
- 提交前运行 `make verify`，在 PR 中写明使用场景、验证结果及仍待实机核对的内容。请勿提交部署目录、密钥、真实配置或运行数据。
