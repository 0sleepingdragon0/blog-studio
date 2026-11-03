// 写盘只有一条路：先写同目录临时文件，再 rename 覆盖。
// 临时文件名带 pid 这条约定不许改——同目录才能保证 rename 不跨盘（跨盘是 EXDEV）。
import fs from "node:fs";
import path from "node:path";

export function writeAtomically(abs, text) {
	const tmp = path.join(path.dirname(abs), `.blog-studio-tmp-${process.pid}`);
	fs.writeFileSync(tmp, text, "utf8");
	try {
		fs.renameSync(tmp, abs);
	} catch (err) {
		try {
			fs.rmSync(tmp, { force: true });
		} catch {}
		throw err;
	}
}
