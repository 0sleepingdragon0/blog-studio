// 文章列表面板（含固定页列表，ROADMAP A2）。openPost / openSpecPage 由 boot 注入
// （跨面板不互相 import，spec §3 边界表）。
import { S, $, el, HEX_RE } from "../state.mjs";
import { getJSON } from "../api.mjs";

let openPost = null;
let openSpecPage = null;

export function bind(deps) {
	openPost = deps.openPost;
	openSpecPage = deps.openSpecPage;
}

export function renderPosts() {
	const box = $("#posts");
	box.textContent = "";
	const sorted = [...S.posts].sort((a, b) => (String(b.published || "") + b.name).localeCompare(String(a.published || "") + a.name));
	for (const p of sorted) {
		const li = el("li", (p.draft ? "draft " : "") + (p.file === S.file ? "active" : ""));
		const t = el("div", "t");
		t.appendChild(el("span", "", p.title || "（没有标题）"));
		if (p.pinned) t.appendChild(el("span", "tag pin", "置顶"));
		if (p.hasImageColor) {
			const sw = el("span", "swatch");
			sw.style.background = HEX_RE.test(p.imageColor) ? p.imageColor : "#3a4a5f";
			sw.title = "imageColor: " + (p.imageColor || "(空)");
			t.appendChild(sw);
		}
		li.appendChild(t);
		const s = el("div", "s");
		s.appendChild(el("span", "", p.name));
		s.appendChild(el("span", "", p.published || "无日期"));
		s.appendChild(el("span", "", p.wordCount + " 字"));
		if (p.tags.length) s.appendChild(el("span", "", p.tags.join(" / ")));
		if (p.parseIssues) s.appendChild(el("span", "tag pin", p.parseIssues + " 处解析不了"));
		li.appendChild(s);
		li.onclick = () => openPost(p.file);
		box.appendChild(li);
	}
	$("#post-count").textContent = `${S.posts.length} 篇`;
}

export async function loadPosts() {
	const j = await getJSON("/api/posts");
	S.posts = j.posts;
	renderPosts();
}

export function renderSpecPages(files) {
	const box = $("#spec-pages");
	box.textContent = "";
	for (const f of files) {
		const li = el("li", f === S.file ? "active" : "");
		const t = el("div", "t");
		t.appendChild(el("span", "", f.split("/").pop()));
		li.appendChild(t);
		li.onclick = () => openSpecPage(f);
		box.appendChild(li);
	}
}

export async function loadSpecPages() {
	const j = await getJSON("/api/spec-pages");
	renderSpecPages(j.files);
}
