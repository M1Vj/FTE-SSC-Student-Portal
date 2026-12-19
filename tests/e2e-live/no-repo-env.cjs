/* eslint-disable @typescript-eslint/no-require-imports -- Node preload must run as CommonJS before Next loads. */
/* global require, process */
// Process-local test harness: Next must use explicitly supplied synthetic/local
// values without opening any repository dotenv file. No files are changed.
const fs = require("node:fs");
const path = require("node:path");
const Module = require("node:module");
const load = Module._load;
Module._load = function (id, ...args) {
  const result = load.call(this, id, ...args);
  if (id === "@next/env")
    return {
      ...result,
      loadEnvConfig() {
        return { combinedEnv: process.env, parsedEnv: {}, loadedEnvFiles: [] };
      },
    };
  return result;
};
// Fail closed if another loader tries to read a dotenv file.
for (const name of ["readFileSync", "statSync"]) {
  const original = fs[name];
  fs[name] = function (target, ...args) {
    if (typeof target === "string" && /^\.env(?:\.|$)/.test(path.basename(target))) {
      const error = new Error("Repository dotenv files are excluded from LIVE tests");
      error.code = "ENOENT";
      throw error;
    }
    return original.call(this, target, ...args);
  };
}
