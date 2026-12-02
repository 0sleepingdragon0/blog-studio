// 通用配置服务工厂：读 → 冲突检查 → apply → round-trip → 写。逻辑与 config-forms/service.mjs 的
// siteConfig 版本一致，只是 codec 换成注入的。错误形状保持 apiError / ConflictWrite 不变。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT } from "../config.mjs";
import { apiError, sha256 } from "../http/respond.mjs";
import { ConflictWrite } from "../posts/errors.mjs";

export function makeObjectConfig({ file, parse, apply, editable, readonly, verify }) {
	const abs = () => path.join(BLOG_ROOT, file);
	return {
		file,
		get() {
			const buf = fs.readFileSync(abs());
			const parsed = parse(buf.toString("utf8"));
			return { file, contentHash: sha256(buf), editable: editable(parsed), readonly: readonly(parsed) };
		},
		save(payload) {
			const values = payload.values && typeof payload.values === "object" ? payload.values : {};
			if (!Object.keys(values).length) throw apiError(400, "没有要改的键");
			const buf = fs.readFileSync(abs());
			const currentHash = sha256(buf);
			if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
				throw new ConflictWrite(payload.contentHash, currentHash, { file });
			}
			const before = buf.toString("utf8");
			const after = apply(parse(before), values);
			const gate = verify(before, after, values);
			if (!gate.ok) throw apiError(422, `${file} 的 round-trip 检查不通过：${gate.reason}`, gate.detail);
			fs.writeFileSync(abs(), after, "utf8");
			return { ok: true, file, changed: Object.keys(values), contentHash: sha256(fs.readFileSync(abs())) };
		},
	};
}
