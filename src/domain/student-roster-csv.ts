export const STUDENT_CSV_COLUMNS = ["studentId", "name", "program", "year"] as const;
type StudentCsvColumn = (typeof STUDENT_CSV_COLUMNS)[number];

export const STUDENT_CSV_HEADER = STUDENT_CSV_COLUMNS.join(",");
export const STUDENT_CSV_TEMPLATE = [
  STUDENT_CSV_HEADER,
  '2026-00001,"Dela Cruz, Juan",BSIT,2',
  "2026-00002,Maria Santos,BSEd,1",
].join("\r\n");

const HEADER_ALIASES: Record<string, StudentCsvColumn> = {
  studentid: "studentId",
  id: "studentId",
  idno: "studentId",
  idnumber: "studentId",
  studentno: "studentId",
  studentnumber: "studentId",
  studentidnumber: "studentId",
  name: "name",
  fullname: "name",
  studentname: "name",
  program: "program",
  course: "program",
  degreeprogram: "program",
  year: "year",
  yearlevel: "year",
  yr: "year",
  yrlevel: "year",
  level: "year",
};

export function studentCsvColumn(cell: string): StudentCsvColumn | undefined {
  const key = cell.toLowerCase().replace(/[^a-z0-9]/g, "");
  return Object.hasOwn(HEADER_ALIASES, key) ? HEADER_ALIASES[key] : undefined;
}
