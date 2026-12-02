// 壁纸服务：和 makeObjectConfig 同一套流程，只是 get 返回数组、values 分 scalars/desktop/mobile。
import fs from "node:fs";
import path from "node:path";

import { BLOG_ROOT } from "../config.mjs";
import { apiError, sha256 } from "../http/respond.mjs";
import { ConflictWrite } from "../posts/errors.mjs";
import * as codec from "./wallpaper-codec.mjs";

const FILE = "src/config/backgroundWallpaper.ts";
function abs() {
	return path.join(BLOG_ROOT, FILE);
}

export function getWallpaperConfig() {
	const buf = fs.readFileSync(abs());
	const parsed = codec.parse(buf.toString("utf8"));
	return {
		file: FILE,
		contentHash: sha256(buf),
		editable: codec.editableWallpaper(parsed),
		readonly: ["playerEnable", "homeText", "navbar", "waves", "gradient", "overlay", "banner", "fullscreen"],
	};
}

export function saveWallpaperConfig(payload) {
	const values = payload.values && typeof payload.values === "object" ? payload.values : {};
	const touched = Object.keys(values.scalars ?? {}).length + (values.desktop !== undefined) + (values.mobile !== undefined);
	if (!touched) throw apiError(400, "没有要改的项");
	const buf = fs.readFileSync(abs());
	const currentHash = sha256(buf);
	if (!payload.force && payload.contentHash && payload.contentHash !== currentHash) {
		throw new ConflictWrite(payload.contentHash, currentHash, { file: FILE });
	}
	const before = buf.toString("utf8");
	const after = codec.apply(codec.parse(before), values);
	const gate = codec.verify(before, after, values);
	if (!gate.ok) throw apiError(422, `${FILE} 的 round-trip 检查不通过：${gate.reason}`, gate.detail);
	fs.writeFileSync(abs(), after, "utf8");
	return { ok: true, file: FILE, changed: Object.keys(values.scalars ?? {}), contentHash: sha256(fs.readFileSync(abs())) };
}
