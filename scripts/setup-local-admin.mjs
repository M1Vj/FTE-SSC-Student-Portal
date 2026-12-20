import { randomBytes, scryptSync } from "node:crypto";
import { open, lstat } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const destination = fileURLToPath(new URL("../.env", import.meta.url));
const args = process.argv.slice(2);
const emailIndex = args.indexOf("--email");
if (args.length !== 0 && (args.length !== 2 || emailIndex !== 0)) {
  throw new Error("Usage: node scripts/setup-local-admin.mjs [--email address]");
}
const email = emailIndex === 0 ? args[1].trim().normalize("NFC").toLowerCase() : null;
if (email !== null) {
  const parts = email.split("@");
  const labels = parts[1]?.split(".") ?? [];
  if (
    email.length > 254 ||
    email.length < 3 ||
    /[\p{Cc}\s]/u.test(email) ||
    parts.length !== 2 ||
    !/^[^@.]+(?:\.[^@.]+)*$/u.test(parts[0]) ||
    labels.length < 2 ||
    !labels.every(
      (label) =>
        label.length > 0 &&
        label.length <= 63 &&
        /^[\p{L}\p{N}](?:[\p{L}\p{N}-]*[\p{L}\p{N}])?$/u.test(label),
    )
  ) {
    throw new Error("A valid administrator email is required after --email.");
  }
}

function formatDotenvEmail(value) {
  if (!value.includes("#")) return value;
  const delimiter = ["'", "`", '"'].find(
    (quote) => !value.includes(quote) && (quote !== '"' || !/\\[nr]/u.test(value)),
  );
  if (!delimiter)
    throw new Error("Administrator email cannot be represented in the local environment file.");
  return `${delimiter}${value}${delimiter}`;
}

async function setup() {
  const serializedEmail = email ? formatDotenvEmail(email) : null;
  for (const name of [
    ".env.local",
    ".env.development",
    ".env.development.local",
    ".env.production",
    ".env.production.local",
  ]) {
    try {
      await lstat(fileURLToPath(new URL(`../${name}`, import.meta.url)));
      throw new Error("Environment override exists; review it before local setup.");
    } catch (error) {
      if (error.code !== "ENOENT") throw error;
    }
  }
  const password = randomBytes(24).toString("base64url");
  const salt = randomBytes(16);
  const hash = scryptSync(password, salt, 64, { N: 16384, r: 8, p: 1 }).toString("hex");
  const content = [
    "LOCAL_ADMIN_USERNAME=admin",
    ...(serializedEmail ? [`LOCAL_ADMIN_EMAIL=${serializedEmail}`] : []),
    `LOCAL_ADMIN_PASSWORD=${password}`,
    `LOCAL_ADMIN_PASSWORD_HASH=scrypt$${salt.toString("hex")}$${hash}`,
    `LOCAL_ADMIN_SESSION_SECRET=${randomBytes(32).toString("hex")}`,
    "LOCAL_ADMIN_ORIGIN=http://localhost:3002",
    "",
  ].join("\n");
  const file = await open(destination, "wx", 0o600);
  try {
    await file.writeFile(content.replaceAll("$", "\\$"), "utf8");
    await file.sync();
  } finally {
    await file.close();
  }
  console.log("Created ignored .env with owner-only permissions. Credentials were not printed.");
}

setup().catch(() => {
  console.error(
    "Local admin setup stopped. Existing environment files were not overwritten. Review local file state before retrying.",
  );
  process.exitCode = 1;
});
