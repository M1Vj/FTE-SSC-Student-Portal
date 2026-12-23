import { money, pesosToCents, type Payable } from "./payments";
import { readStudentId } from "./student-id";
import { STUDENT_CSV_COLUMNS, studentCsvColumn } from "./student-roster-csv";

export type ClassStudent = {
  studentId: string;
  name: string;
  program: string;
  year: string;
};
export const MAX_CLASS_ROWS = 200;

/** CSV/TSV records with physical source rows, escaped quotes and quoted newlines. */
export function parseClassList(text: string): { students: ClassStudent[]; problems: string[] } {
  const students: ClassStudent[] = [];
  const problems: string[] = [];
  const seen = new Map<string, string>();
  const input = text.replace(/^\uFEFF/, "");
  // Pick the first separator outside quotes; commas inside TSV cells stay literal.
  let quoted = false;
  let delimiter = ",";
  for (let i = 0; i < input.length; i++) {
    if (input[i] === '"') {
      if (quoted && input[i + 1] === '"') i++;
      else quoted = !quoted;
    } else if (!quoted && [",", "\t"].includes(input[i])) {
      delimiter = input[i];
      break;
    }
  }
  let cells: string[] = [];
  let cell = "";
  let ended = false;
  let line = 1;
  let row = 1;
  let firstRecord = true;
  let columns: readonly (keyof ClassStudent | undefined)[] = [
    ...STUDENT_CSV_COLUMNS,
    undefined,
    undefined,
  ];
  let malformedColumn: number | undefined;
  quoted = false;
  function finish() {
    cells.push(cell.trim());
    if (malformedColumn !== undefined)
      problems.push(`Row ${row}, column ${malformedColumn}: invalid CSV/TSV quoting`);
    else if (cells.some(Boolean)) {
      const header = firstRecord ? cells.map(studentCsvColumn) : [];
      if (
        header[0] === "studentId" ||
        (header.filter(Boolean).length >= 2 &&
          (header.includes("studentId") || (header[0] && header.includes("name"))))
      ) {
        columns = header;
        for (const key of STUDENT_CSV_COLUMNS) {
          const count = header.filter((field) => field === key).length;
          const label = key === "studentId" ? "student ID" : key;
          if (count > 1) problems.push(`Row ${row}: ${label} column appears twice`);
          else if (count === 0 && (key === "studentId" || key === "name"))
            problems.push(`Row ${row}: ${label} column is missing`);
        }
      } else {
        const get = (key: keyof ClassStudent) => cells[columns.indexOf(key)] ?? "";
        const typedId = get("studentId");
        const studentId = readStudentId(typedId) ?? typedId;
        const name = get("name");
        const key = studentId.toUpperCase();
        const earlier = seen.get(key);
        if (cells.length > columns.length)
          problems.push(`Row ${row}, column ${columns.length + 1}: unexpected column`);
        else if (!studentId) problems.push(`Row ${row}: student ID is missing`);
        else if (!name) problems.push(`Row ${row}: name is missing`);
        else if (earlier !== undefined)
          problems.push(
            earlier.toUpperCase() === typedId.toUpperCase()
              ? `Row ${row}: ${typedId} appears twice`
              : `Row ${row}: ${typedId} and ${earlier} are the same student ID`,
          );
        else {
          seen.set(key, typedId);
          students.push({
            studentId,
            name,
            program: get("program"),
            year: get("year"),
          });
        }
      }
      firstRecord = false;
    }
    cells = [];
    cell = "";
    ended = false;
    malformedColumn = undefined;
  }
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    const newline = c === "\r" || c === "\n";
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') {
        quoted = false;
        ended = true;
      } else cell += c;
    } else if (c === delimiter) {
      cells.push(cell.trim());
      cell = "";
      ended = false;
    } else if (newline) finish();
    else if (c === '"' && !cell && !ended) quoted = true;
    else {
      if (c === '"' || (ended && c.trim())) malformedColumn ??= cells.length + 1;
      cell += c;
    }
    if (newline) {
      if (c === "\r" && input[i + 1] === "\n") {
        if (quoted) cell += "\n";
        i++;
      }
      line++;
      if (!quoted) row = line;
    }
  }
  if (quoted) problems.push(`Row ${row}, column ${cells.length + 1}: unclosed CSV/TSV quote`);
  else finish();
  if (students.length > MAX_CLASS_ROWS)
    problems.unshift(
      `This list has ${students.length} students. Record up to ${MAX_CLASS_ROWS} at a time.`,
    );
  return { students, problems };
}

export type ClassCashOrder =
  { variantId: string; unitCents: number; paidCents: number } | { error: string };

/**
 * Integer-centavo order for one ticked class-cash row. A contribution's order
 * value is the money received, so the unit is the amount split exactly across
 * the quantity; fixed and variant prices keep their configured unit.
 */
export function classCashOrder(
  p: Payable,
  row: { options: string[]; quantity: number; amount: string },
): ClassCashOrder {
  const amount = row.amount.trim();
  let paidCents: number;
  try {
    paidCents = pesosToCents(amount);
  } catch {
    return { error: "Enter the amount received, for example 150.00." };
  }
  if (p.pricing === "variants") {
    const variant = p.variants.find((v) => v.options.every((o, i) => o === row.options[i]));
    if (!variant) return { error: "Choose an available option." };
    return { variantId: variant.id, unitCents: variant.priceCents, paidCents };
  }
  if (p.pricing === "fixed") return { variantId: "base", unitCents: p.priceCents, paidCents };
  if (paidCents % row.quantity !== 0)
    return { error: `Enter an amount that splits evenly across ${row.quantity} items.` };
  const unitCents = paidCents / row.quantity;
  if (unitCents < p.minimumCents)
    return { error: `Minimum contribution is ${money(p.minimumCents)} per item.` };
  return { variantId: "base", unitCents, paidCents };
}
