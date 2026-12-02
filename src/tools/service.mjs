// tools 域服务：读 tools.astro、操作式增删改两个工具数组。
// 写盘三道保险与友链一致：contentHash 冲突检查 → codec 重生成 → verify round-trip。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT } from "../config.mjs";
import { apiError, sha256 } from "../http/respond.mjs";
import { ConflictWrite, ValidationError } from "../posts/errors.mjs";
import * as codec from "./codec.mjs";

const REL = "src/pages/tools.astro";
const FILE = path.join(BLOG_ROOT, "src", "pages", "tools.astro");
const HEX_RE = /^#[0-9a-fA-F]{6}$/;

export function validateEntry(entry) {
	const e = entry && typeof entry === "object" ? entry : {};
	const need = (k) => {
		if (typeof e[k] !== "string" || e[k].trim() === "") throw new ValidationError(`缺 ${k}，或它不是非空字符串`);
		return e[k].trim();
	};
	const out = { name: need("name"), description: need("description"), icon: need("icon"), url: need("url") };
	if (!Array.isArray(e.platforms) || !e.platforms.length || e.platforms.some((p) => typeof p !== "string" || !p.trim())) {
		throw new ValidationError("platforms 要是非空字符串数组");
	}
	out.platforms = e.platforms.map((p) => p.trim());
	if (typeof e.isFree !== "boolean") throw new ValidationError("isFree 要是布尔");
	out.isFree = e.isFree;
	out.isRecommended = e.isRecommended === true;
	const accent = String(e.accent ?? "").trim();
	if (!HEX_RE.test(accent)) throw new ValidationError("accent 要是 #rrggbb 形式的颜色");
	out.accent = accent;
	if (e.image !== undefined && String(e.image).trim() !== "") {
		const image = String(e.image).trim();
		if (!image.startsWith("/")) throw new ValidationError("image 要以 / 开头（public 树里的路径）");
		out.image = image;
	}
	return out;
}

export function list() {
	const buf = fs.readFileSync(FILE);
	const parsed = codec.parseFile(buf.toString("utf8"));
	return {
		file: REL,
		contentHash: sha256(buf),
		arrays: codec.ARRAY_NAMES.map((name) => ({
			id: name,
			title: codec.sectionTitle(parsed, name),
			description: codec.sectionDescription(parsed, name),
			entries: codec.listEntries(parsed, name),
		})),
	};
}

export function mutate(payload) {
	const { op, array } = payload;
	if (!codec.ARRAY_NAMES.includes(array)) throw apiError(400, `array 只能是 ${codec.ARRAY_NAMES.join(" / ")}`);
	const buf = fs.readFileSync(FILE);
	const currentHash = sha256(buf);
	if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
		throw new ConflictWrite(payload.contentHash, currentHash, { file: REL });
	}
	const text = buf.toString("utf8");
	const parsed = codec.parseFile(text);
	const pairsList = parsed.blocks[array].entries.map((e) => e.pairs);
	const checkIndex = (i, len) => {
		if (!Number.isInteger(i) || i < 0 || i >= len) throw apiError(400, `index 越界（0..${len - 1}）`);
	};
	let expected;
	if (op === "add") {
		expected = [...pairsList, codec.buildPairs(array, validateEntry(payload.entry))];
	} else if (op === "edit") {
		checkIndex(payload.index, pairsList.length);
		expected = pairsList.map((pairs, i) => (i === payload.index ? codec.buildPairs(array, validateEntry(payload.entry), pairs) : pairs));
	} else if (op === "remove") {
		checkIndex(payload.index, pairsList.length);
		expected = pairsList.filter((_, i) => i !== payload.index);
	} else {
		throw apiError(400, "op 只能是 add / edit / remove");
	}
	const after = codec.applyEntries(parsed, array, expected);
	const gate = codec.verify(text, after, array, expected);
	if (!gate.ok) throw apiError(422, `${REL} 的 round-trip 检查不通过：${gate.reason}`, gate.detail);
	fs.writeFileSync(FILE, after, "utf8");
	return { ok: true, file: REL, op, array, count: expected.length, contentHash: sha256(fs.readFileSync(FILE)) };
}
