// 部署日志面板的渲染：SSE 事件 → DOM 行。事件形状由后端 deploy/pipeline 的 emit 决定，
// gate / fallback / verdict 是三种不同的"拦下来了"，failed 带 exit code，result 带 URL。
import { $, el } from "./state.mjs";

export function logLine(ev) {
	const box = $("#log");
	if (ev.type === "gate" || ev.type === "fallback" || ev.type === "verdict") {
		const head = el("div", ev.type === "gate" ? "gate" : "note", `[${ev.step}] ${ev.text}`);
		box.appendChild(head);
		if (Array.isArray(ev.dirty) && ev.dirty.length) {
			const list = el("div", "gate", ev.dirty.map((d) => `  ${d.xy} ${d.path}`).join("\n"));
			box.appendChild(list);
		}
		scrollLog();
		return;
	}
	if (ev.type === "failed") {
		box.appendChild(el("div", "failed", `✗ [${ev.step}] ${ev.text}${ev.code === null || ev.code === undefined ? "" : " (退出码 " + ev.code + ")"}`));
		scrollLog();
		return;
	}
	if (ev.type === "result") {
		const line = el("div", "result", `✓ Pages ${ev.text} · HEAD ${String(ev.head).slice(0, 8)}`);
		if (ev.url) {
			const a = el("a", "", " 打开");
			a.href = ev.url;
			a.target = "_blank";
			a.rel = "noreferrer";
			line.appendChild(a);
		}
		box.appendChild(line);
		scrollLog();
		return;
	}
	if (ev.stream === "start") {
		box.appendChild(el("div", "step", `▶ ${ev.step}`));
		box.appendChild(el("div", "note", ev.text));
		scrollLog();
		return;
	}
	if (ev.stream === "done") {
		box.appendChild(el("div", "done", `· ${ev.step} ${ev.text}`));
		scrollLog();
		return;
	}
	box.appendChild(el("div", ev.stream === "stderr" ? "stderr" : "stdout", ev.text));
	scrollLog();
}

export function scrollLog() {
	const box = $("#log");
	box.scrollTop = box.scrollHeight;
}
