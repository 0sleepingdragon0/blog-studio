// 站点配置面板（ROADMAP E）：siteConfig.ts 顶层标量键的表单。多行块只读并明示。
// loadGit 由 boot 注入——保存后 siteConfig.ts 进脏树，仓库状态要刷新。
import { $, el } from "../state.mjs";
import { getJSON, postJSON } from "../api.mjs";
import { toast, wrap } from "../toast.mjs";

let loadGit = null;
let contentHash = "";
let meta = []; // { key, value, kind }

export function bind(deps) {
	loadGit = deps.loadGit;
	$("#btn-site-reload").onclick = () => loadSiteConfig();
	$("#btn-site-save").onclick = () => saveSite();
}

export async function loadSiteConfig() {
	const j = await getJSON("/api/config/site");
	contentHash = j.contentHash;
	meta = j.editable;
	const grid = $("#site-fields");
	grid.textContent = "";
	for (const f of meta) {
		const label = el("label", "field");
		const cap = el("div", "cap");
		cap.appendChild(el("span", "", f.key));
		cap.appendChild(el("code", "", f.kind));
		label.appendChild(cap);
		let input;
		if (f.kind === "boolean") {
			input = el("input");
			input.type = "checkbox";
			input.checked = Boolean(f.value);
			label.appendChild(input);
		} else {
			input = el("input");
			input.type = f.kind === "number" ? "number" : "text";
			input.value = String(f.value);
			label.appendChild(input);
		}
		input.dataset.siteKey = f.key;
		grid.appendChild(label);
	}
	$("#site-readonly").textContent = `只读（多行块/常量引用，走编辑器）：${j.readonly.join("、")}`;
}

async function saveSite() {
	const values = {};
	for (const f of meta) {
		const input = document.querySelector(`[data-site-key="${f.key}"]`);
		if (!input) continue;
		const next = f.kind === "boolean" ? input.checked : f.kind === "number" ? Number(input.value) : input.value;
		if (next !== f.value) values[f.key] = next;
	}
	if (!Object.keys(values).length) return toast("没有改动", "bad");
	const j = await wrap(() => postJSON("/api/config/site", { values, contentHash }));
	if (!j) return;
	toast(`已写入 siteConfig.ts：${j.changed.join(", ")}（记得提交或还原）`, "good");
	await loadSiteConfig();
	await loadGit?.();
}
