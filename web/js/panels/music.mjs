// 音乐面板（ROADMAP I）：播放器开关 / 播放列表 CRUD / 音频上传。
// musicConfig.ts 的托管区保存后会规范化成单行条目（数据逐键保留）；保存后文件进脏树 → loadGit 刷新。
import { S, $, el } from "../state.mjs";
import { getJSON, postJSON } from "../api.mjs";
import { toast, wrap } from "../toast.mjs";

let loadGit = null;
let contentHash = "";
let editIndex = -1;

export function bind(deps) {
	loadGit = deps.loadGit;

	$("#btn-music-add").onclick = () => openDialog(-1);
	$("#btn-music-save").onclick = () => saveToggles();
	$("#btn-music-upload").onclick = () => $("#music-audio-input").click();
	$("#music-audio-input").onchange = () => {
		const f = $("#music-audio-input").files[0];
		$("#music-audio-input").value = "";
		if (f) uploadAudio(f);
	};
	$("#music-item-cancel").onclick = () => $("#dlg-music").close();
	$("#music-item-save").onclick = () => saveDialog();
}

export async function loadMusic() {
	const j = await getJSON("/api/music");
	S.music = j;
	contentHash = j.contentHash;
	// 开关区
	$("#music-navbar").checked = j.scalars.showInNavbar === true;
	$("#music-lyrics").checked = j.scalars.showLyrics === true;
	$("#music-mode").value = j.scalars.mode || "local";
	$("#music-playmode").value = j.scalars.playMode || "list";
	$("#music-volume").value = String(j.scalars.volume ?? 0.7);
	$("#music-meta").textContent = `${j.playlist.length} 首 · 音频 ${j.audioFiles.length} 个`;
	// 列表区
	const box = $("#music-line");
	box.textContent = "";
	if (!j.playlist.length) box.appendChild(el("div", "", "播放列表是空的。点「加曲目」把 public/assets/music/ 里的音频录进去。"));
	for (const [i, item] of j.playlist.entries()) {
		const row = el("div", "");
		row.appendChild(el("span", "", `${i + 1}. ${item.name} · ${item.artist} · ${item.url}${item.lrc ? " · 有歌词" : ""}`));
		const edit = el("button", "tiny ghost", " 改");
		edit.onclick = () => openDialog(i);
		const del = el("button", "tiny danger", " 移除");
		del.onclick = () => removeItem(i, item);
		row.append(edit, del);
		box.appendChild(row);
	}
}

function fillUrlOptions(selected) {
	const sel = $("#music-item-url");
	sel.textContent = "";
	for (const f of S.music.audioFiles) {
		const o = el("option", "", `${f.file}（${Math.round(f.bytes / 1048576 * 10) / 10} MB）`);
		o.value = f.file;
		if (f.file === selected) o.selected = true;
		sel.appendChild(o);
	}
	if (selected && ![...sel.options].some((o) => o.value === selected)) {
		const o = el("option", "", selected);
		o.value = selected;
		o.selected = true;
		sel.appendChild(o);
	}
}

function fillCoverOptions(selected) {
	const sel = $("#music-item-cover");
	sel.textContent = "";
	const none = el("option", "", "（不用封面）");
	none.value = "";
	sel.appendChild(none);
	for (const img of S.images) {
		const o = el("option", "", img);
		o.value = img;
		if (img === selected) o.selected = true;
		sel.appendChild(o);
	}
}

function openDialog(index) {
	editIndex = index;
	const item = index >= 0 ? S.music.playlist[index] : {};
	$("#dlg-music-title").textContent = index >= 0 ? `改曲目：${item.name}` : "加曲目";
	$("#music-item-name").value = item.name || "";
	$("#music-item-artist").value = item.artist || "";
	fillUrlOptions(item.url || "");
	fillCoverOptions(item.cover || "");
	$("#music-item-lrc").value = item.lrc || "";
	$("#dlg-music").showModal();
}

function collectDialog() {
	const entry = {
		name: $("#music-item-name").value.trim(),
		artist: $("#music-item-artist").value.trim(),
		url: $("#music-item-url").value.trim(),
	};
	if ($("#music-item-cover").value) entry.cover = $("#music-item-cover").value;
	if ($("#music-item-lrc").value.trim()) entry.lrc = $("#music-item-lrc").value;
	return entry;
}

async function saveDialog() {
	const entry = collectDialog();
	if (!entry.name || !entry.artist || !entry.url) return toast("名称/艺术家/音频文件都要填", "bad");
	const playlist = S.music.playlist.map((e) => ({ ...e }));
	if (editIndex >= 0) playlist[editIndex] = entry;
	else playlist.push(entry);
	const j = await wrap(() => postJSON("/api/music", { playlist, contentHash }));
	if (!j) return;
	toast(editIndex >= 0 ? `已改：${entry.name}` : `已加入：${entry.name}`, "good");
	$("#dlg-music").close();
	await loadMusic();
	await loadGit?.();
}

async function removeItem(index, item) {
	if (!confirm(`把「${item.name}」从播放列表移除？\n\n只是从数组里去掉，音频文件留在 public/assets/music/ 不动（git 历史里也都在）。`)) return;
	const playlist = S.music.playlist.filter((_, i) => i !== index);
	const j = await wrap(() => postJSON("/api/music", { playlist, contentHash }));
	if (!j) return;
	toast(`已移除：${item.name}`, "good");
	await loadMusic();
	await loadGit?.();
}

async function saveToggles() {
	const scalars = {
		showInNavbar: $("#music-navbar").checked,
		showLyrics: $("#music-lyrics").checked,
		mode: $("#music-mode").value,
		playMode: $("#music-playmode").value,
		volume: Number($("#music-volume").value),
	};
	const j = await wrap(() => postJSON("/api/music", { scalars, contentHash }));
	if (!j) return;
	toast("播放器开关已写入 musicConfig.ts", "good");
	await loadMusic();
	await loadGit?.();
}

async function uploadAudio(file) {
	const base =
		file.name
			.replace(/\.[a-z0-9]+$/i, "")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.replace(/^[^a-z0-9]/, "x") || "audio";
	const name = prompt("保存为（小写字母/数字/连字符）:", base);
	if (!name) return;
	const ext = (file.name.split(".").pop() || "").toLowerCase();
	toast("上传中…");
	const r = await fetch(`/api/music/audio?name=${encodeURIComponent(name.trim())}&ext=${encodeURIComponent(ext)}`, {
		method: "POST",
		headers: { "content-type": "application/octet-stream" },
		body: file,
	});
	const j = await r.json().catch(() => ({}));
	if (!r.ok) return toast(j.error || "HTTP " + r.status, "bad");
	toast(`已上传 ${j.file}（${Math.round(j.bytes / 1048576 * 10) / 10} MB）。要播它就点「加曲目」录进列表`, "good");
	await loadMusic();
}
