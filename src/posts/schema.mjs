// src/content.config.ts 的 25 个字段，一个不多一个不少。
// tier: core(常改 9) / more(偶尔 12) / internal(绝不碰 4)。加字段时这个和数要跟着变。
export const FIELDS = [
	{ key: "title", label: "标题", kind: "string", tier: "core", required: true },
	{ key: "published", label: "发布日期", kind: "date", tier: "core", required: true },
	{
		key: "updated",
		label: "更新日期",
		kind: "date",
		tier: "more",
		omitEmpty: true,
	},
	{ key: "draft", label: "草稿", kind: "bool", tier: "core", def: false },
	{ key: "description", label: "摘要", kind: "string", tier: "core", def: "" },
	{ key: "aiSummary", label: "AI 摘要", kind: "string", tier: "more", def: "" },
	{ key: "aiPolished", label: "AI 润色过", kind: "bool", tier: "more", def: true },
	{ key: "image", label: "配图", kind: "string", tier: "core", def: "" },
	{ key: "imageColor", label: "取色", kind: "string", tier: "core", def: "" },
	{ key: "tags", label: "标签", kind: "list", tier: "core", def: [] },
	{ key: "category", label: "分类", kind: "string", tier: "core", def: "" },
	{ key: "lang", label: "语言", kind: "string", tier: "more", def: "" },
	{ key: "pinned", label: "置顶", kind: "bool", tier: "core", def: false },
	{
		key: "pinnedOrder",
		label: "置顶顺序",
		kind: "number",
		tier: "more",
		omitEmpty: true,
	},
	{ key: "author", label: "作者", kind: "string", tier: "more", def: "" },
	{ key: "sourceLink", label: "原文地址", kind: "string", tier: "more", def: "" },
	{ key: "licenseName", label: "许可名", kind: "string", tier: "more", def: "" },
	{ key: "licenseUrl", label: "许可地址", kind: "string", tier: "more", def: "" },
	{ key: "comment", label: "评论区", kind: "bool", tier: "more", def: true, newDef: false },
	{ key: "password", label: "访问密码", kind: "string", tier: "more", def: "" },
	{ key: "passwordHint", label: "密码提示", kind: "string", tier: "more", def: "" },
	{ key: "prevTitle", label: "prevTitle", kind: "string", tier: "internal", def: "" },
	{ key: "prevSlug", label: "prevSlug", kind: "string", tier: "internal", def: "" },
	{ key: "nextTitle", label: "nextTitle", kind: "string", tier: "internal", def: "" },
	{ key: "nextSlug", label: "nextSlug", kind: "string", tier: "internal", def: "" },
];

export const FIELD_MAP = new Map(FIELDS.map((f) => [f.key, f]));
export const FIELD_INDEX = new Map(FIELDS.map((f, i) => [f.key, i]));
