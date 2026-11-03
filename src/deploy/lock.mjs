// 同一时刻只让一个构建/部署在跑——取代原先散在 server.mjs 里的那个裸全局 busy。
// 范围是行为不是风格：只有 /api/deploy、/api/deploy/fast、/api/build 抢这把锁。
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
