// 公告 / 个人资料 / 页面开关三张卡。都是"标量手术刀"，共用一套渲染与保存。
// loadGit 由 boot 注入——保存后对应 .ts 进脏树，仓库状态要刷新。
import { $, el } from "../state.mjs";
import { getJSON, postJSON } from "../api.mjs";
import { toast, wrap } from "../toast.mjs";

let loadGit = null;
const FORMS = {
	announcement: { url: "/api/config/announcement", grid: "#announcement-fields", note: "#announcement-readonly", hash: "", meta: [] },
	profile: { url: "/api/config/profile", grid: "#profile-fields", note: "#profile-readonly", hash: "", meta: [] },
	pages: { url: "/api/config/pages", grid: "#pages-fields", note: "#pages-readonly", hash: "", meta: [] },
};

export function bind(deps) {
	loadGit = deps.loadGit;
	for (const name of Object.keys(FORMS)) {
		$(`#btn-${name}-reload`).onclick = () => loadOne(name);
		$(`#btn-${name}-save`).onclick = () => save(name);
	}
}

export async function loadAll() {
	await Promise.all(Object.keys(FORMS).map(loadOne));
}

async function loadOne(name) {
	const f = FORMS[name];
	const j = await getJSON(f.url);
	f.hash = j.contentHash;
	f.meta = j.editable;
	const grid = $(f.grid);
	grid.textContent = "";
	for (const item of f.meta) {
		const label = el("label", "field");
		const cap = el("div", "cap");
		cap.appendChild(el("span", "", item.key));
		cap.appendChild(el("code", "", item.kind));
		label.appendChild(cap);
		let input;
		if (item.kind === "boolean") {
			input = el("input");
			input.type = "checkbox";
			input.checked = Boolean(item.value);
		} else if (item.kind === "number") {
			input = el("input");
			input.type = "number";
			input.value = String(item.value);
		} else if (item.key === "content" || item.key === "bio") {
			input = el("textarea");
			input.rows = 3;
			input.value = String(item.value);
		} else {
			input = el("input");
			input.type = "text";
			input.value = String(item.value);
		}
		input.dataset.formName = name;
		input.dataset.formKey = item.key;
		label.appendChild(input);
		grid.appendChild(label);
	}
	$(f.note).textContent = j.readonly.length ? `只读（数组/对象，走编辑器）：${j.readonly.join("、")}` : "";
}

async function save(name) {
	const f = FORMS[name];
	const values = {};
	for (const item of f.meta) {
		const input = document.querySelector(`[data-form-name="${name}"][data-form-key="${item.key}"]`);
		if (!input) continue;
		const next = item.kind === "boolean" ? input.checked : item.kind === "number" ? Number(input.value) : input.value;
		if (next !== item.value) values[item.key] = next;
	}
	if (!Object.keys(values).length) return toast("没有改动", "bad");
	const j = await wrap(() => postJSON(f.url, { values, contentHash: f.hash }));
	if (!j) return;
	toast(`已写入 ${j.file}：${j.changed.join(", ")}（记得提交或还原）`, "good");
	await loadOne(name);
	await loadGit?.();
}
