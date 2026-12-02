// changelog 域服务：读 blog-changelog.ts、操作式增删改条目。
// 写盘三道保险与友链一致：contentHash 冲突检查 → codec 重生成 → verify round-trip。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT } from "../config.mjs";
import { apiError, sha256 } from "../http/respond.mjs";
import { ConflictWrite, ValidationError } from "../posts/errors.mjs";
import * as codec from "./codec.mjs";

const REL = "src/data/blog-changelog.ts";
const FILE = path.join(BLOG_ROOT, "src", "data", "blog-changelog.ts");
const TONES = ["major", "feature", "minor", "fix", "content"];

export function validateEntry(entry) {
	const e = entry && typeof entry === "object" ? entry : {};
	const need = (k) => {
		if (typeof e[k] !== "string" || e[k].trim() === "") throw new ValidationError(`缺 ${k}，或它不是非空字符串`);
		return e[k].trim();
	};
	const out = {};
	for (const key of ["date", "version", "displayDate", "kind", "title", "summary"]) out[key] = need(key);
	if (!/^\d{4}-\d{2}-\d{2}$/.test(out.date)) throw new ValidationError("date 要写成 YYYY-MM-DD");
	if (!TONES.includes(e.tone)) throw new ValidationError(`tone 只能是 ${TONES.join(" / ")}`);
	out.tone = e.tone;
	const strArray = (k, required) => {
		if (!Array.isArray(e[k])) throw new ValidationError(`${k} 要是字符串数组`);
		if (required && !e[k].length) throw new ValidationError(`${k} 不能是空数组`);
		if (e[k].some((v) => typeof v !== "string" || !v.trim())) throw new ValidationError(`${k} 的每一项都要是非空字符串`);
		return e[k].map((v) => v.trim());
	};
	const details = strArray("details", true);
	out.details = details;
	out.tags = strArray("tags", false);
	return out;
}

export function list() {
	const buf = fs.readFileSync(FILE);
	const parsed = codec.parseFile(buf.toString("utf8"));
	return { file: REL, contentHash: sha256(buf), entries: codec.listEntries(parsed) };
}

export function mutate(payload) {
	const { op } = payload;
	const buf = fs.readFileSync(FILE);
	const currentHash = sha256(buf);
	if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
		throw new ConflictWrite(payload.contentHash, currentHash, { file: REL });
	}
	const text = buf.toString("utf8");
	const parsed = codec.parseFile(text);
	const pairsList = parsed.entries.map((e) => e.pairs);
	const checkIndex = (i) => {
		if (!Number.isInteger(i) || i < 0 || i >= pairsList.length) throw apiError(400, `index 越界（0..${pairsList.length - 1}）`);
	};
	let expected;
	if (op === "add") {
		expected = [codec.buildPairs(validateEntry(payload.entry)), ...pairsList];
	} else if (op === "edit") {
		checkIndex(payload.index);
		expected = pairsList.map((pairs, i) => (i === payload.index ? codec.buildPairs(validateEntry(payload.entry), pairs) : pairs));
	} else if (op === "remove") {
		checkIndex(payload.index);
		expected = pairsList.filter((_, i) => i !== payload.index);
	} else {
		throw apiError(400, "op 只能是 add / edit / remove");
	}
	const after = codec.applyEntries(parsed, expected);
	const gate = codec.verify(text, after, expected);
	if (!gate.ok) throw apiError(422, `${REL} 的 round-trip 检查不通过：${gate.reason}`, gate.detail);
	fs.writeFileSync(FILE, after, "utf8");
	return { ok: true, file: REL, op, count: expected.length, contentHash: sha256(fs.readFileSync(FILE)) };
}
