// siteConfig.ts 的手术刀 codec（ROADMAP E）。这条按 ROADMAP 的警告做收敛：
// 只碰"顶层单行标量键"（title / subtitle / site_url / timezone / 布尔 / 数字这一档），
// 多行块（themeColor / keywords / navbar / pages …）一律只读、字节不动——真要改走"在编辑器里打开"。
// round-trip：重解析后，未改键的值区间逐字节一致，改过的键解析回预期值，块外不动。

/** 引号感知扫到对象体的闭合 `}`。返回体区间。 */
function locateObject(text) {
	const decl = "export const siteConfig: SiteConfig = {";
	const at = text.indexOf(decl);
	if (at === -1) throw new Error("siteConfig.ts 里找不到主对象（文件形状变了，回来改 codec）");
	const bodyStart = at + decl.length;
	let i = bodyStart;
	let depth = 1;
	let inStr = null;
	while (i < text.length && depth > 0) {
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
		if (ch === "{" || ch === "[") depth += 1;
		else if (ch === "}" || ch === "]") depth -= 1;
		i += 1;
	}
	if (depth !== 0) throw new Error("siteConfig.ts 的主对象没闭合");
	return { bodyStart, bodyEnd: i - 1 };
}

function parseScalar(raw) {
	const t = raw.trim().replace(/,$/, "");
	if (/^".*"$/s.test(t)) return JSON.parse(t.replace(/\n/g, "\\n"));
	if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
	if (t === "true") return true;
	if (t === "false") return false;
	return { __raw: t };
}

/** 顶层键清单：key、值区间（在整份文本里的 [start,end]）、是否单行、解析值。 */
export function parseSiteConfig(text) {
	const { bodyStart, bodyEnd } = locateObject(text);
	const body = text.slice(bodyStart, bodyEnd);
	// 顶层键：行首恰好一个 tab 的 `key:`（本文件缩进风格固定）
	const re = /(^|\n)\t([A-Za-z_$][\w$]*)\s*:/g;
	const marks = [];
	let m;
	while ((m = re.exec(body))) {
		marks.push({ key: m[2], keyStart: m.index + m[1].length, colon: m.index + m[0].length });
	}
	const fields = [];
	for (let i = 0; i < marks.length; i++) {
		const cur = marks[i];
		const regionStart = bodyStart + cur.colon;
		const regionEnd = bodyStart + (i + 1 < marks.length ? marks[i + 1].keyStart : body.length);
		const region = text.slice(regionStart, regionEnd);
		// 单行标量的判定看"冒号后第一行"：非空且以逗号收尾。region 本身混着下一个键的注释行，不能拿来判。
		const nl = text.indexOf("\n", regionStart);
		const firstLine = nl === -1 ? text.slice(regionStart) : text.slice(regionStart, nl);
		const singleLine = firstLine.trim() !== "" && firstLine.trim().endsWith(",");
		fields.push({
			key: cur.key,
			regionStart,
			regionEnd,
			region,
			singleLine,
			value: singleLine ? parseScalar(firstLine) : null,
		});
	}
	return { text, fields };
}

/** 可编辑 = 顶层单行标量（且不是常量引用）。 */
export function editableFields(parsed) {
	return parsed.fields
		.filter((f) => f.singleLine && !(f.value && typeof f.value === "object" && f.value.__raw !== undefined))
		.map((f) => ({ key: f.key, value: f.value, kind: typeof f.value }));
}

export function readonlyKeys(parsed) {
	return parsed.fields.filter((f) => !f.singleLine || (f.value && typeof f.value === "object" && f.value.__raw !== undefined)).map((f) => f.key);
}

function serializeValue(kind, v) {
	if (kind === "string") return JSON.stringify(String(v));
	if (kind === "number") {
		if (!Number.isFinite(Number(v))) throw new Error(`不是合法数字：${JSON.stringify(v)}`);
		return String(Number(v));
	}
	if (kind === "boolean") {
		if (typeof v === "boolean") return String(v);
		if (v === "true") return "true";
		if (v === "false") return "false";
		throw new Error(`布尔键收到怪值：${JSON.stringify(v)}`);
	}
	throw new Error(`这个键的类型不支持：${kind}`);
}

/** 应用键值改动。values: { key: newValue }。只做行级替换——多行块的值区间里混着下一个键的
 *  注释行，按区间替换会把注释吃掉；单行键整行换是安全的。 */
export function applySiteConfig(parsed, values) {
	const editable = new Map(editableFields(parsed).map((f) => [f.key, f]));
	let out = parsed.text;
	for (const f of [...parsed.fields].sort((a, b) => b.regionStart - a.regionStart)) {
		if (!(f.key in values)) continue;
		if (!f.singleLine) throw new Error(`${f.key} 是多行块，只读——去编辑器里改`);
		const def = editable.get(f.key);
		if (!def) throw new Error(`${f.key} 是常量引用（raw），只读`);
		const lineStart = out.lastIndexOf("\n", f.regionStart - 1) + 1;
		let lineEnd = out.indexOf("\n", f.regionStart);
		if (lineEnd === -1) lineEnd = out.length;
		const line = out.slice(lineStart, lineEnd);
		if (!/^\t[A-Za-z_$][\w$]*\s*:.*,\s*$/.test(line)) throw new Error(`${f.key} 那一行形状认不出（行尾没逗号？），拒改`);
		out = out.slice(0, lineStart) + `\t${f.key}: ${serializeValue(def.kind, values[f.key])},` + out.slice(lineEnd);
	}
	return out;
}

/** round-trip：重解析，块外不动；未改键区间逐字节一致；改过的键解析回预期。 */
export function verifySiteConfig(beforeText, afterText, values) {
	const before = parseSiteConfig(beforeText);
	const after = parseSiteConfig(afterText);
	if (before.fields.length !== after.fields.length) return { ok: false, reason: "顶层键数量变了" };
	for (let i = 0; i < before.fields.length; i++) {
		const b = before.fields[i];
		const a = after.fields[i];
		if (b.key !== a.key) return { ok: false, reason: `第 ${i + 1} 个键从 ${b.key} 变成了 ${a.key}` };
		if (!(b.key in values) && b.region !== a.region) {
			return { ok: false, reason: `没动的键 ${b.key} 的文本被改了` };
		}
	}
	for (const [key, want] of Object.entries(values)) {
		const a = after.fields.find((f) => f.key === key);
		if (!a?.singleLine) return { ok: false, reason: `${key} 改完之后不是单行了` };
		const got = a.value; // parseSiteConfig 已按"冒号后第一行"解析，region 里混着注释不能拿来比
		if (got !== want) {
			return { ok: false, reason: `${key} 重解析后与预期不一致`, detail: [`${JSON.stringify(got)} vs ${JSON.stringify(want)}`] };
		}
	}
	return { ok: true };
}
