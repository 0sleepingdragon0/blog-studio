// 两个拦截对话框：脏树门禁（三选项）与写冲突（三选项）。
// 原代码里没有 askConflict() 这个函数——冲突逻辑散在 savePost 的 409 分支和三个
// #conflict-* 的 onclick 里，这里合成 showConflict + bindConflict，三个按钮行为一个不改：
// 重载 = 丢弃本次改动重新打开；强行覆盖 = 带 force 再存一次；取消 = 只关窗。§5.2 的第二道保险。
import { S, $, el, getPendingDeploy, setPendingDeploy } from "./state.mjs";

let runDeploy = null;
let openCommit = null;

/** 脏树门禁对话框的依赖：提交走 deploy 面板的 openCommit，强行部署走它的 runDeploy。 */
export function bindGate(deps) {
	runDeploy = deps.runDeploy;
	openCommit = deps.openCommit;

	$("#gate-commit").onclick = () => {
		$("#dlg-gate").close();
		openCommit();
	};
	$("#gate-force").onclick = () => {
		const next = getPendingDeploy();
		$("#dlg-gate").close();
		if (next) runDeploy(next.pathname, { ...next.body, force: true });
	};
	$("#gate-cancel").onclick = () => {
		setPendingDeploy(null);
		$("#dlg-gate").close();
	};
}

export function askGate(gate, pathname, body) {
	const box = $("#gate-dirty");
	box.textContent = "";
	for (const d of gate.dirty) box.appendChild(el("div", "", `${d.xy} ${d.path}`));
	setPendingDeploy({ pathname, body });
	$("#dlg-gate").showModal();
}

/** 写冲突对话框的文本与弹窗（savePost 的 409 分支调它）。 */
export function showConflict(e) {
	$("#conflict-text").textContent =
		`磁盘上现在这份的哈希是 ${String(e.currentHash || "").slice(0, 12)}…，你手上是 ${String(S.hash).slice(0, 12)}…。可能是你在别的编辑器里改过，也可能是另一个会话动过。`;
	$("#dlg-conflict").showModal();
}

/** 三个按钮：重载 = 丢弃本地改动重新打开；强行覆盖 = force 再存；取消 = 只关窗。 */
export function bindConflict({ reload, force }) {
	$("#conflict-reload").onclick = () => {
		$("#dlg-conflict").close();
		reload();
	};
	$("#conflict-force").onclick = () => {
		$("#dlg-conflict").close();
		force();
	};
	$("#conflict-cancel").onclick = () => $("#dlg-conflict").close();
}
