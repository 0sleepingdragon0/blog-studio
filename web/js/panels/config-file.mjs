// 配置文件面板（通用手术台）：src/config/*.ts 第一个对象字面量的顶层标量。
// 形状不认识（函数调用 / 数组 / re-export）就只读，走「在编辑器里打开」。
import { $, el } from "../state.mjs";
import { getJSON, postJSON } from "../api.mjs";
import { toast, wrap } from "../toast.mjs";

let loadGit = null;
let contentHash = "";
let meta = [];
let loadedFile = "";

export function bind(deps) {
	loadGit = deps.loadGit;
	$("#btn-config-file-load").onclick = async () => {
		await loadFiles();
		await loadFile();
	};
	$("#btn-config-file-save").onclick = () => saveFile();
	$("#btn-config-file-open").onclick = () => {
		const file = $("#config-file-select").value;
		if (!file) return toast("先选一个文件", "bad");
		wrap(() => postJSON("/api/open?file=" + encodeURIComponent(file)), "已在编辑器里打开");
	};
}

export async function loadFiles() {
	const j = await getJSON("/api/config/files");
	const sel = $("#config-file-select");
	const prev = sel.value || loadedFile;
	sel.textContent = "";
	for (const f of j.files) {
		const o = el("option", "", f.replace("src/config/", ""));
		o.value = f;
		sel.appendChild(o);
	}
	if (prev && [...sel.options].some((o) => o.value === prev)) sel.value = prev;
}

export async function loadFile() {
	const file = $("#config-file-select").value;
	if (!file) return;
	const j = await getJSON("/api/config/file?file=" + encodeURIComponent(file));
	loadedFile = file;
	contentHash = j.contentHash;
	meta = j.editable;
	const grid = $("#config-file-fields");
	grid.textContent = "";
	const reason = $("#config-file-reason");
	reason.textContent = "";
	if (j.reason) {
		reason.textContent = `${file}：${j.reason}`;
		grid.appendChild(el("div", "note-small", "这个文件没有可编辑的顶层标量，只能用「在编辑器里打开」。"));
		$("#config-file-readonly").textContent = "";
		return;
	}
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
		} else {
			input = el("input");
			input.type = f.kind === "number" ? "number" : "text";
			input.value = String(f.value);
		}
		input.dataset.cfgfileKey = f.key;
		label.appendChild(input);
		grid.appendChild(label);
	}
	if (!meta.length) grid.appendChild(el("div", "note-small", "这个对象里没有标量键可改。"));
	$("#config-file-readonly").textContent = `只读（数组/对象/常量引用）：${j.readonly.join("、") || "无"}`;
}

async function saveFile() {
	if (!loadedFile) return toast("先选文件并读取", "bad");
	const values = {};
	for (const f of meta) {
		const input = document.querySelector(`[data-cfgfile-key="${f.key}"]`);
		if (!input) continue;
		const next = f.kind === "boolean" ? input.checked : f.kind === "number" ? Number(input.value) : input.value;
		if (next !== f.value) values[f.key] = next;
	}
	if (!Object.keys(values).length) return toast("没有改动", "bad");
	const j = await wrap(() => postJSON("/api/config/file", { file: loadedFile, values, contentHash }));
	if (!j) return;
	toast(`已写入 ${loadedFile}：${j.changed.join(", ")}（记得提交或还原）`, "good");
	await loadFile();
	await loadGit?.();
}
