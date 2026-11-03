// 端口探测：启动前自己确认 4324 空着。blog-studio 不许静默换端口——换了就找不到界面。
import net from "node:net";

import { HOST } from "../config.mjs";

export function portBusy(port) {
	return new Promise((resolve) => {
		const s = net.connect(port, HOST);
		s.on("connect", () => {
			s.destroy();
			resolve(true);
		});
		s.on("error", () => resolve(false));
		s.setTimeout(1500, () => {
			s.destroy();
			resolve(false);
		});
	});
}
