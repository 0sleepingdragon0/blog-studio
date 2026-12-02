// 通用配置手术台（ROADMAP E 的全文件版）：src/config/*.ts 里第一个
// `export const X = { ... }` 对象字面量的顶层标量。只认 `= {` 直接跟花括号的形状；
// 函数调用（navBarConfig）/ 数组（friendsConfig）/ re-export（index.ts）一律只读兜底，
// 界面给"在编辑器里打开"。块外字节一个都不碰（applyValues 只替换值区间）。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT } from "../config.mjs";
import { apiError, sha256 } from "../http/respond.mjs";
import { ConflictWrite } from "../posts/errors.mjs";
import { applyValues, editableFields, parseObjectFile, readonlyKeys, verifyValues } from "./codec-util.mjs";

const CONFIG_REL = "src/config";
const NAME_RE = /^[A-Za-z0-9_.-]+\.ts$/;
// 类型注解里不许出现 `=`（含默认值 / 复杂泛型），认不出就走只读兜底，绝不猜
const DECL_RE = /export\s+const\s+([A-Za-z_$][\w$]*)\s*(?::[^=\n]*)?=\s*\{/;

export function listConfigFiles() {
	return fs
		.readdirSync(path.join(BLOG_ROOT, CONFIG_REL))
		.filter((name) => NAME_RE.test(name))
		.sort()
		.map((name) => `${CONFIG_REL}/${name}`);
}

export function resolveConfigPath(file) {
	const name = typeof file === "string" && file.startsWith(`${CONFIG_REL}/`) ? file.slice(CONFIG_REL.length + 1) : "";
	if (!NAME_RE.test(name)) throw apiError(400, `只支持 ${CONFIG_REL}/ 下的 .ts 文件：${file}`);
	const abs = path.join(BLOG_ROOT, CONFIG_REL, name);
	let real;
	try {
		real = fs.realpathSync(abs);
	} catch {
		throw apiError(404, `没有这个文件：${file}`);
	}
	if (!real.startsWith(fs.realpathSync(BLOG_ROOT) + path.sep)) throw apiError(400, `路径越界：${file}`);
	return real;
}

function discover(text) {
	const m = DECL_RE.exec(text);
	return m ? { decl: m[0], name: m[1] } : null;
}

/** 只读兜底：返回 { reason } 或 { parsed, name, decl }。 */
export function parseConfigText(text) {
	const found = discover(text);
	if (!found) return { reason: "没有找到 `export const X = { ... }` 形状的对象字面量（可能是函数调用 / 数组 / re-export 文件）" };
	try {
		const parsed = parseObjectFile(text, found.decl);
		if (!parsed.fields.length) return { reason: "对象里没有认出顶层键（缩进不是单个 tab？），只读" };
		return { parsed, name: found.name, decl: found.decl };
	} catch (err) {
		return { reason: `解析失败：${err.message}` };
	}
}

export function getConfigFile(file) {
	const abs = resolveConfigPath(file);
	const buf = fs.readFileSync(abs);
	const text = buf.toString("utf8");
	const out = { file, contentHash: sha256(buf) };
	const r = parseConfigText(text);
	if (r.reason) return { ...out, editable: [], readonly: [], reason: r.reason };
	return { ...out, declName: r.name, editable: editableFields(r.parsed), readonly: readonlyKeys(r.parsed) };
}

export function saveConfigFile(payload) {
	const file = payload.file;
	const abs = resolveConfigPath(file);
	const values = payload.values && typeof payload.values === "object" ? payload.values : {};
	if (!Object.keys(values).length) throw apiError(400, "没有要改的键");
	const buf = fs.readFileSync(abs);
	const currentHash = sha256(buf);
	if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
		throw new ConflictWrite(payload.contentHash, currentHash, { file });
	}
	const before = buf.toString("utf8");
	const r = parseConfigText(before);
	if (r.reason) throw apiError(422, `${file} 不可编辑：${r.reason}`);
	const after = applyValues(r.parsed, values);
	const gate = verifyValues(before, after, values, r.decl);
	if (!gate.ok) throw apiError(422, `${file} 的 round-trip 检查不通过：${gate.reason}`, gate.detail);
	fs.writeFileSync(abs, after, "utf8");
	return { ok: true, file, changed: Object.keys(values), contentHash: sha256(fs.readFileSync(abs)) };
}
