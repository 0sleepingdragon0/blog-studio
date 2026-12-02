// tools.astro 的手术刀 codec（ROADMAP K）。
// 只认 myTools / thirdPartyTools 两个数组块（toolSections 的标题说明只读解析、解析不了就用默认名）。
// 数组外一字节不碰；条目按文件现有的多行 tab 风格序列化，对现有条目必须逐字节还原（测试里守着）。
// round-trip：重解析后数组外逐字节一致、另一个数组数据不动、目标数组与预期完全相等。
import { findArrayBlock, topLevelObjectSpans, parsePairs, serializeValue } from "../shared/literal.mjs";

export const ARRAY_NAMES = ["myTools", "thirdPartyTools"];
const DEFAULT_TITLES = { myTools: "本人项目", thirdPartyTools: "非本人项目" };
// 条目键的规范顺序；不在这张表里的键按原顺序垫后（只读未知键，不许丢）
const ENTRY_ORDER = ["name", "description", "icon", "image", "platforms", "url", "isFree", "isMine", "isRecommended", "accent"];

function parseSections(text) {
	const out = {};
	try {
		const block = findArrayBlock(text, "toolSections", "tools.astro");
		for (const span of topLevelObjectSpans(block.inner)) {
			const pairs = parsePairs(block.inner.slice(span.start + 1, span.end - 1));
			const get = (k) => pairs.find((p) => p.key === k)?.value;
			const ref = get("tools");
			const id = ref && typeof ref === "object" && ref.__raw !== undefined ? ref.__raw : null;
			if (ARRAY_NAMES.includes(id)) out[id] = { title: get("title"), description: get("description") };
		}
	} catch {
		// 分区标题只是展示用；文件形状变了就回默认名，不阻断卡片编辑
	}
	return out;
}

export function parseFile(text) {
	const blocks = {};
	for (const name of ARRAY_NAMES) {
		const block = findArrayBlock(text, name, "tools.astro");
		const entries = topLevelObjectSpans(block.inner).map((span) => ({
			start: block.start + 1 + span.start,
			end: block.start + 1 + span.end,
			pairs: parsePairs(block.inner.slice(span.start + 1, span.end - 1)),
		}));
		blocks[name] = { ...block, entries };
	}
	return { text, blocks, sections: parseSections(text) };
}

export function listEntries(parsed, name) {
	return parsed.blocks[name].entries.map((e) => Object.fromEntries(e.pairs.map((p) => [p.key, p.value])));
}

/** payload（前端给的已知字段）+ 原条目有序对 → 新有序对。顺序：规范表 > 原顺序 > 未知键垫后。 */
export function buildPairs(array, entry, originalPairs = []) {
	const values = new Map(originalPairs.map((p) => [p.key, p.value]));
	values.set("name", entry.name);
	values.set("description", entry.description);
	values.set("icon", entry.icon);
	values.set("platforms", entry.platforms);
	values.set("url", entry.url);
	values.set("isFree", entry.isFree === true);
	if (array === "myTools") values.set("isMine", true);
	else values.delete("isMine");
	if (entry.isRecommended === true) values.set("isRecommended", true);
	else values.delete("isRecommended");
	values.set("accent", entry.accent);
	if (entry.image) values.set("image", entry.image);
	else values.delete("image");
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
	const lines = pairs.map((p) => `\t\t${p.key}: ${serializeValue(p.value)},`);
	return `{\n${lines.join("\n")}\n\t}`;
}

/** 把 name 数组整体换成 pairsList（条目有序对数组）。数组外字节不动。 */
export function applyEntries(parsed, name, pairsList) {
	const block = parsed.blocks[name];
	const body = pairsList.map((pairs) => `\t${serializeEntry(pairs)},\n`).join("");
	const next = pairsList.length ? `[\n${body}]` : "[]";
	return parsed.text.slice(0, block.start) + next + parsed.text.slice(block.end);
}

function stripBlocks(text, parsed) {
	const spans = ARRAY_NAMES.map((n) => parsed.blocks[n]).sort((a, b) => a.start - b.start);
	let out = "";
	let cursor = 0;
	for (const b of spans) {
		out += text.slice(cursor, b.start);
		cursor = b.end;
	}
	return out + text.slice(cursor);
}

/** round-trip 门禁：数组外逐字节一致；目标数组数据 == 预期；另一个数组数据不动。 */
export function verify(beforeText, afterText, array, expectedPairsList) {
	const before = parseFile(beforeText);
	const after = parseFile(afterText);
	if (stripBlocks(beforeText, before) !== stripBlocks(afterText, after)) {
		return { ok: false, reason: "两个数组之外的内容被改动了", detail: [] };
	}
	const otherName = array === "myTools" ? "thirdPartyTools" : "myTools";
	if (JSON.stringify(listEntries(before, otherName)) !== JSON.stringify(listEntries(after, otherName))) {
		return { ok: false, reason: `另一个数组 ${otherName} 被改动了`, detail: [] };
	}
	const want = expectedPairsList.map((pairs) => Object.fromEntries(pairs.map((p) => [p.key, p.value])));
	const got = listEntries(after, array);
	if (JSON.stringify(got) !== JSON.stringify(want)) {
		return { ok: false, reason: `${array} 重解析后与预期不一致`, detail: [`${got.length} 条 vs 预期 ${want.length} 条`] };
	}
	return { ok: true };
}

export function sectionTitle(parsed, name) {
	return parsed.sections[name]?.title || DEFAULT_TITLES[name];
}

export function sectionDescription(parsed, name) {
	return parsed.sections[name]?.description || "";
}
