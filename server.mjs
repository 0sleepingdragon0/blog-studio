#!/usr/bin/env node
// blog-studio 启动器。逻辑全在 src/ 下，这里只负责"跑起来"。
import { start } from "./src/main.mjs";
await start();
