// 部署链的执行层：一步 = 一个 spawn 出来的进程，输出通过 emit 往外冒。
// 这一层不认识 res（依赖规则 2）：runner 收的是 emit 回调，SSE 那一侧的形状由 deploy/routes.mjs 决定。
import { runOnce } from "../shared/proc.mjs";
import { BUILD_STEPS, stepArgs } from "./steps.mjs";

export function streamLine(emit, step, stream, text, code) {
	emit({ step, stream, text, code: code ?? null });
}

/** 子进程的 stdout/stderr 是按块到的，半行也要能拼回去：留 pending，按 \n 切，丢掉 Windows 的 \r。 */
export function makeStreamer(emit, label) {
	let pending = "";
	return (stream, chunk) => {
		pending += chunk;
		const lines = pending.split("\n");
		pending = lines.pop() ?? "";
		for (const line of lines) {
			const clean = line.replace(/\r$/, "");
			if (clean.trim() !== "") streamLine(emit, label, stream, clean);
		}
	};
}

export async function runStep(step, emit) {
	const started = Date.now();
	let args;
	try {
		args = stepArgs(step);
	} catch (err) {
		emit({
			type: "failed",
			step: step.label,
			code: null,
			text: `找不到要执行的入口（${step.pkg || step.script}）：${String(err?.message || err)}`,
		});
		return { code: -1, stdout: "", stderr: "", ms: 0 };
	}
	streamLine(emit, step.label, "start", `$ node ${args.join(" ")}`);
	const r = await runOnce(process.execPath, args, { onData: makeStreamer(emit, step.label) });
	const ms = Date.now() - started;
	streamLine(emit, step.label, "done", `退出码 ${r.code} · ${(ms / 1000).toFixed(1)} s`, r.code);
	return { ...r, ms };
}

export async function runBuildSteps(emit) {
	for (const step of BUILD_STEPS) {
		const r = await runStep(step, emit);
		if (r.code !== 0) {
			emit({ type: "failed", step: step.label, code: r.code, text: `${step.label} 失败，后面的步骤不跑了` });
			return false;
		}
	}
	return true;
}
