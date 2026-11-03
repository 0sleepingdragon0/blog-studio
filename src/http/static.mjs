// 受限静态服务：只伺候 web/ 下的前端资产，MIME 白名单 + 越界拒绝 + no-store。
// no-store,must-revalidate 是 AGENTS.md「改前端刷新即生效」的实物根据，别为了"性能"改成 max-age。
import fs from "node:fs";
import path from "node:path";

import { WEB_DIR } from "../config.mjs";
import { inside } from "../shared/paths.mjs";

// 白名单，只放前端真要用的类型。加一种就得同时加一条 MIME 测试。
const MIME = {
	".html": "text/html; charset=utf-8",
	".css": "text/css; charset=utf-8",
	".mjs": "text/javascript; charset=utf-8",   // 漏了这一条 → 浏览器按文本处理 module → 整个界面白屏，且控制台只有一句 MIME 报错
	".js": "text/javascript; charset=utf-8",
};

export function mimeFor(pathname) {
	return MIME[pathname.toLowerCase().match(/\.[a-z0-9]+$/)?.[0]] ?? null;
}

/** 纯判断，不碰磁盘。三步：切段找 .. → 拼到 WEB_DIR → inside() 复核。
 *  只靠 path.normalize 不够，它会把越界的 .. 折叠掉，越界反而看不出来。
 *  注意先剥前导 /：URL 的 pathname 一定带它，而 win32 的 isAbsolute 连 "/x" 都认成绝对路径，
 *  不剥的话所有正常请求都会被当成越界拒掉（计划里的参考实现就栽在这）。 */
export function resolveStaticPath(pathname) {
	const clean = String(pathname || "").split("?")[0].split("#")[0];
	if (!clean) return null;
	let decoded;
	try { decoded = decodeURIComponent(clean); } catch { return null; }      // 畸形 % 序列直接拒，别让 URIError 冒到顶层
	const rel = decoded.startsWith("/") ? decoded.slice(1) : decoded;
	if (!rel || rel.split(/[\\/]/).some((s) => s === "..")) return null;
	if (path.isAbsolute(rel) || /^[a-z]:/i.test(rel) || rel.startsWith("\\\\")) return null;
	const abs = path.join(WEB_DIR, rel);
	return inside(WEB_DIR, abs) ? abs : null;
}

/** 命中返回 true（响应已写完）；任何一步不满足返回 false，让 http/server.mjs 继续走它原来的 404。 */
export function serveStatic(res, pathname) {
	const abs = resolveStaticPath(pathname);
	if (!abs) return false;
	let stat;
	try { stat = fs.statSync(abs); } catch { return false; }
	if (!stat.isFile()) return false;
	const mime = mimeFor(abs);
	if (!mime) return false;   // 查不到类型就不发，绝不猜
	const buf = fs.readFileSync(abs);
	res.writeHead(200, {
		"Content-Type": mime,
		"Content-Length": buf.length,
		"Cache-Control": "no-store, must-revalidate",
	});
	res.end(buf);
	return true;
}
