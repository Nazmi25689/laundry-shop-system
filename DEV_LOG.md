# 开发日志与踩坑记录（DEV_LOG）

## 2026-12-29 · 阶段 0 定稿与环境检查

### 1. 本机无 PostgreSQL 服务端 / Docker 的零门槛兼容方案
- **问题现象**：进入阶段 1 前检查本机 Windows 环境，已有 `Node.js v26.14.0`、`npm 11.21.3` 与 `Git 2.56.1`，但未安装本地 PostgreSQL 服务或 Docker。
- **根因**：开发机属于轻量化个人电脑，直接强制要求安装配置 PostgreSQL 服务端会增加本地启动和比赛演示复现的门槛。
- **解决方法**：后端数据层坚持 100% 原生 PostgreSQL DDL（复合外键、部分唯一索引、UUID、BYTEA、TIMESTAMPTZ），同时实现双驱动适配：配置 `DATABASE_URL=postgres://...` 时走标准 `pg` 连接池，未配置或本机测试时默认使用嵌入式真实 PostgreSQL（`@electric-sql/pglite`），做到零外部依赖一键启动与全量自动化测试。
- **心得**：既不为了省事退化回 SQLite 破坏 PostgreSQL 约束语义，又保证了后续换到任何一台电脑或云端托管库都能无缝运行。

## 2026-12-29 · 界面与流程重构阶段

### 2. 前端热更新后报 `view 参数仅支持 today、ready 或 overdue`
- **问题现象**：新增 `view=all`、`view=completed`、账单统计及语音开单接口并更新前端后，浏览器打开订单页立即出现红色报错条 `view 参数仅支持 today、ready 或 overdue`。
- **根因**：本地 3001 端口的旧后端进程之前是通过非热重载模式启动的，前端 Vite 已实时热更新调用新接口，但旧后端仍停留在改代码前的路由校验逻辑，且尚未执行新的 `002_item_brand.sql` 迁移。
- **解决方法**：结束 3001 端口上的旧进程，改用 `npm run dev:server`（`tsx watch` 热重载模式）重新启动后端，自动执行 `002_item_brand.sql` 并生效全部新接口。
- **心得**：前后端联调开发阶段，后端务必以 `tsx watch`（`dev:server`）启动，避免前后端版本错位引发“明明改了代码却报旧错”的误判。
