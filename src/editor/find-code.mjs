// 编辑器逃生口的域逻辑：找到 VS Code 的 Code.exe，把文件交给它。
// /api/open 是任意外部命令执行的口子，所以 file 参数必须走 resolveAny 的越界校验
// （拼绝对路径 → realpath → 断言仍在 BLOG_ROOT 内）——AGENTS.md 硬规则 7 的落点，别"简化"。
import fs from "node:fs";
import path from "node:path";
import { spawn } from "node:child_process";

import { BLOG_ROOT } from "../config.mjs";
import { apiError } from "../http/respond.mjs";
import { resolveAny, repoRel } from "../shared/paths.mjs";
import { childEnv } from "../shared/proc.mjs";

let CODE_EXE = null;

export function findCodeExe() {
	if (CODE_EXE !== null) return CODE_EXE;
	const candidates = [];
	if (process.env.BLOG_STUDIO_CODE) candidates.push(process.env.BLOG_STUDIO_CODE);
	if (process.env.LOCALAPPDATA) candidates.push(path.join(process.env.LOCALAPPDATA, "Programs", "Microsoft VS Code", "Code.exe"));
	if (process.env.ProgramFiles) candidates.push(path.join(process.env.ProgramFiles, "Code.exe"));
	if (process.env["ProgramFiles(x86)"])
		candidates.push(path.join(process.env["ProgramFiles(x86)"], "Code.exe"));
	for (const dir of (process.env.PATH || "").split(path.delimiter)) {
		if (!dir) continue;
		candidates.push(path.join(dir, "Code.exe"));
		candidates.push(path.join(path.dirname(dir), "Code.exe"));
	}
	CODE_EXE = candidates.find((c) => {
		try {
			return fs.statSync(c).isFile();
		} catch {
			return false;
		}
	}) || null;
	return CODE_EXE;
}

/** 在编辑器里打开文件。找不到 Code.exe 就抛 500——那是给人看的提示，可设 BLOG_STUDIO_CODE 指过去。 */
export function openInEditor(file) {
	const abs = resolveAny(file);
	const exe = findCodeExe();
	if (!exe) throw apiError(500, "找不到 VS Code 的 Code.exe，可设 BLOG_STUDIO_CODE 指过去");
	const child = spawn(exe, [abs], { cwd: BLOG_ROOT, shell: false, env: childEnv(), windowsHide: true, detached: true });
	child.unref();
	child.on("error", () => {});
	return { file: repoRel(abs), editor: exe };
}
