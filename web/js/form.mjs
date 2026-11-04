// 表单控件工厂与读取：controlFor 按字段定义造输入控件，readForm 把控件读回数据对象。
// 控件要 DOM，但仍然可以离开 index.html 内联——onEdit 通过参数注入，
// 因为它是编辑器面板的状态逻辑（改保存按钮 / 脏标记 / 触发预览），不该被表单模块反向依赖。
import { S, el, HEX_RE } from "./state.mjs";
import { getJSON } from "./api.mjs";
import { toast } from "./toast.mjs";

export const LABEL_OVERRIDE = {
	aiPolished: "这篇 AI 润色过",
	comment: "评论区（站点没开 Waline，别顺手勾上）",
	pinnedOrder: "置顶顺序（数字，留空即无）",
	updated: "更新日期（留空即不写这个键）",
};

export function controlFor(def, onEdit) {
	const wrap = el("label", "field");
	const cap = el("div", "cap");
	cap.appendChild(el("span", "", def.label));
	cap.appendChild(el("code", "", def.key));
	if (!S.present[def.key]) cap.appendChild(el("span", "absent", "（文件里目前没有）"));
	wrap.appendChild(cap);

	const value = S.data[def.key];
	let input;
	if (def.kind === "bool") {
		const row = el("div", "checkrow");
		input = el("input");
		input.type = "checkbox";
		input.checked = Boolean(value);
		row.append(input, el("label", "", def.key === "comment" ? LABEL_OVERRIDE.comment : def.label));
		wrap.appendChild(row);
	} else if (def.kind === "date") {
		input = el("input");
		input.type = "date";
		input.value = typeof value === "string" ? value : "";
		wrap.appendChild(input);
		if (def.omitEmpty) wrap.appendChild(el("span", "hint", "留空就不写这个键"));
	} else if (def.kind === "number") {
		input = el("input");
		input.type = "number";
		input.step = "1";
		input.value = typeof value === "number" ? String(value) : "";
		wrap.appendChild(input);
		wrap.appendChild(el("span", "hint", LABEL_OVERRIDE.pinnedOrder));
	} else if (def.kind === "list") {
		input = el("input");
		input.type = "text";
		input.value = Array.isArray(value) ? value.join(", ") : "";
		input.placeholder = "逗号分隔";
		wrap.appendChild(input);
	} else if (def.key === "image") {
		input = el("select");
		const none = el("option", "", "（不用配图）");
		none.value = "";
		input.appendChild(none);
		const opts = [...S.images];
		if (typeof value === "string" && value && !opts.includes(value)) opts.unshift(value);
		for (const p of opts) {
			const o = el("option", "", p);
			o.value = p;
			if (p === value) o.selected = true;
			input.appendChild(o);
		}
		wrap.appendChild(input);
		// 上传新图（ROADMAP B）：选文件 → 问名字 → 原始字节 POST → 回填下拉与建议色
		const fileBtn = el("button", "tiny ghost", "上传新图…");
		const fileInput = el("input");
		fileInput.type = "file";
		fileInput.accept = "image/*";
		fileInput.classList.add("hidden");
		fileBtn.onclick = () => fileInput.click();
		fileInput.onchange = () => {
			const f = fileInput.files[0];
			fileInput.value = ""; // 允许同一文件重传
			if (f) uploadImage(f, onEdit);
		};
		wrap.appendChild(fileBtn);
		wrap.appendChild(fileInput);
	} else if (def.key === "imageColor") {
		const row = el("div", "row");
		input = el("input");
		input.type = "text";
		input.value = typeof value === "string" ? value : "";
		input.placeholder = "#1b2340";
		const picker = el("input");
		picker.type = "color";
		picker.value = HEX_RE.test(input.value) ? input.value : "#000000";
		picker.oninput = () => {
			input.value = picker.value;
			onEdit();
		};
		input.oninput = () => {
			if (HEX_RE.test(input.value.trim())) picker.value = input.value.trim();
		};
		row.append(picker, input);
		wrap.appendChild(row);
		// 手调值在时只给"采用"按钮，绝不自动覆盖（ROADMAP B 的硬约束）
		if (S.suggestedColor && input.value.trim() && S.suggestedColor.toLowerCase() !== input.value.trim().toLowerCase()) {
			const adopt = el("button", "tiny", `采用建议 ${S.suggestedColor}`);
			adopt.type = "button";
			adopt.onclick = () => {
				input.value = S.suggestedColor;
				picker.value = S.suggestedColor;
				S.suggestedColor = null;
				adopt.remove();
				onEdit();
			};
			wrap.appendChild(adopt);
		}
		wrap.appendChild(el("span", "hint", "色块和文本框并存：手调过的值以文本框为准"));
	} else {
		input = el("input");
		input.type = "text";
		input.value = value === null || value === undefined ? "" : String(value);
		wrap.appendChild(input);
	}
	input.dataset.key = def.key;
	input.addEventListener("input", onEdit);
	input.addEventListener("change", onEdit);
	return wrap;
}

export function readForm(fields) {
	const data = {};
	for (const def of fields) {
		if (def.tier === "internal") continue;
		const input = document.querySelector(`#editor [data-key="${def.key}"]`);
		if (!input) continue;
		if (def.kind === "bool") data[def.key] = input.checked;
		else if (def.kind === "number") data[def.key] = input.value.trim() === "" ? null : Number(input.value);
		else if (def.kind === "list") data[def.key] = input.value;
		else if (def.kind === "date") data[def.key] = input.value;
		else data[def.key] = input.value;
	}
	return data;
}

let rerender = null;
/** 由编辑器面板注册：上传完成后重建表单（新图进下拉）。避免 form → editor 的反向 import。 */
export function setFormRerender(fn) {
	rerender = fn;
}

/** 上传一张图（ROADMAP B）：文件名预填进名字框 → 原始字节 POST → 刷新下拉 → 处理建议色。 */
async function uploadImage(file, onEdit) {
	const base =
		file.name
			.replace(/\.[a-z0-9]+$/i, "")
			.toLowerCase()
			.replace(/[^a-z0-9]+/g, "-")
			.replace(/^-+|-+$/g, "")
			.replace(/^[^a-z0-9]/, "x") || "image";
	const name = prompt("上传为（小写字母/数字/连字符，不带扩展名）:", base);
	if (!name) return;
	toast("上传压缩中…");
	try {
		const r = await fetch(`/api/media/image?name=${encodeURIComponent(name.trim())}`, {
			method: "POST",
			headers: { "content-type": "application/octet-stream" },
			body: file,
		});
		const j = await r.json().catch(() => ({}));
		if (!r.ok) throw new Error(j.error || "HTTP " + r.status);
		const imgs = await getJSON("/api/images");
		S.images = imgs.images;
		// 表单的真相在 DOM 输入框里：rerender 会按 S.data 重建控件，先把用户未保存的改动并回去，一个都不丢
		Object.assign(S.data, readForm(S.fields));
		S.data.image = j.file;
		if (!String(S.data.imageColor ?? "").trim()) {
			S.data.imageColor = j.suggestedColor;
			toast(`已上传 ${j.file}（${j.width}×${j.height}，${Math.round(j.bytes / 1024)} KB），建议色已预填`, "good");
		} else {
			S.suggestedColor = j.suggestedColor;
			toast(`已上传 ${j.file}（${j.width}×${j.height}）。手调的 imageColor 没动；建议 ${j.suggestedColor}，要用点"采用"`, "good");
		}
		rerender?.();
		onEdit();
	} catch (e) {
		toast(e.message, "bad");
	}
}
