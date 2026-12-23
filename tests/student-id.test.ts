import { describe, expect, it } from "vitest";
import { readStudentId, STUDENT_ID_EXAMPLE, STUDENT_ID_PROBLEM } from "@/domain/student-id";

describe("school student ID", () => {
  it.each([
    "23-1-00241",
    "23100241",
    "23 1 00241",
    " 23–1–00241 ",
    "23−1−00241",
    "23--1-00241",
    "231-00241",
    "23.1.00241",
    "23/1/00241",
  ])("reads %j as the school format", (text) => {
    expect(readStudentId(text)).toBe("23-1-00241");
  });
  it.each([
    "",
    "3100241",
    "231002410",
    "2023-1-00241",
    "2020-0241",
    "2310-0241",
    "12/23/2026",
    "23-1-0024A",
    "O3-1-00241",
    "BAD ID",
  ])("does not guess at %j", (text) => {
    expect(readStudentId(text)).toBeNull();
  });
  it("shows the shared example in the message", () => {
    expect(readStudentId(STUDENT_ID_EXAMPLE)).toBe(STUDENT_ID_EXAMPLE);
    expect(STUDENT_ID_PROBLEM).toBe("Use the format 23-1-00241: year, semester, number.");
  });
});
