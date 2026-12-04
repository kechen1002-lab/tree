# Christmas Wish Tree (3D 粒子圣诞树许愿站)

基于 Next.js App Router + [vinext](https://github.com/cloudflare/vinext) + Cloudflare Workers + Cloudflare D1 构建的 3D 粒子圣诞树互动许愿网页：

- 3D 粒子圣诞树（支持拖拽/键盘旋转及摄像头本地手势互动）
- 暖金极光许愿界面，心愿自动存入 Cloudflare D1 数据库
- 心愿纷飞星河：公开实时展示所有访客许下的心愿（支持捏合/点击放大查看）
- `/admin` 管理后台：支持密码登录后搜索、导出 CSV/JSON 及删除心愿

## 本地开发

需要 Node.js `>= 22.13.0`。

```bash
npm install
cp .dev.vars.example .dev.vars   # 可选：修改 ADMIN_PASSWORD 以便本地测试 /admin
npm run db:migrate:local         # 初始化本地 D1 表结构
npm run dev                      # http://127.0.0.1:5173
```

## 部署到 Cloudflare Workers

### 方式一：连接 GitHub 自动部署（Cloudflare Workers Builds）

1. 在 Cloudflare 控制台进入 **Compute (Workers) → Workers & Pages → Create → Import a repository**，选择本 GitHub 仓库。
2. 构建配置保持默认或填写：
   - **Build command**: `npm run build`
   - **Deploy command**: `npx wrangler deploy`
3. 在 Cloudflare 控制台创建 D1 数据库 `christmas-wishes-db`，并在该 Worker 的 **Settings → Bindings** 中绑定为 `DB`（或在 `wrangler.jsonc` 中填入 `database_id`）。
4. 对远程 D1 执行一次建表迁移（`drizzle/0000_outgoing_northstar.sql`），或本机运行：
   ```bash
   npx wrangler d1 migrations apply DB --remote
   ```
5. （可选）在 Worker 的 **Settings → Variables and Secrets** 中添加 Secret `ADMIN_PASSWORD`，用于登录 `/admin` 后台管理心愿。
6. （推荐）在 **Settings → Domains & Routes** 绑定自己的自定义域名，以便全球与中国大陆直连访问。

### 方式二：命令行直接部署

```bash
npx wrangler login
npx wrangler d1 create christmas-wishes-db
# 将返回的 database_id 填入 wrangler.jsonc 的 d1_databases[0]
npm run db:migrate:remote
npx wrangler secret put ADMIN_PASSWORD
npm run deploy
```

## 常用脚本

- `npm run dev` — 启动本地开发服务器
- `npm run build` — 生产构建（输出到 `dist/`）
- `npm run preview` — 本地运行已构建的 Worker
- `npm run deploy` — 构建并部署到 Cloudflare Workers
- `npm test` — 运行单元测试
- `npm run cf-typegen` — 根据 `wrangler.jsonc` 重新生成 Cloudflare 绑定类型
