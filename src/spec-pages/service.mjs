// 固定页域（ROADMAP A2）：关于/开源/友链/留言板 4 个页面。
// 复用 content/ 的 codec 契约，schema 注入只有 title——但 schema 空不等于可以丢键：
// 4 个文件都写了 title，未知键（真出现的话）applyFields 原样带走，round-trip 门禁照跑（AGENTS 硬规则 8）。
// 错误复用 posts/errors 的四件套：坏结构 / 冲突 / 序列化不了 / round-trip 不通过，形状完全一致。
import fs from "node:fs";
import path from "node:path";

import { SPEC_DIR } from "../config.mjs";
import { apiError, sha256 } from "../http/respond.mjs";
import { parse } from "../content/frontmatter.mjs";
import { applyFields } from "../content/codec.mjs";
import { guard } from "../content/roundtrip.mjs";
import { writeAtomically } from "../content/atomic-write.mjs";
import { repoRel, resolveSpecPage } from "../shared/paths.mjs";
import { UnsupportedStructure, ConflictWrite, Unserializable, RoundTripFailed, ValidationError } from "../posts/errors.mjs";

// 固定页的字段表：title 一个，string，必填。kind/tier 与 posts/schema.mjs 的字段定义同构。
const SPEC_FIELDS = [{ key: "title", label: "标题", kind: "string", tier: "core" }];
const SPEC_MAP = new Map(SPEC_FIELDS.map((f) => [f.key, f]));
const SPEC_INDEX = new Map(SPEC_FIELDS.map((f, i) => [f.key, i]));
const SPEC_CTX = { fields: SPEC_FIELDS, byKey: SPEC_MAP, index: SPEC_INDEX };

export function listSpecPages() {
	if (!fs.existsSync(SPEC_DIR)) return { files: [] };
	const files = fs
		.readdirSync(SPEC_DIR, { withFileTypes: true })
		.filter((d) => d.isFile() && /\.(md|mdx)$/i.test(d.name))
		.map((d) => repoRel(path.join(SPEC_DIR, d.name)));
	return { files };
}

export function readSpecPage(file) {
	const abs = resolveSpecPage(file);
	const buf = fs.readFileSync(abs);
	const doc = parse(buf.toString("utf8"));
	const data = {};
	const present = {};
	for (const e of doc.entries) {
		// 未知键也进 data：界面上会显示成只读提示而不是悄悄丢掉
		data[e.key] = e.value === null ? null : e.value;
		present[e.key] = true;
	}
	const body = doc.body;
	return {
		file: repoRel(abs),
		name: path.basename(abs),
		data,
		present,
		rawOrder: doc.entries.map((e) => e.key),
		contentHash: sha256(buf),
		body,
		frontmatterIssues: doc.bad.map((b) => `第 ${b.line + 1} 行：${b.text}`),
		fields: SPEC_FIELDS.map((f) => ({ ...f })),
		// MDX 允许夹组件：真出现了就不给预览（ROADMAP A2 的坑），只留"在编辑器里打开"
		previewAllowed: !/^import |<[A-Z]/m.test(body),
		unknownKeys: doc.entries.filter((e) => !SPEC_MAP.has(e.key)).map((e) => e.key),
	};
}

export function saveSpecPage(payload) {
	const abs = resolveSpecPage(payload.file);
	const buf = fs.readFileSync(abs);
	const currentHash = sha256(buf);
	const doc = parse(buf.toString("utf8"));

	if (doc.hasFrontmatter && doc.bad.length) {
		throw new UnsupportedStructure(doc.bad.map((b) => `第 ${b.line + 1} 行：${b.text}`), currentHash);
	}
	if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
		throw new ConflictWrite(payload.contentHash, currentHash, { file: repoRel(abs) });
	}

	const body = typeof payload.body === "string" ? payload.body.replace(/\r\n?/g, "\n") : doc.body;
	const data = payload.data && typeof payload.data === "string" ? JSON.parse(payload.data) : payload.data || {};
	if (typeof data.title !== "string" || data.title.trim() === "") throw new ValidationError("title 不能为空");

	const result = applyFields(doc, data, body, SPEC_CTX);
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
	};
}
