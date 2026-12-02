// announcementConfig.ts 的手术刀：title / content / closable 标量可改，links 数组只读。
import * as util from "./codec-util.mjs";

const DECL = "export const announcementConfig: AnnouncementConfig = {";
export const parse = (text) => util.parseObjectFile(text, DECL);
export const apply = util.applyValues;
export const editableFields = util.editableFields;
export const readonlyKeys = util.readonlyKeys;
export const editable = util.editableFields;
export const readonly = util.readonlyKeys;
export const verify = (before, after, values) => util.verifyValues(before, after, values, DECL);
