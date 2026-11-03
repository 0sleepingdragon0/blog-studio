// 文章域的服务层：纯对象进、纯对象出。不 import node 的 http 模块，也不拿 res（依赖规则 2）。
// 错误一律 throw，形状交给 posts/errors.mjs + http/respond.mjs 的 mapError——这一层里没有 sendJson。
// 例外：spec §6 表里没枚举的那几种拒绝（409 已存在、422 自检不过）继续用 apiError(status,msg,extra)，
// 因为它 mapError 出来的 {error} / {error,detail} 和重构前逐字一致，为它们再建一个类是空转。
import fs from "node:fs";
import path from "node:path";

import { POSTS_DIR, QUARANTINE_DIR, EXT_RE } from "../config.mjs";
import { apiError, sha256 } from "../http/respond.mjs";
import {
	parse, isEmptyValue, scalarToText, normalizeIncoming, serialize, DATE_RE,
} from "../content/frontmatter.mjs";
import { applyFields } from "../content/codec.mjs";
import { guard } from "../content/roundtrip.mjs";
import { writeAtomically } from "../content/atomic-write.mjs";
import { FIELDS, FIELD_MAP, FIELD_INDEX } from "./schema.mjs";
import { inside, resolvePost, repoRel, slugFromName, validSlug } from "../shared/paths.mjs";
import {
	UnsupportedStructure, ConflictWrite, Unserializable, RoundTripFailed, ValidationError,
} from "./errors.mjs";

// schema 注入点：codec 不读全局字段表，靠这个参数拿。值全部来自 schema.mjs 的派生物，永不改写。
const POST_CTX = { fields: FIELDS, byKey: FIELD_MAP, index: FIELD_INDEX };

function wordCount(body) {
	const stripped = body.replace(/```[\s\S]*?```/g, " ").replace(/<[^>]+>/g, " ");
	const cjk = (stripped.match(/[\u3400-\u9fff\u3040-\u30ff]/g) || []).length;
	const latin = (
		stripped.replace(/[\u3400-\u9fff\u3040-\u30ff]/g, " ").match(/[A-Za-z0-9][A-Za-z0-9'’.-]*/g) || []
	).length;
	return cjk + latin;
}

export function postSummary(absPath) {
	const text = fs.readFileSync(absPath, "utf8");
	const doc = parse(text);
	const get = (key) => doc.entries.find((e) => e.key === key)?.value;
	const title = get("title");
	return {
		file: repoRel(absPath),
		name: path.basename(absPath),
		title: typeof title === "string" ? title : "",
		published: toDateString(get("published")),
		updated: toDateString(get("updated")),
		draft: Boolean(get("draft")),
		pinned: Boolean(get("pinned")),
		pinnedOrder: typeof get("pinnedOrder") === "number" ? get("pinnedOrder") : null,
		tags: Array.isArray(get("tags")) ? get("tags") : [],
		wordCount: wordCount(doc.body),
		hasImageColor: !isEmptyValue(get("imageColor")),
		imageColor: typeof get("imageColor") === "string" ? get("imageColor") : "",
		parseIssues: doc.bad.length,
	};
}

function toDateString(v) {
	if (typeof v === "string" && DATE_RE.test(v)) return v;
	return null;
}

export function listPostFiles() {
	if (!fs.existsSync(POSTS_DIR)) return [];
	return fs
		.readdirSync(POSTS_DIR, { withFileTypes: true })
		.filter((d) => d.isFile() && EXT_RE.test(d.name))
		.map((d) => path.join(POSTS_DIR, d.name));
}

function today() {
	const d = new Date();
	const p = (n) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export function list() {
	const posts = listPostFiles().map(postSummary);
	return { posts, postsRoot: repoRel(POSTS_DIR) };
}

export function read(file) {
	const abs = resolvePost(file);
	const buf = fs.readFileSync(abs);
	const doc = parse(buf.toString("utf8"));
	const data = {};
	const present = {};
	for (const e of doc.entries) {
		const def = FIELD_MAP.get(e.key);
		if (!def || def.tier !== "internal") {
			data[e.key] = e.value === null ? null : e.value;
			present[e.key] = true;
		}
	}
	return {
		file: repoRel(abs),
		name: path.basename(abs),
		data,
		present,
		rawOrder: doc.entries.map((e) => e.key),
		contentHash: sha256(buf),
		body: doc.body,
		frontmatterIssues: doc.bad.map((b) => `第 ${b.line + 1} 行：${b.text}`),
		fields: FIELDS.map((f) => ({ ...f })),
	};
}

export async function save(payload) {
	const abs = resolvePost(payload.file);
	const buf = fs.readFileSync(abs);
	const currentHash = sha256(buf);
	const doc = parse(buf.toString("utf8"));

	if (doc.hasFrontmatter && doc.bad.length) {
		throw new UnsupportedStructure(doc.bad.map((b) => `第 ${b.line + 1} 行：${b.text}`), currentHash);
	}
	if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
		throw new ConflictWrite(payload.contentHash, currentHash, postSummary(abs));
	}

	const body = typeof payload.body === "string" ? payload.body.replace(/\r\n?/g, "\n") : doc.body;
	// 刻意兼容两种发法（spec §6 明令保留）：data 可以是对象，也可以是 JSON 串。
	const data = payload.data && typeof payload.data === "string" ? JSON.parse(payload.data) : payload.data || {};
	if (typeof data.title !== "string" || data.title.trim() === "") throw new ValidationError("title 不能为空");
	if (!DATE_RE.test(String(data.published ?? ""))) throw new ValidationError("published 必须是 YYYY-MM-DD");

	const result = applyFields(doc, data, body, POST_CTX);
	if (result.problems.length) throw new Unserializable(result.problems, currentHash);
	const gate = guard(doc, result);
	if (!gate.ok) throw new RoundTripFailed(gate, currentHash);

	const oldLines = new Map(doc.entries.map((e) => [e.key, e.line]));
	const changedKeys = result.entries.filter((e) => oldLines.get(e.key) !== e.line).map((e) => e.key);
	const addedKeys = result.entries.filter((e) => !doc.keys.has(e.key)).map((e) => e.key);
	writeAtomically(abs, result.text);
	const newHash = sha256(fs.readFileSync(abs));

	return {
		ok: true,
		file: repoRel(abs),
		contentHash: newHash,
		keysPreserved: result.entries.length,
		cleared: result.cleared,
		changedKeys,
		addedKeys,
		summary: postSummary(abs),
	};
}

/** 草稿转正（ROADMAP A）：draft:false + published/updated 填当天。pinned / pinnedOrder 等其余键
 *  一律不碰——applyFields 只动 data 里给的键。门禁链（坏结构 / contentHash / round-trip）与 save 完全一致。 */
export function promote(payload) {
	const abs = resolvePost(payload.file);
	const buf = fs.readFileSync(abs);
	const currentHash = sha256(buf);
	const doc = parse(buf.toString("utf8"));

	if (doc.hasFrontmatter && doc.bad.length) {
		throw new UnsupportedStructure(doc.bad.map((b) => `第 ${b.line + 1} 行：${b.text}`), currentHash);
	}
	if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
		throw new ConflictWrite(payload.contentHash, currentHash, postSummary(abs));
	}
	const isDraft = Boolean(doc.entries.find((e) => e.key === "draft")?.value);
	if (!isDraft) throw apiError(400, "这篇不是草稿（draft 不是 true），转正只对草稿用——已发布文章的 published 不该被改");

	const result = applyFields(doc, { draft: false, published: today(), updated: today() }, undefined, POST_CTX);
	if (result.problems.length) throw new Unserializable(result.problems, currentHash);
	const gate = guard(doc, result);
	if (!gate.ok) throw new RoundTripFailed(gate, currentHash);

	const oldLines = new Map(doc.entries.map((e) => [e.key, e.line]));
	const changedKeys = result.entries.filter((e) => oldLines.get(e.key) !== e.line).map((e) => e.key);
	writeAtomically(abs, result.text);
	return {
		ok: true,
		file: repoRel(abs),
		contentHash: sha256(fs.readFileSync(abs)),
		keysPreserved: result.entries.length,
		changedKeys,
		summary: postSummary(abs),
	};
}

export function create(payload) {
	const { slug, file } = slugFromName(payload.file);
	validSlug(slug);
	const abs = path.join(POSTS_DIR, file);
	if (fs.existsSync(abs)) throw apiError(409, `${repoRel(abs)} 已经存在`);
	if (fs.existsSync(path.join(QUARANTINE_DIR, file)))
		throw apiError(409, "隔离区里有同名文件，先改名或把它移回来");

	const data = payload.data || {};
	if (data.published !== undefined && !DATE_RE.test(String(data.published ?? ""))) {
		throw new ValidationError(`published 必须是 YYYY-MM-DD，收到 ${JSON.stringify(data.published)}`);
	}
	const body = typeof payload.body === "string" ? payload.body.replace(/\r\n?/g, "\n") : "";
	const start = {
		title: String(data.title ?? "").trim(),
		published: data.published === undefined ? today() : data.published,
		updated: null,
		draft: false,
		description: String(data.description ?? "").trim(),
		aiSummary: "",
		aiPolished: false,
		image: String(data.image ?? "").trim(),
		imageColor: String(data.imageColor ?? "").trim(),
		tags: normalizeIncoming(FIELD_MAP.get("tags"), data.tags ?? ""),
		category: String(data.category ?? "").trim(),
		lang: String(data.lang ?? "zh-CN").trim(),
		pinned: false,
		pinnedOrder: null,
		author: String(data.author ?? "darknight").trim(),
		sourceLink: "",
		licenseName: String(data.licenseName ?? "CC BY-NC-SA 4.0").trim(),
		licenseUrl: String(data.licenseUrl ?? "https://creativecommons.org/licenses/by-nc-sa/4.0/").trim(),
		comment: false,
		password: "",
		passwordHint: "",
	};
	if (start.title === "") throw new ValidationError("新建文章要有 title");

	const entries = [];
	for (const def of FIELDS) {
		if (def.tier === "internal") continue;
		const value = start[def.key];
		if (def.omitEmpty && isEmptyValue(value)) continue;
		const text = scalarToText(def, value, null);
		if (text === null) throw apiError(422, `${def.key} 的值序列化不了：${JSON.stringify(value)}`);
		entries.push({ key: def.key, value, line: `${def.key}: ${text}` });
	}
	const result = {
		text: serialize(entries, body.trim() === "" ? "\n" : `\n${body.replace(/\n+$/, "")}\n`, "\n"),
		entries,
		cleared: [],
		problems: [],
	};
	const gate = guard({ entries: [], keys: new Set(), bad: [] }, result);
	if (!gate.ok) {
		throw apiError(422, `新文件的 frontmatter 自检不通过：${gate.reason}`, gate.detail);
	}

	fs.mkdirSync(POSTS_DIR, { recursive: true });
	writeAtomically(abs, result.text);
	return {
		ok: true,
		file: repoRel(abs),
		summary: postSummary(abs),
		contentHash: sha256(fs.readFileSync(abs)),
	};
}

export function quarantine(payload) {
	const abs = resolvePost(payload.file);
	const name = path.basename(abs);
	const target = path.join(QUARANTINE_DIR, name);
	fs.mkdirSync(QUARANTINE_DIR, { recursive: true });
	if (fs.existsSync(target)) throw apiError(409, `隔离区里已经有 ${name}`);
	fs.renameSync(abs, target);
	return {
		ok: true,
		from: repoRel(abs),
		to: repoRel(target),
		note: "Astro 不构建下划线开头的目录，移过去即下线",
	};
}

export function restore(payload) {
	const name = path.basename(String(payload.file ?? ""));
	if (!EXT_RE.test(name)) throw new ValidationError("只处理 .md / .mdx");
	const from = path.join(QUARANTINE_DIR, name);
	const to = path.join(POSTS_DIR, name);
	if (!fs.existsSync(from)) throw apiError(404, "隔离区里没有这个文件");
	if (fs.existsSync(to)) throw apiError(409, "posts 目录下已有同名文件");
	const realFrom = fs.realpathSync(from);
	if (!inside(QUARANTINE_DIR, realFrom)) throw apiError(403, "路径越界");
	fs.renameSync(realFrom, to);
	return { ok: true, file: repoRel(to), summary: postSummary(to) };
}

export function listQuarantine() {
	if (!fs.existsSync(QUARANTINE_DIR)) return { files: [] };
	const files = fs
		.readdirSync(QUARANTINE_DIR)
		.filter((f) => EXT_RE.test(f) && fs.statSync(path.join(QUARANTINE_DIR, f)).isFile())
		.map((f) => repoRel(path.join(QUARANTINE_DIR, f)));
	return { files };
}
