// musicConfig.ts 的手术刀 codec（ROADMAP I）。三层结构，只碰三处：
//   顶层标量（showInNavbar / mode / volume / playMode / showLyrics）——行级替换
//   meting.* 子键（api / server / type / id / auth）——行级替换；fallbackApis 多行只读
//   local.playlist 数组——整体重写（条目 { name, artist, url, cover?, lrc? }）
// 其余字节一律不动。round-trip：挖掉所有可动区间后逐字节一致 + 重解析数据与预期全等。
// site-codec 的教训沿用：值区间混着下一键注释行，标量只能行级替换；单行判定看"冒号后第一行"。

const DECL = "export const musicPlayerConfig: MusicPlayerConfig = {";

/** 引号感知扫一个 { } 块，返回体区间（不含首尾花括号）。 */
function locateBlock(text, decl, from = 0) {
	const at = text.indexOf(decl, from);
	if (at === -1) throw new Error(`找不到 ${decl.slice(0, 40)}…（文件形状变了，回来改 codec）`);
	const bodyStart = at + decl.length;
	let i = bodyStart;
	let depth = 1;
	let inStr = null;
	while (i < text.length && depth > 0) {
		const ch = text[i];
		if (inStr) {
			if (ch === "\\") i += 1; // 连转义的下一个字符一起跳过
			else if (ch === inStr) inStr = null;
			i += 1;
			continue;
		}
		if (ch === '"' || ch === "'" || ch === "`") inStr = ch;
		else if (ch === "{" || ch === "[") depth += 1;
		else if (ch === "}" || ch === "]") depth -= 1;
		i += 1;
	}
	if (depth !== 0) throw new Error("块没闭合");
	return { declStart: at, bodyStart, bodyEnd: i - 1 };
}

/** 按 depth 层缩进扫 `key:` 标记（引号感知）。 */
function scanKeys(text, bodyStart, bodyEnd, depth) {
	const mark = "\t".repeat(depth);
	const re = new RegExp(`(^|\\n)${mark}([A-Za-z_$][\\w$]*)\\s*:\\s`, "g");
	const out = [];
	const body = text.slice(bodyStart, bodyEnd);
	let m;
	while ((m = re.exec(body))) {
		out.push({ key: m[2], keyStart: bodyStart + m.index + m[1].length });
	}
	return out;
}

function firstLineOf(text, pos) {
	const nl = text.indexOf("\n", pos);
	return nl === -1 ? text.slice(pos) : text.slice(pos, nl);
}

function parseScalar(raw) {
	const t = raw.trim().replace(/,$/, "");
	if (/^".*"$/s.test(t)) return JSON.parse(t.replace(/\n/g, "\\n"));
	if (/^-?\d+(\.\d+)?$/.test(t)) return Number(t);
	if (t === "true") return true;
	if (t === "false") return false;
	return { __raw: t };
}

export function serializeScalar(v) {
	if (typeof v === "string") return JSON.stringify(v);
	if (typeof v === "number") {
		if (!Number.isFinite(v)) throw new Error(`不是合法数字：${JSON.stringify(v)}`);
		return String(v);
	}
	if (typeof v === "boolean") return String(v);
	throw new Error(`这个值序列化不了：${JSON.stringify(v)}`);
}

function lineSpan(text, pos) {
	const start = text.lastIndexOf("\n", pos - 1) + 1;
	let end = text.indexOf("\n", pos);
	if (end === -1) end = text.length;
	return { start, end };
}

/** 引号感知按顶层分隔符切（对象体切条目 / 条目体切键值对共用）。 */
function splitTopLevel(s) {
	const parts = [];
	let depth = 0;
	let inStr = null;
	let cur = "";
	for (let i = 0; i < s.length; i++) {
		const ch = s[i];
		if (inStr) {
			cur += ch;
			if (ch === "\\") {
				cur += s[i + 1] || "";
				i += 1;
				continue;
			}
			if (ch === inStr) inStr = null;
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
	return parts;
}

function parseScalarPairs(objectBody) {
	const pairs = [];
	for (const part of splitTopLevel(objectBody)) {
		const m = /^([A-Za-z_$][\w$]*)\s*:\s*([\s\S]+)$/.exec(part.trim());
		if (m) pairs.push({ key: m[1], value: parseScalar(m[2]) });
	}
	return pairs;
}

/** 解析整份 musicConfig.ts。 */
export function parseMusicConfig(text) {
	const root = locateBlock(text, DECL);
	const fields = [];
	let meting = null;
	let local = null;
	const marks = scanKeys(text, root.bodyStart, root.bodyEnd, 1);
	for (const cur of marks) {
		const colon = text.indexOf(":", cur.keyStart) + 1;
		const firstLine = firstLineOf(text, colon);
		const single = firstLine.trim() !== "" && firstLine.trim().endsWith(",");
		if (single) {
			fields.push({ key: cur.key, linePos: colon, single: true, value: parseScalar(firstLine) });
			continue;
		}
		if (firstLine.trim().endsWith("{") && (cur.key === "meting" || cur.key === "local")) {
			const decl = `${cur.key}: {`;
			const block = locateBlock(text, decl, cur.keyStart);
			const node = { key: cur.key, ...block };
			if (cur.key === "meting") {
				node.scalars = [];
				node.readonly = [];
				for (const sub of scanKeys(text, block.bodyStart, block.bodyEnd, 2)) {
					const subColon = text.indexOf(":", sub.keyStart) + 1;
					const subLine = firstLineOf(text, subColon);
					const subSingle = subLine.trim() !== "" && subLine.trim().endsWith(",");
					const info = { key: sub.key, linePos: subColon, single: subSingle, value: subSingle ? parseScalar(subLine) : null };
					(subSingle ? node.scalars : node.readonly).push(info);
				}
				meting = node;
			} else {
				local = node;
			}
		}
	}
	// local.playlist：块内 2 缩进找 `playlist: [`，引号感知找配对 `]`
	let playlist = null;
	if (local) {
		const pk = scanKeys(text, local.bodyStart, local.bodyEnd, 2).find((k) => k.key === "playlist");
		if (pk) {
			const colon = text.indexOf(":", pk.keyStart) + 1;
			const lb = text.indexOf("[", colon);
			if (lb === -1) throw new Error("playlist 没找到开括号");
			let i = lb + 1;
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
				if (ch === '"' || ch === "'" || ch === "`") inStr = ch;
				else if (ch === "{" || ch === "[") depth += 1;
				else if (ch === "}" || ch === "]") depth -= 1;
				i += 1;
			}
			if (depth !== 0) throw new Error("playlist 数组没闭合");
			const inner = text.slice(lb + 1, i - 1);
			const entries = splitTopLevel(inner)
				.map((p) => p.trim())
				.filter((p) => p !== "")
				.map((raw) => parseScalarPairs(raw.replace(/^\{/, "").replace(/\}$/, "")));
			playlist = { start: lb, end: i, entries };
		}
	}
	return { text, fields, meting, local, playlist };
}

export function listPlaylist(parsed) {
	return (parsed.playlist?.entries || []).map((pairs) => Object.fromEntries(pairs.map((p) => [p.key, p.value])));
}

function serializeEntry(pairs) {
	return `{ ${pairs.map((p) => `${p.key}: ${serializeScalar(p.value)}`).join(", ")} }`;
}

/** 应用改动：scalars = { 顶层键: 值 }，meting = { 子键: 值 }，playlist = [ [{key,value}] ]（或 null）。
 *  所有编辑合成一趟按位置降序的切片——标量替换会改变文本长度，若分两趟改，
 *  第二趟用的还是基于原始文本的位置，会切进错误的地方（实测切进 pla[ylist] 中间）。 */
export function applyMusicConfig(parsed, { scalars = {}, meting = {}, playlist = null } = {}) {
	const ops = [];
	for (const f of parsed.fields) {
		if (!(f.key in scalars)) continue;
		if (!f.single) throw new Error(`${f.key} 不是单行标量`);
		const { start, end } = lineSpan(parsed.text, f.linePos);
		const line = parsed.text.slice(start, end);
		if (!/^\t+[A-Za-z_$][\w$]*\s*:.*,\s*$/.test(line)) throw new Error(`${f.key} 那一行形状认不出（行尾没逗号？），拒改`);
		const indent = /^(\t+)/.exec(line)[1];
		ops.push({ start, end, next: `${indent}${f.key}: ${serializeScalar(scalars[f.key])},` });
	}
	if (parsed.meting) {
		for (const f of parsed.meting.scalars) {
			if (!(f.key in meting)) continue;
			if (!f.single) throw new Error(`meting.${f.key} 不是单行标量`);
			const { start, end } = lineSpan(parsed.text, f.linePos);
			const line = parsed.text.slice(start, end);
			if (!/^\t+[A-Za-z_$][\w$]*\s*:.*,\s*$/.test(line)) throw new Error(`meting.${f.key} 那一行形状认不出，拒改`);
			const indent = /^(\t+)/.exec(line)[1];
			ops.push({ start, end, next: `${indent}${f.key}: ${serializeScalar(meting[f.key])},` });
		}
	}
	if (playlist && parsed.playlist) {
		const lines = playlist.map((pairs) => "\t\t\t" + serializeEntry(pairs) + ",");
		const block = lines.length ? `[\n${lines.join("\n")}\n\t\t]` : "[]";
		ops.push({ start: parsed.playlist.start, end: parsed.playlist.end, next: block });
	}
	// 重叠检查：两个编辑不该碰到同一区域（键名出现在字符串里之类的意外）
	for (let i = 1; i < ops.length; i++) {
		if (ops[i].start < ops[i - 1].end) throw new Error("两处编辑区间重叠了，拒改（解析出了错位的区间）");
	}
	let out = parsed.text;
	for (const op of ops.slice().sort((a, b) => b.start - a.start)) {
		out = out.slice(0, op.start) + op.next + out.slice(op.end);
	}
	return out;
}

/** round-trip 门禁：挖掉所有可动区间（本次改的标量行 + playlist 数组）后逐字节一致，
 *  且重解析数据与预期全等。expect: { scalars?, meting?, playlist?(普通对象数组) }。 */
export function verifyMusicConfig(beforeText, afterText, expect) {
	const before = parseMusicConfig(beforeText);
	const after = parseMusicConfig(afterText);
	const skipScalar = new Set(Object.keys(expect.scalars || {}));
	const skipMeting = new Set(Object.keys(expect.meting || {}));
	const cut = (text, parsed) => {
		const spans = [];
		for (const f of parsed.fields) if (skipScalar.has(f.key)) spans.push(lineSpan(text, f.linePos));
		if (parsed.meting) for (const f of parsed.meting.scalars) if (skipMeting.has(f.key)) spans.push(lineSpan(text, f.linePos));
		if (parsed.playlist) spans.push({ start: parsed.playlist.start, end: parsed.playlist.end });
		spans.sort((a, b) => a.start - b.start);
		let out = "";
		let cursor = 0;
		for (const s of spans) {
			out += text.slice(cursor, s.start);
			cursor = s.end;
		}
		return out + text.slice(cursor);
	};
	if (cut(beforeText, before) !== cut(afterText, after)) {
		return { ok: false, reason: "改动之外的内容被碰了" };
	}
	for (const [k, v] of Object.entries(expect.scalars || {})) {
		const f = after.fields.find((x) => x.key === k);
		if (!f || f.value !== v) return { ok: false, reason: `${k} 重解析后与预期不一致` };
	}
	if (after.meting) {
		for (const [k, v] of Object.entries(expect.meting || {})) {
			const f = after.meting.scalars.find((x) => x.key === k);
			if (!f || f.value !== v) return { ok: false, reason: `meting.${k} 重解析后与预期不一致` };
		}
	}
	if (expect.playlist) {
		const got = listPlaylist(after);
		if (JSON.stringify(got) !== JSON.stringify(expect.playlist)) {
			return { ok: false, reason: "playlist 重解析后与预期不一致" };
		}
	}
	return { ok: true };
}
