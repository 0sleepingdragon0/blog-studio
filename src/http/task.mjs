// SSE 长任务的公共外壳：开流 → （可选）抢锁 → 跑 → 收尾。
// 从 deploy 域提到 http 层：friends 的探测/取色也要和部署互斥（它们写 build 要用的 JSON），
// "一个域的任务壳"变成了两个域的公共件——锁在 shared/lock.mjs，壳在这里。
// 不变量：run 抛异常时必须在关流前 emit failed（finally 的 res.end() 会先关流，
// 顶层 catch 的 sseSend 那时已经发不出去了——实测踩过一次，前端只会看流干挂）。
import { mapError, sseOpen, sseSend } from "./respond.mjs";
import * as lock from "../shared/lock.mjs";

export async function sseTask(res, label, run) {
	sseOpen(res);
	if (!lock.acquire(label)) {
		sseSend(res, { type: "failed", step: "门禁", code: null, text: `已经有一个任务在跑：${lock.held()}` });
		res.end();
		return;
	}
	try {
		await run((e) => sseSend(res, e));
	} catch (err) {
		const { status } = mapError(err);
		sseSend(res, { type: "failed", step: "服务端", code: status, text: String(err?.message || err) });
	} finally {
		lock.release();
		res.end();
	}
}

/** 无锁版：给"写了也就写了自己缓存"的快速任务（indexnow / dev）。
 *  锁的适用范围是行为不是风格：别顺手给长驻进程上锁。 */
export async function plainTask(res, run) {
	sseOpen(res);
	try {
		await run((e) => sseSend(res, e));
	} catch (err) {
		const { status } = mapError(err);
		sseSend(res, { type: "failed", step: "服务端", code: status, text: String(err?.message || err) });
	} finally {
		res.end();
	}
}
