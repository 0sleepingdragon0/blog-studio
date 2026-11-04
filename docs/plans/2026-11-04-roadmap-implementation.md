# ROADMAP 实现计划（A/A2/B/C/D/E/F 六条，2026-11-04 批准）

> **状态：已全部完成并验收（2026-11-05 收口，T2–T12 共 11 个提交）。** 每条的实弹验收记录在对应 commit 信息里。
> G/H 按用户指示不做（与博客音乐管理一起留在 ROADMAP）；真回滚实测与 §7.4 真部署一样等用户点头。

按用户反馈修订过：G/H 本轮不做，与"博客音乐管理"（ROADMAP I）一起留下轮。
执行分支 dev（main 已在开工前 fast-forward 到 3cf3525）。
每条按 ROADMAP 自己的约束实现，四条约定全程有效（round-trip / 零依赖借 sharp / 绝不真删 / 对归属表）。

## 任务分解

- **T1 地基**：本计划落盘；`.gitignore`（`history/`、`.cf-token`）；`config.mjs` 增 `SPEC_DIR` / `HISTORY_DIR` / `HISTORY_FILE`。
- **T2 草稿转正（A）**：`posts/service.mjs` 加 `promote(file, contentHash)`（codec.apply 设 `draft:false`、`published`/`updated` 今天，`pinned`/`pinnedOrder` 原样，round-trip 照跑）；`posts/routes.mjs` 加 `POST /api/post/promote`（contentHash 并发检查同 save）；`panels/editor.mjs` "转正发布"按钮（仅 draft:true 显示）。验收：hello-world 临时改 draft:true → 转正 → diff 只动预期键 → 还原树净。
- **T3 固定页（A2）**：`shared/paths.mjs` 加 `resolveSpecPage`（base=SPEC_DIR、.md/.mdx）；新建 `src/spec-pages/{service,routes}.mjs`（GET /api/spec-pages 列表 + GET/POST /api/spec-page，schema 注入 `{fields:[title]}` 复用 codec，round-trip 照跑——AGENTS 硬规则 8）；`main.mjs` 路由合成钉端点数；前端左栏"固定页"卡；`panels/editor.mjs` 增 `S.mode`（post|spec）分流表单与保存端点；friends.mdx 含组件语法（`/^import |<[A-Z]/`）时禁预览。验收：改 about.md 一句话保存 → diff frontmatter 零动。
- **T4 部署历史（F 基础）**：`src/deploy/history.mjs`（`appendHistory(entry)` 追加写 `HISTORY_FILE`；deploy done 记 `{at,head,via,ms}`、indexnow done 记 `{at,code}`；dryRun 不写）；`pipeline.mjs` 挂钩。
- **T5 数据面板（F）**：`src/stats/{service,routes}.mjs`（GET /api/stats：文章数/草稿数/dist 体积/pagefind 体积/最近构建耗时/最近 IndexNow 码）；前端"状态"卡。验收：数字与 du 对得上；演练不留记录。
- **T6 上传后端（B）**：`http/respond.mjs` 加 `readRawBody(req, 20MB)`；`src/media/image.mjs`（`createRequire(BLOG_ROOT/package.json)("sharp")`；name 合法性 `^[a-z0-9][a-z0-9-]*$`、重名拒、webp 压缩 maxWidth 1920/q82/去元数据、写 `public/assets/images/posts/<name>.webp`、1×1 均值建议色）；`POST /api/media/image`。验收：压缩产物、建议色格式、重名与穿越均拒。
- **T7 上传前端（B）**：editor 配图区"上传新图"（file input → 上传 → 重拉 /api/images 回填下拉；`imageColor` 空则预填建议值，非空只显示"建议 #xxx [采用]"按钮不覆盖手调值）。验收：真实传图全流程 + 手调色不被覆盖。
- **T8 回滚后端（C）**：`src/deploy/cloudflare.mjs`（`listDeployments()` spawn `wrangler pages deployment list --project-name darknight --json`；`rollback(id)` 从 whoami 现拿 account_id、token 从 `CLOUDFLARE_API_TOKEN` 或 `.cf-token`、POST REST rollback，失败翻译人话）；`deploy/routes.mjs` 加 `GET /api/deploy/history` + `POST /api/deploy/rollback`（SSE）。
- **T9 回滚前端（C）**：部署面板"历史版本"卡（时间/commit/URL + 确认回滚）；token 缺失给指引（控制台建 Pages:Edit token → 粘贴存 `.cf-token`）。验收：列表真实拉到部署记录；无 token 给指引不误报；真回滚留给用户点头。
- **T10 友链管理（D）**：`src/friends/config-codec.mjs`（friendsConfig.ts 手术刀：定位 `friendsProjects`/`friendsConfig` 两数组，逐条目解析 `key: value,` 行，apply 生成/改写，round-trip 键超集，`friendsPageConfig` 原样保留）；`src/friends/{service,routes}.mjs`（CRUD；新增时 fetch 对方 siteurl 查回链 darknight.website 作非阻断提示；`friend-latency`/`friend-colors` 走 `runOnce` spawn，读 `friends-latency-snapshot.json` 展示延迟）；前端"友链"卡。验收：加假友链 → diff 只动预期行 → 删掉 → 树净；两脚本按钮真实跑通。
- **T11 站点配置（E）**：`src/config-forms/{site-codec,routes}.mjs`（siteConfig.ts 顶层标量键手术刀：单行 `key: value,` 可改、嵌套块原字节保留、round-trip 原键全在+未改键值不变、非单行键标只读走逃生口）；`GET/POST /api/config/site`；前端"站点配置"卡。验收：改 subtitle → diff 只一行 → 改回 → 树净。
- **T12 总验收 + 文档回写**：`node --test` 全绿；四条依赖规则 grep 对新域全跑；浏览器逐卡实弹；ROADMAP.md 给 A/A2/B/C/D/E/F 标已实现、G/H/I 留待；BLOG-FACTS 回写实测；README 文件表补 `history/`。

## 关键机制备忘

- **C 的回滚**（官方文档已查证）：REST `POST /accounts/{account_id}/pages/projects/{project_name}/deployments/{deployment_id}/rollback`，`Authorization: Bearer <token>`，需 Pages Write 权限，无请求体。wrangler 只有 `pages deployment list|tail|delete`，**没有 rollback 子命令**——所以列表走 wrangler（免新增认证），回滚走 REST。
- **B 的 sharp 借用**：`createRequire(path.join(BLOG_ROOT, "package.json"))("sharp")`，工具零依赖不破。
- **域隔离**：deploy 写 history（deploy/history.mjs），stats 只按路径读文件，不跨域 import。

## 全局验收

每任务独立 commit（按文件名 add 不用 -A），浏览器实弹，验收后 `git -C blog status` 必须干净。明确不做并留档：G/H/音乐管理（ROADMAP 待添加）、Bing API（需申请）、真回滚实测（需用户点头）。
