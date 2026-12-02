// 借 blog/node_modules/katex/dist 的只读静态服务。和 static.mjs 同一套越界规则：
// 剥前缀 → decode → 拒 .. / 绝对路径 / 盘符 → inside() → realpath 后再 inside() 一次。
// MIME 只放 katex 真正会请求的 5 类；no-store 保持"刷新即生效"。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT } from "../config.mjs";
import { inside } from "../shared/paths.mjs";

const PREFIX = "/vendor/katex/";
const MIME = {
	".js": "text/javascript; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".woff2": "font/woff2",
	".woff": "font/woff",
	".ttf": "font/ttf",
};

export function vendorMime(rel) {
	return MIME[path.extname(String(rel)).toLowerCase()] ?? null;
}

export function resolveVendorPath(pathname) {
	const clean = String(pathname || "").split("?")[0].split("#")[0];
	if (!clean.startsWith(PREFIX) || !BLOG_ROOT) return null;
	const KATEX_DIST = path.join(BLOG_ROOT, "node_modules", "katex", "dist");
	let decoded;
	try {
		decoded = decodeURIComponent(clean.slice(PREFIX.length));
	} catch {
		return null;
	}
	if (!decoded || decoded.split(/[\\/]/).some((s) => s === "..")) return null;
	if (path.isAbsolute(decoded) || /^[a-z]:/i.test(decoded) || decoded.startsWith("\\\\")) return null;
	const abs = path.join(KATEX_DIST, decoded);
	if (!inside(KATEX_DIST, abs)) return null;
	let real;
	try {
		real = fs.realpathSync(abs);
	} catch {
		return abs; // 不存在的文件交给 serveVendor 的 statSync 拒掉
	}
	// pnpm 的 node_modules 是符号链接：dist 根的 realpath 落在 .pnpm 下，
	// 只 realpath 文件不 realpath 根，正常资产会被误判越界。
	let realDist;
	try {
		realDist = fs.realpathSync(KATEX_DIST);
	} catch {
		return null;
	}
	return inside(realDist, real) ? real : null;
}

export function serveVendor(res, pathname) {
	const abs = resolveVendorPath(pathname);
	if (!abs) return false;
	let stat;
	try {
		stat = fs.statSync(abs);
	} catch {
		return false;
	}
	if (!stat.isFile()) return false;
	const mime = vendorMime(abs);
	if (!mime) return false;
	const buf = fs.readFileSync(abs);
	res.writeHead(200, {
		"Content-Type": mime,
		"Content-Length": buf.length,
		"Cache-Control": "no-store, must-revalidate",
	});
	res.end(buf);
	return true;
}
