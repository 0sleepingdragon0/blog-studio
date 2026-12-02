import { test } from "node:test";
import assert from "node:assert/strict";
import {
	parseObjectFile, editableFields, readonlyKeys, applyValues, verifyValues,
} from "../src/config-forms/codec-util.mjs";
import * as announcement from "../src/config-forms/announcement-codec.mjs";
import * as profile from "../src/config-forms/profile-codec.mjs";
import * as pages from "../src/config-forms/pages-codec.mjs";

const DECL = "export const demoConfig: DemoConfig = {";
const SAMPLE = [
	'import type { DemoConfig } from "../types/demo";',
	"",
	"export const demoConfig: DemoConfig = {",
	'\ttitle: "旧标题",',
	"\tcontent:",
	'\t\t"第一行\\n第二行",',
	"\tclosable: true,",
	"\tlinks: [",
	'\t\t{ enable: true, text: "读第一篇", url: "/posts/hello-world/", external: false },',
	"\t],",
	"};",
	"",
].join("\n");

test("parseObjectFile：跨行写法的字符串、布尔可编辑，数组只读", () => {
	const p = parseObjectFile(SAMPLE, DECL);
	assert.deepEqual(p.fields.map((f) => f.key), ["title", "content", "closable", "links"]);
	assert.equal(p.valueOf("title"), "旧标题");
	assert.equal(p.valueOf("content"), "第一行\n第二行");
	assert.equal(p.valueOf("closable"), true);
	assert.equal(p.fields.find((f) => f.key === "links").editable, false);
	assert.deepEqual(editableFields(p).map((f) => f.key), ["title", "content", "closable"]);
	assert.deepEqual(readonlyKeys(p), ["links"]);
});

test("applyValues：只替换值区间，缩进与数组原样", () => {
	const p = parseObjectFile(SAMPLE, DECL);
	const after = applyValues(p, { title: "新标题", content: "全新的内容", closable: false });
	assert.match(after, /\ttitle: "新标题",/);
	assert.match(after, /\tcontent:\n\t\t"全新的内容",/);
	assert.match(after, /\tclosable: false,/);
	assert.match(after, /links: \[\n\t\t\{ enable: true/);
	const gate = verifyValues(SAMPLE, after, { title: "新标题", content: "全新的内容", closable: false }, DECL);
	assert.equal(gate.ok, true, gate.reason);
});

test("verifyValues：没动的键（含只读数组）被改会拒绝", () => {
	const p = parseObjectFile(SAMPLE, DECL);
	const after = applyValues(p, { title: "新标题" });
	const tampered = after.replace("links: [", "links: [ // 手滑");
	const gate = verifyValues(SAMPLE, tampered, { title: "新标题" }, DECL);
	assert.equal(gate.ok, false);
});

test("applyValues：类型变了就拒改", () => {
	const p = parseObjectFile(SAMPLE, DECL);
	assert.throws(() => applyValues(p, { closable: "false" }), /类型变了/);
	assert.throws(() => applyValues(p, { links: [] }), /只读/);
});

const ANNOUNCEMENT = [
	'import type { AnnouncementConfig } from "../types/announcementConfig";',
	"",
	"export const announcementConfig: AnnouncementConfig = {",
	'\ttitle: "站点开张了",',
	"\tcontent:",
	'\t\t"刚把博客搭起来，先写了三篇。评论和统计暂时还没接。",',
	"\tclosable: true,",
	"\tlinks: [",
	"\t\t{",
	"\t\t\tenable: true,",
	'\t\t\ttext: "读第一篇",',
	'\t\t\turl: "/posts/hello-world/",',
	"\t\t\texternal: false,",
	"\t\t},",
	"\t],",
	"};",
	"",
].join("\n");

const PROFILE = [
	'import type { ProfileConfig } from "../types/profileConfig";',
	"",
	"export const profileConfig: ProfileConfig = {",
	'\tavatar: "/assets/avatar-dafeiyu.webp",',
	'\tname: "darknight",',
	'\tbio: "你好，世界",',
	"\tlinks: [",
	'\t\t{ name: "GitHub", url: "https://github.com/0sleepingdragon0", icon: "simple-icons:github" },',
	"\t],",
	"};",
	"",
].join("\n");

test("公告 codec：title/content/closable 可编辑，links 只读，改完 round-trip 通过", () => {
	const p = announcement.parse(ANNOUNCEMENT);
	assert.deepEqual(announcement.editableFields(p).map((f) => f.key), ["title", "content", "closable"]);
	assert.deepEqual(announcement.readonlyKeys(p), ["links"]);
	const after = announcement.apply(p, { title: "换了个标题", content: "新的公告内容", closable: false });
	const gate = announcement.verify(ANNOUNCEMENT, after, { title: "换了个标题", content: "新的公告内容", closable: false });
	assert.equal(gate.ok, true, gate.reason);
	assert.match(after, /links: \[\n\t\t\{/); // 数组原样
});

test("资料 codec：avatar/name/bio 可编辑，links 只读", () => {
	const p = profile.parse(PROFILE);
	assert.deepEqual(profile.editableFields(p).map((f) => f.key), ["avatar", "name", "bio"]);
	assert.deepEqual(profile.readonlyKeys(p), ["links"]);
	const after = profile.apply(p, { bio: "新的签名" });
	assert.match(after, /\tbio: "新的签名",/);
});

test("公告 codec：verify 拒绝没动的键被篡改", () => {
	const p = announcement.parse(ANNOUNCEMENT);
	const after = announcement.apply(p, { title: "新" });
	// 改的是没动的 content，且替换点落在 content 字符串内部
	const tampered = after.replace("先写了三篇", "先写了四篇");
	assert.equal(announcement.verify(ANNOUNCEMENT, tampered, { title: "新" }).ok, false);
});

const SITE = [
	'import type { SiteConfig } from "../types/siteConfig";',
	"",
	"export const siteConfig: SiteConfig = {",
	'\ttitle: "darknight",',
	"\tpages: {",
	"\t\t// 友链页面开关",
	"\t\tfriends: true,",
	"\t\tsponsor: false,",
	"\t\tguestbook: true,",
	"\t\tbangumi: false,",
	"\t\tgallery: false,",
	"\t\tanime: false,",
	"\t},",
	'\tthemeColor: { hue: 200, fixed: true },',
	"};",
	"",
].join("\n");

test("pages codec：只动 pages 块里的布尔，块外字节不动", () => {
	const p = pages.parse(SITE);
	assert.deepEqual(pages.editableFields(p).map((f) => f.key), ["friends", "sponsor", "guestbook", "bangumi", "gallery", "anime"]);
	const after = pages.apply(p, { gallery: true, anime: true });
	assert.match(after, /\t\tgallery: true,/);
	assert.match(after, /\t\tanime: true,/);
	const gate = pages.verify(SITE, after, { gallery: true, anime: true });
	assert.equal(gate.ok, true, gate.reason);
});

test("pages codec：块外被改 / 没动的键被改都拒绝", () => {
	const p = pages.parse(SITE);
	const after = pages.apply(p, { gallery: true });
	const outside = after.replace('title: "darknight"', 'title: "other"');
	assert.equal(pages.verify(SITE, outside, { gallery: true }).ok, false);
	const inside = after.replace("\t\tfriends: true,", "\t\tfriends: false,");
	assert.equal(pages.verify(SITE, inside, { gallery: true }).ok, false);
});

import * as wallpaper from "../src/config-forms/wallpaper-codec.mjs";

const WALLPAPER = [
	'import type { BackgroundWallpaperConfig } from "@/types/backgroundWallpaper";',
	"",
	"const desktopWallpapers = [",
	'\t"/assets/images/wallpaper/darknight-night.webp",',
	'\t"/assets/images/wallpaper/darknight-rain.webp",',
	"];",
	"",
	"const mobileWallpapers = [",
	'\t"/assets/images/wallpaper/darknight-night-mobile.webp",',
	"];",
	"",
	"export const backgroundWallpaper: BackgroundWallpaperConfig = {",
	'\tmode: "fullscreen",',
	"\tswitchable: true,",
	"\tsrc: {",
	"\t\tdesktop: desktopWallpapers,",
	"\t\tmobile: mobileWallpapers,",
	"\t},",
	"\tcommon: {",
	"\t\tdimOpacity: 0.25,",
	"\t\tcarousel: {",
	"\t\t\tenable: true,",
	"\t\t\tinterval: 8000,",
	"\t\t},",
	"\t},",
	"};",
	"",
].join("\n");

test("壁纸 codec：5 个标量 + 两个路径数组", () => {
	const p = wallpaper.parse(WALLPAPER);
	assert.deepEqual(wallpaper.editableWallpaper(p), {
		scalars: [
			{ key: "mode", value: "fullscreen", kind: "string" },
			{ key: "switchable", value: true, kind: "boolean" },
			{ key: "dimOpacity", value: 0.25, kind: "number" },
			{ key: "carouselEnable", value: true, kind: "boolean" },
			{ key: "carouselInterval", value: 8000, kind: "number" },
		],
		desktop: ["/assets/images/wallpaper/darknight-night.webp", "/assets/images/wallpaper/darknight-rain.webp"],
		mobile: ["/assets/images/wallpaper/darknight-night-mobile.webp"],
	});
});

test("壁纸 apply：改标量 + 换数组，round-trip 通过", () => {
	const p = wallpaper.parse(WALLPAPER);
	const after = wallpaper.apply(p, {
		scalars: { mode: "banner", dimOpacity: 0.4, carouselInterval: 5000 },
		desktop: ["/assets/images/wallpaper/darknight-night.webp"],
	});
	assert.match(after, /\tmode: "banner",/);
	assert.match(after, /\t\tdimOpacity: 0.4,/);
	assert.match(after, /\t\t\tinterval: 5000,/);
	const gate = wallpaper.verify(WALLPAPER, after, {
		scalars: { mode: "banner", dimOpacity: 0.4, carouselInterval: 5000 },
		desktop: ["/assets/images/wallpaper/darknight-night.webp"],
	});
	assert.equal(gate.ok, true, gate.reason);
});

test("壁纸 apply：非壁纸目录的路径拒收；verify 拒绝块外篡改", () => {
	const p = wallpaper.parse(WALLPAPER);
	assert.throws(() => wallpaper.apply(p, { desktop: ["/assets/images/posts/a.webp"] }), /wallpaper/);
	const after = wallpaper.apply(p, { scalars: { switchable: false } });
	// 篡改点在数组声明行（可编辑区间之外），骨架比对必须抓住
	const tampered = after.replace("const mobileWallpapers = [", "const  mobileWallpapers = [");
	assert.equal(wallpaper.verify(WALLPAPER, tampered, { scalars: { switchable: false } }).ok, false);
});
