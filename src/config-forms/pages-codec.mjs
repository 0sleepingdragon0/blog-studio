// siteConfig.ts 里 pages 块的开关 codec。site-codec 把 pages 当只读块，
// 这里单独开刀：只认 "两 tab + key: true|false," 的行，块外一个字节不碰。
import { braceScan } from "./codec-util.mjs";

function findPagesBlock(text) {
	const m = /(^|\n)\tpages\s*:\s*\{/.exec(text);
	if (!m) throw new Error("siteConfig.ts 里找不到 pages 块（文件形状变了，回来改 codec）");
	const open = text.indexOf("{", m.index + m[0].length - 1);
	return braceScan(text, open);
}

export function parse(text) {
	const block = findPagesBlock(text);
	const innerStart = block.start + 1;
	const inner = text.slice(innerStart, block.end - 1);
	const re = /(^|\n)\t\t([A-Za-z_$][\w$]*)\s*:\s*(true|false)\s*,/g;
	const fields = [];
	let m;
	while ((m = re.exec(inner))) {
		const lineStart = innerStart + m.index + m[1].length;
		fields.push({ key: m[2], value: m[3] === "true", lineStart });
	}
	if (!fields.length) throw new Error("pages 块里一个布尔开关都没扫到");
	return { text, block, fields };
}

export const editableFields = (p) => p.fields.map(({ key, value }) => ({ key, value, kind: "boolean" }));
export const readonlyKeys = () => [];

export function apply(parsed, values) {
	const edits = [];
	for (const [key, want] of Object.entries(values)) {
		if (typeof want !== "boolean") throw new Error(`${key} 只接受布尔值`);
		const f = parsed.fields.find((x) => x.key === key);
		if (!f) throw new Error(`pages 里没有这个键：${key}`);
		const lineEnd = parsed.text.indexOf("\n", f.lineStart);
		const line = parsed.text.slice(f.lineStart, lineEnd === -1 ? parsed.text.length : lineEnd);
		if (!/^\t\t[A-Za-z_$][\w$]*\s*:\s*(true|false)\s*,\s*$/.test(line)) {
			throw new Error(`${key} 那一行形状认不出（行尾没逗号？），拒改`);
		}
		edits.push({ start: f.lineStart, end: lineEnd === -1 ? parsed.text.length : lineEnd, text: `\t\t${key}: ${want},` });
	}
	edits.sort((a, b) => b.start - a.start);
	let out = parsed.text;
	for (const e of edits) out = out.slice(0, e.start) + e.text + out.slice(e.end);
	return out;
}

export function verify(beforeText, afterText, values) {
	const before = parse(beforeText);
	const after = parse(afterText);
	if (before.fields.length !== after.fields.length) return { ok: false, reason: "pages 开关数量变了" };
	for (let i = 0; i < before.fields.length; i++) {
		const b = before.fields[i];
		const a = after.fields[i];
		if (b.key !== a.key) return { ok: false, reason: `第 ${i + 1} 个开关从 ${b.key} 变成了 ${a.key}` };
		if (!(b.key in values) && b.value !== a.value) return { ok: false, reason: `没动的开关 ${b.key} 被改了` };
	}
	for (const [key, want] of Object.entries(values)) {
		const a = after.fields.find((f) => f.key === key);
		if (!a || a.value !== want) return { ok: false, reason: `${key} 重解析后与预期不一致` };
	}
	if (beforeText.slice(0, before.block.start) !== afterText.slice(0, after.block.start)) {
		return { ok: false, reason: "pages 块之前的内容被改了" };
	}
	if (beforeText.slice(before.block.end) !== afterText.slice(after.block.end)) {
		return { ok: false, reason: "pages 块之后的内容被改了" };
	}
	return { ok: true };
}
