// frontmatter 的 YAML 子集：只支持标量 / 带引号字符串 / 布尔 / 单行数组 / YYYY-MM-DD。
// 解析不了的结构进 doc.bad 交给调用方拒写，绝不猜。

const KEY_LINE_RE = /^([A-Za-z_][A-Za-z0-9_-]*):(?:[ \t](.*))?$/;
export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const NUMBER_RE = /^-?\d+(\.\d+)?$/;
const UNSUPPORTED_START = ["|", ">", "&", "*"];

function unquote(text) {
	const q = text[0];
	let i = 1;
	while (i < text.length) {
		const c = text[i];
		if (q === '"' && c === "\\") {
			i += 2;
			continue;
		}
		if (q === "'" && c === "'" && text[i + 1] === "'") {
			i += 2;
			continue;
		}
		if (c === q) {
			const rest = text.slice(i + 1);
			if (rest.trim() !== "") return null;
			let inner = text.slice(1, i);
			if (q === '"') {
				inner = inner
					.replace(/\\(["\\])/g, "$1")
					.replace(/\\n/g, "\n")
					.replace(/\\t/g, "\t")
					.replace(/\\r/g, "\r");
			} else {
				inner = inner.replace(/''/g, "'");
			}
			return { value: inner, quote: q };
		}
		i++;
	}
	return null;
}

function decodeInlineItem(s) {
	if (s === "") return null;
	if (s[0] === '"' || s[0] === "'") {
		const u = unquote(s);
		return u ? u.value : null;
	}
	if (/[[\]{}]/.test(s)) return null;
	return s;
}

function splitListItems(inner) {
	if (inner.trim() === "") return [];
	const items = [];
	let buf = "";
	let quote = null;
	for (const c of inner) {
		if (quote) {
			buf += c;
			if (c === quote) quote = null;
			continue;
		}
		if (c === '"' || c === "'") {
			quote = c;
			buf += c;
			continue;
		}
		if (c === ",") {
			items.push(buf.trim());
			buf = "";
			continue;
		}
		buf += c;
	}
	items.push(buf.trim());
	return items;
}

/** 一行 `key: value` 的值部分 → { value } 或 { bad } */
export function decodeValue(raw) {
	const s = (raw ?? "").trim();
	if (s === "") return { value: "", kindHint: "empty" };
	if (UNSUPPORTED_START.includes(s[0])) {
		return { bad: "多行标量 / 锚点 / 别名不在支持的 YAML 子集里" };
	}
	if (s[0] === '"' || s[0] === "'") {
		const u = unquote(s);
		if (!u) return { bad: "引号不配对或引号后还有内容" };
		return { value: u.value, quote: u.quote };
	}
	if (s === "true" || s === "false") return { value: s === "true" };
	if (s === "null" || s === "~") return { value: null };
	if (s.startsWith("[")) {
		if (!s.endsWith("]")) return { bad: "数组没闭合" };
		const inner = s.slice(1, -1);
		if (/[[\]{}]/.test(inner)) return { bad: "数组里有嵌套结构" };
		const items = splitListItems(inner).map((it) => decodeInlineItem(it));
		if (items.some((it) => it === null)) return { bad: "数组项解析不了" };
		return { value: items };
	}
	if (DATE_RE.test(s)) return { value: s, date: true };
	if (NUMBER_RE.test(s)) return { value: Number(s), number: true };
	if (s[0] === "{") return { bad: "嵌套对象不在支持的 YAML 子集里" };
	return { value: s };
}

function docEndsHere(line) {
	return line === "---" || line === "...";
}

/** 整篇 .md → 可逐字回放的文档结构 */
export function parse(text) {
	const hadCr = /\r\n/.test(text);
	const eol = hadCr ? "\r\n" : "\n";
	const normalized = hadCr ? text.replace(/\r\n/g, "\n") : text;
	const lines = normalized.split("\n");

	const doc = {
		eol,
		hasFrontmatter: false,
		entries: [],
		keys: new Set(),
		body: normalized,
		bad: [],
	};
	if (lines[0] !== "---") return doc;

	let close = -1;
	for (let i = 1; i < lines.length; i++) {
		if (docEndsHere(lines[i])) {
			close = i;
			break;
		}
	}
	if (close === -1) {
		doc.bad.push({ line: 0, text: "frontmatter 没有闭合的 ---" });
		return doc;
	}

	doc.hasFrontmatter = true;
	doc.body = lines.slice(close + 1).join("\n");
	for (let i = 1; i < close; i++) {
		const raw = lines[i];
		if (raw.trim() === "") {
			doc.bad.push({ line: i, text: "frontmatter 里有空行，重写会丢排版" });
			continue;
		}
		const m = KEY_LINE_RE.exec(raw);
		if (!m) {
			doc.bad.push({ line: i, text: raw });
			continue;
		}
		const key = m[1];
		const decoded = decodeValue(m[2]);
		if (decoded.bad) {
			doc.bad.push({ line: i, text: `${key}: ${decoded.bad}` });
			continue;
		}
		if (doc.keys.has(key)) {
			doc.bad.push({ line: i, text: `键 ${key} 重复` });
			continue;
		}
		doc.keys.add(key);
		doc.entries.push({ key, value: decoded.value, line: raw });
	}
	return doc;
}

export function isEmptyValue(v) {
	if (v === null || v === undefined) return true;
	if (typeof v === "string") return v === "";
	if (Array.isArray(v)) return v.length === 0;
	return false;
}

export function sameValue(a, b) {
	return normalizeForCompare(a) === normalizeForCompare(b);
}

function normalizeForCompare(v) {
	if (v === null || v === undefined) return "s:";
	if (Array.isArray(v)) return `l:${v.map((x) => String(x)).join("\u0000")}`;
	if (typeof v === "boolean") return v ? "b:1" : "b:0";
	if (typeof v === "number") return `n:${v}`;
	return `s:${String(v)}`;
}

function needsQuote(s) {
	if (s === "") return true;
	if (/^[-?:,[\]{}#&*!|>'"%@`]/.test(s)) return true;
	if (/\s#/.test(s)) return true;
	if (/:(\s|$)/.test(s)) return true;
	if (/^\s|\s$/.test(s)) return true;
	if (/^(true|false|null|~|yes|no|on|off|True|False|Null)$/i.test(s)) return true;
	if (DATE_RE.test(s) || NUMBER_RE.test(s)) return true;
	return false;
}

function quoteString(s, quote = '"') {
	if (/\n|\r/.test(s)) return null;
	const value = s.replace(/\n/g, "\\n");
	if (quote === "'") {
		if (/[\n\r]/.test(value)) return null;
		return `'${value.replace(/'/g, "''")}'`;
	}
	return `"${value.replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
}

export function scalarToText(def, value, original) {
	if (def) {
		switch (def.kind) {
			case "bool":
				if (typeof value !== "boolean") return null;
				return String(value);
			case "date": {
				const s = String(value ?? "").trim();
				if (!DATE_RE.test(s)) return null;
				return s;
			}
			case "number": {
				if (typeof value !== "number" || !Number.isFinite(value)) return null;
				return String(value);
			}
			case "list": {
				if (!Array.isArray(value)) return null;
				const items = value.map((it) => {
					const s = String(it ?? "");
					return needsQuote(s) ? quoteString(s, '"') : s;
				});
				if (items.some((it) => it === null)) return null;
				return items.length === 0 ? "[]" : `[${items.join(", ")}]`;
			}
			default: {
				if (value === null) return "null";
				if (typeof value === "boolean" || typeof value === "number") return null;
				const s = String(value);
				if (/\n|\r/.test(s)) return null;
				if (!needsQuote(s)) return s;
				return quoteString(s, original?.quote === "'" ? "'" : '"');
			}
		}
	}
	const probe = decodeValue(String(value));
	if (probe.bad) return null;
	if (typeof value === "boolean" || typeof value === "number") return String(value);
	if (Array.isArray(value)) return scalarToText({ kind: "list" }, value, original);
	if (value === null) return "null";
	const s = String(value);
	if (/\n|\r/.test(s)) return null;
	return needsQuote(s) ? quoteString(s, original?.quote) : s;
}

export function normalizeIncoming(def, raw) {
	if (raw === undefined) return undefined;
	if (def.kind === "bool") return Boolean(raw);
	if (def.kind === "number") {
		if (raw === "" || raw === null) return null;
		const n = Number(raw);
		return Number.isFinite(n) ? n : null;
	}
	if (def.kind === "date") {
		const s = String(raw ?? "").trim();
		return s === "" ? null : s;
	}
	if (def.kind === "list") {
		if (Array.isArray(raw)) return raw.map((x) => String(x ?? "").trim()).filter((x) => x !== "");
		const s = String(raw ?? "");
		return s
			.split(/[,，]/)
			.map((x) => x.trim())
			.filter((x) => x !== "");
	}
	if (raw === null) return "";
	return String(raw);
}

export function serialize(entries, body, eol) {
	const head = ["---", ...entries.map((e) => e.line), "---"];
	return head.join(eol) + eol + body.split("\n").join(eol);
}

export function decodeComparable(v) {
	if (v === null || v === undefined) return "";
	return v;
}
