// 表单控件工厂与读取：controlFor 按字段定义造输入控件，readForm 把控件读回数据对象。
// 控件要 DOM，但仍然可以离开 index.html 内联——onEdit 通过参数注入，
// 因为它是编辑器面板的状态逻辑（改保存按钮 / 脏标记 / 触发预览），不该被表单模块反向依赖。
import { S, el, HEX_RE } from "./state.mjs";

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
