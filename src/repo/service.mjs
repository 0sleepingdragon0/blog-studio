// git 域的服务层：状态查询与提交编排。不 import node 的 http 模块，错误一律 throw。
// 403 / 400 这类 plain { error } 的拒绝走 apiError——mapError 出来的形状和重构前逐字一致。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT, DIST_DIR, BUILD_MARK, EXT_RE } from "../config.mjs";
import { apiError } from "../http/respond.mjs";
import { inside, repoRel } from "../shared/paths.mjs";
import { gitHead, gitBranch, gitPorcelain, commit, git } from "./git.mjs";

export function parseAheadBehind(s) {
	const m = String(s ?? "").trim().match(/^(\d+)\s+(\d+)$/);
	return m ? { ahead: Number(m[1]), behind: Number(m[2]) } : null;
}

/** 只读对账：不 fetch。没设上游就返回 null；有上游才跑 rev-list。 */
async function upstreamState() {
	const up = await git("rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}");
	if (up.code !== 0) return { upstream: null, ahead: null, behind: null };
	const name = up.stdout.trim();
	const ab = await git("rev-list", "--left-right", "--count", "HEAD...@{u}");
	const counts = ab.code === 0 ? parseAheadBehind(ab.stdout) : null;
	return { upstream: name, ahead: counts?.ahead ?? null, behind: counts?.behind ?? null };
}

const QUICK_FILES = [
	["src/pages/tools.astro", "工具页"],
	["src/data/blog-changelog.ts", "更新日志数据"],
];

export async function status() {
	const [head, branch, dirty] = await Promise.all([gitHead(), gitBranch(), gitPorcelain()]);
	let mark = null;
	try {
		mark = JSON.parse(fs.readFileSync(BUILD_MARK, "utf8"));
	} catch {
		mark = null;
	}
	return {
		head,
		branch,
		dirty,
		dist: fs.existsSync(DIST_DIR),
		buildMark: mark,
		...(await upstreamState()),
		quickFiles: QUICK_FILES.filter(([f]) => fs.existsSync(path.join(BLOG_ROOT, f))).map(([p, label]) => ({ path: p, label })),
		specPages: fs.existsSync(path.join(BLOG_ROOT, "src", "content", "spec"))
			? fs
					.readdirSync(path.join(BLOG_ROOT, "src", "content", "spec"))
					.filter((f) => EXT_RE.test(f))
					.map((f) => `src/content/spec/${f}`)
			: [],
		configFiles: fs.existsSync(path.join(BLOG_ROOT, "src", "config"))
			? fs
					.readdirSync(path.join(BLOG_ROOT, "src", "config"))
					.filter((f) => f.endsWith(".ts"))
					.map((f) => `src/config/${f}`)
			: [],
	};
}

export async function commitChanges(files, message) {
	const list = Array.isArray(files) ? files : [];
	if (!list.length) throw apiError(400, "没有要提交的文件（不用 git add -A）");
	const msg = String(message ?? "").trim();
	if (!msg) throw apiError(400, "提交信息不能为空");
	const rels = list.map((f) => {
		const abs = path.resolve(BLOG_ROOT, String(f).trim());
		if (!inside(BLOG_ROOT, abs)) throw apiError(403, `路径越出了博客仓库：${f}`);
		return repoRel(abs);
	});
	const result = await commit(rels, msg);
	return { ok: true, ...result };
}
