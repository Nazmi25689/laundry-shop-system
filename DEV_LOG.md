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

## 2026-12-29 · 云端双端打包（Windows .exe & Android .apk）

### 3. GitHub Actions 首次打包双端报错（electron-builder `${target}` 宏与 Capacitor TS 依赖）
- **问题现象**：首次触发 `.github/workflows/build-apps.yml`（Run `52530757757`）时，Windows 任务报 `cannot expand pattern "${productName}-${version}-${target}.${ext}": macro target is not defined`；Android 任务报 `Could not find installation of TypeScript. To use capacitor.config.ts files, you must install TypeScript in your project`。
- **根因**：① `electron-builder` 的 `win.artifactName` 不存在 `${target}` 宏，需要分别为 `nsis` 和 `portable` 目标设置各自的 `artifactName`；② `mobile/` 独立子工程使用 `capacitor.config.ts` 但未在 `mobile/package.json` 安装 `typescript`。
- **解决方法**：① 在 `desktop/package.json` 移除 `win.artifactName` 中的 `${target}`，改为在 `nsis.artifactName` 与 `portable.artifactName` 分别命名（安装版 / 绿色便携版）；② 将 `mobile/capacitor.config.ts` 替换为零依赖的 `mobile/capacitor.config.json` 并顺手将 `setup-java` 升至 `v5`。重新触发 Run `52531158494` 后双端全部构建通过。
- **心得**：独立打包子目录（如 `mobile/`）尽量用零编译依赖的 JSON 配置文件，减少 CI 环境缺包；`electron-builder` 多目标产物命名应在各自 target 字段下显式声明，避免臆造宏变量。

### 4. Windows 本机拉取云端大产物断流 & `electron-builder` 报 `winCodeSign` 软链接权限错
- **问题现象**：`gh run download` 秒下 3.64 MB 的安卓 `.apk` 后，拉取 336 MB 的 Windows 产物在 25.25 MB 处断流停滞；改为本机走 `npmmirror` 镜像执行 `electron-builder` 时，又报 `7za.exe ERROR: Cannot create symbolic link : darwin\10.12\lib\libcrypto.dylib`。
- **根因**：① GitHub Actions 大体量 artifact 存在 Azure Blob 跨境直连限速/断流；② `winCodeSign-2.6.0.7z` 包含 macOS 用的 `.dylib` 符号链接，Windows 非管理员且未开开发者模式时 7-Zip 解压会失败。
- **解决方法**：保留云端下载的安卓 `.apk`，Windows 端通过 `ELECTRON_MIRROR` / `ELECTRON_BUILDER_BINARIES_MIRROR` 指向 `npmmirror` 并传入 `"-c.win.signAndEditExecutable=false"`（PowerShell 需加引号防止拆参），42 秒在本机直接产出 `洁净小铺-1.0.0-安装版.exe` 与 `洁净小铺-1.0.0-绿色便携版.exe` 并统一归集至 `downloads/`。
- **心得**：安卓打包依赖 JDK/Android SDK 适合走 GitHub Actions 云端编（产物仅 3.6 MB 下载极快），Windows 桌面版在本机配国内镜像 + 跳过无签名步骤反而又快又稳。
