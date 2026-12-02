import { makeObjectConfig } from "./object-service.mjs";
import * as codec from "./profile-codec.mjs";

export const profileConfig = makeObjectConfig({
	file: "src/config/profileConfig.ts",
	...codec,
});
