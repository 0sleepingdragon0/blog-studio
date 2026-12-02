// Markdown 渲染器：纯字符串进出，零 DOM（测试直接打它）。
// safeHref 是前端唯一的安全边界——javascript:/data: 这类 scheme 一律换成 #。
export function escapeHtml(s) {
	return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}
export function safeHref(u) {
	const t = String(u || "").trim();
	if (/^(https?:|mailto:|#|\/)/i.test(t)) return t;
	if (/^[a-z][a-z0-9+.-]*:/i.test(t)) return "#";
	return t;
}
export function inlineMd(s) {
	s = s.replace(/!\[([^\]]*)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, alt, url) => `<img alt="${alt}" src="${safeHref(url)}" />`);
	s = s.replace(/\[([^\]]+)\]\(([^)\s]+)(?:\s+&quot;[^&]*&quot;)?\)/g, (m, txt, url) => `<a href="${safeHref(url)}" target="_blank" rel="noreferrer">${txt}</a>`);
	s = s.replace(/`([^`]+)`/g, (m, c) => `<code>${c}</code>`);
	s = s.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
	s = s.replace(/(^|[^*\w])\*([^*\n]+)\*/g, "$1<em>$2</em>");
	return s;
}
export function renderMarkdown(src) {
	const fences = [];
	const protectedSrc = String(src).replace(/```([^\n]*)\n([\s\S]*?)```/g, (m, lang, code) => {
		fences.push(`<pre><code data-lang="${escapeHtml(lang.trim())}">${escapeHtml(code.replace(/\n$/, ""))}</code></pre>`);
		return `\u0001${fences.length - 1}\u0001`;
	});
	// 公式必须在 escapeHtml 之前摘走：TeX 里的 \ { } < & 不能被 HTML 转义。
	// 行内代码优先匹配，避免 `$x$` 被当成公式；围栏此时已经是 \u0001N\u0001，不会被扫到。
	const math = [];
	const withMath = protectedSrc.replace(/(`[^`\n]*`)|(\$\$[\s\S]*?\$\$)|(\$(?!\s)[^$\n]*?[^\s$]\$)/g, (m, code, display, inline) => {
		if (code) return code;
		const raw = display ? display.slice(2, -2) : inline.slice(1, -1);
		if (!raw.trim()) return m;
		math.push({ tex: raw.trim(), display: Boolean(display) });
		return `\u0002${math.length - 1}\u0002`;
	});
	const lines = escapeHtml(withMath).split("\n");
	const out = [];
	let para = [];
	let list = null;
	let quote = [];
	const flushPara = () => {
		if (para.length) {
			out.push(`<p>${inlineMd(para.join("<br />"))}</p>`);
			para = [];
		}
	};
	const flushList = () => {
		if (list) {
			out.push(`<${list.tag}>` + list.items.map((i) => `<li>${inlineMd(i)}</li>`).join("") + `</${list.tag}>`);
			list = null;
		}
	};
	const flushQuote = () => {
		if (quote.length) {
			out.push(`<blockquote>${inlineMd(quote.join("<br />"))}</blockquote>`);
			quote = [];
		}
	};
	for (const raw of lines) {
		const line = raw.replace(/\s+$/, "");
		const fence = /^\u0001(\d+)\u0001$/.exec(line.trim());
		if (fence) {
			flushPara();
			flushList();
			flushQuote();
			out.push(fences[Number(fence[1])]);
			continue;
		}
		if (line.trim() === "") {
			flushPara();
			flushList();
			flushQuote();
			continue;
		}
		const h = /^(#{1,6})\s+(.*)$/.exec(line);
		if (h) {
			flushPara();
			flushList();
			flushQuote();
			const lvl = h[1].length;
			out.push(`<h${lvl}>${inlineMd(h[2])}</h${lvl}>`);
			continue;
		}
		if (/^(---+|\*\*\*+|___+)$/.test(line.trim())) {
			flushPara();
			flushList();
			flushQuote();
			out.push("<hr />");
			continue;
		}
		const q = /^&gt;\s?(.*)$/.exec(line);
		if (q) {
			flushPara();
			flushList();
			quote.push(q[1]);
			continue;
		}
		flushQuote();
		const ul = /^\s*[-*+]\s+(.*)$/.exec(line);
		const ol = /^\s*\d+[.)]\s+(.*)$/.exec(line);
		if (ul || ol) {
			flushPara();
			const tag = ul ? "ul" : "ol";
			if (!list || list.tag !== tag) {
				flushList();
				list = { tag, items: [] };
			}
			list.items.push((ul || ol)[1]);
			continue;
		}
		flushList();
		para.push(line.trim());
	}
	flushPara();
	flushList();
	flushQuote();
	return { html: out.join("\n"), math };
}

/** 渲染后水合：占位符换成 KaTeX 输出；KaTeX 没加载时退化为可读的 code。 */
export function hydrateMath(html, math, katex = globalThis.katex) {
	return String(html).replace(/\u0002(\d+)\u0002/g, (m, n) => {
		const seg = math?.[Number(n)];
		if (!seg) return m;
		if (katex && typeof katex.renderToString === "function") {
			try {
				return katex.renderToString(seg.tex, { displayMode: seg.display, throwOnError: false });
			} catch {
				// 落到下面的退化显示
			}
		}
		return `<code class="math-fallback">${escapeHtml(seg.tex)}</code>`;
	});
}
