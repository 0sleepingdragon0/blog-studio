// 本机设置：blog-studio.local.json（仓库根，gitignore 掉）。公开仓库里不带任何人的路径。
// 环境变量 BLOG_ROOT 优先级最高（方便 CI / 临时换库）；BLOG_STUDIO_SETTINGS 可整体换设置文件（测试用）。
import fs from "node:fs";
import path from "node:path";

import { REPO_DIR, applySettings } from "../config.mjs";
import { apiError } from "../http/respond.mjs";

export const SETTINGS_FILE = process.env.BLOG_STUDIO_SETTINGS || path.join(REPO_DIR, "blog-studio.local.json");

function cleanPath(input) {
	return String(input ?? "").trim().replace(/^"(.*)"$/, "$1").trim();
}

/** 目录必须真实存在，且看起来是本工具认的博客仓库（含 src/content/posts/）。
 *  返回 realpath，符号链接/短路径统一成真实路径再存盘。 */
export function checkBlogRoot(input) {
	const raw = cleanPath(input);
	if (!raw) return { ok: false, error: "还没选博客仓库目录" };
	let abs;
	try {
		abs = path.resolve(raw);
	} catch {
		return { ok: false, error: `路径不合法：${raw}` };
	}
	let real;
	try {
		real = fs.realpathSync(abs);
	} catch {
		return { ok: false, error: `目录不存在：${abs}` };
	}
	if (!fs.statSync(real).isDirectory()) return { ok: false, error: `这不是目录：${real}` };
	const posts = path.join(real, "src", "content", "posts");
	if (!fs.existsSync(posts) || !fs.statSync(posts).isDirectory()) {
		return { ok: false, error: `这不是博客仓库（缺 src/content/posts/）：${real}` };
	}
	return { ok: true, root: real };
}

/** 站点地址只要协议 + 域名（可带端口），不要路径/查询串；空字符串合法（表示还没配）。 */
export function checkOrigin(input, label) {
	const raw = String(input ?? "").trim().replace(/\/+$/, "");
	if (!raw) return { ok: true, value: "" };
	let u;
	try {
		u = new URL(raw);
	} catch {
		return { ok: false, error: `${label} 不是合法 URL：${raw}` };
	}
	if (u.protocol !== "http:" && u.protocol !== "https:") return { ok: false, error: `${label} 只接受 http / https` };
	if (u.pathname !== "/" || u.search || u.hash || u.username || u.password) {
		return { ok: false, error: `${label} 只要协议 + 域名（可带端口），不要路径、参数或账号信息` };
	}
	return { ok: true, value: u.origin };
}

export function checkProjectName(input) {
	const raw = String(input ?? "").trim();
	if (!raw) return { ok: true, value: "" };
	if (!/^[a-z0-9][a-z0-9-]{0,57}$/.test(raw)) {
		return { ok: false, error: "Pages 项目名只能用小写字母 / 数字 / 连字符，字母或数字开头（最长 58）" };
	}
	return { ok: true, value: raw };
}

/** 读设置文件；不存在返回 {}，坏 JSON 抛错（启动时由 resolveSettings 兜成 setup 页上的提示）。 */
export function readSettingsFile() {
	let text;
	try {
		text = fs.readFileSync(SETTINGS_FILE, "utf8");
	} catch (err) {
		if (err?.code === "ENOENT") return {};
		throw new Error(`设置文件读不出来：${SETTINGS_FILE}（${String(err?.message || err)}）`);
	}
	let parsed;
	try {
		parsed = JSON.parse(text);
	} catch (err) {
		throw new Error(`设置文件不是合法 JSON：${SETTINGS_FILE}（${String(err?.message || err)}）`);
	}
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
		throw new Error(`设置文件顶层要是对象：${SETTINGS_FILE}`);
	}
	const out = {};
	for (const key of ["blogRoot", "pagesProject", "siteOrigin", "pagesOrigin"]) {
		if (typeof parsed[key] === "string") out[key] = parsed[key];
	}
	return out;
}

/** 把设置文件 + BLOG_ROOT 环境变量合成一份完整状态，并校验博客目录。
 *  不写盘、不抛——调用方（启动流程 / GET /api/setup）自己决定怎么显示 error。 */
export function resolveSettings() {
	let file = {};
	let error = null;
	try {
		file = readSettingsFile();
	} catch (err) {
		error = String(err?.message || err);
	}
	const envRoot = cleanPath(process.env.BLOG_ROOT);
	const blogRoot = envRoot || file.blogRoot || "";
	const state = {
		settingsFile: SETTINGS_FILE,
		envOverride: Boolean(envRoot),
		blogRoot,
		pagesProject: file.pagesProject || "",
		siteOrigin: file.siteOrigin || "",
		pagesOrigin: file.pagesOrigin || "",
		error,
		valid: checkBlogRoot(blogRoot),
	};
	return state;
}

/** 把状态灌进 config 的 live binding。main 启动与保存设置后各调一次。 */
export function applyResolved(state) {
	applySettings({
		blogRoot: state.blogRoot,
		pagesProject: state.pagesProject,
		siteOrigin: state.siteOrigin,
		pagesOrigin: state.pagesOrigin,
	});
	return state;
}

export function loadAndApply() {
	return applyResolved(resolveSettings());
}

/** 校验并写入设置文件。返回落盘后的状态（含环境变量覆盖后的真实生效值）。
 *  blogRoot 始终存真实路径；站点三项可空。 */
export function saveSettings(values = {}) {
	const root = checkBlogRoot(values.blogRoot);
	if (!root.ok) throw apiError(400, root.error);
	const project = checkProjectName(values.pagesProject);
	if (!project.ok) throw apiError(400, project.error);
	const site = checkOrigin(values.siteOrigin, "站点域名");
	if (!site.ok) throw apiError(400, site.error);
	const pages = checkOrigin(values.pagesOrigin, "Pages 别名");
	if (!pages.ok) throw apiError(400, pages.error);

	const payload = {
		blogRoot: root.root,
		pagesProject: project.value,
		siteOrigin: site.value,
		pagesOrigin: pages.value,
	};
	const tmp = `${SETTINGS_FILE}.${process.pid}.tmp`;
	fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
	fs.writeFileSync(tmp, `${JSON.stringify(payload, null, 2)}\n`, "utf8");
	fs.renameSync(tmp, SETTINGS_FILE);
	return loadAndApply();
}
