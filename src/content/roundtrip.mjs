// AGENTS.md 硬规则 1 的落点：任何写博客文件的动作都先过这里，不通过就一个字也不落盘。
// 也就是 codec 契约里的 `guard`（契约全文写在 codec.mjs 头部）。
import { parse, sameValue, decodeComparable } from "./frontmatter.mjs";

/** §5.2 的门禁：即将写出的文本再解析一遍，键必须是载入那一份的超集，且每个值能原样读回来 */
export function guard(doc, result) {
	const reparsed = parse(result.text);
	if (reparsed.bad.length) {
		return {
			ok: false,
			reason: "写出的文本自己解析不回去",
			detail: reparsed.bad.map((b) => `第 ${b.line + 1} 行：${b.text}`),
		};
	}
	const clearedSet = new Set(result.cleared);
	const missing = [];
	for (const e of doc.entries) {
		if (clearedSet.has(e.key)) continue;
		if (!reparsed.keys.has(e.key)) missing.push(e.key);
	}
	if (missing.length) {
		return {
			ok: false,
			reason: "会丢掉这些键",
			detail: missing.map((k) => `${k}: 载入时有、写出后没有`),
		};
	}
	const mismatched = [];
	for (const e of result.entries) {
		const back = reparsed.entries.find((r) => r.key === e.key);
		if (!back) {
			mismatched.push(`${e.key}: 写出后读不回来`);
			continue;
		}
		if (!sameValue(decodeComparable(e.value), decodeComparable(back.value))) {
			mismatched.push(`${e.key}: 期望 ${JSON.stringify(e.value)}，读回 ${JSON.stringify(back.value)}`);
		}
	}
	if (mismatched.length) return { ok: false, reason: "写出的值和读回的值不一致", detail: mismatched };
	return { ok: true, keys: result.entries.length };
}
