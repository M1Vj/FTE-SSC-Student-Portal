// A test-only reply. This module has no way to contact an upstream site.
export const fixtureMessage = "Synthetic feedback: campus notice wording test.";
const expected = Object.freeze({
  name: "",
  email: "",
  topic: "Suggestion",
  message: fixtureMessage,
  website: "",
});
const reply = (res, status, body, extra = {}) => {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    connection: "close",
    ...extra,
  });
  res.end(JSON.stringify(body));
};

export function makeFakeFeedbackRetry(origin) {
  const local = new URL(origin);
  if (
    local.protocol !== "http:" ||
    !["127.0.0.1", "localhost"].includes(local.hostname) ||
    !local.port ||
    local.origin !== origin
  )
    throw Error("Use the fixed local test origin only.");
  let count = 0;
  let attempts = 0;
  let rejected = 0;
  let frozen = false;
  return {
    get count() {
      return count;
    },
    get attempts() {
      return attempts;
    },
    get rejected() {
      return rejected;
    },
    freeze() {
      frozen = true;
    },
    async handle(req, res) {
      if (req.method !== "POST") return false;
      attempts++;
      // Consume all POST handling here. No POST can fall back to the app.
      if (
        frozen ||
        req.url !== origin + "/api/feedback" ||
        req.headers.origin !== origin ||
        req.headers.host !== local.host ||
        req.headers.authorization ||
        req.headers.cookie ||
        req.headers["content-type"] !== "application/json" ||
        !/^[1-9][0-9]{0,2}$/.test(req.headers["content-length"] ?? "") ||
        +req.headers["content-length"] > 512 ||
        req.headers["transfer-encoding"]
      ) {
        rejected++;
        reply(res, 403, { error: "Blocked by the fictional test" });
        return true;
      }
      let data,
        length = 0;
      const chunks = [];
      try {
        for await (const buf of req) {
          length += buf.length;
          if (length > 512) {
            rejected++;
            req.destroy();
            return true;
          }
          chunks.push(buf);
        }
        if (length !== +req.headers["content-length"]) throw Error("Wrong body size");
        data = JSON.parse(Buffer.concat(chunks).toString("utf8"));
      } catch {
        rejected++;
        if (!res.destroyed) reply(res, 400, { error: "Invalid fictional body" });
        return true;
      }
      if (
        frozen ||
        !data ||
        Array.isArray(data) ||
        typeof data !== "object" ||
        Object.keys(data).length !== Object.keys(expected).length ||
        Object.entries(expected).some(
          ([key, value]) => !Object.hasOwn(data, key) || data[key] !== value,
        )
      ) {
        rejected++;
        reply(res, 403, { error: "Blocked by the fictional test" });
        return true;
      }
      count++;
      if (count === 1) reply(res, 429, { error: "Synthetic rate limit" }, { "retry-after": "60" });
      else if (count === 2) reply(res, 200, { ok: true });
      else {
        rejected++;
        reply(res, 409, { error: "Unexpected extra send" });
      }
      return true;
    },
  };
}
