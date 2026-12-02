import { makeObjectConfig } from "./object-service.mjs";
import * as codec from "./pages-codec.mjs";

export const pagesConfig = makeObjectConfig({
	file: "src/config/siteConfig.ts",
	parse: codec.parse,
	apply: codec.apply,
	editable: codec.editableFields,
	readonly: codec.readonlyKeys,
	verify: codec.verify,
});
