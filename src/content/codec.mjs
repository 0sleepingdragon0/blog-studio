// codec 契约（四件事，A2 固定页与 E 配置表单将来复用这一层，靠 ctx 挂不同的字段表）：
//   parse(text)                  → { entries, keys, body, bad, eol }   解析不了进 bad，不抛
//   apply(doc, data, body, ctx)  → { text, entries, cleared, problems }
//   serialize(entries, body, eol) → text
//   guard(before, after)         → { ok, reason?, detail? }
// ctx = { fields, byKey, index }
// 现在只有 frontmatter 一个实现；等 A2 真动手要第二种格式时再抽工厂，现在抽了没人调。
import { serialize, scalarToText, normalizeIncoming, isEmptyValue, sameValue } from "./frontmatter.mjs";

/** 把表单值合进磁盘上那份：没动的键原样带走，动过的键重新编码。
 *  ctx = { fields, byKey, index } —— schema 是参数不是全局，A2 固定页和 E 配置表单靠这个挂钩子。 */
export function applyFields(doc, data, body, ctx) {
	const { fields, byKey, index } = ctx;
	const cleared = [];
	const problems = [];
	const out = [];
	const present = new Map();

	for (const e of doc.entries) {
		present.set(e.key, e);
		const def = byKey.get(e.key);
		if (!def || def.tier === "internal" || !(e.key in data)) {
			out.push({ ...e });
			continue;
		}
		const want = normalizeIncoming(def, data[e.key]);
		if (sameValue(want, e.value)) {
			out.push({ ...e });
			continue;
		}
		if (def.omitEmpty && isEmptyValue(want)) {
			cleared.push(e.key);
			continue;
		}
		const text = scalarToText(def, want, e);
		if (text === null) {
			problems.push(`${def.key}: 这个值序列化不了（${JSON.stringify(want)}）`);
			out.push({ ...e });
			continue;
		}
		out.push({ key: e.key, value: want, line: `${def.key}: ${text}` });
	}

	for (const def of fields) {
		if (def.tier !== "core" && def.tier !== "more") continue;
		if (present.has(def.key) || !(def.key in data)) continue;
		const want = normalizeIncoming(def, data[def.key]);
		if (isEmptyValue(want)) continue;
		if (sameValue(want, def.def ?? (def.kind === "list" ? [] : ""))) continue;
		const text = scalarToText(def, want, null);
		if (text === null) {
			problems.push(`${def.key}: 新值序列化不了（${JSON.stringify(want)}）`);
			continue;
		}
		const entry = { key: def.key, value: want, line: `${def.key}: ${text}` };
		const at = out.findIndex((e) => (index.has(e.key) ? index.get(e.key) : 999) > index.get(def.key));
		if (at === -1) out.push(entry);
		else out.splice(at, 0, entry);
	}

	const nextBody = body === undefined ? doc.body : body;
	return { text: serialize(out, nextBody, doc.eol), entries: out, cleared, problems };
}
