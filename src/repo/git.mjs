// git 域的命令层。真正的 spawn 在 shared/proc.mjs，这里只加"提交"这一个动作的编排。
import { apiError } from "../http/respond.mjs";
import { git, gitHead, gitPorcelain, gitBranch } from "../shared/proc.mjs";
import { CommitFailed } from "./errors.mjs";

export { git, gitHead, gitPorcelain, gitBranch };

/** 逐文件 git add——AGENTS.md 硬规则 5：永远不用 `git add -A`，要提交什么就点名什么。
 *  参数 relFiles 是仓库相对路径（已含正斜杠），message 是提交信息。 */
export async function commit(relFiles, message) {
	const added = [];
	for (const rel of relFiles) {
		const r = await git("add", "--", rel);
		if (r.code !== 0) throw apiError(500, `git add ${rel} 失败：${r.stderr.trim()}`);
		added.push(rel);
	}
	const c = await git("commit", "-m", message);
	if (c.code !== 0) throw new CommitFailed(added, (c.stdout + c.stderr).trim());
	return { head: await gitHead(), files: added, output: (c.stdout + c.stderr).trim() };
}
