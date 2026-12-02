// src/config.mjs —— 纯常量 + 运行时可注入的用户设置。顶层不许有 fs / 网络 / spawn / process.exit。
// 校验博客目录存在是 main.mjs 的 preflight() 的活，不是这里的。
// 博客根目录与站点常量没有默认值：公开仓库不指向任何人的本机路径。
// main 启动时从 blog-studio.local.json 读出并调 applySettings()；未配置时界面挂在设置页。
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
export const REPO_DIR = path.join(HERE, "..");
export const WEB_DIR = path.join(REPO_DIR, "web");

export let BLOG_ROOT = "";
export let POSTS_DIR = "";
export let QUARANTINE_DIR = "";
export let SPEC_DIR = "";
export let DIST_DIR = "";
export let BUILD_MARK = "";
export let PUBLIC_DIR = "";
// Cloudflare Pages 项目名与站点地址由用户在设置页填，部署/体检/回滚要用时再检查非空。
export let PAGES_PROJECT = "";
// 站点对外地址：域名那层可能挂着 Cloudflare 托管规则，Pages 别名绕过域名直接看构建产物本身
// ——收录体检两个都打（实测 2026-12-02：域名 robots.txt 2762 B、别名 86 B）。
export let SITE_ORIGIN = "";
export let PAGES_ORIGIN = "";

/** 设置变化后整体重算派生目录。所有 import 方拿的是 ESM live binding，
 *  但顶层 `const x = path.join(BLOG_ROOT, ...)` 那种捕获不会跟着变——
 *  这类模块已改成函数内现拼，改配置不用重启进程。 */
export function applySettings({ blogRoot = "", pagesProject = "", siteOrigin = "", pagesOrigin = "" } = {}) {
	BLOG_ROOT = String(blogRoot || "").trim();
	POSTS_DIR = BLOG_ROOT ? path.join(BLOG_ROOT, "src", "content", "posts") : "";
	QUARANTINE_DIR = POSTS_DIR ? path.join(POSTS_DIR, "_quarantine") : "";
	SPEC_DIR = BLOG_ROOT ? path.join(BLOG_ROOT, "src", "content", "spec") : "";
	DIST_DIR = BLOG_ROOT ? path.join(BLOG_ROOT, "dist") : "";
	BUILD_MARK = DIST_DIR ? path.join(DIST_DIR, ".blog-studio-build.json") : "";
	PUBLIC_DIR = BLOG_ROOT ? path.join(BLOG_ROOT, "public") : "";
	PAGES_PROJECT = String(pagesProject || "").trim();
	SITE_ORIGIN = String(siteOrigin || "").trim().replace(/\/+$/, "");
	PAGES_ORIGIN = String(pagesOrigin || "").trim().replace(/\/+$/, "");
}
applySettings();

// 工具自己的运行时数据（ROADMAP F）：部署历史，不进博客仓库，gitignore 掉。
export const HISTORY_DIR = path.join(REPO_DIR, "history");
export const HISTORY_FILE = path.join(HISTORY_DIR, "deploy.json");
// Cloudflare API token（ROADMAP C 回滚用）：wrangler 登录态管不到 REST rollback，得单独给。
export const CF_TOKEN_FILE = path.join(REPO_DIR, ".cf-token");

export const HOST = "127.0.0.1";
export const PORT = Number(process.env.BLOG_STUDIO_PORT || 4324);
export const EXT_RE = /\.(md|mdx)$/i;
