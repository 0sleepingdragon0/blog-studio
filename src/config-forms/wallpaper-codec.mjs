// backgroundWallpaper.ts 的手术刀。可编辑面收窄为 5 个标量 + 两个路径数组：
//   mode / switchable / common.dimOpacity / common.carousel.enable / common.carousel.interval
//   const desktopWallpapers = [ … ] / const mobileWallpapers = [ … ]
// playerEnable、homeText、navbar、waves、gradient、overlay、banner、fullscreen 全部只读——
// 它们不在本期报告的需求里。round-trip 用"抠掉可编辑区间再比骨架"来守住越界改动。
import { braceScan, locateDecl, valueSpan, parseValue, serializeValue } from "./codec-util.mjs";

const DECL = "export const backgroundWallpaper: BackgroundWallpaperConfig = {";
const WALLPAPER_URL = "/assets/images/wallpaper/";

function findBlock(text, re, open = "{", close = "}") {
	const m = re.exec(text);
	if (!m) throw new Error(`找不到 ${re}（文件形状变了，回来改 codec）`);
	const at = text.indexOf(open, m.index + m[0].length - 1);
	return braceScan(text, at, open, close);
}

function arrayBlock(text, name) {
	// const 与数组名之间的空白放宽成 \s+：多一个空格的文件仍能解析，交给骨架比对去抓
	return findBlock(text, new RegExp(`const\\s+${name}\\s*=\\s*\\[`), "[", "]");
}

function scalarIn(text, range, key) {
	const inner = text.slice(range.start + 1, range.end - 1);
	const m = new RegExp(`(^|\\n)(\\t+)${key}\\s*:`).exec(inner);
	if (!m) throw new Error(`块里找不到 ${key}`);
	const colon = range.start + 1 + m.index + m[0].length;
	const span = valueSpan(text, colon);
	if (!span) throw new Error(`${key} 不是单行标量`);
	return { key, ...span, value: parseValue(text, span) };
}

function arrayEntries(text, block) {
	const inner = text.slice(block.start + 1, block.end - 1);
	const re = /"([^"\n]*)"/g;
	const entries = [];
	let m;
	while ((m = re.exec(inner))) {
		entries.push({ path: m[1], start: block.start + 1 + m.index, end: block.start + 1 + m.index + m[0].length });
	}
	return entries;
}

export function parse(text) {
	const body = locateDecl(text, DECL);
	const common = findBlock(text, /(^|\n)\tcommon\s*:\s*\{/);
	const carousel = findBlock(text.slice(common.start, common.end), /(^|\n)\t\tcarousel\s*:\s*\{/);
	const carouselAbs = { start: carousel.start + common.start, end: carousel.end + common.start };
	const scalars = {
		mode: scalarIn(text, body, "mode"),
		switchable: scalarIn(text, body, "switchable"),
		dimOpacity: scalarIn(text, common, "dimOpacity"),
		carouselEnable: scalarIn(text, carouselAbs, "enable"),
		carouselInterval: scalarIn(text, carouselAbs, "interval"),
	};
	const desktopBlock = arrayBlock(text, "desktopWallpapers");
	const mobileBlock = arrayBlock(text, "mobileWallpapers");
	return {
		text,
		body,
		scalars,
		arrays: {
			desktop: { block: desktopBlock, entries: arrayEntries(text, desktopBlock) },
			mobile: { block: mobileBlock, entries: arrayEntries(text, mobileBlock) },
		},
	};
}

export function editableWallpaper(parsed) {
	const s = parsed.scalars;
	return {
		scalars: [
			{ key: "mode", value: s.mode.value, kind: "string" },
			{ key: "switchable", value: s.switchable.value, kind: "boolean" },
			{ key: "dimOpacity", value: s.dimOpacity.value, kind: "number" },
			{ key: "carouselEnable", value: s.carouselEnable.value, kind: "boolean" },
			{ key: "carouselInterval", value: s.carouselInterval.value, kind: "number" },
		],
		desktop: parsed.arrays.desktop.entries.map((e) => e.path),
		mobile: parsed.arrays.mobile.entries.map((e) => e.path),
	};
}

function checkPath(p) {
	if (typeof p !== "string" || !p.startsWith(WALLPAPER_URL) || p.includes("..")) {
		throw new Error(`壁纸路径必须写在 ${WALLPAPER_URL} 下且不含 ..：${JSON.stringify(p)}`);
	}
}

export function apply(parsed, values) {
	const edits = [];
	for (const [key, want] of Object.entries(values.scalars ?? {})) {
		const f = parsed.scalars[key];
		if (!f) throw new Error(`没有这个壁纸标量：${key}`);
		if (typeof want !== typeof f.value) throw new Error(`${key} 的类型变了，拒改`);
		edits.push({ start: f.start, end: f.end, text: serializeValue(want) });
	}
	for (const name of ["desktop", "mobile"]) {
		const list = values[name];
		if (list === undefined) continue;
		if (!Array.isArray(list)) throw new Error(`${name} 必须是路径数组`);
		list.forEach(checkPath);
		const block = parsed.arrays[name].block;
		const body = list.map((p) => `\t${JSON.stringify(p)},`).join("\n");
		edits.push({ start: block.start + 1, end: block.end - 1, text: body ? `\n${body}\n` : "\n" });
	}
	edits.sort((a, b) => b.start - a.start);
	let out = parsed.text;
	let last = parsed.text.length;
	for (const e of edits) {
		if (e.end > last) throw new Error("改动区间重叠，拒改");
		out = out.slice(0, e.start) + e.text + out.slice(e.end);
		last = e.start;
	}
	return out;
}

/** 把"所有可编辑区间"从文本里抠掉再比骨架——任何越界字符都会被骨架比对抓住。 */
function skeleton(text, parsed) {
	const cuts = [
		...Object.values(parsed.scalars).map((f) => ({ start: f.start, end: f.end })),
		...Object.values(parsed.arrays).map((a) => ({ start: a.block.start + 1, end: a.block.end - 1 })),
	].sort((a, b) => a.start - b.start);
	let out = "";
	let last = 0;
	for (const c of cuts) {
		out += text.slice(last, c.start) + "\u0000";
		last = c.end;
	}
	return out + text.slice(last);
}

export function verify(beforeText, afterText, values) {
	const before = parse(beforeText);
	const after = parse(afterText);
	const bEdit = editableWallpaper(before);
	const aEdit = editableWallpaper(after);
	if (skeleton(beforeText, before) !== skeleton(afterText, after)) {
		return { ok: false, reason: "可编辑区间之外的文本被改了" };
	}
	for (const s of bEdit.scalars) {
		const want = values.scalars?.[s.key];
		if (want === undefined) {
			const got = aEdit.scalars.find((x) => x.key === s.key);
			if (!got || got.value !== s.value) return { ok: false, reason: `没动的标量 ${s.key} 被改了` };
		} else if (aEdit.scalars.find((x) => x.key === s.key)?.value !== want) {
			return { ok: false, reason: `${s.key} 重解析后与预期不一致` };
		}
	}
	for (const name of ["desktop", "mobile"]) {
		const want = values[name];
		if (want === undefined) {
			if (JSON.stringify(aEdit[name]) !== JSON.stringify(bEdit[name])) return { ok: false, reason: `没动的数组 ${name} 被改了` };
		} else if (JSON.stringify(aEdit[name]) !== JSON.stringify(want)) {
			return { ok: false, reason: `${name} 数组重解析后与预期不一致` };
		}
	}
	return { ok: true };
}
