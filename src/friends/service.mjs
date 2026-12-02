// 友链域服务（ROADMAP D）：读 friendsConfig.ts、CRUD 两个数组、spawn 现成的两个脚本、回链检查。
// 写盘走和 posts 一样的三道保险：contentHash 并发检查 → codec 重生成 → verifyConfig round-trip。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT, SITE_ORIGIN } from "../config.mjs";
import { apiError, sha256 } from "../http/respond.mjs";
import { binEntry, runOnce } from "../shared/proc.mjs";
import { ConflictWrite, ValidationError } from "../posts/errors.mjs";
import * as codec from "./config-codec.mjs";

function configFile() {
	return path.join(BLOG_ROOT, "src", "config", "friendsConfig.ts");
}
function latencySnapshot() {
	return path.join(BLOG_ROOT, "src", "data", "friends-latency-snapshot.json");
}
const ARRAY_NAMES = ["friendsProjects", "friendsConfig"];

const REQUIRED = ["title", "imgurl", "desc", "siteurl"];

function readConfig() {
	const text = fs.readFileSync(configFile(), "utf8");
	return { text, parsed: codec.parseConfig(text), hash: sha256(Buffer.from(text, "utf8")) };
}

export function listFriends() {
	const { text, hash } = readConfig();
	const parsed = codec.parseConfig(text);
	let latency = null;
	try {
		latency = JSON.parse(fs.readFileSync(latencySnapshot(), "utf8"));
	} catch {}
	return {
		contentHash: hash,
		friends: codec.listEntries(parsed, "friendsConfig"),
		projects: codec.listEntries(parsed, "friendsProjects"),
		latency: latency
			? { generatedAt: latency.generatedAt, count: Object.keys(latency.results || {}).length, results: latency.results || {} }
			: null,
	};
}

/** 把 entry 对象规整成有序键值对：已知键按固定顺序，其余原样带上（不许丢）。 */
function toPairs(entry) {
	const order = ["title", "imgurl", "desc", "siteurl", "weight", "enabled", "rss", "screenshot", "tags", "recommended", "recommendationReason", "recommendedTier"];
	const out = [];
	for (const k of order) {
		if (entry[k] !== undefined) out.push({ key: k, value: entry[k] });
	}
	for (const [k, v] of Object.entries(entry)) {
		if (!order.includes(k)) out.push({ key: k, value: v });
	}
	return out;
}

function validateEntry(entry, index) {
	const where = `第 ${index + 1} 条`;
	for (const k of REQUIRED) {
		if (typeof entry[k] !== "string" || entry[k].trim() === "") throw new ValidationError(`${where}缺 ${k}，或它不是非空字符串`);
	}
	if (!/^https?:\/\//.test(entry.siteurl.trim())) throw new ValidationError(`${where}的 siteurl 要以 http(s):// 开头`);
	if (!/^https?:\/\//.test(entry.imgurl.trim())) throw new ValidationError(`${where}的 imgurl 要以 http(s):// 开头`);
	if (!Number.isInteger(entry.weight)) throw new ValidationError(`${where}的 weight 要是整数`);
	if (typeof entry.enabled !== "boolean") throw new ValidationError(`${where}的 enabled 要是布尔`);
}

/** 保存一个数组（整体替换）。payload: { array, items, contentHash, force? } */
export function saveFriends(payload) {
	const arrayName = String(payload.array || "");
	if (!ARRAY_NAMES.includes(arrayName)) throw new ValidationError(`array 要是 ${ARRAY_NAMES.join(" / ")}`);
	const items = Array.isArray(payload.items) ? payload.items : [];
	items.forEach((e, i) => validateEntry(e, i));

	const { text, hash } = readConfig();
	if (!payload.force && payload.contentHash && payload.contentHash !== hash) {
		throw new ConflictWrite(payload.contentHash, hash, { file: "src/config/friendsConfig.ts" });
	}
	const parsed = codec.parseConfig(text);
	const pairsList = items.map(toPairs);
	const after = codec.applyConfig(parsed, arrayName, pairsList);
	const plain = pairsList.map((pairs) => Object.fromEntries(pairs.map((x) => [x.key, x.value])));
	const expect = { [arrayName]: plain };
	const gate = codec.verifyConfig(text, after, expect);
	if (!gate.ok) throw apiError(422, `friendsConfig.ts 的 round-trip 检查不通过：${gate.reason}`, gate.detail);

	fs.writeFileSync(configFile(), after, "utf8");
	return {
		ok: true,
		array: arrayName,
		count: items.length,
		contentHash: sha256(fs.readFileSync(configFile())),
	};
}

/** 探测友链延迟（spawn blog 的 probe-friends.ts）。两个数组全空时脚本会自己报错退出——原样带回。 */
export async function probeFriends(emit) {
	const r = await runOnce(process.execPath, [binEntry("tsx"), "scripts/probe-friends.ts"], {
		onData: (stream, chunk) => {
			for (const line of String(chunk).split("\n")) {
				const clean = line.replace(/\r$/, "");
				if (clean.trim() !== "") emit({ step: "友链探测", stream, text: clean, code: null });
			}
		},
	});
	return { code: r.code, stdout: r.stdout, stderr: r.stderr };
}

/** 头像取色（spawn blog 的 generate-friend-avatar-colors.ts，幂等：没变化就 0 updated）。 */
export async function friendColors(emit) {
	const r = await runOnce(process.execPath, [binEntry("tsx"), "scripts/generate-friend-avatar-colors.ts"], {
		onData: (stream, chunk) => {
			for (const line of String(chunk).split("\n")) {
				const clean = line.replace(/\r$/, "");
				if (clean.trim() !== "") emit({ step: "友链取色", stream, text: clean, code: null });
			}
		},
	});
	return { code: r.code, stdout: r.stdout, stderr: r.stderr };
}

/** 回链检查（新增友链时给个提示，非阻断）：对方页面上有没有链接到本站域名。 */
export async function checkLinkback(payload) {
	const siteurl = String(payload?.siteurl || "").trim();
	if (!/^https?:\/\//.test(siteurl)) throw new ValidationError("siteurl 要以 http(s):// 开头");
	let res, body;
	try {
		res = await fetch(siteurl, { signal: AbortSignal.timeout(8000), headers: { "user-agent": "blog-studio linkback check" } });
		body = await res.text();
	} catch (err) {
		return { ok: false, linked: null, note: `页面取不到（${String(err?.message || err).slice(0, 120)}）——人工看一眼吧` };
	}
	const marker = SITE_ORIGIN.replace(/^https?:\/\//, "");
	if (!marker) return { ok: res.ok, status: res.status, linked: null, note: "还没配置站点域名，跳过回链检查（不阻断）" };
	const linked = body.includes(marker);
	return {
		ok: res.ok,
		status: res.status,
		linked,
		note: linked ? `对方页面上找到了指向 ${marker} 的链接` : `页面上没找到指向 ${marker} 的链接——可能还没挂，或藏在 JS 里渲染`,
	};
}
