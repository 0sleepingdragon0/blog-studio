// blog-changelog.ts 的手术刀 codec（ROADMAP K）。
// 只认 blogChangelogEntries 一个数组块，其余（类型定义、注释）字节不动。
// 序列化对齐文件现有风格：summary 折到下一行、details 多行数组、tags 单行数组；
// 对现有 9 条必须逐字节还原（测试里守着）。round-trip：数组外逐字节一致、条目数据 == 预期。
import { findArrayBlock, topLevelObjectSpans, parsePairs, serializeValue } from "../shared/literal.mjs";

const ARRAY_NAME = "blogChangelogEntries";
const ENTRY_ORDER = ["date", "version", "displayDate", "kind", "tone", "title", "summary", "details", "tags"];
const FOLDED_KEYS = new Set(["summary"]);
const MULTILINE_ARRAY_KEYS = new Set(["details"]);

export function parseFile(text) {
	const block = findArrayBlock(text, ARRAY_NAME, "blog-changelog.ts");
	const entries = topLevelObjectSpans(block.inner).map((span) => ({
		start: block.start + 1 + span.start,
		end: block.start + 1 + span.end,
		pairs: parsePairs(block.inner.slice(span.start + 1, span.end - 1)),
	}));
	return { text, block, entries };
}

export function listEntries(parsed) {
	return parsed.entries.map((e) => Object.fromEntries(e.pairs.map((p) => [p.key, p.value])));
}

/** payload + 原条目有序对 → 新有序对。顺序：规范表 > 原顺序 > 未知键垫后。 */
export function buildPairs(entry, originalPairs = []) {
	const values = new Map(originalPairs.map((p) => [p.key, p.value]));
	for (const key of ["date", "version", "displayDate", "kind", "tone", "title", "summary", "details", "tags"]) {
		values.set(key, entry[key]);
	}
	const out = [];
	for (const key of ENTRY_ORDER) {
		if (values.has(key)) {
			out.push({ key, value: values.get(key) });
			values.delete(key);
		}
	}
	for (const p of originalPairs) {
		if (values.has(p.key)) {
			out.push({ key: p.key, value: values.get(p.key) });
			values.delete(p.key);
		}
	}
	for (const [key, value] of values) out.push({ key, value });
	return out;
}

function serializeEntry(pairs) {
	const lines = pairs.map((p) => {
		if (FOLDED_KEYS.has(p.key)) return `\t\t${p.key}:\n\t\t\t${serializeValue(p.value)},`;
		if (MULTILINE_ARRAY_KEYS.has(p.key) && Array.isArray(p.value) && p.value.length) {
			const items = p.value.map((v) => `\t\t\t${serializeValue(v)},`);
			return `\t\t${p.key}: [\n${items.join("\n")}\n\t\t],`;
		}
		return `\t\t${p.key}: ${serializeValue(p.value)},`;
	});
	return `{\n${lines.join("\n")}\n\t}`;
}

/** 把整个数组换成 pairsList（条目有序对数组）。数组外字节不动。 */
export function applyEntries(parsed, pairsList) {
	const block = parsed.block;
	const body = pairsList.map((pairs) => `\t${serializeEntry(pairs)},\n`).join("");
	const next = pairsList.length ? `[\n${body}]` : "[]";
	return parsed.text.slice(0, block.start) + next + parsed.text.slice(block.end);
}

/** round-trip 门禁：数组外逐字节一致；条目数据 == 预期。 */
export function verify(beforeText, afterText, expectedPairsList) {
	const before = parseFile(beforeText);
	const after = parseFile(afterText);
	const outside = (text, parsed) => text.slice(0, parsed.block.start) + text.slice(parsed.block.end);
	if (outside(beforeText, before) !== outside(afterText, after)) {
		return { ok: false, reason: "数组之外的内容被改动了", detail: [] };
	}
	const want = expectedPairsList.map((pairs) => Object.fromEntries(pairs.map((p) => [p.key, p.value])));
	const got = listEntries(after);
	if (JSON.stringify(got) !== JSON.stringify(want)) {
		return { ok: false, reason: `条目重解析后与预期不一致`, detail: [`${got.length} 条 vs 预期 ${want.length} 条`] };
	}
	return { ok: true };
}
