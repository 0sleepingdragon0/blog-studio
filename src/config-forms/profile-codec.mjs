// profileConfig.ts 的手术刀：avatar / name / bio 标量可改，links 数组只读。
import * as util from "./codec-util.mjs";

const DECL = "export const profileConfig: ProfileConfig = {";
export const parse = (text) => util.parseObjectFile(text, DECL);
export const apply = util.applyValues;
export const editableFields = util.editableFields;
export const readonlyKeys = util.readonlyKeys;
export const editable = util.editableFields;
export const readonly = util.readonlyKeys;
export const verify = (before, after, values) => util.verifyValues(before, after, values, DECL);
