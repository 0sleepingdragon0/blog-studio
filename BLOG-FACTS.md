# BLOG-FACTS —— 博客仓库事实清单

写 blog-studio 时照着这份来，别重新摸索。**下面每一条都是这台机上实测的**（跑过命令、读过文件），不是推断。实测日期 2026-11-03。

> **工具不许缓存 commit sha，这份文档里出现的 sha 也只是某一次观测的快照，别当现状读。** 实测：2026-11-03 记录 ECS 下线的那二十分钟里，`main` 被整体改写过——我先后看到并记下的 4 个 sha 全部失效：`bca0e82 → d18e626`、`ce017e4 → 282d523`、`6849866 → b581d74`，ECS 那次提交从 `36be93c` 变成 `b2884a3`。提交信息一字未改、sha 全变了，说明是 rebase / amend 而不是新增提交。任何"记住上次的 sha"都会在下一步对不上，工具的每次读写都要现拿 HEAD。

---

## 1. 路径

| 东西 | 位置 |
|---|---|
| 仓库根 | `D:\服务器测试\blog`（git repo，分支 `main`） |
| 文章 | `src/content/posts/` — 平铺 `.md`，**目前 3 篇**：`hello-world.md`、`how-this-blog-works.md`、`how-to-write-and-publish.md`。不是 `目录/index.md` 那种结构 |
| 固定页 | `src/content/spec/` — 4 个：`about.md`、`about-open-source.md`、`guestbook.md`、`friends.mdx`。schema 是 `z.object({})`（不校验），但实测 **4 个文件都写了 `title:`**（`关于` / `开源` / `友链` / `留言板`）——"schema 不管"不等于"可以丢" |
| 隔离目录 | `src/content/posts/_quarantine/`（Astro 不构建下划线开头的目录）。当前不存在 |
| 配图 | `public/assets/images/wallpaper/` — 3 个 webp。文章里 `image` 写的是 **`/` 开头的 public 路径**，如 `/assets/images/wallpaper/darknight-rain.webp` |
| 另两处图片 | `public/images/`、`src/assets/images/`（后者参与构建，前者原样拷贝） |
| 配置 | `src/config/` — 28 项：26 个 `.ts`（其中 `index.ts` 只是汇总导出，真正可改的是 25 个）+ `FooterConfig.html` + `README.md` |
| 脚本 | `scripts/` — 11 个文件（`probe-friends.test.ts` 是测试） |
| 构建产物 | `dist/` **存在但已经过期**：实测 `dist/index.html` 是 2026-11-02 21:32，而 `src/content/posts/how-this-blog-works.md` 在 2026-11-03 00:05 被改写过，新描述在 `dist/` 里 grep 不到。所以"dist 在不在"完全不能当作"dist 可用"的证据。<br>2026-11-03 更新：blog-studio 跑过完整链以后，`dist/.blog-studio-build.json` 现在有了（`{ head: bf339cc8…, builtAt, via: "full", by: "blog-studio" }`），这一份 `dist/` 和 HEAD 对得上。**但判断规则不变**——照旧只认标记文件对当前 HEAD，不认 `dist/` 存在或 mtime |

内容集合定义在 `src/content.config.ts`：`glob({ pattern: "**/*.{md,mdx}", base: "./src/content/posts" })`。

---

## 2. 文章 frontmatter：schema 有 25 个字段

这是 §"上游编辑器会丢字段" 的事实基础，抄自 `src/content.config.ts:4-28` 和它的 `PostData` 类型。

| 键 | 类型 | schema 默认 | 归属 |
|---|---|---|---|
| `title` | string | 必填 | 用户 |
| `published` | date | 必填 | 用户 |
| `updated` | date? | 无 | 用户（可自动填当天） |
| `draft` | bool | `false` | 用户 |
| `description` | string | `""` | 用户 |
| `aiSummary` | string | `""` | 用户 |
| `aiPolished` | bool | `true` | 用户 ← **上游编辑器会丢** |
| `image` | string | `""` | 用户（从 `/assets/images/**` 选） |
| `imageColor` | string | `""` | 用户 ← **上游编辑器会丢**；`hello-world.md` 手调成 `#1b2340` |
| `tags` | string[] | `[]` | 用户 |
| `category` | string \| null | `""` | 用户 |
| `lang` | string | `""` | 用户 |
| `pinned` | bool | `false` | 用户 |
| `pinnedOrder` | number? | 无 | 用户 ← **上游编辑器会丢** |
| `author` | string | `""` | 用户 |
| `sourceLink` | string | `""` | 用户 |
| `licenseName` | string | `""` | 用户 |
| `licenseUrl` | string | `""` | 用户 |
| `comment` | bool | `true` | 用户（当前故意全 `false`，Waline 没开） |
| `password` | string | `""` | 用户 |
| `passwordHint` | string | `""` | 用户 |
| `prevTitle` `prevSlug` `nextTitle` `nextSlug` | string | `""` | **构建内部**，源码注释写着 `For internal use`，工具绝不显示也绝不覆写 |

现存文章实际只写 15 个键（`hello-world.md` 是 `title, published, description, aiPolished, image, imageColor, tags, category, draft, lang, pinned, author, licenseName, licenseUrl, comment`）。**"没写"不等于"可以删"** —— 缺的走默认值，删掉已写的是改行为。

---

## 3. 构建与部署（这条链必须逐步跑）

完整链，全部在 `D:\服务器测试\blog` 下执行：

```
node scripts/generate-icons.js
./node_modules/.bin/tsx scripts/generate-lqips.ts
./node_modules/.bin/tsx scripts/generate-friend-avatar-colors.ts
./node_modules/.bin/astro build          ← 实测约 15 s
./node_modules/.bin/tsx scripts/subset-fonts.ts
./node_modules/.bin/pagefind --site dist
./node_modules/.bin/wrangler pages deploy dist --project-name darknight
```

推送后如果改了内容，再跑：

```
node scripts/indexnow.mjs                ← 实测可用，20 条 URL，返回 202/200
```

### 三个别踩的

- **`pnpm build` 跑不通**。`build` 脚本中段有个裸 `pnpm friend-colors`，这台机 pnpm 不在 PATH，报 GBK 乱码的"不是内部或外部命令"，而且是在 icons / LQIP 已经跑完**之后**才炸。用 `corepack pnpm` 也一样炸，因为脚本里写的是裸 `pnpm`。
- **`pnpm type-check` 在干净树上就是红的**：`src/config/backgroundWallpaper.ts` 里 3 个既存的 `TS9010`（`--isolatedDeclarations` 要显式标注）。不是你改坏的。要确认自己的改动，用 `git diff --name-only`。
- **改 `public/` 里单个文件时别全套重建**。拷进 `dist/` 再 `wrangler pages deploy dist --project-name darknight` 即可，wrangler 会报 `Uploaded 1 files (359 already uploaded)`。前提：`dist/` 是当前 HEAD 构建的 **且** `git status --porcelain` 为空。
  **怎么知道前一条成立**：不能靠 `dist/` 存在、也不能只靠 mtime（见 §1 那个过期例子）。做法是每次构建完，由工具往 `dist/.blog-studio-build.json` 写 `{ head, builtAt }`，用之前跟当前 HEAD 比。这文件在 `dist/` 里，会被上传到 Pages——一个几百字节的 json，无所谓；嫌脏就在 `public/` 加 `.gitignore` 式排除，但 Pages 没有 ignore，所以接受它上传。没有这个标记文件的 `dist/`（比如手工 `astro build` 出来的）一律当过期处理，走完整构建。

### 实测补记（2026-11-03，blog-studio 第一次把这条链整跑通）

- **上面那串 `./node_modules/.bin/*` 是给人在 shell 里敲的，工具 spawn 不了。** 实测 `spawn('./node_modules/.bin/astro', ['build'], { shell: false })` → `ENOENT`（这些 shim 是 POSIX `/bin/sh` 脚本，Windows 下不是可执行文件；`shell: true` 又被中文路径 + GBK 坑）。能用的形式：读 `node_modules/<pkg>/package.json` 的 `bin` 字段 → `fs.realpathSync` → `spawn(process.execPath, [entryJs, ...args])`。实测退出码全 0：`astro` / `tsx` / `pagefind` / `wrangler`。pnpm 布局下 realpath 会落到 `.pnpm/astro@7.0.2_…\node_modules\astro\bin\astro.mjs` 这种长路径，属正常。
  **踩过的坑（2026-11-03，用户点部署时撞出来的）**：`spawn(entryJs, args)` 少写 `process.execPath` 时，Windows 报 `spawn EFTYPE` + 退出码 `-1`——长得像"登录态坏了"，其实是压根没起进程。认法：`stderr` 里有 `EFTYPE`/`ENOENT` 且 `code === -1` ⇒ 工具的 spawn 写错了，别让人去 `wrangler login`。
- **跑完整链不会弄脏工作区。** 实测构建前后 `git status --porcelain` 都是空：`src/constants/icons.ts`、`src/constants/lqips.json`、`src/constants/friend-avatar-colors.json` 这三个由脚本写回的**已跟踪**文件是幂等的（LQIP 报 `Found 7 images, 0 new to process`，取色报 `0 cached, 0 updated`）。意义：脏树门禁里的 `D`/`M` 一定是真人改的内容，不是构建噪音；"构建完再提交"这条路不会造出假脏。
- **`astro build` 成功时也会吐一堆 WARN**，别当失败：5 条 `/assets/images/analytics/*` + 8 条 `../content/posts/jiangyue-renjian-yicheng/*.webp` 的 `didn't resolve at build time`，外加 chunk > 500 kB 的提醒，退出码仍是 0。实测本次耗时 `astro build 13.6 s`、`pagefind 0.3 s`（索引 7 页 / 1239 词，6 个页面无 `<html>` 被跳过）。
- **`subset-fonts.ts` 现在是个空转步骤**：实测打印 `No local fonts with subset: true found. Skipping.` 后退出码 0。链里留着它只是为了和 `deploy:cf` 一致，看到它秒过不是坏了。
- **下架 = rename，不是 delete**：移到 `_quarantine/` 之后 `git status` 是 `D src/content/posts/post-b.md` + `?? _quarantine/`。按文件名逐个 `git add` 时**不能**对删除路径做 `realpathSync`（文件已经不在了，ENOENT），要用 `path.resolve` + 越界校验；实测这样提交得到 `delete mode 100644`，且同名隔离副本仍是未跟踪状态。

---

## 4. 线上环境

| 项 | 值 |
|---|---|
| 唯一渠道 | Cloudflare Pages，项目名 `darknight` |
| 生产 URL | `https://darknight-alp.pages.dev`（wrangler 加了账号后缀，**不是** `darknight.pages.dev`） |
| 域名 | `https://darknight.website` + `https://www.darknight.website`，两个都是独立绑定的自定义域名（Free 计划没泛域名证书） |
| 文章 URL | `/posts/<slug>/` |
| `site_url` | `https://darknight.website`（驱动 canonical / og / sitemap / RSS；在 `*.pages.dev` 预览时 canonical 指向真域名是**正确行为**） |
| sitemap | `https://darknight.website/sitemap-index.xml` |
| IndexNow 密钥 | `public/e7e867362039a34862ad033c571f2beb.txt`（文件名去掉扩展必须等于文件内容；不是机密，公开是协议要求）。实测 2026-11-03 从 blog-studio spawn `node scripts/indexnow.mjs` → `20 条 URL → IndexNow HTTP 200 OK`，退出码 0 |
| wrangler 登录态 | 实测 2026-11-03：`wrangler whoami` 退出码 0，账号已登录（邮箱 / Account ID 已抹除），token 权限含 `pages (write)` → 部署前的登录态门禁能过。版本 `4.102.0`（提示可升 `4.156.2`，没升） |
| 每次部署的独立 URL | 实测 2026-11-03（第一次真部署）：形态是 **`https://<8 位 hex>.<项目别名>.pages.dev`**，点分隔，例 `https://00ee343d.darknight-alp.pages.dev`。wrangler 结尾输出的 `Deployment complete! Take a peek over at …` 就是它。⚠️ **不是** `<hex>-<project>.pages.dev`——短横线那是别的形态，正则按点写。两个附带事实：① 这类 URL 的页面响应带 `x-robots-tag: noindex`（生产别名和自定义域名不带）；② 它直接 serve 本次上传的 `dist/`，不吃域名缓存，所以拿它验收"线上新内容"最可靠 |
| 域名 robots.txt | 实测 2026-11-03：`darknight.website/robots.txt` 约 2.7 KB，前面一整块是 Cloudflare 自动注入的 Content-Signal / AI 爬虫规则，**我们自己的 `User-agent: *` + `Disallow: /_astro/` + `Sitemap:` 被挪到了末尾**，内容没丢。而 `*.pages.dev` 上 serve 的是原始 86 字节 `dist/robots.txt`。所以"robots.txt 长得不一样"≠ 构建丢了文件，是 CDN 在改 |
| Bing 验证 | `public/BingSiteAuth.xml` |
| robots.txt 注入块的精确计数 | 实测 2026-12-02（`src/search/` 体检跑出来的，工具在 2.0 s 内取完两个地址）：域名那份 2762 B、**33 个规则块**，其中 **31 块是 `Disallow: /`、涉及 32 个 UA**——`AwarioSmartBot` 和 `AwarioRssBot` 两行共用一条规则，所以块数 ≠ UA 数（早先记的"31 个 UA"是数错了）。第 1 块是 `User-agent: *` + `Content-Signal: search=yes,ai-train=no,use=reference` + `Allow: /`，末尾才是我们自己的 `User-agent: *` + `Disallow: /_astro/`——**`User-agent: *` 出现两次**，按行瞎匹配会误判。Googlebot / Bingbot 没有专属块，落到 `*` 的 `Allow: /` → 放行；被点名挡的是 Baiduspider / GoogleOther / Bytespider / PetalBot / GPTBot / ClaudeBot 等。`darknight-alp.pages.dev/robots.txt` = 86 B、1 块、零注入，和 `dist/robots.txt` 一字不差。同批实测：`sitemap-index.xml` 两个地址都 200、子 sitemap 各 25 条 `<loc>`，与 `dist/sitemap-0.xml` 的 25 条对上；`<loc>` 一律写成 `https://darknight.website/…`，所以从别名进去也会被打回域名；IndexNow 所有权文件 `e7e867362039a34862ad033c571f2beb.txt` 两个地址都 200 且内容等于文件名 |
| ~~阿里云 ECS~~ | **2026-11-03 已下线，不再维护**。仓库里的 `deploy/` 目录（`nginx-blog.conf`、`post-receive`）已删除，实测现在不存在；但 `server` 这个 git remote **仍留在配置里**（指向已下线主机（地址已抹除），实测还在），已经是死的——别碰、别提、别"顺手恢复" |

---

## 5. scripts/ 逐个脚本状态

| 脚本 | 外部依赖 | 现在能跑吗 |
|---|---|---|
| `generate-icons.js` | 无 | 能，构建链里跑过 |
| `generate-lqips.ts` | tsx | 能 |
| `generate-friend-avatar-colors.ts` | tsx | 能 |
| `subset-fonts.ts` | tsx | 能 |
| `indexnow.mjs` | 无（用内置 fetch） | 能，实测返回 202 然后 200 |
| `post-studio.js` | 无，只用 `node:http` / `fs` / `path` | 能启动，**但会丢字段，见 §6** |
| `new-post.js` | 无 | 能，但只写 8 个键的极简 frontmatter（`title/published/description/image/tags/category/draft/lang`），比 schema 少一大截 |
| `probe-friends.ts` / `.test.ts` | tsx | 未测 |
| `generate-footer-orbit-assets.ts` | tsx | 未测 |
| `quarantine-bad-posts.mjs` | **`gray-matter`** | **跑不了。** 实测 `node scripts/quarantine-bad-posts.mjs` → `ERR_MODULE_NOT_FOUND`。`gray-matter` 既不在 `package.json` 也不在 `node_modules`（都查过）。它死在 import，所以没有副作用 |

`quarantine-bad-posts.mjs` 有**两个**毛病：除了上面那个，注释（第 3 行）说移到 `src/content/posts/_quarantine/`，常量（第 12 行）却写 `src/content/_quarantine`。blog-studio 按注释那条实现。

---

## 6. 上游 Post Studio 的丢字段问题（实测）

`scripts/post-studio.js:451-473` 的 `buildPost()` 从一份写死的键列表重新拼 frontmatter，只覆盖 17 个键（25 个字段 = 17 覆盖 + 4 漏掉 + 4 构建内部）。`imageColor` / `aiSummary` / `aiPolished` / `pinnedOrder` 这四个 `grep -c` 全是 0。

后果：用它编辑 `hello-world.md` 存一次，那四个字段静默消失，界面无异常，只有 `git diff` 看得见。

这就是自己写的原因。

---

## 7. 这台机的环境事实

| 项 | 值 |
|---|---|
| Node | `v24.21.0`，在 PATH 上（内置 fetch / `node:` 前缀模块都能用） |
| pnpm | **不在 PATH**。要用的话 `corepack pnpm …` |
| python | 不在 PATH |
| `code` CLI | **在 PATH**：`/d/Microsoft VS Code/bin/code` —— "在编辑器里打开文件"这个逃生口直接能用。spawn 时别走这个 shim，实测真身是 `D:\Microsoft VS Code\Code.exe`；`spawn(Code.exe, [绝对路径], { shell:false, detached:true })` 实测 2026-11-03 起得来进程，接口回 `{ ok:true, editor:"D:\\Microsoft VS Code\\Code.exe" }` |
| 平台 | win32，Git Bash。工作区路径含中文（`D:\服务器测试`），`spawn` 必须 `shell:false` + 参数数组 |
| win32 的 `path.isAbsolute` | **把 `"/x"` 也认成绝对路径**（POSIX 风格斜杠开头全中）。实测 2026-11-04：静态服务的 URL pathname 必以 `/` 开头，不先剥掉它再判绝对性，所有正常请求都会被当越界拒掉——重构计划的参考实现就栽在这。落点 `src/http/static.mjs` 的 `resolveStaticPath` |
| `node --test` 用法 | 裸跑 `node --test` 全绿；`node --test test/` 实测 2026-11-04 失败（把 `test` 当测试文件跑）。README 已注明 |
| wrangler 部署列表 | `pages deployment list --json`（实测 2026-11-04，v4.102.0）输出**大写开头键**的数组：`Id / Environment / Branch / Source(短 sha) / Deployment(本次部署 URL) / Status("4 hours ago" 相对时间，不是 ISO) / Build(控制台链接)`。**没有 rollback 子命令**（只有 list/tail/delete） |
| Pages 回滚 API | `POST /accounts/{account_id}/pages/projects/{project}/deployments/{deployment_id}/rollback`，`Authorization: Bearer <token>`，Pages Write 权限，无请求体（实测 2026-11-04 查官方文档；wrangler 的登录态管不到它，工具从 `.cf-token` 或 `CLOUDFLARE_API_TOKEN` 拿）。Account ID 从 `wrangler whoami` 的表格文本里认 32 位 hex |
| sharp 借用 | `createRequire(path.join(BLOG_ROOT, "package.json"))("sharp")` 实测 2026-11-04 可用（pnpm 布局下解析到 `.pnpm/sharp@0.35.2`）。SVG 输入也能解（librsvg）。工具保持零依赖 |
| GBK 控制台 curl | **curl -d 直接带中文会毁在入口**（Git Bash 把参数按 GBK 交给 curl，服务端按 UTF-8 解就成乱码）。实测 2026-11-04：测中文写入一律先把 JSON 写成 UTF-8 文件再 `--data-binary @file`。node `fetch` 不经过控制台，无此坑 |
| SSE 错误不变量 | SSE 任务函数一旦抛异常，`finally` 的 `res.end()` 会先关流，顶层 catch 的 `sseSend` 因 `writableEnded` 发不出任何事件——前端看流干挂。实测 2026-11-04 踩到：任务壳必须在 catch 里就地 emit `failed` 再收尾。落点 `src/http/task.mjs` |
| siteConfig.ts 值区间 | 顶层键的"值区间"会混进**下一个键的注释行**（注释在键之前）。实测 2026-11-04：按区间替换会吃掉下个键的注释，只能行级替换。单行标量的判定是"冒号后第一行非空且以逗号收尾"。落点 `src/config-forms/site-codec.mjs` |
| 上游编辑器端口 | 4323。blog-studio 用 **4324** |
| musicConfig 现状 | 实测 2026-11-05：用户已手填 3 首歌（Starry / Evening Fall (Harp) / Late Night Radio，多行条目格式）+ 3 个 mp3 在 `public/assets/music/`；sidebarConfig 的 music 组件 enable 已开，导航栏入口由 `showInNavbar` 管。音乐域保存会把 playlist 规范化成单行条目（数据逐键保留） |
| `astro dev` | 4321 |

---

## 8. 内容红线（工具的行为要配合这些）

- 所有写进仓库的文字必须是用户自己的。风格可以学 `rainzt.cn`，**内容不许搬**。装饰性素材要可商用的占位图。
- 内部标识符用 `darknight` 前缀，不用 `rainzt`。仓库里那 20 条 `rainzt.cn` 链接是主题署名，必须留着。
- **故意不开**：Waline 评论、Umami 统计。工具别提供勾选它们的入口，也别"顺手"给文章把 `comment` 填成 `true`。
- 图片路径一律 `/assets/images/...`（public 树），写成 `src/assets/...` 是不对的。

---

## 2026-12-02 实测（第二期）

第二期功能（壁纸 / 头像 / KaTeX / 发布通道）落地时逐条核实过的博客仓库事实：

- **壁纸配置**：`src/config/backgroundWallpaper.ts`。`desktopWallpapers` / `mobileWallpapers` 两个顶层 `const` 数组（当前各 2 条），`backgroundWallpaper.src.desktop/mobile` 引用它们；`mode: "fullscreen"`，`switchable: true`，`playerEnable: false`，`common.dimOpacity: 0.25`，`common.carousel.interval: 8000`。壁纸图在 `public/assets/images/wallpaper/`。
- **公告配置**：`src/config/announcementConfig.ts`。`content` 被 prettier 折成**跨行双引号串**（键后换行、下一行起字符串），不是单行标量——按"行级替换单行标量"的写法会吃坏，codec 按字符串 token 处理。`title: "站点开张了"`，`closable: true`。
- **资料配置**：`src/config/profileConfig.ts`。`avatar: "/assets/avatar-dafeiyu.webp"`（public 树真实存在的 webp）；`links` 是对象数组（GitHub 等，icon 用 Iconify 名）。
- **页面开关**：`src/config/siteConfig.ts` 的 `pages` 段共 6 个布尔——`friends: true`、`sponsor: false`、`guestbook: true`、`bangumi: false`、`gallery: false`、`anime: false`（注释写明 false 会 404 并隐藏导航项）。
- **KaTeX**：`blog/node_modules/katex/dist` 下现成（**0.17.0**，`katex.min.js` / `katex.min.css` / `fonts/` 都在）。工具走 `/vendor/katex/*` 只读静态路由借用，本仓库仍零依赖。**坑**：pnpm 布局下 `node_modules/katex` 是符号链接，`realpath` 结果落在 `node_modules/.pnpm/katex@0.17.0/node_modules/katex/dist`——包含性检查必须对 dist 根与目标文件**都先 realpath 再比**，只 realpath 文件会误拒。
- **发布通道**：`origin` = `git@github.com:0sleepingdragon0/darknightBlog.git`，`main` 的上游是 `origin/main`；`.github/workflows/` 有 `deploy-pages.yml`（另见 `build.yml` / `biome.yml`）——push 到 main 会触发 GitHub Actions 构建部署。工具只读 `rev-parse @{u}` + `rev-list --left-right --count` 显示领先/落后，**不 fetch**。
