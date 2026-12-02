// 编辑器面板：表单渲染 / 快照与脏标记 / 保存 / 预览切换 / 字数。
// renderPosts、loadPosts、loadGit、showConflict 由 boot 注入（跨面板不互相 import）。
import { S, $ } from "../state.mjs";
import { getJSON, postJSON } from "../api.mjs";
import { controlFor, readForm, setFormRerender } from "../form.mjs";
import { renderMarkdown, hydrateMath } from "../markdown.mjs";
import { toast, wrap } from "../toast.mjs";

let renderPosts = null;
let loadPosts = null;
let loadGit = null;
let loadSpecPages = null;
let showConflict = null;

/** 注入跨面板依赖 + 绑定本面板的一次性事件。 */
export function bind(deps) {
	renderPosts = deps.renderPosts;
	loadPosts = deps.loadPosts;
	loadGit = deps.loadGit;
	loadSpecPages = deps.loadSpecPages;
	showConflict = deps.showConflict;
	setFormRerender(renderForm);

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
	if (S.mode === "spec") {
		$("#internal-note").textContent = "固定页的 frontmatter 只有 title；文件里若出现别的键，界面上不显示，存盘时原样带走。";
		return;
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
	// 转正和下架都是文章专属动作：固定页既没有 draft 也不下架
	const isPost = S.mode === "post" && !!S.file;
	$("#btn-promote").classList.toggle("hidden", !(isPost && S.data.draft === true));
	$("#btn-quarantine").classList.toggle("hidden", !isPost);
	// MDX 组件语法的那几页不做预览（渲染会丢组件），按钮禁用 + 强制回正文
	$("#tab-preview").disabled = !S.previewAllowed;
	if ($("#preview").classList.contains("hidden") === false) renderPreview();
}

export function snapshotIsDirty() {
	return S.file && snapshot() !== S.loadedSnapshot;
}

/** 打开一篇待编辑对象。mode = "post"（默认，文章）| "spec"（固定页，ROADMAP A2）。
 *  两类走不同的读写端点，但表单 / 快照 / 冲突对话框是同一套。 */
export async function openPost(file, mode = "post") {
	if (snapshotIsDirty() && !confirm("当前这篇有未保存的改动，切走就丢了。继续？")) return;
	const readPath = mode === "spec" ? "/api/spec-page?file=" : "/api/post?file=";
	const j = await wrap(() => getJSON(readPath + encodeURIComponent(file)));
	if (!j) return;
	S.mode = mode;
	S.previewAllowed = mode === "post" ? true : j.previewAllowed !== false;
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
	const notes = [];
	if (j.frontmatterIssues.length) notes.push("这篇的 frontmatter 有工具解析不了的结构，保存会被拒：\n" + j.frontmatterIssues.map((s) => `  ${s}`).join("\n"));
	if (j.unknownKeys?.length) notes.push("这几个键没有对应的表单项，保存时原样保留：" + j.unknownKeys.join(", "));
	if (mode === "spec" && !S.previewAllowed) notes.push("这篇正文里有 MDX 组件语法，预览关掉了（渲染会丢组件）——要改就在编辑器里改。");
	if (notes.length) {
		warn.classList.remove("hidden");
		warn.textContent = notes.join("\n\n");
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
	const isSpec = S.mode === "spec";
	const payload = { file: S.file, contentHash: S.hash, data: readForm(S.fields), body: $("#body").value };
	if (force) payload.force = true;
	let j;
	try {
		j = await postJSON(isSpec ? "/api/spec-page" : "/api/post", payload);
	} catch (e) {
		if (e.status === 409 && e.conflict) return showConflict(e);
		toast(e.message + (e.detail ? "：\n" + e.detail.join("\n") : ""), "bad");
		return;
	}
	S.hash = j.contentHash;
	const reload = await wrap(() => getJSON((isSpec ? "/api/spec-page?file=" : "/api/post?file=") + encodeURIComponent(S.file)));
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
	if (j.addedKeys?.length) bits.push(`新增键 ${j.addedKeys.join(", ")}`);
	if (j.cleared?.length) bits.push(`清空了 ${j.cleared.join(", ")}`);
	toast(`已写入，${j.keysPreserved} 个键都在${bits.length ? " · " + bits.join(" · ") : ""}`, "good");
	if (isSpec) loadSpecPages?.();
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
	const { html, math } = renderMarkdown($("#body").value);
	$("#preview").innerHTML = hydrateMath(html, math) || '<p class="note-small">正文是空的。</p>';
}

export function switchTab(which) {
	if (which === "preview" && !S.previewAllowed) return toast("这篇有组件语法，不做预览；要改就在编辑器里改", "bad");
	const write = which === "write";
	$("#body").classList.toggle("hidden", !write);
	$("#preview").classList.toggle("hidden", write);
	$("#tab-write").setAttribute("aria-pressed", String(write));
	$("#tab-preview").setAttribute("aria-pressed", String(!write));
	if (!write) renderPreview();
}
