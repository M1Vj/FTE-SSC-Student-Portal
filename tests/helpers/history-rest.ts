function split(value: string) {
  const result: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < value.length; i++) {
    if (value[i] === "(") depth++;
    if (value[i] === ")") depth--;
    if (value[i] === "," && depth === 0) {
      result.push(value.slice(start, i));
      start = i + 1;
    }
  }
  result.push(value.slice(start));
  return result;
}
function predicate(row: Record<string, unknown>, expr: string): boolean {
  if (expr.startsWith("and(") || expr.startsWith("or(")) {
    const parts = split(expr.slice(expr.indexOf("(") + 1, -1));
    return expr.startsWith("and")
      ? parts.every((p) => predicate(row, p))
      : parts.some((p) => predicate(row, p));
  }
  const match = /^([a-z_]+)\.(eq|lt|in|like)\.(.*)$/.exec(expr);
  if (!match) throw new Error(`Unsupported synthetic predicate: ${expr}`);
  const [, field, op, value] = match;
  const actual = String(row[field]);
  if (op === "eq") return actual === value;
  if (op === "lt") return actual < value;
  if (op === "in") return split(value.slice(1, -1)).includes(actual);
  let regex = "";
  for (let i = 0; i < value.length; i++) {
    const ch = value[i];
    if (ch === "\\" && i + 1 < value.length) {
      regex += value[++i].replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    } else if (ch === "*" || ch === "%") regex += ".*";
    else if (ch === "_") regex += ".";
    else regex += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  }
  return new RegExp(`^${regex}$`).test(actual);
}
export function selectHistoryRows<T extends { id: string; occurred_at: string }>(
  rows: readonly T[],
  url: URL,
): T[] {
  const filtered = rows
    .filter((row) =>
      [...url.searchParams].every(([field, value]) => {
        if (["order", "limit", "offset", "select"].includes(field)) return true;
        return predicate(
          row,
          field === "and" || field === "or" ? `${field}${value}` : `${field}.${value}`,
        );
      }),
    )
    .sort((a, b) => b.occurred_at.localeCompare(a.occurred_at) || b.id.localeCompare(a.id));
  const offset = Number(url.searchParams.get("offset") ?? 0);
  const limit = Number(url.searchParams.get("limit") ?? rows.length);
  return filtered.slice(offset, offset + limit);
}
