// 配图流水线（ROADMAP B）：收一张图 → 压成 webp 落到 public/assets/images/posts/ → 给一个建议色。
// sharp 从 blog/node_modules 借（四条约定第 2 条）：createRequire 按 blog 的 package.json 解析，
// 工具自己依然零依赖。惰性加载——博客环境崩了（sharp 拿不到）只影响上传，其它功能照常。
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";

import { BLOG_ROOT, PUBLIC_DIR } from "../config.mjs";
import { apiError } from "../http/respond.mjs";

function targets() {
	return {
		posts: { dir: path.join(PUBLIC_DIR, "assets", "images", "posts"), url: "/assets/images/posts", width: 1920, quality: 82 },
		wallpaper: { dir: path.join(PUBLIC_DIR, "assets", "images", "wallpaper"), url: "/assets/images/wallpaper", width: 2560, quality: 85 },
		avatar: { dir: path.join(PUBLIC_DIR, "assets"), url: "/assets", width: 512, quality: 85 },
	};
}
const NAME_RE = /^[a-z0-9][a-z0-9-]*$/;
const MAX_INPUT = 20 * 1024 * 1024;

export function targetOf(target) {
	const spec = targets()[target ?? "posts"];
	if (!spec) throw apiError(400, `不认识的 target：${target}（可选 posts / wallpaper / avatar）`);
	return spec;
}

function loadSharp() {
	try {
		return createRequire(path.join(BLOG_ROOT, "package.json"))("sharp");
	} catch (err) {
		throw apiError(500, `sharp 加载失败（工具不自带它，借用 blog/node_modules）：${String(err?.message || err)}`);
	}
}

/** 压缩 + 取建议色。返回 { file, bytes, width, height, suggestedColor }，不碰 frontmatter——
 *  imageColor 只能当建议值（ROADMAP B 的硬约束），采不采用是界面那一侧的事。 */
export async function processImage(bytes, name, target = "posts") {
	const spec = targetOf(target);
	const clean = String(name ?? "").trim();
	if (!clean) throw apiError(400, "缺 name 参数（新文件名，不带扩展名）");
	if (!NAME_RE.test(clean)) throw apiError(400, "文件名只能用小写字母/数字/连字符，字母或数字开头");
	if (!bytes || !bytes.length) throw apiError(400, "请求体是空的，没收到图");
	if (bytes.length > MAX_INPUT) throw apiError(413, "图太大（上限 20 MB）——先在本地压一轮再传");

	const dest = path.join(spec.dir, `${clean}.webp`);
	if (fs.existsSync(dest)) throw apiError(409, `${spec.url}/${clean}.webp 已经存在，换个名字`);

	const sharp = loadSharp();
	let out, raw;
	try {
		out = await sharp(bytes)
			.rotate() // 按 EXIF 摆正，随后元数据默认全丢（sharp 不带 withMetadata 就不保留）
			.resize({ width: spec.width, withoutEnlargement: true })
			.webp({ quality: spec.quality })
			.toBuffer({ resolveWithObject: true });
		raw = await sharp(bytes).rotate().resize(1, 1).raw().toBuffer();
	} catch (err) {
		throw apiError(400, `这不是一张能解的图：${String(err?.message || err)}`);
	}

	fs.mkdirSync(spec.dir, { recursive: true });
	const tmp = `${dest}.tmp`;
	fs.writeFileSync(tmp, out.data);
	fs.renameSync(tmp, dest);

	const [r, g, b] = raw.length >= 3 ? [raw[0], raw[1], raw[2]] : [0, 0, 0];
	const hex = (n) => n.toString(16).padStart(2, "0");
	return {
		file: `${spec.url}/${clean}.webp`,
		bytes: out.data.length,
		width: out.info.width,
		height: out.info.height,
		suggestedColor: `#${hex(r)}${hex(g)}${hex(b)}`,
	};
}
