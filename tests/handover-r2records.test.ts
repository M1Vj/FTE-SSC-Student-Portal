import { expect, it } from "vitest";
import {
  buildRecordsHref,
  parseRecordTypes,
  recordsPageHref,
} from "@/components/admin/records/records-helpers";

const known = ["A,B", "C", "A%2CB,C", "A%2CB", "A", "B", "A%25B", "A%B"];
const params = (href: string) => new URL(href, "https://example.invalid").searchParams;

it("round-trips every subset of colliding types through opening, paging and returning", () => {
  for (let mask = 0; mask < 2 ** known.length; mask++) {
    const types = known.filter((_, index) => mask & (1 << index));
    const initial = params(buildRecordsHref({ types }));
    const detail = params(recordsPageHref(initial, { page: 2, id: "record" }));
    const back = params(recordsPageHref(detail, { id: null }));
    expect(parseRecordTypes(back.get("type"), known), JSON.stringify(types)).toEqual(types);
  }
});

it("resolves an encoded union before considering a legacy literal", () => {
  const types = ["A,B", "C", "A%2CB,C"];
  expect(parseRecordTypes("A%2CB,C", types)).toEqual(["A,B", "C"]);
  expect(parseRecordTypes("A%252CB%2CC", types)).toEqual(["A%2CB,C"]);
  expect(parseRecordTypes("A%2CB,C", ["A%2CB,C", "C"])).toEqual(["A%2CB,C"]);
  expect(parseRecordTypes("A,B", types)).toEqual(["A,B"]);
  expect(parseRecordTypes("C,unknown,C,A%2CB", types)).toEqual(["A,B", "C"]);
  expect(parseRecordTypes("A,B", known)).toEqual(["A", "B"]);
});
