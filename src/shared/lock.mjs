// 同一时刻只让一个"会互相踩的任务"在跑：部署 / 构建 / 友链探测 / 友链取色。
// 放进 shared 的理由（依赖规则 4）：被 deploy 和 friends 两个域用，且不含任何业务语义。
// /api/indexnow 不抢（推一次 URL 不该挡住部署），/api/dev 更不抢（astro dev 是长驻进程，
// 抢了就一直不放手，之后所有部署都会收到"已经有一个任务在跑"）。
let current = null;

export function acquire(label) {
	if (current) return false;
	current = label;
	return true;
}

export function release() {
	current = null;
}

export function held() {
	return current;
}
