// 壁纸面板：5 个标量 + 桌面/移动两个路径数组。上传走 /api/media/image?target=wallpaper，
// 上传成功只把路径加进本地草稿，必须点"保存改动"才写 backgroundWallpaper.ts。
import { $, el } from "../state.mjs";
import { getJSON, postJSON } from "../api.mjs";
import { toast, wrap } from "../toast.mjs";

let loadGit = null;
let contentHash = "";
let scalars = []; // { key, value, kind }
let draft = { desktop: [], mobile: [] };

export function bind(deps) {
	loadGit = deps.loadGit;
	$("#btn-wallpaper-reload").onclick = () => loadWallpaper();
	$("#btn-wallpaper-save").onclick = () => saveWallpaper();
	for (const name of ["desktop", "mobile"]) {
		$(`#wp-upload-${name}`).onclick = () => upload(name);
	}
	mountAvatarUpload();
}

export async function loadWallpaper() {
	const j = await getJSON("/api/config/wallpaper");
	contentHash = j.contentHash;
	scalars = j.editable.scalars;
	draft = { desktop: [...j.editable.desktop], mobile: [...j.editable.mobile] };
	renderScalars();
	renderList("desktop");
	renderList("mobile");
	$("#wallpaper-readonly").textContent = `只读：${j.readonly.join("、")}（走编辑器）`;
}

function renderScalars() {
	const grid = $("#wallpaper-fields");
	grid.textContent = "";
	for (const f of scalars) {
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
		} else if (f.kind === "number") {
			input = el("input");
			input.type = "number";
			input.step = "any";
			input.value = String(f.value);
		} else {
			input = el("select");
			for (const mode of ["fullscreen", "banner", "overlay", "none"]) {
				const o = el("option", "", mode);
				o.value = mode;
				input.appendChild(o);
			}
			input.value = String(f.value);
		}
		input.dataset.wpKey = f.key;
		label.appendChild(input);
		grid.appendChild(label);
	}
}

function renderList(name) {
	const box = $(`#wp-list-${name}`);
	box.textContent = "";
	if (!draft[name].length) box.appendChild(el("div", "note-small", "（空）"));
	draft[name].forEach((p, i) => {
		const row = el("div", "row");
		row.appendChild(el("code", "", p));
		const del = el("button", "tiny ghost", "移除");
		del.onclick = () => {
			draft[name].splice(i, 1);
			renderList(name);
		};
		row.appendChild(del);
		box.appendChild(row);
	});
}

async function upload(name) {
	const input = $(`#wp-file-${name}`);
	const file = input.files?.[0];
	if (!file) return toast("先选一张图", "bad");
	const base = prompt("上传为（小写字母/数字/连字符，不带扩展名）:");
	if (!base) return;
	toast("上传压缩中…");
	try {
		const r = await fetch(`/api/media/image?name=${encodeURIComponent(base.trim())}&target=wallpaper`, {
			method: "POST",
			headers: { "content-type": "application/octet-stream" },
			body: file,
		});
		const j = await r.json().catch(() => ({}));
		if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
		draft[name].push(j.file);
		renderList(name);
		input.value = "";
		toast(`已上传 ${j.file}（${j.width}×${j.height}，${Math.round(j.bytes / 1024)} KB），点保存才写进配置`, "good");
	} catch (e) {
		toast(e.message, "bad");
	}
}

async function saveWallpaper() {
	const values = { scalars: {}, desktop: [...draft.desktop], mobile: [...draft.mobile] };
	for (const f of scalars) {
		const input = document.querySelector(`[data-wp-key="${f.key}"]`);
		if (!input) continue;
		const next = f.kind === "boolean" ? input.checked : f.kind === "number" ? Number(input.value) : input.value;
		if (next !== f.value) values.scalars[f.key] = next;
	}
	const j = await wrap(() => postJSON("/api/config/wallpaper", { values, contentHash }));
	if (!j) return;
	toast(`已写入 ${j.file}（标量：${j.changed.join("、") || "无"}；如改了数组也已写）`, "good");
	await loadWallpaper();
	await loadGit?.();
}

function mountAvatarUpload() {
	const slot = $("#profile-avatar-slot");
	if (!slot || slot.dataset.ready) return;
	slot.dataset.ready = "1";
	const file = el("input");
	file.type = "file";
	file.accept = "image/*";
	const btn = el("button", "tiny ghost", "上传头像并填入");
	btn.onclick = async () => {
		const f = file.files?.[0];
		if (!f) return toast("先选一张图", "bad");
		const base = prompt("头像文件名（小写字母/数字/连字符，不带扩展名）:");
		if (!base) return;
		try {
			const r = await fetch(`/api/media/image?name=${encodeURIComponent(base.trim())}&target=avatar`, {
				method: "POST",
				headers: { "content-type": "application/octet-stream" },
				body: f,
			});
			const j = await r.json().catch(() => ({}));
			if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
			const avatarInput = document.querySelector('[data-form-name="profile"][data-form-key="avatar"]');
			if (!avatarInput) throw new Error("资料表单还没加载出来");
			avatarInput.value = j.file;
			toast(`已上传 ${j.file} 并填入 avatar，点「保存改动」才写 profileConfig.ts`, "good");
		} catch (e) {
			toast(e.message, "bad");
		}
	};
	slot.append(file, btn);
}
