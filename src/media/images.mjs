// 图片清单：扫博客 public/ 树下两处图片目录，产出前端选择器要的 /assets/… /images/… 路径。
// 只读磁盘、不发响应——res 是 routes.mjs 的事（依赖规则 1）。
import fs from "node:fs";
import path from "node:path";

import { PUBLIC_DIR } from "../config.mjs";

const IMAGE_EXT_RE = /\.(webp|png|jpe?g)$/i;

function walkImages(dir, prefix, acc) {
	if (!fs.existsSync(dir)) return acc;
	for (const ent of fs.readdirSync(dir, { withFileTypes: true })) {
		if (ent.name.startsWith(".")) continue;
		const abs = path.join(dir, ent.name);
		if (ent.isDirectory()) {
			walkImages(abs, `${prefix}${ent.name}/`, acc);
		} else if (IMAGE_EXT_RE.test(ent.name)) {
			acc.push(`${prefix}${ent.name}`);
		}
	}
	return acc;
}

export function listImages() {
	const acc = [];
	walkImages(path.join(PUBLIC_DIR, "assets"), "/assets/", acc);
	walkImages(path.join(PUBLIC_DIR, "images"), "/images/", acc);
	acc.sort();
	return acc;
}
