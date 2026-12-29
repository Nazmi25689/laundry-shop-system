# 洁净小铺 · 干洗店手机管理系统（V1）

为自家干洗店打造的手机优先柜台管理系统，V1 严格聚焦最小闭环：**收衣登记 → 拍照自动左下角水印 → 状态流转 → 顾客免登录查单 → 验码取衣核销**，并为后续多门店 SaaS 化预留全表 `tenant_id` 复合隔离。

---

## 核心特性

1. **手机单手收衣开单**：大图标卡片点选加件、输手机号查老客自动带出称呼、逐件记录颜色/服务/旧损/附件归属（标清“随衣”或“顾客已带走”），金额按**整数分**严格校验。
2. **收衣拍照自动左下角水印 + 语音录入衣物详情**：
   - 拍完照后前端 Canvas 瞬间在**左下角**合成深色半透明清晰水印：**时间、取衣人姓名、联系方式、衣物详情**；
   - 衣物详情支持手填与**语音识别**录入，修改后可基于内存原图一键无损刷新水印，支持保存手机和鉴权归档；
   - 带水印照片仅限同店登录员工查看/下载，**顾客免登录查单页绝不暴露照片**。
3. **4A AI 按件备注归类助手（草稿需人工确认）**：打字或语音口述多件衣物备注，AI 自动拆解污渍/旧损并标出归属不明的附件待确认；严格白名单校验，无写库或改状态权限，AI 不可用时无缝手工降级。
4. **确定性逐件状态机 + 三视图队列**：`今日收衣`（含`往日未完成`）/ `待取衣` / `逾期未取`。支持单件返洗、超期移库（保持可取不重置逾期天数）、异常挂起与店长解除/异常结案、店长重发取衣码。
5. **DryPOS 风格顾客免登录查单（`/track`）**：仅支持「订单号+手机尾号」「订单号+取衣码」「完整手机号+取衣码」三种合法组合；展示 4 步进度条与逐件状态，**绝不回显取衣码、姓名、手机号或照片**。

---

## 一键本地启动（零数据库安装门槛）

只需要安装 **Node.js 20+**（无需本地安装 PostgreSQL 或 Docker，内置嵌入式真实 PostgreSQL 引擎 PGlite；上线配置 `DATABASE_URL=postgresql://...` 即可直连外部 PostgreSQL）。

```bash
# 1. 安装依赖（首次）
npm --prefix server install
npm --prefix web install

# 2. 构建前后端（生成单端口生产静态资源 web/dist）
npm run build

# 3. 写入 5 笔标注虚构演示订单（覆盖今日/洗涤中/待取/逾期/异常全部视图）
npm run seed:demo

# 4. 单端口启动全栈应用（默认 http://localhost:3001）
npm start
```

启动后浏览器打开：
- **门店工作台**：`http://localhost:3001/login`（演示店长账号 `boss / boss123456`，演示店员 `clerk / clerk123456`）
- **顾客免登录查单**：`http://localhost:3001/track`
  - 现成演示待取单：订单号 `DEMO00010003`，手机尾号 `8103`，取衣码 `102488`（货架 `A-12`）

### 同 Wi-Fi 手机体验说明
- 开发模式热更新可分别运行 `npm run dev:server` 与 `npm run dev:web`，手机访问终端输出的局域网地址（如 `http://<电脑局域网IP>:5173`）。
- 生产/演示单端口模式直接运行 `npm run build && npm start`，手机访问 `http://<电脑局域网IP>:3001`。
- **关于语音识别**：在 `localhost` 或正式 **HTTPS** 域名下可直接点击界面上的「语音」按钮录音转文字；在局域网非 HTTPS 地址下，直接点击手机输入法自带的麦克风语音键同样可一键录入。

---

## 自动化验收测试（T01–T19）

```bash
npm test
```

- 后端测试（`server/tests/acceptance.test.ts`）：14 组端到端用例，覆盖 **T01–T19**（含正常闭环、非法跳转拦截、混合进度原子拒绝、并发核销防重复、三组合查单与失败统一文案、异常权限与结案、逾期自然日边界、事务回滚、PostgreSQL 复合外键多租户隔离、返洗与移库、AI 白名单防篡改与故障降级、水印照片鉴权隔离与终态锁定）。
- 前端单测（`web/src/utils/utils.test.ts`）：整数分零浮点误差解析与左下角水印文案快照校验。

---

## 云端部署（比赛公网可体验链接）

仓库已内置 **`render.yaml`**（Render 一键 Blueprint）与 **`Dockerfile`**（多阶段精简构建），两种方式任选其一即可快速拿到 HTTPS 公网体验链接：

### 方式一：Render 一键部署（最推荐，免费自带 HTTPS）
1. 打开 [Render Dashboard](https://dashboard.render.com) → 点击 **New +** → 选择 **Blueprint**。
2. 关联本 GitHub 仓库（`Nazmi25689/laundry-shop-system`），Render 会自动识别根目录的 [`render.yaml`](./render.yaml)：
   - 自动生成 32 位强随机 `APP_HMAC_SECRET`；
   - 自动开启 `AUTO_SEED_DEMO=true`（每次唤醒自动幂等灌入 5 笔标注虚构演示单，评委打开链接即可测试）；
   - 健康检查路径 `/api/v1/health`，自带免费 HTTPS 域名（手机浏览器网页语音识别可直接生效）。
3. 正式长期保存数据（给自家门店真用）时，只需在 Render 环境变量中填入外部托管 PostgreSQL 的 `DATABASE_URL`（如 Neon / Supabase / Render Postgres）并将 `AUTO_SEED_DEMO` 改为 `false` 即可。

### 方式二：Docker / Railway / Zeabur / 自管云服务器
```bash
docker build -t laundry-shop-system .
docker run -d --name laundry-shop -p 3001:3001 \
  -e NODE_ENV=production \
  -e APP_HMAC_SECRET="请替换为32位以上强随机密钥" \
  -e AUTO_SEED_DEMO="true" \
  -v laundry_data:/app/data \
  laundry-shop-system
```
- **安全与演示提示**：
  - 公网体验库与自家真实门店数据库务必彻底分开；公网体验库只保留标注“演示”的虚构数据。
  - 生产环境务必启用 **HTTPS**（登录 Cookie 将自动启用 `Secure` 标志，且手机端语音识别可直接生效）。
