// 站点配置域服务（ROADMAP E）：siteConfig.ts 顶层标量键的读写。多行块只读，逃生口照旧。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT } from "../config.mjs";
import { apiError, sha256 } from "../http/respond.mjs";
import { ConflictWrite } from "../posts/errors.mjs";
import * as codec from "./site-codec.mjs";

function siteConfigFile() {
	return path.join(BLOG_ROOT, "src", "config", "siteConfig.ts");
}

export function getSiteConfig() {
	const buf = fs.readFileSync(siteConfigFile());
	const parsed = codec.parseSiteConfig(buf.toString("utf8"));
	return {
		contentHash: sha256(buf),
		editable: codec.editableFields(parsed),
		readonly: codec.readonlyKeys(parsed),
	};
}

export function saveSiteConfig(payload) {
	const values = payload.values && typeof payload.values === "object" ? payload.values : {};
	if (!Object.keys(values).length) throw apiError(400, "没有要改的键");
	const buf = fs.readFileSync(siteConfigFile());
	const currentHash = sha256(buf);
	if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
		throw new ConflictWrite(payload.contentHash, currentHash, { file: "src/config/siteConfig.ts" });
	}
	const parsed = codec.parseSiteConfig(buf.toString("utf8"));
	const after = codec.applySiteConfig(parsed, values);
	const gate = codec.verifySiteConfig(buf.toString("utf8"), after, values);
	if (!gate.ok) throw apiError(422, `siteConfig.ts 的 round-trip 检查不通过：${gate.reason}`, gate.detail);
	fs.writeFileSync(siteConfigFile(), after, "utf8");
	return { ok: true, changed: Object.keys(values), contentHash: sha256(fs.readFileSync(siteConfigFile())) };
}
