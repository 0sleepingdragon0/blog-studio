// 共享 TS 字面量手术刀工具（tools / changelog 两个域共用，无业务语义）。
// 只认两个目标文件里出现的形状：字符串 / 数字 / 布尔 / 单行数组 / 多行字符串数组 / 标识符引用。
// 认不出的值保留为 { __raw } 原样吐回；条目里有注释之类切不开的内容直接报错拒写。
// 不做通用 TS 解析器（ROADMAP E 的警告）——形状变了就让人来看。

/** 引号感知地扫配对闭符号。openAt 必须指向开符号；返回 end 为闭符号后一位。 */
export function scanBalanced(text, openAt, open = "{", close = "}") {
	let depth = 0;
	let i = openAt;
	let inStr = null;
	while (i < text.length) {
		const ch = text[i];
		if (inStr) {
			if (ch === "\\") i += 2;
			else {
				if (ch === inStr) inStr = null;
				i += 1;
			}
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			inStr = ch;
			i += 1;
			continue;
		}
		if (ch === open) depth += 1;
		else if (ch === close) {
			depth -= 1;
			if (depth === 0) return { start: openAt, end: i + 1 };
		}
		i += 1;
	}
	throw new Error(`没找到与第 ${openAt} 字节配对的 ${close}（文件形状变了，回来改 codec）`);
}

/** 定位 `const <name>… = [` 的数组声明。返回 { start, end, inner }（start 指向 `[`，end 在 `]` 后一位）。 */
export function findArrayBlock(text, name, label) {
	const re = new RegExp(`(?:export\\s+)?const\\s+${name}\\s*(?::[^=\\n]+)?=\\s*\\[`);
	const m = re.exec(text);
	if (!m) throw new Error(`${label} 里找不到 ${name} 的数组声明（文件形状变了，回来改 codec）`);
	const lb = m.index + m[0].length - 1;
	const { end } = scanBalanced(text, lb, "[", "]");
	return { start: lb, end, inner: text.slice(lb + 1, end - 1) };
}

/** 引号感知地找顶层 { … } 区间（相对传入文本），条目对象必须是顶层。 */
export function topLevelObjectSpans(inner) {
	const out = [];
	let i = 0;
	let inStr = null;
	while (i < inner.length) {
		const ch = inner[i];
		if (inStr) {
			if (ch === "\\") i += 2;
			else {
				if (ch === inStr) inStr = null;
				i += 1;
			}
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			inStr = ch;
			i += 1;
			continue;
		}
		if (ch === "{") {
			const span = scanBalanced(inner, i, "{", "}");
			out.push({ start: i, end: span.end });
			i = span.end;
			continue;
		}
		i += 1;
	}
	return out;
}

/** 引号 / 括号感知地按顶层逗号切段。 */
export function splitTopLevel(text) {
	const parts = [];
	let depth = 0;
	let inStr = null;
	let cur = "";
	for (let i = 0; i < text.length; i++) {
		const ch = text[i];
		if (inStr) {
			cur += ch;
			if (ch === "\\") {
				cur += text[i + 1] || "";
				i += 1;
			} else if (ch === inStr) inStr = null;
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") {
			inStr = ch;
			cur += ch;
			continue;
		}
		if (ch === "{" || ch === "[" || ch === "(") depth += 1;
		if (ch === "}" || ch === "]" || ch === ")") depth -= 1;
		if (ch === "," && depth === 0) {
			parts.push(cur);
			cur = "";
			continue;
		}
		cur += ch;
	}
	if (cur.trim() !== "") parts.push(cur);
	return parts;
}

/** 解析一个值。认不出原样保留；多行数组只有全元素可解析时才认。 */
export function parseValueRaw(raw) {
	const t = raw.trim();
	if (t.startsWith('"')) return JSON.parse(t);
	if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
	if (t === "true") return true;
	if (t === "false") return false;
	if (t.startsWith("[") && t.endsWith("]")) {
		const vals = splitTopLevel(t.slice(1, -1)).map(parseValueRaw);
		if (vals.every((v) => v === null || typeof v !== "object" || Array.isArray(v))) return vals;
		return { __raw: t };
	}
	return { __raw: t };
}

/** 序列化一个值。{ __raw } 原样吐回。 */
export function serializeValue(v) {
	if (v && typeof v === "object" && !Array.isArray(v) && v.__raw !== undefined) return v.__raw;
	if (typeof v === "string") return JSON.stringify(v);
	if (typeof v === "number") {
		if (!Number.isFinite(v)) throw new Error(`不是合法数字：${JSON.stringify(v)}`);
		return String(v);
	}
	if (typeof v === "boolean") return String(v);
	if (Array.isArray(v)) return `[${v.map(serializeValue).join(", ")}]`;
	throw new Error(`不认识的值的形状：${JSON.stringify(v)}`);
}

/** 对象体（不含花括号）→ 有序键值对。切不开或不是 key: value 就报错拒写。 */
export function parsePairs(body) {
	const pairs = [];
	for (const part of splitTopLevel(body)) {
		const t = part.trim();
		if (!t) continue;
		const m = /^([A-Za-z_$][\w$]*)\s*:\s*([\s\S]+)$/.exec(t);
		if (!m) throw new Error(`条目里有认不出的内容（注释或非 key: value），拒写：${t.slice(0, 60)}`);
		pairs.push({ key: m[1], value: parseValueRaw(m[2]) });
	}
	return pairs;
}
