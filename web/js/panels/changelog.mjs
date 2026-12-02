// 更新日志面板：blog-changelog.ts 条目的列表 / 添加（置顶）/ 编辑 / 移除。
// loadGit 由 boot 注入——保存后文件变脏树，要刷新仓库状态。
import { S, $, el } from "../state.mjs";
import { getJSON, postJSON } from "../api.mjs";
import { toast, wrap } from "../toast.mjs";

let loadGit = null;
let contentHash = "";
let editIndex = -1; // -1 = 新增

const splitList = (s) => String(s).split(/[,，、]/).map((x) => x.trim()).filter(Boolean);
const TONE_LABEL = { major: "重大", feature: "功能", minor: "小更新", fix: "修复", content: "内容" };

export function bind(deps) {
	loadGit = deps.loadGit;
	$("#btn-changelog-reload").onclick = () => loadChangelog();
	$("#btn-changelog-add").onclick = () => openDialog(-1);
	$("#changelog-cancel").onclick = () => $("#dlg-changelog").close();
	$("#changelog-save").onclick = () => saveDialog();
}

export async function loadChangelog() {
	const j = await getJSON("/api/changelog");
	S.changelog = j.entries;
	contentHash = j.contentHash;
	const box = $("#changelog-line");
	box.textContent = "";
	for (let i = 0; i < j.entries.length; i++) {
		const e = j.entries[i];
		const row = el("div", "");
		row.appendChild(el("span", "", `${e.version} · ${e.displayDate || e.date} · ${TONE_LABEL[e.tone] || e.tone} · ${e.title}`));
		row.appendChild(el("span", "note-small", ` · ${e.kind}${e.tags && e.tags.length ? " · " + e.tags.join("/") : ""}`));
		const edit = el("button", "tiny ghost", " 改");
		edit.onclick = () => openDialog(i);
		const del = el("button", "tiny danger", " 移除");
		del.onclick = () => removeEntry(i, e);
		row.append(edit, del);
		box.appendChild(row);
	}
	if (!j.entries.length) box.appendChild(el("div", "", "数组是空的。点「添加」写第一条。"));
	$("#changelog-meta").textContent = `${j.entries.length} 条 · blog-changelog.ts`;
}

function openDialog(index) {
	editIndex = index;
	const e = index >= 0 ? S.changelog[index] : {};
	$("#dlg-changelog-title").textContent = index >= 0 ? `编辑条目：${e.version}` : "添加更新日志条目";
	$("#cl-date").value = e.date || new Date().toISOString().slice(0, 10);
	$("#cl-version").value = e.version || "";
	$("#cl-displaydate").value = e.displayDate || "";
	$("#cl-kind").value = e.kind || "功能迭代";
	$("#cl-tone").value = e.tone || "feature";
	$("#cl-title").value = e.title || "";
	$("#cl-summary").value = e.summary || "";
	$("#cl-details").value = (e.details || []).join("\n");
	$("#cl-tags").value = (e.tags || []).join(", ");
	$("#dlg-changelog").showModal();
}

function displayDateOf(date) {
	const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(date);
	return m ? `${m[1]}年${Number(m[2])}月${Number(m[3])}日` : date;
}

function collectDialog() {
	const date = $("#cl-date").value.trim();
	return {
		date,
		version: $("#cl-version").value.trim(),
		displayDate: $("#cl-displaydate").value.trim() || displayDateOf(date),
		kind: $("#cl-kind").value.trim(),
		tone: $("#cl-tone").value,
		title: $("#cl-title").value.trim(),
		summary: $("#cl-summary").value.trim(),
		details: $("#cl-details").value.split("\n").map((x) => x.trim()).filter(Boolean),
		tags: splitList($("#cl-tags").value),
	};
}

async function saveDialog() {
	const entry = collectDialog();
	if (!entry.version || !entry.title || !entry.summary || !entry.kind) return toast("日期 / 版本 / 类型 / 标题 / 摘要都要填", "bad");
	const body = editIndex >= 0 ? { op: "edit", index: editIndex, entry, contentHash } : { op: "add", entry, contentHash };
	const j = await wrap(() => postJSON("/api/changelog", body));
	if (!j) return;
	toast(`已${editIndex >= 0 ? "更新" : "添加"}：${entry.version}（记得提交或还原）`, "good");
	$("#dlg-changelog").close();
	await loadChangelog();
	await loadGit?.();
}

async function removeEntry(index, e) {
	if (!confirm(`把 ${e.version}「${e.title}」从更新日志移除？\n\n只从数组里去掉（git 历史里都在）。`)) return;
	const j = await wrap(() => postJSON("/api/changelog", { op: "remove", index, contentHash }));
	if (!j) return;
	toast(`已移除：${e.version}`, "good");
	await loadChangelog();
	await loadGit?.();
}
