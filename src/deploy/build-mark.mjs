// dist 的"上次构建"标记：写它、读它、判断快路径能不能走（SPEC §5.4）。
// 判断和采集分成两层——evaluateFastPath 是同步纯函数，七个出口全部可单测；
// fastPathReason 才碰磁盘和 git（可达性要 spawn，纯函数一旦自己做就得变 async，测试就得真跑 git）。
import fs from "node:fs";

import { DIST_DIR, BUILD_MARK } from "../config.mjs";
import { git } from "../shared/proc.mjs";

export async function writeMark(head, via = "full", copied = null) {
	fs.mkdirSync(DIST_DIR, { recursive: true });
	const mark = { head, builtAt: new Date().toISOString(), via, by: "blog-studio" };
	if (via === "fast") mark.copied = copied;
	fs.writeFileSync(BUILD_MARK, JSON.stringify(mark, null, "\t") + "\n", "utf8");
}

export function readMark() {
	try {
		return JSON.parse(fs.readFileSync(BUILD_MARK, "utf8"));
	} catch {
		return null;
	}
}

async function commitReachable(sha) {
	if (!/^[0-9a-f]{7,40}$/i.test(String(sha ?? ""))) return false;
	const r = await git("cat-file", "-e", `${sha}^{commit}`);
	return r.code === 0;
}

/** 快路径门禁的七个出口，顺序与措辞和重构前逐字一致（SPEC §7 第 6 条要读其中一句，演练面板把它原样显示给人）。
 *  返回 null = 可以走快路径；返回字符串 = 拒绝理由。 */
export function evaluateFastPath({ distExists, mark, markHeadReachable, head, changedSinceMark, diffError, dirtyPaths }) {
	if (!distExists) return "没有 dist 目录";
	if (!mark?.head) return "dist/.blog-studio-build.json 不存在或没有 head 字段";
	if (!markHeadReachable) return `构建标记指向的 ${mark.head} 已经不在这条历史里了（历史被改写过）`;
	if (mark.head !== head) {
		if (diffError) return `拿不到 ${mark.head}..HEAD 的差异：${diffError}`;
		const outside = changedSinceMark.filter((f) => !f.startsWith("public/"));
		if (outside.length) return `自上次构建以来 HEAD 变了，而且动过 dist 会受影响的路径：${outside.slice(0, 5).join(", ")}`;
	}
	const outsideDirty = dirtyPaths.filter((p) => !p.startsWith("public/"));
	if (outsideDirty.length) return `工作区里有 public/ 之外的未提交改动：${outsideDirty.slice(0, 5).join(", ")}`;
	return null;
}

/** 采集层：把纯函数要用到的六项数据凑齐。gitPorcelain 给的是 { path, index, worktree }，这里降成字符串数组。 */
export async function fastPathReason(head, dirty) {
	const distExists = fs.existsSync(DIST_DIR);
	const mark = distExists ? readMark() : null;
	let markHeadReachable = false;
	let changedSinceMark = [];
	let diffError = null;
	if (mark?.head) {
		markHeadReachable = await commitReachable(mark.head);
		if (markHeadReachable && mark.head !== head) {
			const r = await git("diff", "--name-only", mark.head, head);
			if (r.code !== 0) diffError = r.stderr.trim();
			else changedSinceMark = r.stdout.split("\n").map((l) => l.replace(/\r$/, "")).filter((l) => l !== "");
		}
	}
	return evaluateFastPath({
		distExists,
		mark,
		markHeadReachable,
		head,
		changedSinceMark,
		diffError,
		dirtyPaths: dirty.map((d) => d.path),
	});
}
