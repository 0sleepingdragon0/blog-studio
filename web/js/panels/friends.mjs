// 友链面板（ROADMAP D）：列表 / 添加 / 编辑 / 移除 / 探测延迟 / 头像取色。
// loadGit 由 boot 注入（保存后 friendsConfig.ts 变脏树，要刷新仓库状态）。
import { S, $, el } from "../state.mjs";
import { getJSON, postJSON, streamPost } from "../api.mjs";
import { toast, wrap } from "../toast.mjs";
import { logLine } from "../log.mjs";

let loadGit = null;
let contentHash = "";
let editIndex = -1; // -1 = 新增
let linkbackTimer = null;

export function bind(deps) {
	loadGit = deps.loadGit;

	$("#btn-friends-reload").onclick = () => loadFriends();
	$("#btn-friend-add").onclick = () => openDialog(-1);
	$("#btn-friends-probe").onclick = async () => {
		if (!confirm("探测会跑 blog 的 probe-friends.ts（写 src/data/friends-latency-snapshot.json，跑完记得提交或还原）。继续？")) return;
		try {
			await streamPost("/api/friends/probe", {}, logLine);
		} catch (e) {
			toast(e.message, "bad");
		}
		await loadFriends();
	};
	$("#btn-friends-colors").onclick = async () => {
		try {
			await streamPost("/api/friends/colors", {}, logLine);
		} catch (e) {
			toast(e.message, "bad");
		}
	};

	$("#friend-cancel").onclick = () => $("#dlg-friend").close();
	$("#friend-save").onclick = () => saveDialog();
	// siteurl 变化时后台查回链（非阻断提示）
	$("#friend-siteurl").addEventListener("input", () => {
		clearTimeout(linkbackTimer);
		const url = $("#friend-siteurl").value.trim();
		const note = $("#friend-linkback");
		if (!/^https?:\/\//.test(url)) {
			note.textContent = "";
			return;
		}
		linkbackTimer = setTimeout(async () => {
			note.textContent = "查回链中…";
			const j = await postJSON("/api/friends/check-linkback", { siteurl: url }).catch(() => null);
			note.textContent = j ? j.note : "回链检查失败了（不影响保存）";
		}, 600);
	});
}

export async function loadFriends() {
	const j = await getJSON("/api/friends");
	S.friends = j.friends;
	contentHash = j.contentHash;
	const box = $("#friends-line");
	box.textContent = "";
	if (!j.friends.length && !j.projects.length) {
		box.appendChild(el("div", "", "还没有友链（friendsConfig 数组是空的）。点「添加」试一条，或用编辑器直接改。"));
	} else {
		box.appendChild(el("div", "", `友链 ${j.friends.length} 条 · 项目 ${j.projects.length} 条（项目暂走编辑器改）`));
	}
	j.friends.forEach((f, i) => {
		const row = el("div", "");
		row.appendChild(el("span", "", `${f.enabled ? "●" : "○"} ${f.title} · w${f.weight} · ${f.siteurl}`));
		const edit = el("button", "tiny ghost", " 改");
		edit.onclick = () => openDialog(i);
		const del = el("button", "tiny danger", " 移除");
		del.onclick = () => removeFriend(i, f);
		row.append(edit, del);
		box.appendChild(row);
	});
	j.projects.forEach((p) => {
		const row = el("div", "");
		row.appendChild(el("span", "", `◇ [项目] ${p.title} · ${p.siteurl}`));
		box.appendChild(row);
	});
	$("#friends-meta").textContent = `延迟快照 ${j.latency ? (j.latency.generatedAt || "空").slice(0, 10) : "无"}`;
	$("#friends-latency").textContent = j.latency && j.latency.count ? `快照里有 ${j.latency.count} 个站点的延迟数据` : "";
}

function openDialog(index) {
	editIndex = index;
	const f = index >= 0 ? S.friends[index] : {};
	$("#dlg-friend-title").textContent = index >= 0 ? `编辑友链：${f.title}` : "添加友链";
	$("#friend-title").value = f.title || "";
	$("#friend-imgurl").value = f.imgurl || "";
	$("#friend-desc").value = f.desc || "";
	$("#friend-siteurl").value = f.siteurl || "";
	$("#friend-weight").value = f.weight ?? 10;
	$("#friend-enabled").checked = f.enabled !== false;
	$("#friend-rss").value = f.rss || "";
	$("#friend-linkback").textContent = "";
	$("#dlg-friend").showModal();
}

function collectDialog() {
	return {
		title: $("#friend-title").value.trim(),
		imgurl: $("#friend-imgurl").value.trim(),
		desc: $("#friend-desc").value.trim(),
		siteurl: $("#friend-siteurl").value.trim(),
		weight: Number($("#friend-weight").value),
		enabled: $("#friend-enabled").checked,
		...( $("#friend-rss").value.trim() ? { rss: $("#friend-rss").value.trim() } : {} ),
	};
}

async function saveDialog() {
	const entry = collectDialog();
	if (!entry.title || !entry.imgurl || !entry.desc || !entry.siteurl) return toast("名称/头像/描述/地址都要填", "bad");
	const items = S.friends.map((f) => ({ ...f }));
	if (editIndex >= 0) items[editIndex] = entry;
	else items.push(entry);
	await saveItems(items, `已保存：${entry.title}`);
	$("#dlg-friend").close();
}

async function removeFriend(index, f) {
	if (!confirm(`把「${f.title}」从友链里移除？\n\n只是从数组里去掉（git 历史里都在），不动对方任何东西。`)) return;
	const items = S.friends.filter((_, i) => i !== index);
	await saveItems(items, `已移除：${f.title}`);
}

async function saveItems(items, okMsg) {
	const j = await wrap(() => postJSON("/api/friends", { array: "friendsConfig", items, contentHash }));
	if (!j) return;
	toast(okMsg, "good");
	await loadFriends();
	await loadGit?.();
}
