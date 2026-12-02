// 路径校验：拼绝对路径 → realpath → 断言仍在博客仓库内。
// AGENTS.md 硬规则 7 的落点——/api/open 是任意外部命令执行的口子，越界判断只有这一份实现。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT, EXT_RE } from "../config.mjs";
import { apiError } from "../http/respond.mjs";

// 惰性规范一次博客根目录，不在模块顶层碰磁盘（config 保持纯常量的前提）。
// 必须连 posts / quarantine 一起从 real 根推：重构前 server.mjs 顶层 realpath 的是 BLOG_ROOT，
// 下游目录是从规范后的根拼出来的。只规范根、拿未规范的 POSTS_DIR 去比，符号链接下正常文章会吃 403。
let REAL = null;
let REAL_KEY = null;
function roots() {
	if (!REAL || REAL_KEY !== BLOG_ROOT) {
		const root = fs.realpathSync(BLOG_ROOT);
		const posts = path.join(root, "src", "content", "posts");
		REAL = { root, posts, quarantine: path.join(posts, "_quarantine"), spec: path.join(root, "src", "content", "spec") };
		REAL_KEY = BLOG_ROOT;
	}
	return REAL;
}

export function inside(rootDir, target) {
	const rel = path.relative(rootDir, target);
	return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

/** 固定页（ROADMAP A2）：src/content/spec/ 下的 .md/.mdx。没有隔离区概念——固定页不下架。 */
export function resolveSpecPage(file) {
	const name = String(file ?? "").trim();
	if (!name) throw apiError(400, "缺少 file 参数");
	if (!EXT_RE.test(name)) throw apiError(400, `只接受 .md / .mdx，收到 ${name}`);
	const { root, spec } = roots();
	const base = name.includes("/") || name.includes("\\") ? root : spec;
	const target = realExisting(path.resolve(base, name), `文件不存在：${name}`);
	if (!inside(root, target)) throw apiError(403, "路径越出了博客仓库");
	if (!inside(spec, target)) throw apiError(403, "这个文件不在 src/content/spec 里");
	if (!fs.statSync(target).isFile()) throw apiError(404, "文件不存在");
	return target;
}

export function resolvePost(file) {
	const name = String(file ?? "").trim();
	if (!name) throw apiError(400, "缺少 file 参数");
	if (!EXT_RE.test(name)) throw apiError(400, `只接受 .md / .mdx，收到 ${name}`);
	const { root, posts, quarantine } = roots();
	const base = name.includes("/") || name.includes("\\") ? root : posts;
	const target = realExisting(path.resolve(base, name), `文件不存在：${name}`);
	if (!inside(root, target)) throw apiError(403, "路径越出了博客仓库");
	if (inside(quarantine, target)) throw apiError(403, "隔离区里的文件不能直接编辑，请先移回");
	if (!inside(posts, target)) throw apiError(403, "这个文件不在 src/content/posts 里");
	if (!fs.statSync(target).isFile()) throw apiError(404, "文件不存在");
	return target;
}

export function realExisting(absPath, notFoundMessage) {
	try {
		return fs.realpathSync(absPath);
	} catch (err) {
		if (err?.code === "ENOENT") throw apiError(404, notFoundMessage);
		throw apiError(400, `这个路径读不出来：${String(err?.message || err)}`);
	}
}

export function resolveAny(file) {
	const name = String(file ?? "").trim();
	if (!name) throw apiError(400, "缺少 file 参数");
	const { root, quarantine } = roots();
	const base = path.isAbsolute(name) ? path.parse(name).root : root;
	const target = realExisting(path.resolve(base, name), `文件不存在：${name}`);
	if (!inside(root, target)) throw apiError(403, "路径越出了博客仓库");
	if (inside(quarantine, target)) throw apiError(403, "隔离区里的文件不通过这里打开");
	if (!fs.statSync(target).isFile()) throw apiError(400, "这不是一个文件");
	return target;
}

export function repoRel(absPath) {
	return path.relative(roots().root, absPath).split(path.sep).join("/");
}

export function slugFromName(name) {
	const base = path.basename(String(name ?? ""));
	const m = EXT_RE.exec(base);
	if (m) {
		const ext = m[1].toLowerCase() === "mdx" ? ".mdx" : ".md";
		return { slug: base.slice(0, base.length - m[0].length), ext, file: base.slice(0, base.length - m[0].length) + ext };
	}
	return { slug: base, ext: ".md", file: `${base}.md` };
}

export function validSlug(slug) {
	if (!/^[a-z0-9][a-z0-9._-]*$/.test(slug)) {
		throw apiError(400, "文件名只能用一个小写字母或数字开头，后接小写字母、数字、点、连字符、下划线");
	}
}
