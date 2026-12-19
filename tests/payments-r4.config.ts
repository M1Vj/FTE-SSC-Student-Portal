import { mergeConfig } from "vitest/config";
import base from "../vitest.config";

// The bounded payment repair must never load .env files, including during gates.
export default mergeConfig(base, { envDir: false });
