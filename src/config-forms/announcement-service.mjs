import { makeObjectConfig } from "./object-service.mjs";
import * as codec from "./announcement-codec.mjs";

export const announcementConfig = makeObjectConfig({
	file: "src/config/announcementConfig.ts",
	...codec,
});
