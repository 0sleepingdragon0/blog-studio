// src/config.mjs —— 纯常量。顶层不许有 fs / 网络 / spawn / process.exit。
// 校验博客目录存在是 main.mjs 的 preflight() 的活，不是这里的。
import path from "node:path";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_DIR = path.join(HERE, "..");
export const WEB_DIR = path.join(REPO_DIR, "web");

export const BLOG_ROOT = process.env.BLOG_ROOT || "D:\\服务器测试\\blog";
export const POSTS_DIR = path.join(BLOG_ROOT, "src", "content", "posts");
export const QUARANTINE_DIR = path.join(POSTS_DIR, "_quarantine");
export const SPEC_DIR = path.join(BLOG_ROOT, "src", "content", "spec");
export const DIST_DIR = path.join(BLOG_ROOT, "dist");
export const BUILD_MARK = path.join(DIST_DIR, ".blog-studio-build.json");
export const PUBLIC_DIR = path.join(BLOG_ROOT, "public");
// 工具自己的运行时数据（ROADMAP F）：部署历史，不进博客仓库，gitignore 掉。
export const HISTORY_DIR = path.join(REPO_DIR, "history");
export const HISTORY_FILE = path.join(HISTORY_DIR, "deploy.json");
// Cloudflare API token（ROADMAP C 回滚用）：wrangler 登录态管不到 REST rollback，得单独给。
export const CF_TOKEN_FILE = path.join(REPO_DIR, ".cf-token");

export const HOST = "127.0.0.1";
export const PORT = Number(process.env.BLOG_STUDIO_PORT || 4324);
export const PAGES_PROJECT = "darknight";
// 站点对外地址：域名那层挂着 Cloudflare 托管规则，Pages 别名绕过域名直接看构建产物本身
// ——收录体检必须两个都打（实测 2026-12-02：域名 robots.txt 2762 B、别名 86 B）。
export const SITE_ORIGIN = "https://darknight.website";
export const PAGES_ORIGIN = "https://darknight-alp.pages.dev";
export const EXT_RE = /\.(md|mdx)$/i;
