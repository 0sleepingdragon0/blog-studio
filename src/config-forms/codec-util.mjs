// 通用手术刀工具（ROADMAP E 的延伸）：只认两种值形状——
//   1) 单行标量（数字 / 布尔 / 单行字符串），行尾逗号；
//   2) 独立成行的双引号字符串（prettier 会把长 content 折到下一行）。
// 数组 / 对象 / 多行块一律只读，字节不动。round-trip 靠"未改键的整段文本逐字节一致"。

/** 引号感知地找配对闭符号。返回 { start: 开符号下标, end: 闭符号下标 + 1 }。 */
export function braceScan(text, openAt, open = "{", close = "}") {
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

/** 找到声明里的对象体 `{…}`。 */
export function locateDecl(text, decl) {
	const at = text.indexOf(decl);
	if (at === -1) throw new Error(`找不到声明：${decl}（文件形状变了，回来改 codec）`);
	const brace = text.indexOf("{", at + decl.length - 1);
	if (brace === -1) throw new Error(`声明后面没有 {：${decl}`);
	return braceScan(text, brace);
}

/** 找冒号之后的值区间。数组/对象返回 null（只读）。 */
export function valueSpan(text, colon) {
	let i = colon;
	while (i < text.length && /\s/.test(text[i])) i += 1;
	if (text[i] === '"') {
		const start = i;
		i += 1;
		while (i < text.length) {
			if (text[i] === "\\") {
				i += 2;
				continue;
			}
			if (text[i] === '"') {
				i += 1;
				break;
			}
			i += 1;
		}
		if (i > text.length) throw new Error("字符串字面量没闭合");
		return { start, end: i };
	}
	if (text[i] === "[" || text[i] === "{") return null;
	const start = i;
	while (i < text.length && text[i] !== "," && text[i] !== "\n" && text[i] !== "}") i += 1;
	const end = start + text.slice(start, i).trimEnd().length;
	if (end === start) throw new Error("冒号后面没有值");
	return { start, end };
}

export function parseValue(text, span) {
	const raw = text.slice(span.start, span.end);
	if (raw.startsWith('"')) return JSON.parse(raw);
	if (/^-?\d+(\.\d+)?$/.test(raw)) return Number(raw);
	if (raw === "true") return true;
	if (raw === "false") return false;
	return { __raw: raw };
}

export function serializeValue(v) {
	if (typeof v === "string") return JSON.stringify(v);
	if (typeof v === "number") {
		if (!Number.isFinite(v)) throw new Error(`不是合法数字：${JSON.stringify(v)}`);
		return String(v);
	}
	if (typeof v === "boolean") return String(v);
	throw new Error(`只支持字符串 / 数字 / 布尔：${JSON.stringify(v)}`);
}

/** 解析对象体的顶层键（行首恰好一个 tab）。 */
export function parseObjectFile(text, decl) {
	const body = locateDecl(text, decl);
	const innerStart = body.start + 1;
	const inner = text.slice(innerStart, body.end - 1);
	const re = /(^|\n)\t([A-Za-z_$][\w$]*)\s*:/g;
	const marks = [];
	let m;
	while ((m = re.exec(inner))) marks.push({ key: m[2], colon: innerStart + m.index + m[0].length });
	const fields = marks.map((cur, i) => {
		const regionStart = cur.colon;
		const regionEnd = i + 1 < marks.length ? marks[i + 1].colon : body.end - 1;
		const span = valueSpan(text, cur.colon);
		const value = span ? parseValue(text, span) : null;
		const editable = Boolean(span) && !(value && typeof value === "object" && value.__raw !== undefined);
		return { key: cur.key, colon: cur.colon, regionStart, regionEnd, span, value, editable };
	});
	return { text, body, fields, valueOf: (k) => fields.find((f) => f.key === k)?.value };
}

export function editableFields(parsed) {
	return parsed.fields.filter((f) => f.editable).map((f) => ({ key: f.key, value: f.value, kind: typeof f.value }));
}

export function readonlyKeys(parsed) {
	return parsed.fields.filter((f) => !f.editable).map((f) => f.key);
}

/** 只替换每个键的值区间，缩进 / 逗号 / 注释原样保留。 */
export function applyValues(parsed, values) {
	const byKey = new Map(parsed.fields.map((f) => [f.key, f]));
	const edits = Object.entries(values).map(([key, want]) => {
		const f = byKey.get(key);
		if (!f) throw new Error(`没有这个键：${key}`);
		if (!f.editable) throw new Error(`${key} 是数组 / 对象 / 常量引用，只读`);
		if (typeof want !== typeof f.value) throw new Error(`${key} 的类型变了（${typeof f.value} → ${typeof want}），拒改`);
		return { start: f.span.start, end: f.span.end, text: serializeValue(want) };
	});
	edits.sort((a, b) => b.start - a.start);
	let out = parsed.text;
	for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
	return out;
}

/** round-trip：键数量 / 顺序不变；未改键的整段文本逐字节一致；改过的键重解析回预期。
 *  用"整段"而不是"值区间"是因为只读数组没有值区间，必须也能被守住。 */
export function verifyValues(beforeText, afterText, values, decl) {
	const before = parseObjectFile(beforeText, decl);
	const after = parseObjectFile(afterText, decl);
	if (before.fields.length !== after.fields.length) return { ok: false, reason: "顶层键数量变了" };
	for (let i = 0; i < before.fields.length; i++) {
		const b = before.fields[i];
		const a = after.fields[i];
		if (b.key !== a.key) return { ok: false, reason: `第 ${i + 1} 个键从 ${b.key} 变成了 ${a.key}` };
		if (b.key in values) continue;
		const bText = beforeText.slice(b.regionStart, b.regionEnd);
		const aText = afterText.slice(a.regionStart, a.regionEnd);
		if (bText !== aText) return { ok: false, reason: `没动的键 ${b.key} 的文本被改了` };
	}
	for (const [key, want] of Object.entries(values)) {
		const a = after.fields.find((f) => f.key === key);
		if (!a?.editable) return { ok: false, reason: `${key} 改完之后不是可编辑标量了` };
		if (a.value !== want) {
			return { ok: false, reason: `${key} 重解析后与预期不一致`, detail: [`${JSON.stringify(a.value)} vs ${JSON.stringify(want)}`] };
		}
	}
	return { ok: true };
}
