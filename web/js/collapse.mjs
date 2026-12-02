// 卡片折叠（界面层）：所有 .card 默认收起，点标题行切换。
// 标题行里的按钮（新建 / 刷新 / 保存…）照常可点，不触发切换。
// expandEditor / expandLog 只给"用户动作"钩子用（列表选文章、跑部署），boot 的初始 openPost 不展开。
import { $ } from "./state.mjs";

function headerOf(card) {
	for (const child of card.children) {
		if (child.tagName === "H2" || child.classList.contains("filebar")) return child;
	}
	return null;
}

function setCollapsed(card, on) {
	card.classList.toggle("collapsed", on);
	headerOf(card)?.setAttribute("aria-expanded", String(!on));
}

function expandCard(card) {
	if (card.classList.contains("collapsed")) setCollapsed(card, false);
}

export function expandEditor() {
	expandCard($("#editor"));
}

export function expandLog() {
	const card = $("#log").closest(".card");
	if (!card) return;
	expandCard(card);
	card.scrollIntoView({ block: "nearest" });
}

export function initCollapse() {
	for (const card of document.querySelectorAll(".card")) {
		const head = headerOf(card);
		if (!head) continue;
		card.classList.add("collapsible");
		setCollapsed(card, true);
		head.addEventListener("click", (e) => {
			if (e.target.closest("button, a, input, select, textarea, label")) return;
			setCollapsed(card, !card.classList.contains("collapsed"));
		});
	}
}
