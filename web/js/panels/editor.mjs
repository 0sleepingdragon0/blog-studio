// 编辑器面板：表单渲染 / 快照与脏标记 / 保存 / 预览切换 / 字数。
// renderPosts、loadPosts、loadGit、showConflict 由 boot 注入（跨面板不互相 import）。
import { S, $ } from "../state.mjs";
import { getJSON, postJSON } from "../api.mjs";
import { controlFor, readForm } from "../form.mjs";
import { renderMarkdown } from "../markdown.mjs";
import { toast, wrap } from "../toast.mjs";

let renderPosts = null;
let loadPosts = null;
let loadGit = null;
let showConflict = null;

/** 注入跨面板依赖 + 绑定本面板的一次性事件。 */
export function bind(deps) {
	renderPosts = deps.renderPosts;
	loadPosts = deps.loadPosts;
	loadGit = deps.loadGit;
	showConflict = deps.showConflict;

	$("#btn-save").onclick = () => savePost(false);
	$("#btn-promote").onclick = () => promotePost();
	$("#btn-open-file").onclick = () => {
		if (!S.file) return;
		wrap(() => postJSON("/api/open?file=" + encodeURIComponent(S.file)), "已在 VS Code 里打开");
	};
	$("#tab-write").onclick = () => switchTab("write");
	$("#tab-preview").onclick = () => switchTab("preview");
	$("#body").addEventListener("input", () => {
		onEdit();
		wordInfo();
	});
	addEventListener("keydown", (e) => {
		if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "s") {
			e.preventDefault();
			if (!$("#btn-save").disabled) savePost(false);
		}
	});
}

export function renderForm() {
	const core = $("#core-fields");
	const more = $("#more-fields");
	core.textContent = "";
	more.textContent = "";
	for (const def of S.fields) {
		if (def.tier === "core") core.appendChild(controlFor(def, onEdit));
		else if (def.tier === "more") more.appendChild(controlFor(def, onEdit));
	}
	const internal = S.rawOrder.filter((k) => S.fields.find((f) => f.key === k && f.tier === "internal"));
	$("#internal-note").textContent = internal.length
		? `构建内部键 ${internal.length} 个（${internal.join(", ")}）不在界面上出现，存盘时原样带走。`
		: "构建内部键（prevTitle / prevSlug / nextTitle / nextSlug）不在界面上出现，存盘时原样带走。";
}

function snapshot() {
	return JSON.stringify({ data: readForm(S.fields), body: $("#body").value });
}

export function onEdit() {
	const dirty = snapshot() !== S.loadedSnapshot;
	$("#btn-save").disabled = !dirty || !S.file || S.running;
	$("#save-state").textContent = dirty ? "未保存" : S.file ? "已同步" : "";
	$("#btn-promote").classList.toggle("hidden", !(S.file && S.data.draft === true));
	if ($("#preview").classList.contains("hidden") === false) renderPreview();
}

export function snapshotIsDirty() {
	return S.file && snapshot() !== S.loadedSnapshot;
}

export async function openPost(file) {
	if (snapshotIsDirty() && !confirm("当前这篇有未保存的改动，切走就丢了。继续？")) return;
	const j = await wrap(() => getJSON("/api/post?file=" + encodeURIComponent(file)));
	if (!j) return;
	S.file = j.file;
	S.data = j.data;
	S.present = j.present;
	S.body = j.body;
	S.hash = j.contentHash;
	S.rawOrder = j.rawOrder;
	S.fields = j.fields;
	$("#file-name").textContent = j.file;
	$("#body").value = j.body;
	const warn = $("#frontmatter-warn");
	if (j.frontmatterIssues.length) {
		warn.classList.remove("hidden");
		warn.textContent = "这篇的 frontmatter 有工具解析不了的结构，保存会被拒：\n" + j.frontmatterIssues.map((s) => `  ${s}`).join("\n");
	} else {
		warn.classList.add("hidden");
		warn.textContent = "";
	}
	$("#more-wrap").open = false;
	renderForm();
	renderPosts();
	switchTab("write");
	S.loadedSnapshot = snapshot();
	onEdit();
	wordInfo();
}

export function wordInfo() {
	const body = $("#body").value;
	const cjk = (body.match(/[\u3400-\u9fff]/g) || []).length;
	$("#word-info").textContent = `${cjk} 个汉字 · ${body.length} 个字符 · ${S.rawOrder.length} 个键`;
}

export async function savePost(force) {
	if (!S.file) return;
	const payload = { file: S.file, contentHash: S.hash, data: readForm(S.fields), body: $("#body").value };
	if (force) payload.force = true;
	let j;
	try {
		j = await postJSON("/api/post", payload);
	} catch (e) {
		if (e.status === 409 && e.conflict) return showConflict(e);
		toast(e.message + (e.detail ? "：\n" + e.detail.join("\n") : ""), "bad");
		return;
	}
	S.hash = j.contentHash;
	const reload = await wrap(() => getJSON("/api/post?file=" + encodeURIComponent(S.file)));
	if (reload) {
		S.data = reload.data;
		S.present = reload.present;
		S.rawOrder = reload.rawOrder;
		S.body = reload.body;
		$("#body").value = reload.body;
		renderForm();
		S.loadedSnapshot = snapshot();
	}
	const bits = [];
	if (j.changedKeys.length) bits.push(`改了 ${j.changedKeys.join(", ")}`);
	if (j.addedKeys.length) bits.push(`新增键 ${j.addedKeys.join(", ")}`);
	if (j.cleared.length) bits.push(`清空了 ${j.cleared.join(", ")}`);
	toast(`已写入，${j.keysPreserved} 个键都在${bits.length ? " · " + bits.join(" · ") : ""}`, "good");
	await loadPosts();
	await loadGit();
	wordInfo();
	onEdit();
}

/** 草稿转正（ROADMAP A）。表单有未保存改动时先拒——promote 后整篇重载，会把改动悄悄丢掉。 */
async function promotePost() {
	if (!S.file || S.data.draft !== true) return;
	if (snapshotIsDirty()) return toast("有未保存的改动，先保存再转正", "bad");
	if (!confirm("转正发布？\n\ndraft 改为 false，published / updated 填今天，其余键一律不动。")) return;
	let j;
	try {
		j = await postJSON("/api/post/promote", { file: S.file, contentHash: S.hash });
	} catch (e) {
		if (e.status === 409 && e.conflict) return showConflict(e);
		toast(e.message + (e.detail ? "：\n" + e.detail.join("\n") : ""), "bad");
		return;
	}
	S.hash = j.contentHash;
	const reload = await wrap(() => getJSON("/api/post?file=" + encodeURIComponent(S.file)));
	if (reload) {
		S.data = reload.data;
		S.present = reload.present;
		S.rawOrder = reload.rawOrder;
		S.body = reload.body;
		$("#body").value = reload.body;
		renderForm();
		S.loadedSnapshot = snapshot();
	}
	toast(`已转正${j.changedKeys.length ? `（动了 ${j.changedKeys.join(", ")}）` : ""}`, "good");
	await loadPosts();
	await loadGit();
	onEdit();
}

export function renderPreview() {
	$("#preview").innerHTML = renderMarkdown($("#body").value) || '<p class="note-small">正文是空的。</p>';
}

export function switchTab(which) {
	const write = which === "write";
	$("#body").classList.toggle("hidden", !write);
	$("#preview").classList.toggle("hidden", write);
	$("#tab-write").setAttribute("aria-pressed", String(write));
	$("#tab-preview").setAttribute("aria-pressed", String(!write));
	if (!write) renderPreview();
}
