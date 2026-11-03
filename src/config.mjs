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
export const DIST_DIR = path.join(BLOG_ROOT, "dist");
export const BUILD_MARK = path.join(DIST_DIR, ".blog-studio-build.json");
export const PUBLIC_DIR = path.join(BLOG_ROOT, "public");

export const HOST = "127.0.0.1";
export const PORT = Number(process.env.BLOG_STUDIO_PORT || 4324);
export const PAGES_PROJECT = "darknight";
export const EXT_RE = /\.(md|mdx)$/i;
