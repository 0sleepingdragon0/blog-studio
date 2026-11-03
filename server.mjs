#!/usr/bin/env node
// blog-studio —— 零 npm 依赖的博客写作 / 部署工具后端。只监听 127.0.0.1。
// 真相在磁盘上的 .md 里，这里没有数据库。

import http from "node:http";
import net from "node:net";
import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const WEB_DIR = path.join(HERE, "web");

const BLOG_ROOT = fs.realpathSync(process.env.BLOG_ROOT || "D:\\服务器测试\\blog");
const POSTS_DIR = path.join(BLOG_ROOT, "src", "content", "posts");
const QUARANTINE_DIR = path.join(POSTS_DIR, "_quarantine");
const DIST_DIR = path.join(BLOG_ROOT, "dist");
const BUILD_MARK = path.join(DIST_DIR, ".blog-studio-build.json");
const PUBLIC_DIR = path.join(BLOG_ROOT, "public");

const HOST = "127.0.0.1";
const PORT = Number(process.env.BLOG_STUDIO_PORT || 4324);
const PAGES_PROJECT = "darknight";

const EXT_RE = /\.(md|mdx)$/i;

// ---------------------------------------------------------------------------
// 1. 字段表：src/content.config.ts 的 25 个字段，一个不多一个不少
//    tier: core(常改 9) / more(偶尔 12) / internal(绝不碰 4)
// ---------------------------------------------------------------------------

const FIELDS = [
	{ key: "title", label: "标题", kind: "string", tier: "core", required: true },
	{ key: "published", label: "发布日期", kind: "date", tier: "core", required: true },
	{
		key: "updated",
		label: "更新日期",
		kind: "date",
		tier: "more",
		omitEmpty: true,
	},
	{ key: "draft", label: "草稿", kind: "bool", tier: "core", def: false },
	{ key: "description", label: "摘要", kind: "string", tier: "core", def: "" },
	{ key: "aiSummary", label: "AI 摘要", kind: "string", tier: "more", def: "" },
	{ key: "aiPolished", label: "AI 润色过", kind: "bool", tier: "more", def: true },
	{ key: "image", label: "配图", kind: "string", tier: "core", def: "" },
	{ key: "imageColor", label: "取色", kind: "string", tier: "core", def: "" },
	{ key: "tags", label: "标签", kind: "list", tier: "core", def: [] },
	{ key: "category", label: "分类", kind: "string", tier: "core", def: "" },
	{ key: "lang", label: "语言", kind: "string", tier: "more", def: "" },
	{ key: "pinned", label: "置顶", kind: "bool", tier: "core", def: false },
	{
		key: "pinnedOrder",
		label: "置顶顺序",
		kind: "number",
		tier: "more",
		omitEmpty: true,
	},
	{ key: "author", label: "作者", kind: "string", tier: "more", def: "" },
	{ key: "sourceLink", label: "原文地址", kind: "string", tier: "more", def: "" },
	{ key: "licenseName", label: "许可名", kind: "string", tier: "more", def: "" },
	{ key: "licenseUrl", label: "许可地址", kind: "string", tier: "more", def: "" },
	{ key: "comment", label: "评论区", kind: "bool", tier: "more", def: true, newDef: false },
	{ key: "password", label: "访问密码", kind: "string", tier: "more", def: "" },
	{ key: "passwordHint", label: "密码提示", kind: "string", tier: "more", def: "" },
	{ key: "prevTitle", label: "prevTitle", kind: "string", tier: "internal", def: "" },
	{ key: "prevSlug", label: "prevSlug", kind: "string", tier: "internal", def: "" },
	{ key: "nextTitle", label: "nextTitle", kind: "string", tier: "internal", def: "" },
	{ key: "nextSlug", label: "nextSlug", kind: "string", tier: "internal", def: "" },
];

const FIELD_MAP = new Map(FIELDS.map((f) => [f.key, f]));
const FIELD_INDEX = new Map(FIELDS.map((f, i) => [f.key, i]));

// ---------------------------------------------------------------------------
// 2. frontmatter：解析 / 序列化 / round-trip 门禁
//    只支持标量、带引号字符串、布尔、单行数组、YYYY-MM-DD。解析不了就拒写。
// ---------------------------------------------------------------------------

const KEY_LINE_RE = /^([A-Za-z_][A-Za-z0-9_-]*):(?:[ \t](.*))?$/;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER_RE = /^-?\d+(\.\d+)?$/;
const UNSUPPORTED_START = ["|", ">", "&", "*"];

function unquote(text) {
	const q = text[0];
	let i = 1;
	while (i < text.length) {
		const c = text[i];
		if (q === '"' && c === "\\") {
			i += 2;
			continue;
		}
		if (q === "'" && c === "'" && text[i + 1] === "'") {
			i += 2;
			continue;
		}
		if (c === q) {
			const rest = text.slice(i + 1);
			if (rest.trim() !== "") return null;
			let inner = text.slice(1, i);
			if (q === '"') {
				inner = inner
					.replace(/\\(["\\])/g, "$1")
					.replace(/\\n/g, "\n")
					.replace(/\\t/g, "\t")
					.replace(/\\r/g, "\r");
			} else {
				inner = inner.replace(/''/g, "'");
			}
			return { value: inner, quote: q };
		}
		i++;
	}
	return null;
}

function decodeInlineItem(s) {
	if (s === "") return null;
	if (s[0] === '"' || s[0] === "'") {
		const u = unquote(s);
		return u ? u.value : null;
	}
	if (/[[\]{}]/.test(s)) return null;
	return s;
}

function splitListItems(inner) {
	if (inner.trim() === "") return [];
	const items = [];
	let buf = "";
	let quote = null;
	for (const c of inner) {
		if (quote) {
			buf += c;
			if (c === quote) quote = null;
			continue;
		}
		if (c === '"' || c === "'") {
			quote = c;
			buf += c;
			continue;
		}
		if (c === ",") {
			items.push(buf.trim());
			buf = "";
			continue;
		}
		buf += c;
	}
	items.push(buf.trim());
	return items;
}

/** 一行 `key: value` 的值部分 → { value } 或 { bad } */
function decodeValue(raw) {
	const s = (raw ?? "").trim();
	if (s === "") return { value: "", kindHint: "empty" };
	if (UNSUPPORTED_START.includes(s[0])) {
		return { bad: "多行标量 / 锚点 / 别名不在支持的 YAML 子集里" };
	}
	if (s[0] === '"' || s[0] === "'") {
		const u = unquote(s);
		if (!u) return { bad: "引号不配对或引号后还有内容" };
		return { value: u.value, quote: u.quote };
	}
	if (s === "true" || s === "false") return { value: s === "true" };
	if (s === "null" || s === "~") return { value: null };
	if (s.startsWith("[")) {
		if (!s.endsWith("]")) return { bad: "数组没闭合" };
		const inner = s.slice(1, -1);
		if (/[[\]{}]/.test(inner)) return { bad: "数组里有嵌套结构" };
		const items = splitListItems(inner).map((it) => decodeInlineItem(it));
		if (items.some((it) => it === null)) return { bad: "数组项解析不了" };
		return { value: items };
	}
	if (DATE_RE.test(s)) return { value: s, date: true };
	if (NUMBER_RE.test(s)) return { value: Number(s), number: true };
	if (s[0] === "{") return { bad: "嵌套对象不在支持的 YAML 子集里" };
	return { value: s };
}

function docEndsHere(line) {
	return line === "---" || line === "...";
}

/** 整篇 .md → 可逐字回放的文档结构 */
function parseDoc(text) {
	const hadCr = /\r\n/.test(text);
	const eol = hadCr ? "\r\n" : "\n";
	const normalized = hadCr ? text.replace(/\r\n/g, "\n") : text;
	const lines = normalized.split("\n");

	const doc = {
		eol,
		hasFrontmatter: false,
		entries: [],
		keys: new Set(),
		body: normalized,
		bad: [],
	};
	if (lines[0] !== "---") return doc;

	let close = -1;
	for (let i = 1; i < lines.length; i++) {
		if (docEndsHere(lines[i])) {
			close = i;
			break;
		}
	}
	if (close === -1) {
		doc.bad.push({ line: 0, text: "frontmatter 没有闭合的 ---" });
		return doc;
	}

	doc.hasFrontmatter = true;
	doc.body = lines.slice(close + 1).join("\n");
	for (let i = 1; i < close; i++) {
		const raw = lines[i];
		if (raw.trim() === "") {
			doc.bad.push({ line: i, text: "frontmatter 里有空行，重写会丢排版" });
			continue;
		}
		const m = KEY_LINE_RE.exec(raw);
		if (!m) {
			doc.bad.push({ line: i, text: raw });
			continue;
		}
		const key = m[1];
		const decoded = decodeValue(m[2]);
		if (decoded.bad) {
			doc.bad.push({ line: i, text: `${key}: ${decoded.bad}` });
			continue;
		}
		if (doc.keys.has(key)) {
			doc.bad.push({ line: i, text: `键 ${key} 重复` });
			continue;
		}
		doc.keys.add(key);
		doc.entries.push({ key, value: decoded.value, line: raw });
	}
	return doc;
}

function isEmptyValue(v) {
	if (v === null || v === undefined) return true;
	if (typeof v === "string") return v === "";
	if (Array.isArray(v)) return v.length === 0;
	return false;
}

function sameValue(a, b) {
	return normalizeForCompare(a) === normalizeForCompare(b);
}

function normalizeForCompare(v) {
	if (v === null || v === undefined) return "s:";
	if (Array.isArray(v)) return `l:${v.map((x) => String(x)).join("\u0000")}`;
	if (typeof v === "boolean") return v ? "b:1" : "b:0";
	if (typeof v === "number") return `n:${v}`;
	return `s:${String(v)}`;
}

function needsQuote(s) {
	if (s === "") return true;
	if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(s)) return true;
	if (/\s#/.test(s)) return true;
	if (/:(\s|$)/.test(s)) return true;
	if (/^\s|\s$/.test(s)) return true;
	if (/^(true|false|null|~|yes|no|on|off|True|False|Null)$/i.test(s)) return true;
	if (DATE_RE.test(s) || NUMBER_RE.test(s)) return true;
	return false;
}

function quoteString(s, quote = '"') {
	if (/\n|\r/.test(s)) return null;
	const value = s.replace(/\n/g, "\\n");
	if (quote === "'") {
		if (/[\n\r]/.test(value)) return null;
		return `'${value.replace(/'/g, "''")}'`;
	}
	return `"${value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
}

function scalarToText(def, value, original) {
	if (def) {
		switch (def.kind) {
			case "bool":
				if (typeof value !== "boolean") return null;
				return String(value);
			case "date": {
				const s = String(value ?? "").trim();
				if (!DATE_RE.test(s)) return null;
				return s;
			}
			case "number": {
				if (typeof value !== "number" || !Number.isFinite(value)) return null;
				return String(value);
			}
			case "list": {
				if (!Array.isArray(value)) return null;
				const items = value.map((it) => {
					const s = String(it ?? "");
					return needsQuote(s) ? quoteString(s, '"') : s;
				});
				if (items.some((it) => it === null)) return null;
				return items.length === 0 ? "[]" : `[${items.join(", ")}]`;
			}
			default: {
				if (value === null) return "null";
				if (typeof value === "boolean" || typeof value === "number") return null;
				const s = String(value);
				if (/\n|\r/.test(s)) return null;
				if (!needsQuote(s)) return s;
				return quoteString(s, original?.quote === "'" ? "'" : '"');
			}
		}
	}
	const probe = decodeValue(String(value));
	if (probe.bad) return null;
	if (typeof value === "boolean" || typeof value === "number") return String(value);
	if (Array.isArray(value)) return scalarToText({ kind: "list" }, value, original);
	if (value === null) return "null";
	const s = String(value);
	if (/\n|\r/.test(s)) return null;
	return needsQuote(s) ? quoteString(s, original?.quote) : s;
}

function normalizeIncoming(def, raw) {
	if (raw === undefined) return undefined;
	if (def.kind === "bool") return Boolean(raw);
	if (def.kind === "number") {
		if (raw === "" || raw === null) return null;
		const n = Number(raw);
		return Number.isFinite(n) ? n : null;
	}
	if (def.kind === "date") {
		const s = String(raw ?? "").trim();
		return s === "" ? null : s;
	}
	if (def.kind === "list") {
		if (Array.isArray(raw)) return raw.map((x) => String(x ?? "").trim()).filter((x) => x !== "");
		const s = String(raw ?? "");
		return s
			.split(/[,，]/)
			.map((x) => x.trim())
			.filter((x) => x !== "");
	}
	if (raw === null) return "";
	return String(raw);
}

function entriesToText(entries, body, eol) {
	const head = ["---", ...entries.map((e) => e.line), "---"];
	return head.join(eol) + eol + body.split("\n").join(eol);
}

/** 把表单值合进磁盘上那份：没动的键原样带走，动过的键重新编码 */
function applyFields(doc, data, body) {
	const cleared = [];
	const problems = [];
	const out = [];
	const byKey = new Map();

	for (const e of doc.entries) {
		byKey.set(e.key, e);
		const def = FIELD_MAP.get(e.key);
		if (!def || def.tier === "internal" || !(e.key in data)) {
			out.push({ ...e });
			continue;
		}
		const want = normalizeIncoming(def, data[e.key]);
		if (sameValue(want, e.value)) {
			out.push({ ...e });
			continue;
		}
		if (def.omitEmpty && isEmptyValue(want)) {
			cleared.push(e.key);
			continue;
		}
		const text = scalarToText(def, want, e);
		if (text === null) {
			problems.push(`${def.key}: 这个值序列化不了（${JSON.stringify(want)}）`);
			out.push({ ...e });
			continue;
		}
		out.push({ key: e.key, value: want, line: `${def.key}: ${text}` });
	}

	for (const def of FIELDS) {
		if (def.tier !== "core" && def.tier !== "more") continue;
		if (byKey.has(def.key) || !(def.key in data)) continue;
		const want = normalizeIncoming(def, data[def.key]);
		if (isEmptyValue(want)) continue;
		if (sameValue(want, def.def ?? (def.kind === "list" ? [] : ""))) continue;
		const text = scalarToText(def, want, null);
		if (text === null) {
			problems.push(`${def.key}: 新值序列化不了（${JSON.stringify(want)}）`);
			continue;
		}
		const entry = { key: def.key, value: want, line: `${def.key}: ${text}` };
		const at = out.findIndex((e) => (FIELD_INDEX.has(e.key) ? FIELD_INDEX.get(e.key) : 999) > FIELD_INDEX.get(def.key));
		if (at === -1) out.push(entry);
		else out.splice(at, 0, entry);
	}

	const nextBody = body === undefined ? doc.body : body;
	return { text: entriesToText(out, nextBody, doc.eol), entries: out, cleared, problems };
}

/** §5.2 的门禁：即将写出的文本再解析一遍，键必须是载入那一份的超集，且每个值能原样读回来 */
function roundTripCheck(doc, result) {
	const reparsed = parseDoc(result.text);
	if (reparsed.bad.length) {
		return {
			ok: false,
			reason: "写出的文本自己解析不回去",
			detail: reparsed.bad.map((b) => `第 ${b.line + 1} 行：${b.text}`),
		};
	}
	const clearedSet = new Set(result.cleared);
	const missing = [];
	for (const e of doc.entries) {
		if (clearedSet.has(e.key)) continue;
		if (!reparsed.keys.has(e.key)) missing.push(e.key);
	}
	if (missing.length) {
		return {
			ok: false,
			reason: "会丢掉这些键",
			detail: missing.map((k) => `${k}: 载入时有、写出后没有`),
		};
	}
	const mismatched = [];
	for (const e of result.entries) {
		const back = reparsed.entries.find((r) => r.key === e.key);
		if (!back) {
			mismatched.push(`${e.key}: 写出后读不回来`);
			continue;
		}
		if (!sameValue(decodeComparable(e.value), decodeComparable(back.value))) {
			mismatched.push(`${e.key}: 期望 ${JSON.stringify(e.value)}，读回 ${JSON.stringify(back.value)}`);
		}
	}
	if (mismatched.length) return { ok: false, reason: "写出的值和读回的值不一致", detail: mismatched };
	return { ok: true, keys: result.entries.length };
}

function decodeComparable(v) {
	if (v === null || v === undefined) return "";
	return v;
}

// ---------------------------------------------------------------------------
// 3. 路径校验：拼绝对路径 → realpath → 断言仍在 BLOG_ROOT 内
// ---------------------------------------------------------------------------

function inside(rootDir, target) {
	const rel = path.relative(rootDir, target);
	return rel === "" || (!rel.startsWith("..") && !path.isAbsolute(rel));
}

function resolvePost(file) {
	const name = String(file ?? "").trim();
	if (!name) throw apiError(400, "缺少 file 参数");
	if (!EXT_RE.test(name)) throw apiError(400, `只接受 .md / .mdx，收到 ${name}`);
	const base = name.includes("/") || name.includes("\\") ? BLOG_ROOT : POSTS_DIR;
	const target = realExisting(path.resolve(base, name), `文件不存在：${name}`);
	if (!inside(BLOG_ROOT, target)) throw apiError(403, "路径越出了博客仓库");
	if (inside(QUARANTINE_DIR, target)) throw apiError(403, "隔离区里的文件不能直接编辑，请先移回");
	if (!inside(POSTS_DIR, target)) throw apiError(403, "这个文件不在 src/content/posts 里");
	if (!fs.statSync(target).isFile()) throw apiError(404, "文件不存在");
	return target;
}

function realExisting(absPath, notFoundMessage) {
	try {
		return fs.realpathSync(absPath);
	} catch (err) {
		if (err?.code === "ENOENT") throw apiError(404, notFoundMessage);
		throw apiError(400, `这个路径读不出来：${String(err?.message || err)}`);
	}
}

function resolveAny(file) {
	const name = String(file ?? "").trim();
	if (!name) throw apiError(400, "缺少 file 参数");
	const base = path.isAbsolute(name) ? path.parse(name).root : BLOG_ROOT;
	const target = realExisting(path.resolve(base, name), `文件不存在：${name}`);
	if (!inside(BLOG_ROOT, target)) throw apiError(403, "路径越出了博客仓库");
	if (inside(QUARANTINE_DIR, target)) throw apiError(403, "隔离区里的文件不通过这里打开");
	if (!fs.statSync(target).isFile()) throw apiError(400, "这不是一个文件");
	return target;
}

function repoRel(absPath) {
	return path.relative(BLOG_ROOT, absPath).split(path.sep).join("/");
}

function slugFromName(name) {
	const base = path.basename(String(name ?? ""));
	const m = EXT_RE.exec(base);
	if (m) {
		const ext = m[1].toLowerCase() === "mdx" ? ".mdx" : ".md";
		return { slug: base.slice(0, base.length - m[0].length), ext, file: base.slice(0, base.length - m[0].length) + ext };
	}
	return { slug: base, ext: ".md", file: `${base}.md` };
}

function validSlug(slug) {
	if (!/^[a-z0-9][a-z0-9._-]*$/.test(slug)) {
		throw apiError(400, "文件名只能用一个小写字母或数字开头，后接小写字母、数字、点、连字符、下划线");
	}
}

// ---------------------------------------------------------------------------
// 4. 进程调用：一律 shell:false + 参数数组（路径含中文，走 shell 再吃一次编码）
// ---------------------------------------------------------------------------

const BIN_CACHE = new Map();

function binEntry(pkg) {
	if (BIN_CACHE.has(pkg)) return BIN_CACHE.get(pkg);
	const pkgDir = path.join(BLOG_ROOT, "node_modules", pkg);
	const pkgJson = JSON.parse(fs.readFileSync(path.join(pkgDir, "package.json"), "utf8"));
	const target =
		typeof pkgJson.bin === "string"
			? pkgJson.bin
			: (pkgJson.bin[pkg] ?? pkgJson.bin[pkg.replace(/^@.*\//, "")] ?? Object.values(pkgJson.bin)[0]);
	const entry = fs.realpathSync(path.resolve(pkgDir, target.replace(/^\.\//, "")));
	BIN_CACHE.set(pkg, entry);
	return entry;
}

function childEnv() {
	return {
		...process.env,
		NO_COLOR: "1",
		FORCE_COLOR: "0",
		ASTRO_TELEMETRY_DISABLED: "1",
	};
}

function runOnce(cmd, args, opts = {}) {
	return new Promise((resolve) => {
		let child;
		try {
			child = spawn(cmd, args, {
				cwd: BLOG_ROOT,
				shell: false,
				env: childEnv(),
				windowsHide: true,
			});
		} catch (err) {
			resolve({ code: -1, stdout: "", stderr: String(err?.message || err), signal: null });
			return;
		}
		let stdout = "";
		let stderr = "";
		child.stdout?.on("data", (b) => {
			stdout += b.toString("utf8");
			opts.onData?.("stdout", b.toString("utf8"));
		});
		child.stderr?.on("data", (b) => {
			stderr += b.toString("utf8");
			opts.onData?.("stderr", b.toString("utf8"));
		});
		child.on("error", (err) => {
			stderr += String(err?.message || err);
			resolve({ code: -1, stdout, stderr, signal: null, spawnError: err });
		});
		child.on("close", (code, signal) => resolve({ code, stdout, stderr, signal }));
		if (opts.signal) {
			if (opts.signal.aborted) child.kill();
			else opts.signal.addEventListener("abort", () => child.kill());
		}
	});
}

function git(...args) {
	return runOnce("git", ["-c", "core.quotepath=false", ...args]);
}

async function gitHead() {
	const r = await git("rev-parse", "HEAD");
	if (r.code !== 0) throw apiError(500, `git rev-parse HEAD 失败：${r.stderr.trim()}`);
	return r.stdout.trim();
}

async function gitPorcelain() {
	const r = await git("status", "--porcelain");
	if (r.code !== 0) throw apiError(500, `git status 失败：${r.stderr.trim()}`);
	return r.stdout
		.split("\n")
		.map((line) => line.replace(/\r$/, ""))
		.filter((line) => line.trim() !== "")
		.map((line) => ({ xy: line.slice(0, 2).trim(), path: line.slice(3).trim() }));
}

async function gitBranch() {
	const r = await git("rev-parse", "--abbrev-ref", "HEAD");
	return r.code === 0 ? r.stdout.trim() : "(未知)";
}

// ---------------------------------------------------------------------------
// 5. HTTP 基础设施
// ---------------------------------------------------------------------------

function apiError(status, message, extra) {
	const err = new Error(message);
	err.status = status;
	err.extra = extra;
	return err;
}

function sendJson(res, status, obj) {
	const body = JSON.stringify(obj);
	res.writeHead(status, {
		"Content-Type": "application/json; charset=utf-8",
		"Content-Length": Buffer.byteLength(body),
		"Cache-Control": "no-store",
	});
	res.end(body);
}

function sseOpen(res) {
	res.writeHead(200, {
		"Content-Type": "text/event-stream; charset=utf-8",
		"Cache-Control": "no-store",
		Connection: "keep-alive",
	});
}

function sseSend(res, event) {
	if (res.writableEnded) return;
	res.write(`data: ${JSON.stringify(event)}\n\n`);
}

function readBody(req, limit = 4 * 1024 * 1024) {
	return new Promise((resolve, reject) => {
		const chunks = [];
		let size = 0;
		req.on("data", (c) => {
			size += c.length;
			if (size > limit) {
				reject(apiError(413, "请求体过大"));
				req.destroy();
				return;
			}
			chunks.push(c);
		});
		req.on("end", () => {
			if (!chunks.length) return resolve({});
			try {
				resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
			} catch {
				reject(apiError(400, "请求体不是合法 JSON"));
			}
		});
		req.on("error", reject);
	});
}

function sha256(buf) {
	return crypto.createHash("sha256").update(buf).digest("hex");
}

function wordCount(body) {
	const stripped = body.replace(/```[\s\S]*?```/g, " ").replace(/<[^>]+>/g, " ");
	const cjk = (stripped.match(/[\u3400-\u9fff\u3040-\u30ff]/g) || []).length;
	const latin = (
		stripped.replace(/[\u3400-\u9fff\u3040-\u30ff]/g, " ").match(/[A-Za-z0-9][A-Za-z0-9'’.-]*/g) || []
	).length;
	return cjk + latin;
}

function postSummary(absPath) {
	const text = fs.readFileSync(absPath, "utf8");
	const doc = parseDoc(text);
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

function listPostFiles() {
	if (!fs.existsSync(POSTS_DIR)) return [];
	return fs
		.readdirSync(POSTS_DIR, { withFileTypes: true })
		.filter((d) => d.isFile() && EXT_RE.test(d.name))
		.map((d) => path.join(POSTS_DIR, d.name));
}

// ---------------------------------------------------------------------------
// 6. 编辑器逃生口
// ---------------------------------------------------------------------------

let CODE_EXE = null;

function findCodeExe() {
	if (CODE_EXE !== null) return CODE_EXE;
	const candidates = [];
	if (process.env.BLOG_STUDIO_CODE) candidates.push(process.env.BLOG_STUDIO_CODE);
	if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe"));
	if (process.env.ProgramFiles) candidates.push(path.join(process.env.ProgramFiles, "Microsoft VS Code", "Code.exe"));
	if (process.env["ProgramFiles(x86)"])
		candidates.push(path.join(process.env["ProgramFiles(x86)"], "Microsoft VS Code", "Code.exe"));
	for (const dir of (process.env.PATH || "").split(path.delimiter)) {
		if (!dir) continue;
		candidates.push(path.join(dir, "Code.exe"));
		candidates.push(path.join(path.dirname(dir), "Code.exe"));
	}
	CODE_EXE = candidates.find((c) => {
		try {
			return fs.statSync(c).isFile();
		} catch {
			return false;
		}
	}) || null;
	return CODE_EXE;
}

// ---------------------------------------------------------------------------
// 7. 读接口
// ---------------------------------------------------------------------------

async function apiPosts(res) {
	const posts = listPostFiles().map(postSummary);
	sendJson(res, 200, { posts, postsRoot: repoRel(POSTS_DIR) });
}

async function apiPost(res, query) {
	const abs = resolvePost(query.get("file"));
	const buf = fs.readFileSync(abs);
	const doc = parseDoc(buf.toString("utf8"));
	const data = {};
	const present = {};
	for (const e of doc.entries) {
		const def = FIELD_MAP.get(e.key);
		if (!def || def.tier !== "internal") {
			data[e.key] = e.value === null ? null : e.value;
			present[e.key] = true;
		}
	}
	sendJson(res, 200, {
		file: repoRel(abs),
		name: path.basename(abs),
		data,
		present,
		rawOrder: doc.entries.map((e) => e.key),
		contentHash: sha256(buf),
		body: doc.body,
		frontmatterIssues: doc.bad.map((b) => `第 ${b.line + 1} 行：${b.text}`),
		fields: FIELDS.map((f) => ({ ...f })),
	});
}

const IMAGE_EXT_RE = /\.(webp|png|jpe?g)$/i;

function walkImages(dir, prefix, acc) {
	if (!fs.existsSync(dir)) return acc;
	for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
		if (ent.name.startsWith(".")) continue;
		const abs = path.join(dir, ent.name);
		if (ent.isDirectory()) {
			walkImages(abs, `${prefix}${ent.name}/`, acc);
		} else if (IMAGE_EXT_RE.test(ent.name)) {
			acc.push(`${prefix}${ent.name}`);
		}
	}
	return acc;
}

async function apiImages(res) {
	const acc = [];
	walkImages(path.join(PUBLIC_DIR, "assets"), "/assets/", acc);
	walkImages(path.join(PUBLIC_DIR, "images"), "/images/", acc);
	acc.sort();
	sendJson(res, 200, { images: acc });
}

async function apiGitStatus(res) {
	const [head, branch, dirty] = await Promise.all([gitHead(), gitBranch(), gitPorcelain()]);
	let mark = null;
	try {
		mark = JSON.parse(fs.readFileSync(BUILD_MARK, "utf8"));
	} catch {
		mark = null;
	}
	sendJson(res, 200, {
		head,
		branch,
		dirty,
		dist: fs.existsSync(DIST_DIR),
		buildMark: mark,
		specPages: fs.existsSync(path.join(BLOG_ROOT, "src", "content", "spec"))
			? fs
					.readdirSync(path.join(BLOG_ROOT, "src", "content", "spec"))
					.filter((f) => EXT_RE.test(f))
					.map((f) => `src/content/spec/${f}`)
			: [],
		configFiles: fs.existsSync(path.join(BLOG_ROOT, "src", "config"))
			? fs
					.readdirSync(path.join(BLOG_ROOT, "src", "config"))
					.filter((f) => f.endsWith(".ts"))
					.map((f) => `src/config/${f}`)
			: [],
	});
}

// ---------------------------------------------------------------------------
// 8. 写接口
// ---------------------------------------------------------------------------

function writeAtomically(abs, text) {
	const tmp = path.join(path.dirname(abs), `.blog-studio-tmp-${process.pid}`);
	fs.writeFileSync(tmp, text, "utf8");
	try {
		fs.renameSync(tmp, abs);
	} catch (err) {
		try {
			fs.rmSync(tmp, { force: true });
		} catch {}
		throw err;
	}
}

async function apiSavePost(req, res) {
	const payload = await readBody(req);
	const abs = resolvePost(payload.file);
	const buf = fs.readFileSync(abs);
	const currentHash = sha256(buf);
	const doc = parseDoc(buf.toString("utf8"));

	if (doc.hasFrontmatter && doc.bad.length) {
		sendJson(res, 422, {
			error: "frontmatter 里有这个工具解析不了的结构，拒写",
			detail: doc.bad.map((b) => `第 ${b.line + 1} 行：${b.text}`),
			contentHash: currentHash,
		});
		return;
	}
	if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
		sendJson(res, 409, {
			error: "这个文件在你读它之后又被改过了，拒写",
			conflict: true,
			loadedHash: payload.contentHash,
			currentHash,
			current: postSummary(abs),
		});
		return;
	}

	const body = typeof payload.body === "string" ? payload.body.replace(/\r\n?/g, "\n") : doc.body;
	const data = payload.data && typeof payload.data === "string" ? JSON.parse(payload.data) : payload.data || {};
	if (typeof data.title !== "string" || data.title.trim() === "") throw apiError(400, "title 不能为空");
	if (!DATE_RE.test(String(data.published ?? ""))) throw apiError(400, "published 必须是 YYYY-MM-DD");

	const result = applyFields(doc, data, body);
	if (result.problems.length) {
		sendJson(res, 422, { error: "有字段序列化不了，拒写", detail: result.problems, contentHash: currentHash });
		return;
	}
	const gate = roundTripCheck(doc, result);
	if (!gate.ok) {
		sendJson(res, 422, {
			error: `round-trip 检查不通过：${gate.reason}`,
			detail: gate.detail,
			contentHash: currentHash,
		});
		return;
	}

	const oldLines = new Map(doc.entries.map((e) => [e.key, e.line]));
	const changedKeys = result.entries.filter((e) => oldLines.get(e.key) !== e.line).map((e) => e.key);
	const addedKeys = result.entries.filter((e) => !doc.keys.has(e.key)).map((e) => e.key);
	writeAtomically(abs, result.text);
	const newHash = sha256(fs.readFileSync(abs));

	sendJson(res, 200, {
		ok: true,
		file: repoRel(abs),
		contentHash: newHash,
		keysPreserved: result.entries.length,
		cleared: result.cleared,
		changedKeys,
		addedKeys,
		summary: postSummary(abs),
	});
}

async function apiNewPost(req, res) {
	const payload = await readBody(req);
	const { slug, file } = slugFromName(payload.file);
	validSlug(slug);
	const abs = path.join(POSTS_DIR, file);
	if (fs.existsSync(abs)) throw apiError(409, `${repoRel(abs)} 已经存在`);
	if (fs.existsSync(path.join(QUARANTINE_DIR, file)))
		throw apiError(409, "隔离区里有同名文件，先改名或把它移回来");

	const data = payload.data || {};
	if (data.published !== undefined && !DATE_RE.test(String(data.published ?? ""))) {
		throw apiError(400, `published 必须是 YYYY-MM-DD，收到 ${JSON.stringify(data.published)}`);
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
	if (start.title === "") throw apiError(400, "新建文章要有 title");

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
		text: entriesToText(entries, body.trim() === "" ? "\n" : `\n${body.replace(/\n+$/, "")}\n`, "\n"),
		entries,
		cleared: [],
		problems: [],
	};
	const gate = roundTripCheck({ entries: [], keys: new Set(), bad: [] }, result);
	if (!gate.ok) {
		throw apiError(422, `新文件的 frontmatter 自检不通过：${gate.reason}`, gate.detail);
	}

	fs.mkdirSync(POSTS_DIR, { recursive: true });
	writeAtomically(abs, result.text);
	sendJson(res, 200, { ok: true, file: repoRel(abs), summary: postSummary(abs), contentHash: sha256(fs.readFileSync(abs)) });
}

function today() {
	const d = new Date();
	const p = (n) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

async function apiQuarantine(req, res) {
	const payload = await readBody(req);
	const abs = resolvePost(payload.file);
	const name = path.basename(abs);
	const target = path.join(QUARANTINE_DIR, name);
	fs.mkdirSync(QUARANTINE_DIR, { recursive: true });
	if (fs.existsSync(target)) throw apiError(409, `隔离区里已经有 ${name}`);
	fs.renameSync(abs, target);
	sendJson(res, 200, { ok: true, from: repoRel(abs), to: repoRel(target), note: "Astro 不构建下划线开头的目录，移过去即下线" });
}

async function apiRestore(req, res) {
	const payload = await readBody(req);
	const name = path.basename(String(payload.file ?? ""));
	if (!EXT_RE.test(name)) throw apiError(400, "只处理 .md / .mdx");
	const from = path.join(QUARANTINE_DIR, name);
	const to = path.join(POSTS_DIR, name);
	if (!fs.existsSync(from)) throw apiError(404, "隔离区里没有这个文件");
	if (fs.existsSync(to)) throw apiError(409, "posts 目录下已有同名文件");
	const realFrom = fs.realpathSync(from);
	if (!inside(QUARANTINE_DIR, realFrom)) throw apiError(403, "路径越界");
	fs.renameSync(realFrom, to);
	sendJson(res, 200, { ok: true, file: repoRel(to), summary: postSummary(to) });
}

async function apiQuarantineList(res) {
	if (!fs.existsSync(QUARANTINE_DIR)) {
		sendJson(res, 200, { files: [] });
		return;
	}
	const files = fs
		.readdirSync(QUARANTINE_DIR)
		.filter((f) => EXT_RE.test(f) && fs.statSync(path.join(QUARANTINE_DIR, f)).isFile())
		.map((f) => repoRel(path.join(QUARANTINE_DIR, f)));
	sendJson(res, 200, { files });
}

async function apiCommit(req, res) {
	const payload = await readBody(req);
	const files = Array.isArray(payload.files) ? payload.files : [];
	if (!files.length) throw apiError(400, "没有要提交的文件（不用 git add -A）");
	const message = String(payload.message ?? "").trim();
	if (!message) throw apiError(400, "提交信息不能为空");
	const absList = files.map((f) => {
		const abs = path.resolve(BLOG_ROOT, String(f).trim());
		if (!inside(BLOG_ROOT, abs)) throw apiError(403, `路径越出了博客仓库：${f}`);
		return abs;
	});
	const added = [];
	for (const abs of absList) {
		const rel = repoRel(abs);
		const r = await git("add", "--", rel);
		if (r.code !== 0) throw apiError(500, `git add ${rel} 失败：${r.stderr.trim()}`);
		added.push(rel);
	}
	const c = await git("commit", "-m", message);
	if (c.code !== 0) {
		sendJson(res, 500, { error: "git commit 失败", detail: (c.stdout + c.stderr).trim(), files: added });
		return;
	}
	sendJson(res, 200, { ok: true, head: await gitHead(), files: added, output: (c.stdout + c.stderr).trim() });
}

async function apiOpen(req, res, query) {
	const payload = await readBody(req);
	const abs = resolveAny(query.get("file") || payload.file);
	const exe = findCodeExe();
	if (!exe) throw apiError(500, "找不到 VS Code 的 Code.exe，可设 BLOG_STUDIO_CODE 指过去");
	const child = spawn(exe, [abs], { cwd: BLOG_ROOT, shell: false, env: childEnv(), windowsHide: true, detached: true });
	child.unref();
	child.on("error", () => {});
	sendJson(res, 200, { ok: true, file: repoRel(abs), editor: exe });
}

// ---------------------------------------------------------------------------
// 9. 构建 / 部署
// ---------------------------------------------------------------------------

const BUILD_STEPS = [
	{ label: "生成图标", script: "scripts/generate-icons.js" },
	{ label: "生成 LQIP", pkg: "tsx", tail: ["scripts/generate-lqips.ts"] },
	{ label: "友链头像取色", pkg: "tsx", tail: ["scripts/generate-friend-avatar-colors.ts"] },
	{ label: "astro build", pkg: "astro", tail: ["build"] },
	{ label: "字体子集化", pkg: "tsx", tail: ["scripts/subset-fonts.ts"] },
	{ label: "pagefind 索引", pkg: "pagefind", tail: ["--site", "dist"] },
];
const UPLOAD_STEP = { label: "wrangler pages deploy", pkg: "wrangler", tail: ["pages", "deploy", "dist", "--project-name", PAGES_PROJECT] };

function stepArgs(step) {
	if (step.script) return [path.join(BLOG_ROOT, step.script)];
	return [binEntry(step.pkg), ...step.tail];
}

let busy = null;

function streamLine(res, step, stream, text, code) {
	sseSend(res, { step, stream, text, code: code ?? null });
}

function makeStreamer(res, label) {
	let pending = "";
	return (stream, chunk) => {
		pending += chunk;
		const lines = pending.split("\n");
		pending = lines.pop() ?? "";
		for (const line of lines) {
			const clean = line.replace(/\r$/, "");
			if (clean.trim() !== "") streamLine(res, label, stream, clean);
		}
	};
}

async function runStep(res, step) {
	const started = Date.now();
	let args;
	try {
		args = stepArgs(step);
	} catch (err) {
		sseSend(res, {
			type: "failed",
			step: step.label,
			code: null,
			text: `找不到要执行的入口（${step.pkg || step.script}）：${String(err?.message || err)}`,
		});
		return { code: -1, stdout: "", stderr: "", ms: 0 };
	}
	streamLine(res, step.label, "start", `$ node ${args.join(" ")}`);
	const r = await runOnce(process.execPath, args, { onData: makeStreamer(res, step.label) });
	const ms = Date.now() - started;
	streamLine(res, step.label, "done", `退出码 ${r.code} · ${(ms / 1000).toFixed(1)} s`, r.code);
	return { ...r, ms };
}

async function runBuildSteps(res) {
	for (const step of BUILD_STEPS) {
		const r = await runStep(res, step);
		if (r.code !== 0) {
			sseSend(res, { type: "failed", step: step.label, code: r.code, text: `${step.label} 失败，后面的步骤不跑了` });
			return false;
		}
	}
	return true;
}

async function writeBuildMark(head, via = "full", copied = null) {
	fs.mkdirSync(DIST_DIR, { recursive: true });
	const mark = { head, builtAt: new Date().toISOString(), via, by: "blog-studio" };
	if (via === "fast") mark.copied = copied;
	fs.writeFileSync(BUILD_MARK, JSON.stringify(mark, null, "\t") + "\n", "utf8");
}

function readBuildMark() {
	try {
		return JSON.parse(fs.readFileSync(BUILD_MARK, "utf8"));
	} catch {
		return null;
	}
}

async function commitReachable(sha) {
	if (!/^[0-9a-f]{7,40}$/i.test(String(sha ?? ""))) return false;
	const r = await git("cat-file", "-e", `${sha}^{commit}`);
	return r.code === 0;
}

/** §5.4：dist 可用 = 标记在、标记对应的 commit 还够得着、而且从那次到 HEAD 只动过 public/ */
async function fastPathReason(head, dirty) {
	if (!fs.existsSync(DIST_DIR)) return "没有 dist 目录";
	const mark = readBuildMark();
	if (!mark?.head) return "dist/.blog-studio-build.json 不存在或没有 head 字段";
	if (!(await commitReachable(mark.head))) return `构建标记指向的 ${mark.head} 已经不在这条历史里了（历史被改写过）`;
	if (mark.head !== head) {
		const r = await git("diff", "--name-only", mark.head, head);
		if (r.code !== 0) return `拿不到 ${mark.head}..HEAD 的差异：${r.stderr.trim()}`;
		const changed = r.stdout.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l !== "");
		const outside = changed.filter((f) => !f.startsWith("public/"));
		if (outside.length) return `自上次构建以来 HEAD 变了，而且动过 dist 会受影响的路径：${outside.slice(0, 5).join(", ")}`;
	}
	const outsideDirty = dirty.filter((d) => !d.path.startsWith("public/"));
	if (outsideDirty.length) return `工作区里有 public/ 之外的未提交改动：${outsideDirty.slice(0, 5).map((d) => d.path).join(", ")}`;
	return null;
}

function deployUrl(text) {
	const hits = [...String(text).matchAll(/https:\/\/[a-z0-9.-]+\.pages\.dev/gi)].map((m) => m[0]);
	if (!hits.length) return null;
	// 实测 2026-11-03：本次部署的独立 URL 是 `https://00ee343d.darknight-alp.pages.dev`——
	// 前缀是 8 位 hex + 一个点，不是 hex-短横线。生产别名 `darknight-alp.pages.dev` 没有 hex 前缀。
	const perDeployment = hits.filter((u) => /^https:\/\/[0-9a-f]{6,14}\./i.test(u));
	return (perDeployment.length ? perDeployment : hits).at(-1);
}

async function apiDeploy(req, res, opts = {}) {
	const payload = await readBody(req);
	const { force = false } = payload;
	const mode = opts.mode === "fast" ? "fast" : "full";
	const head = await gitHead();
	const dirty = await gitPorcelain();

	sseOpen(res);
	if (busy) {
		sseSend(res, { type: "failed", step: "门禁", code: null, text: `已经有一个任务在跑：${busy}` });
		res.end();
		return;
	}
	busy = mode === "fast" ? "快路径部署" : "部署";
	let copied = [];
	try {
		if (payload.dryRun) {
			const reason = mode === "fast" ? await fastPathReason(head, dirty) : null;
			sseSend(res, {
				type: "verdict",
				step: "演练",
				code: 0,
				text:
					mode === "fast"
						? reason
							? `快路径不可用：${reason}`
							: "快路径可用：dist 与当前 HEAD 对得上，只动过 public/"
						: "完整部署可用（演练模式不构建、不上传）",
				dirty,
				reason,
				head,
				buildMark: readBuildMark(),
			});
			return;
		}
		if (!force && dirty.length) {
			sseSend(res, { type: "gate", step: "脏树门禁", code: null, text: `工作区有 ${dirty.length} 处未提交改动`, dirty });
			return;
		}
		if (force && dirty.length) {
			streamLine(res, "脏树门禁", "note", `你选了带着 ${dirty.length} 处未提交改动部署`);
		}

		const who = await runOnce(process.execPath, [binEntry("wrangler"), "whoami"]);
		if (who.code !== 0) {
			const spawnBroke = Boolean(who.spawnError);
			sseSend(res, {
				type: "failed",
				step: "wrangler whoami",
				code: who.code,
				text: spawnBroke
					? `wrangler 没起来（${(who.stderr || "").trim()}）——这是工具的 spawn 问题，不是登录态问题。入口：${binEntry("wrangler")}`
					: `wrangler 登录态有问题，先去 Cloudflare 重新登录（wrangler login）再部署。\n${(who.stderr || who.stdout).trim()}`,
			});
			return;
		}
		streamLine(res, "wrangler whoami", "done", "退出码 0 · 登录态可用", 0);

		if (mode === "fast") {
			const reason = await fastPathReason(head, dirty);
			if (reason) {
				streamLine(res, "快路径门禁", "note", `快路径被拒绝：${reason}`);
				sseSend(res, { type: "fallback", step: "快路径门禁", code: null, text: `快路径不可用（${reason}），改走完整构建` });
				if (!(await runBuildSteps(res))) return;
				await writeBuildMark(head, "full");
			} else {
				copied = await copyPublicFiles(res, payload.files);
				if (!copied.length) {
					sseSend(res, { type: "failed", step: "快路径", code: null, text: "public/ 里没有要拷贝的改动，走完整构建更安全" });
					return;
				}
				await writeBuildMark(head, "fast", copied);
			}
		} else {
			if (!(await runBuildSteps(res))) return;
			await writeBuildMark(head, "full");
		}

		const up = await runStep(res, UPLOAD_STEP);
		if (up.code !== 0) {
			sseSend(res, { type: "failed", step: UPLOAD_STEP.label, code: up.code, text: "上传失败" });
			return;
		}
		const url = deployUrl(up.stdout + up.stderr);
		sseSend(res, {
			type: "result",
			step: "Pages",
			code: 0,
			text: `本次部署 URL ${url || "(没从日志里认出来)"}`,
			url,
			head,
			copied,
		});
		streamLine(res, "收尾", "note", `HEAD ${head}`);
		if (url) {
			const probe = await fetchWithTimeout(`${url}/robots.txt`);
			streamLine(
				res,
				"校验",
				"note",
				probe.ok
					? `${url}/robots.txt → HTTP ${probe.status}（本次部署的 URL 已经生效；域名 darknight.website 那层可能还要几秒）`
					: `取 ${url}/robots.txt 失败：${probe.error || `HTTP ${probe.status}`}`,
			);
			const domain = await fetchWithTimeout(`https://darknight.website/`);
			streamLine(
				res,
				"校验",
				"note",
				`域名 darknight.website → HTTP ${domain.status}${domain.ok ? "（公网可达）" : `：${domain.error || ""}`}`,
			);
		}
		sseSend(res, { type: "done", step: "部署", code: 0, text: "完成", head, url });
	} finally {
		busy = null;
		res.end();
	}
}

async function copyPublicFiles(res, files) {
	const list = Array.isArray(files) ? files : [];
	const done = [];
	for (const f of list) {
		const rel = String(f).trim().replace(/\\/g, "/");
		if (!rel.startsWith("public/")) {
			streamLine(res, "拷贝", "note", `跳过不在 public/ 里的路径：${rel}`);
			continue;
		}
		const abs = fs.realpathSync(path.resolve(BLOG_ROOT, rel));
		if (!inside(PUBLIC_DIR, abs)) {
			streamLine(res, "拷贝", "note", `跳过越出 public/ 的路径：${rel}`);
			continue;
		}
		const dest = path.join(DIST_DIR, path.relative(PUBLIC_DIR, abs));
		fs.mkdirSync(path.dirname(dest), { recursive: true });
		fs.copyFileSync(abs, dest);
		const label = rel.replace(/^public\//, "");
		done.push(label);
		streamLine(res, "拷贝", "stdout", `${label} → dist/${label}`);
	}
	return done;
}

async function fetchWithTimeout(url, ms = 15000) {
	try {
		const res = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(ms) });
		return { ok: res.ok, status: res.status };
	} catch (err) {
		return { ok: false, status: 0, error: String(err?.message || err) };
	}
}

async function apiBuild(req, res) {
	const head = await gitHead();
	sseOpen(res);
	if (busy) {
		sseSend(res, { type: "failed", step: "门禁", code: null, text: `已经有一个任务在跑：${busy}` });
		res.end();
		return;
	}
	busy = "构建";
	try {
		if (await runBuildSteps(res)) {
			await writeBuildMark(head);
			sseSend(res, { type: "done", step: "构建", code: 0, text: `构建完成，标记已写入 dist/.blog-studio-build.json`, head });
		}
	} finally {
		busy = null;
		res.end();
	}
}

async function apiIndexNow(req, res) {
	sseOpen(res);
	const head = await gitHead();
	const step = { label: "indexnow", script: "scripts/indexnow.mjs" };
	const r = await runStep(res, step);
	if (r.code !== 0) {
		sseSend(res, { type: "failed", step: "indexnow", code: r.code, text: "推送失败" });
	} else {
		sseSend(res, { type: "done", step: "indexnow", code: 0, text: "推送完成", head });
	}
	res.end();
}

async function apiDev(req, res) {
	sseOpen(res);
	const probe = await portBusy(4321);
	if (probe) {
		streamLine(res, "astro dev", "note", "4321 已经在听了，直接打开 http://127.0.0.1:4321 就行（可能是别的 astro dev 进程）");
		res.end();
		return;
	}
	const step = { label: "astro dev", pkg: "astro", tail: ["dev"] };
	const args = stepArgs(step);
	streamLine(res, step.label, "start", `$ node ${args.join(" ")}`);
	const child = spawn(process.execPath, args, { cwd: BLOG_ROOT, shell: false, env: childEnv(), windowsHide: true });
	const onData = makeStreamer(res, step.label);
	child.stdout.on("data", (b) => onData("stdout", b.toString("utf8")));
	child.stderr.on("data", (b) => onData("stderr", b.toString("utf8")));
	child.on("error", (err) => streamLine(res, step.label, "stderr", String(err?.message || err)));
	child.on("close", (code) => {
		sseSend(res, { type: "done", step: step.label, code, text: `astro dev 退出，退出码 ${code}` });
		res.end();
	});
	const kill = () => {
		try {
			child.kill();
		} catch {}
	};
	res.on("close", kill);
	res.on("error", kill);
}

function portBusy(port) {
	return new Promise((resolve) => {
		const s = net.connect(port, HOST);
		s.on("connect", () => {
			s.destroy();
			resolve(true);
		});
		s.on("error", () => resolve(false));
		s.setTimeout(1500, () => {
			s.destroy();
			resolve(false);
		});
	});
}

async function apiFields(res) {
	sendJson(res, 200, { fields: FIELDS.map((f) => ({ ...f })), count: FIELDS.length });
}

// ---------------------------------------------------------------------------
// 10. 路由
// ---------------------------------------------------------------------------

const GET_ROUTES = {
	"/api/posts": (req, res, q) => apiPosts(res),
	"/api/post": (req, res, q) => apiPost(res, q),
	"/api/images": (req, res) => apiImages(res),
	"/api/git/status": (req, res) => apiGitStatus(res),
	"/api/fields": (req, res) => apiFields(res),
	"/api/quarantine": (req, res) => apiQuarantineList(res),
};

const POST_ROUTES = {
	"/api/post": apiSavePost,
	"/api/post/new": (req, res) => apiNewPost(req, res),
	"/api/post/quarantine": (req, res) => apiQuarantine(req, res),
	"/api/post/restore": (req, res) => apiRestore(req, res),
	"/api/git/commit": (req, res) => apiCommit(req, res),
	"/api/open": apiOpen,
	"/api/build": apiBuild,
	"/api/deploy": (req, res) => apiDeploy(req, res, { mode: "full" }),
	"/api/deploy/fast": (req, res) => apiDeploy(req, res, { mode: "fast" }),
	"/api/indexnow": apiIndexNow,
	"/api/dev": apiDev,
};

async function serveIndex(res) {
	const file = path.join(WEB_DIR, "index.html");
	if (!fs.existsSync(file)) {
		sendJson(res, 404, { error: "缺 web/index.html" });
		return;
	}
	const buf = fs.readFileSync(file);
	res.writeHead(200, {
		"Content-Type": "text/html; charset=utf-8",
		"Content-Length": buf.length,
		"Cache-Control": "no-store, must-revalidate",
	});
	res.end(buf);
}

const server = http.createServer(async (req, res) => {
	const url = new URL(req.url || "/", `http://${HOST}:${PORT}`);
	const route = url.pathname;
	try {
		if (req.method === "GET" && (route === "/" || route === "/index.html")) {
			await serveIndex(res);
			return;
		}
		if (req.method === "GET" && GET_ROUTES[route]) {
			await GET_ROUTES[route](req, res, url.searchParams);
			return;
		}
		if (req.method === "POST" && POST_ROUTES[route]) {
			await POST_ROUTES[route](req, res, url.searchParams);
			return;
		}
		if (route === "/favicon.ico") {
			res.writeHead(204).end();
			return;
		}
		sendJson(res, 404, { error: `没有这个接口：${req.method} ${route}` });
	} catch (err) {
		const status = err?.status || 500;
		if (res.headersSent) {
			sseSend(res, { type: "failed", step: "服务端", code: status, text: String(err?.message || err) });
			res.end();
			return;
		}
		sendJson(res, status, {
			error: String(err?.message || err),
			...(err?.extra ? { detail: err.extra } : {}),
		});
		if (status === 500) console.error("[blog-studio]", err);
	}
});

async function assertPortFree() {
	if (await portBusy(PORT)) {
		console.error(
			`端口 ${PORT} 已被占用（4323 是上游 Post Studio，4321 是 astro dev）。\n` +
				`blog-studio 不自动换端口——换了就找不到界面。请关掉占用它的进程，或用 BLOG_STUDIO_PORT 显式指定。`,
		);
		process.exit(1);
	}
}

await assertPortFree();
try {
	fs.realpathSync(POSTS_DIR);
} catch {
	console.error(`找不到博客的文章目录：${POSTS_DIR}\n用 BLOG_ROOT 指到博客仓库根目录。`);
	process.exit(1);
}

server.listen(PORT, HOST, async () => {
	const head = await gitHead().catch(() => "(拿不到 HEAD)");
	console.log(`blog-studio  http://${HOST}:${PORT}`);
	console.log(`  博客仓库  ${BLOG_ROOT}`);
	console.log(`  文章目录  ${repoRel(POSTS_DIR)}（${listPostFiles().length} 篇）`);
	console.log(`  HEAD      ${head}`);
	console.log(`  字段      ${FIELDS.length} 个（core ${FIELDS.filter((f) => f.tier === "core").length} / more ${FIELDS.filter((f) => f.tier === "more").length} / internal ${FIELDS.filter((f) => f.tier === "internal").length}）`);
});
