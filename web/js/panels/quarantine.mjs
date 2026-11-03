// 隔离区面板 + 新建 / 下架 / 打开。onEdit、loadPosts、loadGit、openPost 由 boot 注入。
import { S, $, el } from "../state.mjs";
import { getJSON, postJSON } from "../api.mjs";
import { toast, wrap } from "../toast.mjs";

let onEdit = null;
let loadPosts = null;
let loadGit = null;
let openPost = null;

/** 注入跨面板依赖 + 绑定本面板的一次性事件。 */
export function bind(deps) {
	onEdit = deps.onEdit;
	loadPosts = deps.loadPosts;
	loadGit = deps.loadGit;
	openPost = deps.openPost;

	$("#btn-new").onclick = () => {
		$("#new-file").value = "";
		$("#new-title").value = "";
		$("#new-published").value = localDate(new Date());
		$("#new-category").value = "";
		$("#new-tags").value = "";
		$("#new-description").value = "";
		$("#dlg-new").showModal();
	};
	$("#new-cancel").onclick = () => $("#dlg-new").close();
	$("#new-create").onclick = async () => {
		const file = $("#new-file").value.trim();
		const title = $("#new-title").value.trim();
		if (!file || !title) return toast("文件名和标题都要填", "bad");
		const j = await wrap(() =>
			postJSON("/api/post/new", {
				file,
				data: {
					title,
					published: $("#new-published").value,
					description: $("#new-description").value.trim(),
					tags: $("#new-tags").value.trim(),
					category: $("#new-category").value.trim(),
				},
			}),
		);
		if (!j) return;
		$("#dlg-new").close();
		toast(`已创建 ${j.file}`, "good");
		await loadPosts();
		await openPost(j.file);
	};

	$("#btn-quarantine").onclick = async () => {
		if (!S.file) return;
		if (!confirm(`把 ${S.file.split("/").pop()} 移到 _quarantine/？\n\nAstro 不构建下划线开头的目录，移过去即下线，随时能移回来。工具不做真删。`)) return;
		const j = await wrap(() => postJSON("/api/post/quarantine", { file: S.file }), "已下架到隔离区");
		if (!j) return;
		S.file = null;
		S.data = {};
		S.hash = "";
		S.loadedSnapshot = "";
		$("#file-name").textContent = "没打开文件";
		$("#body").value = "";
		$("#core-fields").textContent = "";
		$("#more-fields").textContent = "";
		$("#internal-note").textContent = "";
		onEdit();
		await loadPosts();
		await loadQuarantine();
		await loadGit();
	};
}

// 只用本地时区取日期：toISOString 在 UTC+8 的凌晨会把日期算成昨天。
function localDate(d) {
	const p = (n) => String(n).padStart(2, "0");
	return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

export async function loadQuarantine() {
	const j = await getJSON("/api/quarantine");
	const box = $("#quarantine");
	box.textContent = "";
	if (!j.files.length) {
		box.appendChild(el("li", "empty", "空的（下架过的文章会出现在这里）"));
		return;
	}
	for (const f of j.files) {
		const li = el("li");
		li.appendChild(el("div", "t", f.split("/").pop()));
		const row = el("div", "row");
		row.style.marginTop = "4px";
		const back = el("button", "tiny", "移回 posts/");
		back.onclick = async () => {
			await wrap(() => postJSON("/api/post/restore", { file: f }), "已移回，文章重新上线");
			await loadPosts();
			await loadQuarantine();
		};
		const open = el("button", "tiny ghost", "打开");
		open.onclick = () => wrap(() => postJSON("/api/open?file=" + encodeURIComponent(f)), "已在编辑器里打开", true);
		row.append(back, open);
		li.appendChild(row);
		box.appendChild(li);
	}
}
