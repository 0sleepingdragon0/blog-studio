// 前端共享状态与最小 DOM 工具。S 是唯一的全局状态容器；
// pendingDeploy 是脏树门禁/提交对话框之间"接下来要不要接着部署"的一句话。
export const S = {
	posts: [],
	fields: [],
	images: [],
	git: null,
	file: null,
	data: {},
	present: {},
	body: "",
	hash: "",
	rawOrder: [],
	loadedSnapshot: "",
	running: false,
};

let pendingDeploy = null;
export function getPendingDeploy() {
	return pendingDeploy;
}
export function setPendingDeploy(v) {
	pendingDeploy = v;
}

export const $ = (s, r = document) => r.querySelector(s);
export const el = (tag, cls, text) => {
	const n = document.createElement(tag);
	if (cls) n.className = cls;
	if (text !== undefined) n.textContent = text;
	return n;
};
export const HEX_RE = /^#[0-9a-fA-F]{6}$/;
