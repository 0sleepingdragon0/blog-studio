// 工具页面板：tools.astro 两个工具数组的列表 / 添加 / 编辑 / 移除（操作式 API）。
// loadGit 由 boot 注入——保存后 tools.astro 变脏树，要刷新仓库状态。
import { S, $, el } from "../state.mjs";
import { getJSON, postJSON } from "../api.mjs";
import { toast, wrap } from "../toast.mjs";

let loadGit = null;
let contentHash = "";
let editing = null; // { array, index } | null

const splitList = (s) => String(s).split(/[,，、]/).map((x) => x.trim()).filter(Boolean);

export function bind(deps) {
	loadGit = deps.loadGit;
	$("#btn-tools-reload").onclick = () => loadTools();
	$("#btn-tool-add").onclick = () => openDialog(null);
	$("#tool-cancel").onclick = () => $("#dlg-tool").close();
	$("#tool-save").onclick = () => saveDialog();
}

export async function loadTools() {
	const j = await getJSON("/api/tools");
	S.tools = j;
	contentHash = j.contentHash;
	const box = $("#tools-line");
	box.textContent = "";
	let total = 0;
	for (const arr of j.arrays) {
		total += arr.entries.length;
		box.appendChild(el("div", "note-small", `${arr.title} · ${arr.entries.length} 条`));
		arr.entries.forEach((t, i) => {
			const row = el("div", "");
			const a = el("a", "", `${t.name} (${t.platforms.join("/")})`);
			a.href = t.url;
			a.target = "_blank";
			a.rel = "noreferrer";
			row.appendChild(a);
			row.appendChild(
				el("span", "note-small", ` · ${t.isFree ? "免费" : "付费"}${t.isRecommended ? " · 推荐" : ""} · ${t.description}`),
			);
			const edit = el("button", "tiny ghost", " 改");
			edit.onclick = () => openDialog({ array: arr.id, index: i });
			const del = el("button", "tiny danger", " 移除");
			del.onclick = () => removeTool(arr.id, i, t);
			row.append(edit, del);
			box.appendChild(row);
		});
	}
	if (!total) box.appendChild(el("div", "", "两个数组都是空的。点「添加」试一条。"));
	$("#tools-meta").textContent = `${total} 条 · tools.astro`;
}

function openDialog(target) {
	editing = target;
	const sel = $("#tool-array");
	sel.textContent = "";
	for (const arr of S.tools.arrays) {
		const o = el("option", "", arr.title);
		o.value = arr.id;
		sel.appendChild(o);
	}
	let t = {};
	if (target) {
		t = S.tools.arrays.find((a) => a.id === target.array).entries[target.index];
		sel.value = target.array;
	}
	sel.disabled = Boolean(target);
	$("#dlg-tool-title").textContent = target ? `编辑工具：${t.name}` : "添加工具";
	$("#tool-name").value = t.name || "";
	$("#tool-icon").value = t.icon || "";
	$("#tool-description").value = t.description || "";
	$("#tool-url").value = t.url || "";
	$("#tool-platforms").value = (t.platforms || []).join(", ");
	$("#tool-accent").value = t.accent || "";
	$("#tool-image").value = t.image || "";
	$("#tool-isfree").checked = t.isFree !== false;
	$("#tool-isrecommended").checked = t.isRecommended === true;
	$("#dlg-tool").showModal();
}

function collectDialog() {
	const entry = {
		name: $("#tool-name").value.trim(),
		icon: $("#tool-icon").value.trim(),
		description: $("#tool-description").value.trim(),
		url: $("#tool-url").value.trim(),
		platforms: splitList($("#tool-platforms").value),
		accent: $("#tool-accent").value.trim(),
		isFree: $("#tool-isfree").checked,
		isRecommended: $("#tool-isrecommended").checked,
	};
	const image = $("#tool-image").value.trim();
	if (image) entry.image = image;
	return entry;
}

async function saveDialog() {
	const entry = collectDialog();
	const array = $("#tool-array").value;
	if (!entry.name || !entry.icon || !entry.description || !entry.url) return toast("名称 / 图标 / 描述 / 网址都要填", "bad");
	if (!entry.platforms.length) return toast("平台至少写一个", "bad");
	const body = editing
		? { op: "edit", array: editing.array, index: editing.index, entry, contentHash }
		: { op: "add", array, entry, contentHash };
	const j = await wrap(() => postJSON("/api/tools", body));
	if (!j) return;
	toast(`已${editing ? "更新" : "添加"}：${entry.name}（记得提交或还原）`, "good");
	$("#dlg-tool").close();
	await loadTools();
	await loadGit?.();
}

async function removeTool(array, index, t) {
	if (!confirm(`把「${t.name}」从工具页移除？\n\n只从数组里去掉（git 历史里都在），页面其余部分不动。`)) return;
	const j = await wrap(() => postJSON("/api/tools", { op: "remove", array, index, contentHash }));
	if (!j) return;
	toast(`已移除：${t.name}`, "good");
	await loadTools();
	await loadGit?.();
}
