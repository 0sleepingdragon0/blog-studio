# ROADMAP —— 以后想加功能时看这份

本期只做"写作 + 一键部署"（见 `SPEC.md`）。下面每一条都是**想过但故意没做**的，不是没想到。每条写了四件事：做什么、要动什么、本期为什么不做、什么时候值得动手。

按性价比排序，从上往下。A / A2 / B / C / D / E / F 已于 2026-11-04 实现，I 博客音乐管理 2026-11-05 实现，J 第二期完善 2026-12-02 实现，G 的免凭据只读体检 2026-12-02 实现（Bing 站长 API 那半条 / H 留待），K「不进界面的」清零 2026-12-02 实现。

---

## A. 发布流：草稿转正　✅ **已实现（2026-11-04，含界面与回归）**

**做什么**：一个"发布"动作——`draft: false`、`published` 填当天、`updated` 填当天、顺手把 `pinned` 和 `pinnedOrder` 管好。

**要动什么**：纯 frontmatter 操作，复用本期已有的读写层，前端加一个按钮。**没有新依赖、没有新接口。**

**本期为什么不做**：本期目标是"能写能发"，这个属于写的细节。

**什么时候值得动手**：当你出现"写完挂着草稿、第二天忘了改 `draft` 就部署了"哪怕一次。这是所有条目里最便宜的一个，任何时候顺手都能加。

---

## A2. 固定页（`src/content/spec/`）　✅ **已实现（2026-11-04，含界面与回归）**

**做什么**：把关于、开源、友链、留言板这 4 个页面也纳入编辑。

**要动什么**：复用同一套读写层，很便宜，但有一个坑别踩——schema 是空的 `z.object({})`，看上去像"没有 frontmatter"，实际 4 个文件**都写了 `title:`**（`关于` / `开源` / `友链` / `留言板`）。所以 §5.2 那个键检查在这一档**照样必须跑**，不能因为"schema 不校验"就整份重写。
`friends.mdx` 是 `.mdx`：实测这 4 个文件**都没有**任何组件语法（`grep -cE "^import |<[A-Z]"` 全为 0），所以简版预览现在够用。但 MDX 允许夹组件——真出现了，就给那一页单独一条规则："这页不做预览，只提供在编辑器里打开"，别硬渲染。

**本期为什么不做**：这 4 页一年改不了两次，改动全是正文文字，`code <路径>` 打开直接改比表单化快。

**什么时候值得动手**：当你因为改一句话还要先去翻目录而不耐烦。**这是最便宜的两个条目之一（跟 A 并列）。**

---

## B. 配图流水线　✅ **已实现（2026-11-04，含界面与回归）**

**做什么**：选一张图 → 压成 webp 放进 `public/assets/images/wallpaper/` → **自动建议 `imageColor`** → 填进 frontmatter。

**要动什么**：压缩和取色都不用装新东西——`blog/package.json` 里已经有 `sharp ^0.35.2`（实测 `node_modules/sharp` 存在），而且 `scripts/generate-lqips.ts` 已经在用 sharp 把每张图缩到 2×2 算主色，写进 `src/constants/lqips.json`（当前 7 条）。blog-studio 只要通过 blog 的 `node_modules` 用 require 拿到那个 sharp 就行，工具自己依然零依赖。

**关键一条**：`imageColor` **不是**自动算出来的。实测 `darknight-rain.webp` 的 lqip 首像素是 `#747067`，而文章里手填的是 `#1b2340`。所以这个功能只能做"建议值 + 允许覆盖"，不能做"自动填了就走"，否则手调的配色会被机器值冲掉。

**本期为什么不做**：不是依赖问题（sharp 现成），是界面问题——一旦支持选图/传图，就要面对文件上传、体积、重复图、命名冲突这一整摊，本期目标会被它吃掉。而现在只有 3 张配图，全是手放进去的。

**什么时候值得动手**：当配图超过 10 张，或者你开始因为"忘了压图导致页面变慢"返工。

---

## C. 部署回滚　✅ **已实现（2026-11-04，含界面与回归）**

**做什么**：列出 Pages 的 deployment 历史，一键把线上退回上一个版本。

**要动什么**：Cloudflare API 或 wrangler 的子命令，工具侧只是多两个接口。**这是本期之后最值钱的一个**——现在部署出去要发现问题，只能改完再发一次，没法退。

**本期为什么不做**：本期先把"发出去"这条路建稳。

**什么时候值得动手**：当你真的发错一次内容。到那时候它会立刻变成第一优先级。

---

## D. 友链管理　✅ **已实现（2026-11-04，含界面与回归）**

**做什么**：在界面里加/删/改友链，看每个人的站点是否还活着、响应多久。

**要动什么**：仓库里活已经干完了三个脚本——`src/config/friendsConfig.ts`（数据）、`scripts/probe-friends.ts`（探延迟，还带 `.test.ts`）、`scripts/generate-friend-avatar-colors.ts`（头像取色，写 `src/constants/friend-avatar-colors.json`）。缺的只是把这三样接进界面。再加"新增友链时检查对方是否已经链接了我"（`spec/about.md` 里写了交换要求）。

**本期为什么不做**：要动的是 `src/config/` 里的 TS 文件，属于 E 那一档的难度。

**什么时候值得动手**：等你开始加友链的时候——一次加五条以上，手改 TS 就不划算了。

---

## E. 配置表单化　✅ **已实现（2026-11-04，含界面与回归）**

**做什么**：把 `src/config/` 的 25 个 `.ts` 配置模块做成表单（站点名 / 标题 / 简介 / 导航 / 页脚 / 主题色 …）。

**要动什么**：这是**最难的一档**，因为要解析的不是 YAML 而是 TS 对象字面量——有注释、有 `as const`、有嵌套、有 `import`。真做的话不要写通用 TS 解析器，那会变成无底洞。可行路径是**给少数几个高频配置各写一个专用小解析器**，只认它们自己的结构，其余一律走"在编辑器里打开文件"。本期已经给这个逃生口留了位置（`code <路径>` 直接能用，实测 `code` 在 PATH 上）。

**本期为什么不做**：难度和风险都远高于本期目标，而且配置一年改不了几次。

**什么时候值得动手**：当你第三次因为手改配置打错一个逗号而构建失败。想加的时候，先只加 `siteConfig.ts` 一个，别开局就想覆盖 25 个。

---

## F. 数据面板　✅ **已实现（2026-11-04，含界面与回归）**

**做什么**：打开界面就看到——文章数 / 草稿数 / `dist` 体积 / Pagefind 索引大小 / 上次构建耗时 / 上次 IndexNow 返回码 / Bing 收录数。

**要动什么**：都是读本地文件 + 一个 HTTP 查询，很便宜。IndexNow 那项本期已经在跑，只是没存历史；要顺手记一个 `blog-studio/history/deploy.json`（工具自己的目录里，不进博客仓库）。

**本期为什么不做**：本期没有任何"数据"可看——3 篇文章、4 个固定页，用眼睛扫一下就知道。

**什么时候值得动手**：文章超过 20 篇，或者你开始在意构建耗时和体积变化。

---

## G. 搜索引擎动作补齐　🟡 **免凭据部分已实现（2026-12-02，`src/search/` + 收录体检卡）**

**做什么**：本期已经有 IndexNow 推送。可以再补：提交 sitemap、查 Bing 的收录与关键词数据、检查 `robots.txt` 有没有被 Cloudflare 那层改写。

**已做的部分**：`GET /api/search/check` 一张只读体检报告——线上 `robots.txt` 与 `dist/` 那份逐块对比，列出被注入的 `Disallow: /` UA 并直接判定"控制台那批放开没有"；两个地址（`darknight.website` / `darknight-alp.pages.dev`）分别测；sitemap 的 `<loc>` 条数和 `dist/` 对账；IndexNow 所有权文件线上是否仍可取且内容一致；`history/deploy.json` 里上次推送的记录。前端"收录体检"卡一个按钮，不在开界面时自动跑（要出网）。全程只读，不写博客仓库、不需要任何账号。

**要动什么**：Bing Webmaster Tools 有 API 但要单独申请 key（**这条没做**）。~~Cloudflare 那半边可以用现有的 MCP 连接器读~~——2026-12-02 实测这台机器上 Cloudflare 连接器已经不在了，所以改成工具自己打公开 URL。**注意有个已知的坑不属于工具能修的**：线上 `robots.txt` 里 Baiduspider / PetalBot / Bytespider / GoogleOther 都被 `Disallow: /`，那是 Cloudflare AI Crawl Control 注入的托管内容块，仓库里的 `robots.txt.ts` 改不动它，只能在 Cloudflare 控制台点。

**实测订正（2026-12-02）**：那块是 **31 个规则块、涉及 32 个 UA**（`AwarioSmartBot` / `AwarioRssBot` 两行共用一条 `Disallow: /`），此前记的"共 31 个 UA"是把块数当 UA 数。另外 `*.pages.dev` 别名上完全没有注入（86 字节，和 `dist/` 一字不差）——屏蔽只挂在域名那层的 zone 设置上。

**本期为什么不做**：百度那件事的堵点在控制台，不在工具。

**什么时候值得动手**：等你在 Cloudflare 控制台把那几个爬虫放开之后，让工具跑一次线上 `robots.txt` 复核——这才是工具该干的活。**这条现在就能用**：体检卡的 `injected` 从 32 变成 0 就是放开了。剩下的只有 Bing/Google 收录数，等你申请到站长平台 key。

---

## H. 上游主题更新

**做什么**：Aemeath 上游出了新版本，把改动 diff 进来，同时不覆盖你自己的内容和配置。

**要动什么**：这是**最重的一条**，重到不该做成 GUI 功能。难点在于历史上做过一次 84 处标识符重命名（`rainzt` 前缀 → `darknight` 前缀，因为这些字符串会打进 JS bundle 送到访客浏览器），任何一次上游合并都要把这类改名重新回放一遍，而机器判断不了哪些该改、哪些是必须保留的 `rainzt.cn` 署名链接（有 20 条，在 README 和 `spec/`、`posts/hello-world.md` 里）。

**建议做法**：不做成按钮。做一份**检查清单**工具——拉上游、跑 `git diff --stat`、把"含 rainzt 字样的新增行"列出来给人逐条判断。人机配合，别指望自动合并。

**什么时候值得动手**：上游有你真的想要的功能时。没有就别碰，现在这个 fork 跑得好好的。

---

## I. 博客音乐管理　✅ **已实现（2026-11-05，含界面与音频上传）**

**做什么**：在界面里管理博客的音乐——维护本地播放列表（曲目名/艺术家/音频文件/封面/歌词）、上传音频文件，必要时切换 Meting API 接网易云歌单。现状是播放器配置齐了但内容为零：`src/config/musicConfig.ts` 是 `mode: "local"` + 空 `playlist`，导航栏入口关着（注释写"本站未准备音乐素材"）。

**要动什么**：和 D/E 同一档——要编辑 `musicConfig.ts` 这个 TS 配置（手术刀 codec，round-trip 键检查照跑），外加音频文件管理（上传进 `public/assets/music/`，体积比图片大一个量级，要考虑大小上限）。Meting 那条路只是改几个字符串键，便宜；本地列表是主体。侧边栏/导航栏的开关在 `sidebarConfig.ts` 和 `musicConfig.ts` 的 `showInNavbar`，别只开一处。

**什么时候值得动手**：真的想往博客放音乐的时候。先想清楚音频版权和体积——一首 3 分钟的 mp3 就是几 MB，Pages 免费档的带宽不是无限的。

---

## J. 第二期完善　✅ **已实现（2026-12-02，含界面与回归，见 `PLAN-2026-12-02.md`）**

公告 / 资料 / 页面开关表单、壁纸与头像上传、KaTeX 预览（`/vendor/katex/*` 借用博客仓库的 katex 0.17.0）、origin 领先落后显示、tools/changelog 快捷入口。

---

## K. 「不进界面的」清零　✅ **已实现（2026-12-02，含界面与回归）**

**做什么**：界面上原有最后一张「不进界面的」卡，收着三样只能去编辑器改的东西：4 个固定页、工具页 / 更新日志两个快捷文件、`src/config` 下拉。这张卡删掉，内容全部进界面——工具页卡（`tools.astro` 两个工具数组的增删改）、更新日志卡（`blog-changelog.ts` 条目增删改，新增置顶）、配置文件卡（`src/config/*.ts` 第一个对象字面量的顶层标量手术台，形状不认识就只读兜底 + 在编辑器里打开）。固定页早已由 A2 卡覆盖。

**要动什么**：新 `src/tools/`、`src/changelog/` 两个域（操作式 API：add / edit / remove，codec 只重建目标数组，round-trip 门禁 + 序列化字节幂等）；`src/config-forms/generic.mjs` 通用手术台（复用 `codec-util`，白名单 `src/config/*.ts`，realpath 断言）；共享字面量解析 `src/shared/literal.mjs`；删掉 `repo/service.mjs` 的 `QUICK_FILES` 与 deploy 面板的 `renderEscapeHatch`。

**边界**：不做拖拽排序；不做文件锁（contentHash 冲突检查照旧）；条目里的未知键在编辑时原样保留（垫在规范键后）；「本人项目」添加时 `isMine` 自动置 true；`navBarConfig.ts` / `index.ts` 这类函数调用 / re-export 形状只读。

**什么时候值得动手**：已经做了——「不进界面的」那张卡本身就是 TODO 清单。

---

## 每条落在哪个目录

这是 2026-11 目录重构时定下的归属表（约定，不建空文件）。加功能前先对表，别让两个域互相 import。

| ROADMAP | 落在哪 | 动什么 |
|---|---|---|
| A 草稿转正 | `posts/service.mjs` 加 `promote()` + `posts/routes.mjs` 一个端点 + `panels/editor.mjs` 一个按钮 | 无新目录 |
| A2 固定页 | 新 `src/spec-pages/`，复用 `content/`，`ctx.schema` 传 `{fields:[title]}` | §7 改动 1 的收益兑现处；§5.2 门禁**照样必须跑** |
| B 配图流水线 | 扩 `src/media/`，`sharp` 从 `blog/node_modules` 拿 | `imageColor` 只能当建议值，不许覆盖手调值 |
| C 部署回滚 | `src/deploy/` 加步骤 + 新增 `src/deploy/cloudflare.mjs` | pipeline 加阶段 |
| D 友链管理 | 新 `src/friends/`，spawn 现成三个脚本 | 新目录 |
| E 配置表单 | 新 `src/config-forms/` + `content/` 下挂 TS codec | codec 契约的第二个实现 |
| F 数据面板 | 新 `src/stats/`，历史写 `blog-studio/history/deploy.json` | 不进博客仓库 |
| G 搜索引擎补齐 | 扩 `src/deploy/` 的 indexnow + 新 `src/search/` | |
| H 上游主题更新 | **不做成 GUI**，做成检查清单脚本 | 明确不占结构 |
| I 博客音乐管理 | 新 `src/music/`，`musicConfig.ts` 手术刀 codec（复用 D/E 的套路） | 音频进 `public/assets/music/`，注意体积上限 |
| J 第二期完善 | 扩 `src/config-forms/`（公告/资料/页面开关/壁纸）+ `src/media/` 上传 target + `src/http/vendor.mjs` + `src/repo/` 对账 | KaTeX 只借不装；快捷文件入口后来被 K 的卡片取代 |
| K 「不进界面的」清零 | 新 `src/tools/`、`src/changelog/`；扩 `src/config-forms/generic.mjs` | 共享解析在 `src/shared/literal.mjs`；操作式 API，不整文件重写 |

---

## 加功能时的四条约定

这几条是给以后的自己（或下一个会话）的，避免加着加着把工具变成另一个上游 Post Studio：

1. **任何写文件的动作，都必须过 `SPEC.md` §5.2 那个 round-trip 校验。** 加新字段、加新文件类型都一样——不许出现"这个键我没渲染，写的时候就没了"。上游那个 bug 就是这么来的。
2. **工具继续零依赖。** 需要重活（图像、压缩）时，用博客仓库里已有的 `node_modules`，别给 blog-studio 自己装包。它的价值就在于哪天环境崩了还能打开。
3. **绝不新增"真删"。** 移除东西一律走 `_quarantine/`。这条不给配置项、不商量。
4. **动 `src/` 之前先看上面那张归属表。** 新功能要跨两个域（比如 B 配图流水线要同时动 `media/` 和 `posts/`），就在表里新开一行写清楚归属，别让两个域互相 import。
