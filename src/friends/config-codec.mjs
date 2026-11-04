// friendsConfig.ts 的手术刀 codec（ROADMAP D）。
// 这个文件只有两个数组块归工具管（friendsProjects / friendsConfig），其余（import、
// friendsPageConfig、getEnabledFriends）必须字节不动。所以解析是"引号感知的区间定位"：
// 找到 `export const <name>: FriendLink[] = [` 到配对 `]` 的区间，条目是顶层 `{ ... }`，
// 块外一字节都不碰。round-trip 检查：重解析新文本，块外必须逐字节一致，条目数据必须与预期完全相等。
// 不写通用 TS 解析器（ROADMAP E 的警告）——只认这一种形状，形状变了就报错让人看。

const ARRAY_NAMES = ["friendsProjects", "friendsConfig"];

/** 引号感知地扫一段文本，返回顶层 { } 区间列表（[start, endEnd]，含花括号）。 */
function topLevelObjects(text, from, to) {
	const out = [];
	let i = from;
	let inStr = null;
	while (i < to) {
		const ch = text[i];
		if (inStr) {
			if (ch === "\\") i += 2;
			else if (ch === inStr) inStr = null;
			i += 1;
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			inStr = ch;
			i += 1;
			continue;
		}
		if (ch === "{") {
			let depth = 1;
			let j = i + 1;
			while (j < to && depth > 0) {
				const c2 = text[j];
				if (inStr) {
					if (c2 === "\\") j += 1;
					else if (c2 === inStr) inStr = null;
				} else if (c2 === '"' || c2 === "'" || c2 === "`") inStr = c2;
				else if (c2 === "{") depth += 1;
				else if (c2 === "}") depth -= 1;
				j += 1;
			}
			if (depth !== 0) throw new Error("friendsConfig.ts 的对象字面量没闭合（有跨行的花括号？）");
			out.push([i, j]);
			i = j;
			continue;
		}
		i += 1;
	}
	return out;
}

function parseValue(raw) {
	const t = raw.trim();
	if (/^".*"$/s.test(t)) return JSON.parse(t.replace(/\n/g, "\\n"));
	if (/^-?\d+$/.test(t)) return Number(t);
	if (t === "true") return true;
	if (t === "false") return false;
	if (/^\[[^\[\]]*\]$/s.test(t)) {
		// 单行字符串数组（FriendLink.tags 的形状），复用 JSON：["a", "b"]
		try {
			return JSON.parse(t.replace(/'/g, '"'));
		} catch {
			return t; // 认不出就当原文保留（serialize 时按 unknown 原样吐回）
		}
	}
	return { __raw: t }; // 其它形状（模板串、常量引用）原样保留，不许工具猜
}

function isPlain(v) {
	return v === null || typeof v === "string" || typeof v === "number" || typeof v === "boolean" || Array.isArray(v);
}

function parseEntry(body) {
	// body 是去掉外层花括号的对象体：引号感知地按顶层逗号切，再逐段 `key: value`
	const pairs = [];
	const parts = [];
	let depth = 0;
	let inStr = null;
	let cur = "";
	for (let i = 0; i < body.length; i++) {
		const ch = body[i];
		if (inStr) {
			cur += ch;
			if (ch === "\\") {
				cur += body[i + 1] || "";
				i += 1;
			} else if (ch === inStr) inStr = null;
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			inStr = ch;
			cur += ch;
			continue;
		}
		if (ch === "{" || ch === "[") depth += 1;
		if (ch === "}" || ch === "]") depth -= 1;
		if (ch === "," && depth === 0) {
			parts.push(cur);
			cur = "";
			continue;
		}
		cur += ch;
	}
	if (cur.trim() !== "") parts.push(cur);
	for (const p of parts) {
		const m = /^([A-Za-z_$][\w$]*)\s*:\s*([\s\S]+)$/.exec(p.trim());
		if (!m) continue;
		pairs.push({ key: m[1], value: parseValue(m[2]) });
	}
	return pairs;
}

function serializeValue(v) {
	if (v && typeof v === "object" && !Array.isArray(v) && v.__raw !== undefined) return v.__raw;
	if (typeof v === "string") return JSON.stringify(v);
	if (Array.isArray(v)) return `[${v.map((x) => JSON.stringify(x)).join(", ")}]`;
	return String(v);
}

function serializeEntry(pairs) {
	return `{ ${pairs.map((p) => `${p.key}: ${serializeValue(p.value)}`).join(", ")} }`;
}

/** 定位一个数组块。返回 { start, end, entries, empty } —— start 指向 `[`，end 在 `]` 后一位。 */
function locateArray(text, name) {
	const decl = `export const ${name}: FriendLink[] =`;
	const at = text.indexOf(decl);
	if (at === -1) throw new Error(`friendsConfig.ts 里找不到 ${decl}（文件形状变了，回来改 codec）`);
	const lb = text.indexOf("[", at + decl.length);
	if (lb === -1) throw new Error(`${name} 的数组没找到开括号`);
	// 引号感知找配对的 ]（起点已在 [ 内，深度从 1 数起；条目对象的花括号同深度计）
	let i = lb + 1;
	let inStr = null;
	let depth = 1;
	while (i < text.length) {
		const ch = text[i];
		if (inStr) {
			if (ch === "\\") i += 1;
			else if (ch === inStr) inStr = null;
			i += 1;
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			inStr = ch;
			i += 1;
			continue;
		}
		if (ch === "[" || ch === "{") depth += 1;
		if (ch === "]" || ch === "}") {
			depth -= 1;
			if (depth === 0) break;
		}
		i += 1;
	}
	if (depth !== 0) throw new Error(`${name} 的数组括号没闭合`);
	const rb = i; // 指向 ]
	const inner = text.slice(lb + 1, rb);
	const entries = topLevelObjects(inner, 0, inner.length).map(([s, e]) => parseEntry(inner.slice(s + 1, e - 1)));
	return { start: lb, end: rb + 1, entries, inner };
}

/** 解析整份 friendsConfig.ts。 */
export function parseConfig(text) {
	const blocks = {};
	for (const name of ARRAY_NAMES) {
		const loc = locateArray(text, name);
		blocks[name] = loc;
	}
	return { text, blocks };
}

export function listEntries(parsed, name) {
	return parsed.blocks[name].entries.map((pairs) => Object.fromEntries(pairs.map((p) => [p.key, p.value])));
}

/** 把 name 数组的条目整体替换成 items（[{key,value} 有序对]）。
 *  decl 头和后面的 `;` 都在区间外，字节不动。 */
export function applyConfig(parsed, name, items) {
	const loc = parsed.blocks[name];
	const indent = "\t";
	const lines = items.map((pairs) => indent + serializeEntry(pairs) + ",");
	const block = lines.length ? `[\n${lines.join("\n")}\n]` : "[]";
	return parsed.text.slice(0, loc.start) + block + parsed.text.slice(loc.end);
}

/** round-trip 门禁：换完之后重解析，块外逐字节一致、两个数组的数据与预期完全相等。 */
export function verifyConfig(beforeText, afterText, expect) {
	const before = parseConfig(beforeText);
	const after = parseConfig(afterText);
	// 块外 = 挖掉两个数组区间后剩下的部分，必须逐字节一致
	const strip = (text, p) => {
		let out = "";
		let cursor = 0;
		for (const name of ARRAY_NAMES) {
			const loc = p.blocks[name];
			// decl 头也算块外的一部分，从 `=` 后的 `[` 开始挖
			out += text.slice(cursor, loc.start);
			cursor = loc.end;
		}
		return out + text.slice(cursor);
	};
	if (strip(beforeText, before) !== strip(afterText, after)) {
		return { ok: false, reason: "两个数组之外的内容被改动了", detail: [] };
	}
	for (const name of ARRAY_NAMES) {
		const want = expect[name] ?? listEntries(before, name);
		const got = listEntries(after, name);
		if (JSON.stringify(got) !== JSON.stringify(want)) {
			return { ok: false, reason: `${name} 重解析后与预期不一致`, detail: [`${got.length} 条 vs 预期 ${want.length} 条`] };
		}
	}
	return { ok: true };
}
