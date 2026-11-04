// 数据面板（ROADMAP F）：读本地文件 + 部署历史，算几个数。
// 只按路径读，不 import posts / deploy 域（依赖规则：域之间不互相 import）——
// 草稿数用 frontmatter 块里的 draft: true 行判断，不做全量 YAML 解析，够用且不碰别人的业务。
import fs from "node:fs";
import path from "node:path";

import { POSTS_DIR, DIST_DIR, HISTORY_FILE } from "../config.mjs";

const EXT_RE = /\.(md|mdx)$/i;

function countPosts() {
	if (!fs.existsSync(POSTS_DIR)) return { posts: 0, drafts: 0 };
	let posts = 0;
	let drafts = 0;
	for (const ent of fs.readdirSync(POSTS_DIR, { withFileTypes: true })) {
		if (!ent.isFile() || !EXT_RE.test(ent.name)) continue;
		posts += 1;
		const text = fs.readFileSync(path.join(POSTS_DIR, ent.name), "utf8");
		const m = /^---\n([\s\S]*?)\n---/.exec(text);
		if (m && /^draft:\s*true\s*$/m.test(m[1])) drafts += 1;
	}
	return { posts, drafts };
}

function dirSize(dir) {
	if (!fs.existsSync(dir)) return null;
	let total = 0;
	const stack = [dir];
	while (stack.length) {
		const cur = stack.pop();
		for (const ent of fs.readdirSync(cur, { withFileTypes: true })) {
			const abs = path.join(cur, ent.name);
			if (ent.isDirectory()) stack.push(abs);
			else total += fs.statSync(abs).size;
		}
	}
	return total;
}

function lastOf(kind) {
	try {
		const list = JSON.parse(fs.readFileSync(HISTORY_FILE, "utf8"));
		if (!Array.isArray(list)) return null;
		return list.filter((e) => e.kind === kind).at(-1) || null;
	} catch {
		return null;
	}
}

export function getStats() {
	const { posts, drafts } = countPosts();
	return {
		posts,
		drafts,
		distBytes: dirSize(DIST_DIR),
		pagefindBytes: dirSize(path.join(DIST_DIR, "pagefind")),
		lastBuild: lastOf("deploy"),
		lastIndexnow: lastOf("indexnow"),
	};
}
