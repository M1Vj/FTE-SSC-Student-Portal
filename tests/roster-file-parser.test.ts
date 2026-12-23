import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  buildRosterCsvTemplate,
  mapRosterSheetRows,
  MAX_ROSTER_FILE_BYTES,
  parseRosterFileBytes,
  parseRosterPaste,
  scanXmlElements,
  type XmlScanMetrics,
} from "../src/domain/roster-file-parser";

function crc32(data: Buffer) {
  let crc = -1;
  for (const byte of data) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ (0xedb88320 & -(crc & 1));
  }
  return ~crc >>> 0;
}

function zip(parts: Record<string, string>, descriptors = false) {
  const localParts: Buffer[] = [];
  const directory: Buffer[] = [];
  let offset = 0;
  for (const [name, content] of Object.entries(parts)) {
    const path = Buffer.from(name);
    const raw = Buffer.from(content);
    const method = name.includes("worksheets/") ? 8 : 0;
    const bytes = method === 8 ? deflateRawSync(raw) : raw;
    const flags = descriptors && method === 8 ? 8 : 0;
    const crc = crc32(raw);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(flags, 6);
    local.writeUInt16LE(method, 8);
    local.writeUInt16LE(path.length, 26);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(flags, 8);
    central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(bytes.length, 20);
    central.writeUInt32LE(raw.length, 24);
    central.writeUInt16LE(path.length, 28);
    central.writeUInt32LE(offset, 42);
    const descriptor = Buffer.alloc(flags ? 16 : 0);
    if (flags) {
      descriptor.writeUInt32LE(0x08074b50);
      central.copy(descriptor, 4, 16, 28);
    } else {
      central.copy(local, 14, 16, 28);
    }
    localParts.push(local, path, bytes, descriptor);
    directory.push(central, path);
    offset += local.length + path.length + bytes.length + descriptor.length;
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50);
  eocd.writeUInt16LE(directory.length / 2, 8);
  eocd.writeUInt16LE(directory.length / 2, 10);
  eocd.writeUInt32LE(
    directory.reduce((sum, part) => sum + part.length, 0),
    12,
  );
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...localParts, ...directory, eocd]);
}

const mainNs = "http://schemas.openxmlformats.org/spreadsheetml/2006/main";
const docNs = "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
const packageNs = "http://schemas.openxmlformats.org/package/2006/relationships";
const worksheet = (rows: string) =>
  `<worksheet xmlns="${mainNs}"><sheetData>${rows}</sheetData></worksheet>`;
const inline = (ref: string, value: string) =>
  `<c r="${ref}" t="inlineStr"><is><t>${value}</t></is></c>`;

function workbook(first: string, second: string, shared: string) {
  return zip(
    {
      "[Content_Types].xml":
        '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
        '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
        '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
        [1, 2]
          .map(
            (n) =>
              `<Override PartName="/xl/worksheets/sheet${n}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
          )
          .join("") +
        '<Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>',
      "_rels/.rels": `<Relationships xmlns="${packageNs}"><Relationship Id="rId1" Type="${docNs}/officeDocument" Target="xl/workbook.xml"/></Relationships>`,
      "xl/workbook.xml": `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets><sheet name="Notes" sheetId="1" r:id="rId1"/><sheet name="Students" sheetId="2" r:id="rId2"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageNs}"><Relationship Id="rId1" Type="${docNs}/worksheet" Target="/xl/worksheets/sheet1.xml"/><Relationship Id="rId2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/><Relationship Id="rId3" Type="${docNs}/sharedStrings" Target="sharedStrings.xml"/></Relationships>`,
      "xl/sharedStrings.xml": `<sst xmlns="${mainNs}">${shared}</sst>`,
      "xl/worksheets/sheet1.xml": worksheet(first),
      "xl/worksheets/sheet2.xml": worksheet(second),
    },
    true,
  );
}

async function read(bytes: Uint8Array, name = "roster.csv", note = "") {
  const book = await parseRosterFileBytes(bytes, name);
  return {
    book,
    ...mapRosterSheetRows(
      book.sheets[book.suggestedMapping.sheetIndex],
      book.suggestedMapping,
      note,
    ),
  };
}

describe("roster file import", () => {
  it("reads UTF-8 BOM, quoted commas, escaped quotes, and an optional source note", async () => {
    const { rows } = await read(
      Buffer.from('\uFEFFStudent ID,Name,Source note\r\n0001,"Dela Cruz, Juan","Registrar ""A"""'),
    );
    expect(rows).toEqual([
      { sourceLine: 2, studentId: "0001", name: "Dela Cruz, Juan", evidence: 'Registrar "A"' },
    ]);
    expect((await read(Buffer.from(buildRosterCsvTemplate()))).rows).toHaveLength(2);
  });

  it.each([
    [
      "list.csv",
      "Class roster, first term\nReport generated today\nStudent ID;Name\n01;Cruz, Juan",
      "Cruz, Juan",
    ],
    ["list.tsv", "Student ID\tName\r\n01\tJuan Cruz", "Juan Cruz"],
    ["list.csv", '"Cruz, Juan",01\n"Lim, Ana",02', "Cruz, Juan"],
  ])("detects the columns of %s (%j)", async (name, contents, studentName) => {
    const { rows } = await read(Buffer.from(contents), name, "Upload note");
    expect(rows[0]).toMatchObject({ studentId: "01", name: studentName, evidence: "Upload note" });
  });

  it("offers a template with details that reads back complete, and keeps the short one", async () => {
    const template = buildRosterCsvTemplate(true);
    expect(template.split("\r\n")[0]).toBe("Student ID,Name,Program,Year");
    expect((await read(Buffer.from(template))).rows).toMatchObject([
      { studentId: "23-1-00241", name: "Dela Cruz, Juan", program: "BSEd-English", year: "3" },
      { studentId: "23-1-00242", name: "Santos, Maria", program: "BEEd", year: "1" },
    ]);
    expect(buildRosterCsvTemplate().split("\r\n")[0]).toBe("student_id,name,source_note");
  });

  it.each([
    "Student ID,Name,Program,Year",
    "Student No.,Full Name,Course,Year Level",
    "Student ID,Name,Degree Program,Yr Level",
    "Student ID,Name,Program/Course,Year",
    "student_id,name,program_code,year_level",
  ])("keeps program and year under %s", async (headings) => {
    const { rows } = await read(Buffer.from(headings + "\n23-1-90001,Ana Go,Education,2nd"));
    expect(rows).toMatchObject([
      { studentId: "23-1-90001", name: "Ana Go", program: "Education", year: "2nd" },
    ]);
  });

  it.each([
    ["no header row", "23-1-90001,Ana Go,BSEd,2\n23-1-90002,Leo Uy,BEEd,3", false, 2],
    ["unfamiliar headings", "Code,Learner,Degree taken,Lvl.\n23-1-90001,Ana Go,BSEd,2", true, 1],
    ["a row number first", "1,23-1-90001,Ana Go,BSEd,2\n2,23-1-90002,Leo Uy,BEEd,3", false, 2],
  ])("suggests columns from the cells with %s", async (_, text, hasHeader, total) => {
    const { book, rows } = await read(Buffer.from(text));
    expect(book.suggestedMapping.hasHeader).toBe(hasHeader);
    expect(rows).toHaveLength(total);
    expect(rows[0]).toMatchObject({
      studentId: "23-1-90001",
      name: "Ana Go",
      program: "BSEd",
      year: "2",
    });
  });

  it("leaves unclear columns for the officer instead of guessing", async () => {
    const mapping = async (text: string) => (await read(Buffer.from(text))).book.suggestedMapping;
    // Two columns of small numbers.
    expect(await mapping("23-1-90001,Ana Go,1,2\n23-1-90002,Leo Uy,2,1")).toMatchObject({
      programColumn: -1,
      yearColumn: -1,
    });
    expect(await mapping("Student ID,Name,Section\n23-1-90001,Ana Go,2")).toMatchObject({
      yearColumn: -1,
    });
    // A first student with a mistyped year is never taken for a header row.
    expect(await mapping("23-1-90001,Ana Go,TBA\n23-1-90002,Leo Uy,2")).toMatchObject({
      hasHeader: false,
    });
    // Without a name column, the program must not become the name.
    expect(await mapping("Student ID,Program,Year\n23-1-90001,BSEd,2")).toMatchObject({
      studentIdColumn: 0,
      fullNameColumn: -1,
      programColumn: 1,
      yearColumn: 2,
    });
  });

  it("reads a pasted list by headings or in the documented order", () => {
    const paste = (text: string) => {
      const book = parseRosterPaste(text);
      return mapRosterSheetRows(book.sheets[0], book.suggestedMapping).rows;
    };
    const student = { studentId: "23-1-90001", name: "Go, Ana", program: "Education", year: "II" };
    expect(paste("23-1-90001\tGo, Ana\tEducation\tII")).toMatchObject([student]);
    expect(
      paste("Yr Level\tName\tID\tDegree Program\nII\tGo, Ana\t23-1-90001\tEducation"),
    ).toMatchObject([student]);
    expect(paste('23-1-90001,"Go, Ana",Education,II')).toMatchObject([student]);
    expect(() => paste('23-1-90001\t"Ana')).toThrow("Close the quotation mark");
    expect(() => paste("x".repeat(4 * 1024 * 1024 + 1))).toThrow("choose a file");
  });

  it("reads multiple sheets, sparse and self-closing cells, rich text, and split names", async () => {
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("C1", "Last Name")}${inline("D1", "First Name")}${inline("E1", "Middle Name")}${inline("F1", "Suffix")}</row>`;
    const data =
      '<row r="2"/><row r="3"><c r="A3"><v>260001.0</v></c><c r="B3"/><c r="C3" t="s"><v>1</v></c><c r="D3" t="s"><v>2</v></c><c r="E3"/>' +
      inline("F3", "Jr.") +
      "</row>" +
      `<row r="4"><c r="A4"><v>2.60002E5</v></c>${inline("C4", "Lim")}${inline("D4", "Ana")}${inline("E4", "R.")}</row>`;
    const { book, rows } = await read(
      workbook(
        '<row r="1">' + inline("A1", "Enrollment notes") + "</row>",
        header + data,
        '<si/><si><r><t>Dela </t></r><r><t>Cruz</t></r><rPh sb="0" eb="4"><t>Phonetics</t></rPh></si><si><t>Juan &amp; José</t></si>',
      ),
      "book.xlsx",
    );
    expect(book.sheets.map((sheet) => sheet.name)).toEqual(["Notes", "Students"]);
    expect(book.suggestedMapping).toMatchObject({
      sheetIndex: 1,
      nameMode: "split",
      studentIdColumn: 0,
      lastNameColumn: 2,
    });
    expect(rows.map(({ studentId, name }) => ({ studentId, name }))).toEqual([
      { studentId: "260001", name: "Dela Cruz, Juan & José Jr." },
      { studentId: "260002", name: "Lim, Ana R." },
    ]);
  });

  it.each([2500, 5000])("maps %i students within the import limit", async (count) => {
    const ids = Array.from({ length: count }, (_, i) => i + 1);
    const excel = count === 2500;
    const header = `<row>${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const bytes = excel
      ? workbook(
          "",
          header +
            ids
              .map(
                (i) =>
                  `<row><c r="A${i + 1}"><v>${i}.0</v></c>${inline(`B${i + 1}`, `Student ${i}`)}</row>`,
              )
              .join(""),
          "",
        )
      : Buffer.from(["Student ID,Name", ...ids.map((i) => `${i},Student ${i}`)].join("\n"));
    const start = performance.now();
    const { rows, exceedsLimit } = await read(bytes, excel ? "bulk.xlsx" : "bulk.csv");
    expect(performance.now() - start).toBeLessThan(3000);
    expect(exceedsLimit).toBe(false);
    expect(rows).toHaveLength(count);
    expect(rows[0]).toMatchObject({ studentId: "1", name: "Student 1" });
    expect(rows.at(-1)).toMatchObject({ studentId: String(count), name: `Student ${count}` });
  });

  it.each([
    ["unclosed row", "<row>"],
    ["nested row", "<row><row/></row>"],
    ["unexpected row close", "</row>"],
    ["unclosed cell", "<row><c></row>"],
    ["unclosed value", '<row><c r="A1"><v>1</c></row>'],
    ["unclosed text run", '<row><c r="A1" t="inlineStr"><is><t>1</is></c></row>'],
    ["unclosed phonetic run", '<row><c r="A1" t="inlineStr"><is><rPh><t>1</t></is></c></row>'],
    [
      "valueless attribute",
      `<row><c ignored r = 'C1' t="inlineStr"><is><t>Student</t></is></c></row>`,
    ],
    ["unclosed attribute quote", '<row><c r="A1><v>1</v></c></row>'],
    ["unescaped less-than in attribute", '<row><c r="A<1"><v>1</v></c></row>'],
    ["missing attribute whitespace", '<row><c r="A1"t="s"><v>0</v></c></row>'],
    ["invalid attribute name", '<row><c 1bad="x" r="A1"><v>1</v></c></row>'],
    ["invalid qualified attribute name", '<row><c a:b:c="x" r="A1"><v>1</v></c></row>'],
    ["unclosed comment", "<!-- unclosed"],
    ["unclosed CDATA", "<![CDATA[unclosed"],
    ["unclosed processing instruction", "<?xml version='1.0'"],
    ["DOCTYPE declaration", "<!DOCTYPE worksheet>"],
  ])("rejects a worksheet with %s", async (_label, malformed) => {
    const row = `<row>${inline("A1", "1234")}${inline("B1", "Student")}</row>`;
    await expect(read(workbook("", row + malformed, ""), "broken.xlsx")).rejects.toThrow(
      /malformed worksheet XML/,
    );
  });

  it.each([
    [
      "unclosed shared string",
      {
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><t>Ok</t></si><si></sst>`,
      },
    ],
    [
      "nested shared string",
      {
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><si/></si></sst>`,
      },
    ],
    [
      "valueless workbook sheet attribute",
      {
        "xl/workbook.xml": `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets><sheet ignored name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      },
    ],
    [
      "unclosed workbook sheet tag",
      {
        "xl/workbook.xml": `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>${"<sheet ".repeat(120)}</sheets></workbook>`,
      },
    ],
    [
      "valueless relationship attribute",
      {
        "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageNs}"><Relationship ignored Id="rId1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      },
    ],
    [
      "unclosed relationship tag",
      {
        "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageNs}">${"<Relationship ".repeat(120)}</Relationships>`,
      },
    ],
  ])("rejects malformed OOXML in auxiliary parts (%s)", async (_label, overrides) => {
    const validRow = `<row>${inline("A1", "1234")}${inline("B1", "Student")}</row>`;
    const bytes = zip({
      "xl/workbook.xml": `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>`,
      "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageNs}"><Relationship Id="rId1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
      "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><t>Ok</t></si></sst>`,
      "xl/worksheets/sheet1.xml": worksheet(validRow),
      ...overrides,
    });
    await expect(read(bytes, "malformed-part.xlsx")).rejects.toThrow(/malformed worksheet XML/);
  });

  it("reads prefixed worksheet elements and ignores row tags in comments", async () => {
    const sheet =
      `<worksheet xmlns="${mainNs}" xmlns:x="${mainNs}"><sheetData><!-- <row> -->` +
      '<x:row spans="1:2"><x:c r="A1"><x:v>1234</x:v></x:c>' +
      '<x:c r="B1" t="inlineStr"><x:is><x:t xml:space="preserve"> A &gt; B </x:t></x:is></x:c>' +
      "</x:row ></sheetData></worksheet>";
    const bytes = zip({
      "xl/workbook.xml": `<workbook xmlns="${mainNs}"><sheets><sheet name="Students"/></sheets></workbook>`,
      "xl/worksheets/sheet1.xml": sheet,
    });
    expect((await read(bytes, "prefixed.xlsx")).rows).toMatchObject([
      { studentId: "1234", name: "A > B" },
    ]);
  });

  it("ignores extension attributes when inferring the cell column and type", async () => {
    const bytes = workbook(
      `<row>${inline("A1", "Notes")}</row>`,
      `<row>${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
        '<row><c xmlns:custom="urn:test" custom:r="C2" custom:t="s"><v>101</v></c>' +
        `${inline("B2", "Example")}</row>`,
      "",
    );
    const { book } = await read(bytes, "extensions.xlsx");
    expect(book.sheets[1].rows[1]).toEqual(["101", "Example"]);
  });

  it("reads valid names, quotes, Unicode, CDATA, and remaining attributes", async () => {
    const workbookXml =
      '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
      `<x:workbook xmlns:x="${mainNs}" xmlns:r="${docNs}"><x:sheets>` +
      '<!-- <sheet name="Ignored" sheetId="9" r:id="rId9"/> -->' +
      `<x:sheet año="r:id='rId9'" custom-1.2='x > "y"' name="A > B &amp; 'Estudiantes' — Año 1" sheetId="1" r:id="rId1"/>` +
      "</x:sheets></x:workbook>";
    const relsXml =
      '<?xml version="1.0" encoding="UTF-8"?>' +
      `<p:Relationships xmlns:p="${packageNs}">` +
      '<!-- <Relationship Id="rId1" Target="worksheets/fake.xml"/> -->' +
      `<p:Relationship café="Id='rId9'" Type="${docNs}/worksheet" Id = 'rId1' Target="worksheets/sheet1.xml"/>` +
      `<p:Relationship Type="${docNs}/hyperlink" Id="rId2" Target="https://example.invalid" TargetMode="External"/>` +
      "</p:Relationships>";
    const sharedXml =
      `<x:sst xmlns:x="${mainNs}"><!-- <si><t>Commented</t></si> -->` +
      '<x:si><x:rPh sb="0" eb="1"/><x:t><![CDATA[Juan < José]]></x:t>' +
      '<x:rPh sb="0" eb="1"><x:t>Phonetic</x:t></x:rPh></x:si>' +
      "<x:si><x:t>A &amp; &#38;lt; &#x1F600;</x:t></x:si></x:sst>";
    const sheetXml =
      `<x:worksheet xmlns:x="${mainNs}"><x:sheetData><!-- <row> -->` +
      '<x:row spans="1:3">' +
      `<x:c café="r='Z9'" note='a > "b"' r = 'A1'><x:v>1234</x:v></x:c>` +
      `<x:c 日本語='t="e"' data_1.2="ok" r = 'C1' t="s"><x:v>0</x:v></x:c>` +
      '<x:c r="D1" t="inlineStr"><x:is><x:t xml:space="preserve"> O&apos;Connor &gt; &quot;B&quot; </x:t></x:is></x:c>' +
      "</x:row >" +
      '<x:row><x:c r="A2"><x:v>5678</x:v></x:c><x:c r="C2" t="s"><x:v>1</x:v></x:c></x:row>' +
      "</x:sheetData></x:worksheet>";
    const bytes = zip({
      "xl/workbook.xml": workbookXml,
      "xl/_rels/workbook.xml.rels": relsXml,
      "xl/sharedStrings.xml": sharedXml,
      "xl/worksheets/sheet1.xml": sheetXml,
    });
    const { book } = await read(bytes, "unicode-attrs.xlsx");
    expect(book.sheets).toHaveLength(1);
    expect(book.sheets[0].name).toBe("A > B & 'Estudiantes' — Año 1");
    expect(book.sheets[0].rows[0][0]).toBe("1234");
    expect(book.sheets[0].rows[0][2]).toBe("Juan < José");
    expect(book.sheets[0].rows[0][3]).toBe(' O\'Connor > "B" ');
    expect(book.sheets[0].rows[1][2]).toBe("A & &lt; 😀");
  });

  it("bounds scanner work linearly on modest valid and invalid synthetic XML", () => {
    const makeAttrs = (n: number) => {
      const attrs = Array.from({ length: n }, (_, i) => `attr_${i}="v${i} > 'q'"`).join(" ");
      return `<c ${attrs} café="r='Z9'" r = 'C1' t="inlineStr"/>`;
    };
    const smallValid = makeAttrs(64);
    const largeValid = makeAttrs(256);
    const smallMetrics: XmlScanMetrics = { steps: 0 };
    const largeMetrics: XmlScanMetrics = { steps: 0 };

    const smallEls = Array.from(scanXmlElements(smallValid, ["c"], true, smallMetrics));
    const largeEls = Array.from(scanXmlElements(largeValid, ["c"], true, largeMetrics));
    expect(smallEls[0].attributes).toMatchObject({ r: "C1", t: "inlineStr" });
    expect(largeEls[0].attributes).toMatchObject({ r: "C1", t: "inlineStr" });
    expect(smallMetrics.steps).toBeLessThanOrEqual(smallValid.length);
    expect(largeMetrics.steps).toBeLessThanOrEqual(largeValid.length);
    expect(largeMetrics.steps / smallMetrics.steps).toBeLessThanOrEqual(5);

    const makeRows = (n: number) => {
      const rows = Array.from(
        { length: n },
        (_, i) => `<row r="${i + 1}"><c r="A${i + 1}"><v>${i + 1}</v></c></row>`,
      ).join("");
      return `<?xml version="1.0"?><sheetData><!-- note -->${rows}</sheetData>`;
    };
    const rowsSmall = makeRows(64);
    const rowsLarge = makeRows(256);
    const rowsSmallMetrics: XmlScanMetrics = { steps: 0 };
    const rowsLargeMetrics: XmlScanMetrics = { steps: 0 };
    expect(Array.from(scanXmlElements(rowsSmall, ["row"], false, rowsSmallMetrics))).toHaveLength(
      64,
    );
    expect(Array.from(scanXmlElements(rowsLarge, ["row"], false, rowsLargeMetrics))).toHaveLength(
      256,
    );
    expect(rowsSmallMetrics.steps).toBeLessThanOrEqual(rowsSmall.length);
    expect(rowsLargeMetrics.steps).toBeLessThanOrEqual(rowsLarge.length);
    expect(rowsLargeMetrics.steps / rowsSmallMetrics.steps).toBeLessThanOrEqual(5);

    const astralXml = '<root><ns:𐌀 𐌁="ok" r="C1"><![CDATA[A < B]]></ns:𐌀></root>';
    const astralMetrics: XmlScanMetrics = { steps: 0 };
    const astralEls = Array.from(scanXmlElements(astralXml, ["𐌀"], true, astralMetrics));
    expect(astralEls).toHaveLength(1);
    expect(astralEls[0].attributes).toMatchObject({ r: "C1" });
    expect(astralMetrics.steps).toBeLessThanOrEqual(astralXml.length);

    const makeBareAttr = (n: number) => `<c ${"a".repeat(n)} r = 'C1' t="inlineStr"/>`;
    const bareSmall = makeBareAttr(64);
    const bareLarge = makeBareAttr(256);
    const bareSmallMetrics: XmlScanMetrics = { steps: 0 };
    const bareLargeMetrics: XmlScanMetrics = { steps: 0 };
    expect(() => Array.from(scanXmlElements(bareSmall, ["c"], true, bareSmallMetrics))).toThrow(
      /malformed worksheet XML/,
    );
    expect(() => Array.from(scanXmlElements(bareLarge, ["c"], true, bareLargeMetrics))).toThrow(
      /malformed worksheet XML/,
    );
    expect(bareSmallMetrics.steps).toBeLessThanOrEqual(bareSmall.length);
    expect(bareLargeMetrics.steps).toBeLessThanOrEqual(bareLarge.length);
    expect(bareLargeMetrics.steps / bareSmallMetrics.steps).toBeLessThanOrEqual(5);

    for (const [xml, names, readAttrs] of [
      ["<row>".repeat(256), ["row"], false],
      [`<row>${"<c>".repeat(256)}</row>`, ["c"], true],
      ["<v>".repeat(256), ["v"], false],
      ["<si>".repeat(256), ["si"], false],
      ["<t>".repeat(256), ["t", "rPh"], false],
      ["<rPh>".repeat(256), ["t", "rPh"], false],
      ["<sheet ".repeat(256), ["sheet"], true],
      ["<Relationship ".repeat(256), ["Relationship"], true],
    ] as const) {
      const metrics: XmlScanMetrics = { steps: 0 };
      expect(() => Array.from(scanXmlElements(xml, names, readAttrs, metrics))).toThrow(
        /malformed worksheet XML/,
      );
      expect(metrics.steps).toBeLessThanOrEqual(32);
    }

    const deepXml = "<a>".repeat(300) + "</a>".repeat(300);
    const deepMetrics: XmlScanMetrics = { steps: 0 };
    expect(() => Array.from(scanXmlElements(deepXml, ["row"], false, deepMetrics))).toThrow(
      /malformed worksheet XML/,
    );
    expect(deepMetrics.steps).toBeLessThanOrEqual(800);
  });

  it("blocks oversized rosters and preserves exact overlong IDs for review", async () => {
    const contents = [
      "Student ID,Name",
      ...Array.from({ length: 5001 }, (_, i) => `${i + 1},Student ${i + 1}`),
    ].join("\n");
    expect(await read(Buffer.from(contents))).toMatchObject({
      exceedsLimit: true,
      totalDataRows: 5001,
    });
    const id = "1234567890".repeat(5);
    expect((await read(Buffer.from(`Student ID,Name\n${id},Student`))).rows[0].studentId).toBe(id);
    expect((await read(Buffer.from('Student ID,Name\n"12\t34",Student'))).rows[0].studentId).toBe(
      "12\t34",
    );
    expect((await read(Buffer.from("Student ID\n1234"))).rows[0]).toMatchObject({
      studentId: "1234",
      name: "",
    });
  });

  it("rejects legacy Excel, oversized files, corrupt ZIP and binary data with clear errors", async () => {
    await expect(read(Buffer.from("d0cf11e0a1b11ae1", "hex"), "renamed.csv")).rejects.toThrow(
      /Legacy \.xls/,
    );
    await expect(read(Buffer.alloc(MAX_ROSTER_FILE_BYTES + 1))).rejects.toThrow(/10 MB/);
    await expect(read(Buffer.from([0x50, 0x4b, 3, 4]), "broken.xlsx")).rejects.toThrow(/corrupted/);
    await expect(
      read(Buffer.from("Student ID,Name\n1," + "x".repeat(5000) + "\0")),
    ).rejects.toThrow(/does not look like/);
    await expect(read(Buffer.from('Student ID,Name\n1,"Open'))).rejects.toThrow(
      /unclosed quoted field/,
    );
  });

  it("rejects a worksheet that exceeds its declared expanded size", async () => {
    const bytes = workbook("", `<row>${inline("A1", "Student ID")}</row>`, "");
    const directoryOffset = bytes.readUInt32LE(bytes.length - 6);
    let cursor = directoryOffset;
    while (bytes.readUInt32LE(cursor) === 0x02014b50) {
      const nameLength = bytes.readUInt16LE(cursor + 28);
      if (bytes.toString("utf8", cursor + 46, cursor + 46 + nameLength).endsWith("sheet2.xml")) {
        bytes.writeUInt32LE(1, cursor + 24);
      }
      cursor += 46 + nameLength;
    }
    await expect(read(bytes, "oversized.xlsx")).rejects.toThrow(/too large to process safely/);
  });

  it("rejects a damaged stored archive member before reading the workbook", async () => {
    const bytes = workbook("", "", "");
    const nameOffset = bytes.indexOf(Buffer.from('name="Students"'));
    expect(nameOffset).toBeGreaterThan(0);
    bytes[nameOffset + 6] = "X".charCodeAt(0);
    await expect(read(bytes, "damaged.xlsx")).rejects.toThrow(/damaged worksheet entry/);
  });

  it.each([
    ["null character reference in numeric cell", '<row><c r="A2"><v>260&#0;001</v></c></row>'],
    [
      "out-of-range hex reference in numeric cell",
      '<row><c r="A2"><v>260&#x110000;001</v></c></row>',
    ],
    [
      "overflow decimal reference in inline string",
      `<row>${inline("A2", "260&#99999999;001")}</row>`,
    ],
    ["UTF-16 surrogate reference", `<row>${inline("A2", "260&#xD800;001")}</row>`],
    ["XML 1.0 disallowed control reference", `<row>${inline("A2", "260&#1;001")}</row>`],
    ["XML 1.0 non-character reference", `<row>${inline("A2", "260&#xFFFE;001")}</row>`],
    ["malformed hex character reference", `<row>${inline("A2", "260&#xZZ;001")}</row>`],
    ["unterminated numeric character reference", `<row>${inline("A2", "260&#49")}</row>`],
    ["invalid numeric reference in cell coordinate", '<row><c r="A&#0;2"><v>260001</v></c></row>'],
  ])("rejects invalid numeric XML character references (%s)", async (_label, badRow) => {
    const header = `<row>${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    await expect(read(workbook("", header + badRow, ""), "bad-charref.xlsx")).rejects.toThrow(
      /malformed worksheet XML/,
    );
  });

  it("rejects invalid numeric references in shared strings and accepts valid controls", async () => {
    const header = `<row>${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    await expect(
      read(
        workbook(
          "",
          `${header}<row><c r="A2" t="s"><v>0</v></c></row>`,
          "<si><t>260&#0;001</t></si>",
        ),
        "bad-shared-charref.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);

    const validBytes = workbook(
      "",
      `${header}<row>${inline("A2", "&#00050;&#x00036;0001")}` +
        `${inline("B2", "Juan&#9;Cruz&#10;&amp;#0; <![CDATA[&#0;]]>")}</row>`,
      "",
    );
    const { rows } = await read(validBytes, "valid-charref.xlsx");
    expect(rows).toEqual([
      { sourceLine: 2, studentId: "260001", name: "Juan Cruz &#0; &#0;", evidence: "" },
    ]);
  });

  it("rejects duplicate qualified attributes while preserving valid namespace aliases", async () => {
    const header = `<row>${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    await expect(
      read(
        workbook(
          "",
          `${header}<row><c r="A2" r="C2"><v>260001</v></c>${inline("B2", "Cruz, Juan")}</row>`,
          "",
        ),
        "dup-r.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);

    const makeSingleSheet = (sheetXml: string, workbookXml?: string) =>
      zip({
        "xl/workbook.xml":
          workbookXml ??
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageNs}"><Relationship Id="rId1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
        "xl/worksheets/sheet1.xml": sheetXml,
      });

    await expect(
      read(
        makeSingleSheet(
          `<worksheet xmlns="${mainNs}" xmlns:a="urn:ext" xmlns:b="urn:ext"><sheetData>${header}` +
            `<row><c a:r="C2" b:r="D2" r="A2"><v>260001</v></c>${inline("B2", "Cruz, Juan")}</row>` +
            "</sheetData></worksheet>",
        ),
        "dup-ns-inherited.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);

    await expect(
      read(
        makeSingleSheet(
          worksheet(
            `${header}<row><c a:r="C2" b:r="D2" xmlns:a="urn:ext" xmlns:b="urn:ext" r="A2"><v>260001</v></c>` +
              `${inline("B2", "Cruz, Juan")}</row>`,
          ),
        ),
        "dup-ns-inline.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);

    await expect(
      read(
        makeSingleSheet(
          worksheet(`${header}<row>${inline("A2", "260001")}${inline("B2", "Cruz, Juan")}</row>`),
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:rel="${docNs}">` +
            '<sheets><sheet name="Students" sheetId="1" r:id="rId1" rel:id="rId2"/></sheets></workbook>',
        ),
        "dup-rel-alias.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);

    const validAliasBytes = makeSingleSheet(
      `<worksheet xmlns="${mainNs}" xmlns:x="${mainNs}" xmlns:a="urn:ext" xmlns:b="urn:ext" xmlns:c="urn:other">` +
        `<sheetData>${header}<x:row xmlns:a="urn:shadowed">` +
        `<x:c a:foo="1" b:foo="2" x:foo="3" a:r="C2" c:r="D2" r="A2"><x:v>260001</x:v></x:c>` +
        `${inline("B2", "Cruz, Juan")}</x:row>` +
        '<x:row><x:c xmlns:a="urn:scoped" a:foo="1" b:foo="2" r="A3"/><x:c a:foo="1" b:bar="2" r="B3"/></x:row>' +
        "</sheetData></worksheet>",
      `<workbook xmlns="${mainNs}" xmlns:ext="urn:other" xmlns:rel="${docNs}">` +
        '<sheets><sheet name="Students" sheetId="1" ext:id="rIdWrong" rel:id="rId1"/></sheets></workbook>',
    );
    expect((await read(validAliasBytes, "valid-aliases.xlsx")).rows).toEqual([
      { sourceLine: 2, studentId: "260001", name: "Cruz, Juan", evidence: "" },
    ]);

    const simpleSheet = worksheet(
      `${header}<row>${inline("A2", "260001")}${inline("B2", "Cruz, Juan")}</row>`,
    );
    for (const workbookXml of [
      `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets><sheet name="Students" sheetId="1" ext:id="rIdWrong" r:id="rId1"/></sheets></workbook>`,
      `<workbook xmlns="${mainNs}"><sheets><sheet name="Students" sheetId="1" ext:id="rIdWrong" r:id="rId1"/></sheets></workbook>`,
      `<workbook xmlns="${mainNs}" xmlns:rel="${docNs}"><sheets><sheet name="Students" sheetId="1" ext:id="rIdWrong" rel:id="rId1"/></sheets></workbook>`,
      `<workbook xmlns="${mainNs}" xmlns:rel="${docNs}"><sheets><sheet name="Students" sheetId="1" r:id="rIdWrong" rel:id="rId1"/></sheets></workbook>`,
      `<workbook xmlns="${mainNs}" xmlns:r="urn:other" xmlns:rel="http://purl.oclc.org/ooxml/officeDocument/relationships"><sheets><sheet name="Students" sheetId="1" r:id="rIdWrong" rel:id="rId1"/></sheets></workbook>`,
      `<workbook xmlns="${mainNs}"><sheets><sheet name="Students" sheetId="1" rel:id="rId1"/></sheets></workbook>`,
    ]) {
      expect((await read(makeSingleSheet(simpleSheet, workbookXml), "rel-id.xlsx")).rows).toEqual([
        { sourceLine: 2, studentId: "260001", name: "Cruz, Juan", evidence: "" },
      ]);
    }
    const scannedSheet = Array.from(
      scanXmlElements(
        `<workbook xmlns:r="${docNs}"><sheets><sheet ext:id="rIdWrong" r:id="rId1"/></sheets></workbook>`,
        ["sheet"],
        true,
      ),
    );
    expect(scannedSheet[0].attributes?.id).toBe("rId1");

    await expect(
      read(
        makeSingleSheet(
          `<worksheet xmlns="${mainNs}" xmlns:a="urn:ext" xmlns:b="urn:ext"><sheetData>${header}` +
            '<row><c xmlns:a="urn:scoped" a:foo="1" b:foo="2" r="A2"/><c a:foo="1" b:foo="2" r="B2"><v>260001</v></c></row>' +
            "</sheetData></worksheet>",
        ),
        "dup-ns-after-self-closing.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);

    await expect(
      read(
        makeSingleSheet(
          `<worksheet xmlns="${mainNs}" xmlns:x="http://www.w3.org/XML/1998/namespace"><sheetData>${header}` +
            '<row><c xml:space="preserve" x:space="default" r="A2"><v>260001</v></c></row>' +
            "</sheetData></worksheet>",
        ),
        "dup-xml-ns-alias.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);

    const longNs = `urn:ext:${"x".repeat(8192)}`;
    const makePrefixedCells = (count: number) =>
      `<worksheet xmlns:a="${longNs}" xmlns:b="${longNs}">${Array.from(
        { length: count },
        (_, i) => `<c a:p="1" b:q="2" r="A${i + 1}"/>`,
      ).join("")}</worksheet>`;
    const smallNsXml = makePrefixedCells(50);
    const largeNsXml = makePrefixedCells(200);
    const smallNsMetrics: XmlScanMetrics = { steps: 0 };
    const largeNsMetrics: XmlScanMetrics = { steps: 0 };
    expect(Array.from(scanXmlElements(smallNsXml, ["c"], true, smallNsMetrics))).toHaveLength(50);
    expect(Array.from(scanXmlElements(largeNsXml, ["c"], true, largeNsMetrics))).toHaveLength(200);
    expect(smallNsMetrics.steps).toBeLessThanOrEqual(smallNsXml.length);
    expect(largeNsMetrics.steps).toBeLessThanOrEqual(largeNsXml.length);
    expect(largeNsMetrics.steps / smallNsMetrics.steps).toBeLessThanOrEqual(4);
    expect(() =>
      Array.from(
        scanXmlElements(
          `<worksheet xmlns:a="${longNs}" xmlns:b="${longNs}"><c a:p="1" b:p="2" r="A1"/></worksheet>`,
          ["c"],
          true,
        ),
      ),
    ).toThrow(/malformed worksheet XML/);
  });

  it("enforces trailing structural XML validation on truncated worksheets", async () => {
    const rows = Array.from({ length: 5021 }, (_, i) => `<row><c><v>${i + 1}</v></c></row>`).join(
      "",
    );
    const makeSheetBook = (sheetXml: string) =>
      zip({
        "xl/workbook.xml": `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets><sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>`,
        "xl/_rels/workbook.xml.rels": `<Relationships xmlns="${packageNs}"><Relationship Id="rId1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
        "xl/worksheets/sheet1.xml": sheetXml,
      });

    const valid = await read(makeSheetBook(worksheet(rows)), "truncated-valid.xlsx");
    expect(valid.book.sheets[0].truncated).toBe(true);
    expect(valid.book.sheets[0].rows).toHaveLength(5020);
    expect(valid.exceedsLimit).toBe(true);

    await expect(
      read(
        makeSheetBook(worksheet(`${rows}<row><c><v>broken</c></row>`)),
        "truncated-unclosed.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);

    await expect(
      read(makeSheetBook(`<worksheet xmlns="${mainNs}"><sheetData>${rows}`), "truncated-eof.xlsx"),
    ).rejects.toThrow(/malformed worksheet XML/);

    await expect(
      read(
        makeSheetBook(worksheet(`${rows}<row><c r="A5022" r="B5022"><v>1</v></c></row>`)),
        "truncated-dup-attr.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);
  });

  it("bounds repeated shared-string cell text against the workbook cap", async () => {
    const header = `<row>${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const validRow = `<row>${inline("A2", "260001")}${inline("B2", "Cruz, Juan")}</row>`;
    const sharedSpace = " ".repeat(1024 * 1024);
    const repeatedRow = (count: number, suffix = "") =>
      `<row>${'<c t="s"><v>0</v></c>'.repeat(count)}${suffix}</row>`;

    const validControl = await read(
      workbook(
        header + validRow + repeatedRow(10),
        repeatedRow(10),
        `<si><t>${sharedSpace}</t></si>`,
      ),
      "shared-within-cap.xlsx",
    );
    expect(validControl.rows).toEqual([
      { sourceLine: 2, studentId: "260001", name: "Cruz, Juan", evidence: "" },
    ]);

    await expect(
      read(
        workbook(
          header + validRow + repeatedRow(34),
          `${repeatedRow(34)}<row><c r="ZZ1"><v>1</v></c></row>`,
          `<si><t>${sharedSpace}</t></si>`,
        ),
        "shared-over-cap-cross-sheet.xlsx",
      ),
    ).rejects.toThrow(/too large to process safely/);

    await expect(
      read(
        workbook(
          "",
          header + validRow + repeatedRow(66, '<c r="ZZ1"><v>1</v></c>'),
          `<si><t>${sharedSpace}</t></si>`,
        ),
        "shared-over-cap-single-row.xlsx",
      ),
    ).rejects.toThrow(/too large to process safely/);
  });

  it("preserves SpreadsheetML namespaces and ignores foreign subtrees", async () => {
    const strictMainNs = "http://purl.oclc.org/ooxml/spreadsheetml/main";
    const strictDocNs = "http://purl.oclc.org/ooxml/officeDocument/relationships";
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;

    const transitionalBytes = zip({
      "xl/workbook.xml":
        `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:ext="urn:ext"><sheets>` +
        '<ext:sheet name="Ignored" sheetId="9" r:id="rId9"/>' +
        '<sheet name="Students" sheetId="1" r:id="rId1"/></sheets>' +
        '<extLst><ext uri="{1}"><sheets>' +
        '<sheet name="Ignored2" sheetId="8" r:id="rId8"/></sheets></ext></extLst></workbook>',
      "xl/_rels/workbook.xml.rels":
        `<Relationships xmlns="${packageNs}" xmlns:ext="urn:ext">` +
        '<ext:Relationship Id="rId1" Target="worksheets/fake.xml"/>' +
        `<Relationship Id="rId1" Type="${docNs}/worksheet"` +
        ' Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/sharedStrings.xml":
        `<sst xmlns="${mainNs}" xmlns:ext="urn:ext">` +
        "<ext:si><t>99</t></ext:si>" +
        '<si xmlns="urn:ext"><t>98</t></si>' +
        '<extLst><ext uri="{1}"><si><t>97</t></si></ext></extLst>' +
        "<si><t>0012</t><ext:t>99</ext:t><ext:box><r><t>96</t></r></ext:box></si>" +
        "<si><r><t>Ana </t></r>" +
        "<r><t>&amp; <![CDATA[Ben & Co &nbsp; &#0;]]></t><ext:t>95</ext:t></r></si></sst>",
      "xl/worksheets/sheet1.xml":
        `<worksheet xmlns="${mainNs}" xmlns:ext="urn:ext"><sheetData>` +
        '<ext:row r="1"><c r="A1"><v>999</v></c></ext:row>' +
        header +
        '<row r="2"><ext:c><v>88</v></ext:c>' +
        '<c r="A2" t="inlineStr"><is><t>0012</t><ext:t>99</ext:t>' +
        '<t xmlns="urn:ext">98</t><t xmlns="">97</t></is>' +
        '<extLst><ext uri="{1}"><t>96</t></ext></extLst><ext:is><t>95</t></ext:is></c>' +
        '<c r="B2" t="s"><v>1</v><ext:v>0</ext:v>' +
        '<extLst><ext uri="{1}"><v>0</v></ext></extLst></c>' +
        '<c r="C2" t="s"/><c r="D2" t="inlineStr"><is/></c></row>' +
        '<row r="3"><c r="A3" t="s"><v>0</v></c>' +
        '<c r="B3" t="inlineStr"><is><t>Cruz&#9;Jr.</t></is></c></row>' +
        "</sheetData></worksheet>",
    });
    const transitional = await read(transitionalBytes, "foreign-subtrees.xlsx");
    expect(transitional.rows).toEqual([
      { sourceLine: 2, studentId: "0012", name: "Ana & Ben & Co &nbsp; &#0;", evidence: "" },
      { sourceLine: 3, studentId: "0012", name: "Cruz Jr.", evidence: "" },
    ]);
    expect(transitional.book.sheets[0].rows[1]).toEqual([
      "0012",
      "Ana & Ben & Co &nbsp; &#0;",
      "",
      "",
    ]);

    const strictBytes = zip({
      "xl/workbook.xml":
        `<s:workbook xmlns:s="${strictMainNs}" xmlns:rel="${strictDocNs}"><s:sheets>` +
        '<s:sheet name="Strict" sheetId="1" rel:id="rId1"/></s:sheets></s:workbook>',
      "xl/_rels/workbook.xml.rels":
        `<Relationships xmlns="${packageNs}">` +
        `<Relationship Id="rId1" Type="${strictDocNs}/worksheet"` +
        ' Target="worksheets/sheet1.xml"/></Relationships>',
      "xl/sharedStrings.xml":
        `<s:sst xmlns:s="${strictMainNs}" xmlns:ext="urn:ext">` +
        "<si><t>99</t></si><ext:si><s:t>98</s:t></ext:si>" +
        "<s:si><s:t>0012</s:t><t>97</t><ext:t>96</ext:t></s:si></s:sst>",
      "xl/worksheets/sheet1.xml":
        `<s:worksheet xmlns:s="${strictMainNs}" xmlns:ext="urn:ext"><s:sheetData>` +
        '<s:row r="1"><s:c r="A1" t="inlineStr"><s:is><s:t>Student ID</s:t></s:is></s:c>' +
        '<s:c r="B1" t="inlineStr"><s:is><s:t>Name</s:t></s:is></s:c></s:row>' +
        '<s:row r="2"><s:c r="A2" t="s"><s:v>0</s:v><v>99</v><ext:v>98</ext:v></s:c>' +
        '<s:c r="B2" t="inlineStr"><s:is><s:t>Strict </s:t>' +
        "<s:r><s:t>User</s:t></s:r><t>99</t></s:is></s:c></s:row>" +
        "</s:sheetData></s:worksheet>",
    });
    expect((await read(strictBytes, "strict-ooxml.xlsx")).rows).toEqual([
      { sourceLine: 2, studentId: "0012", name: "Strict User", evidence: "" },
    ]);

    const unnamespacedBytes = zip({
      "xl/workbook.xml": '<workbook><sheets><sheet name="Plain"/></sheets></workbook>',
      "xl/sharedStrings.xml":
        '<sst xmlns:ext="urn:ext"><ext:si><t>99</t></ext:si><si><t>0012</t></si></sst>',
      "xl/worksheets/sheet1.xml":
        '<worksheet xmlns:ext="urn:ext"><sheetData>' +
        header +
        '<row r="2"><c r="A2" t="s"><v>0</v></c>' +
        '<c r="C2" t="inlineStr"><is><t>Sparse</t><ext:t>99</ext:t></is></c></row>' +
        "</sheetData></worksheet>",
    });
    const unnamespaced = await read(unnamespacedBytes, "plain-ooxml.xlsx");
    expect(unnamespaced.book.sheets[0].rows[1][0]).toBe("0012");
    expect(unnamespaced.book.sheets[0].rows[1][1]).toBeUndefined();
    expect(unnamespaced.book.sheets[0].rows[1][2]).toBe("Sparse");

    const undeclaredUnnamespacedBytes = zip({
      "xl/workbook.xml": '<workbook><sheets><sheet name="Plain"/></sheets></workbook>',
      "xl/sharedStrings.xml": "<sst><ext:si><t>99</t></ext:si><si><t>0012</t></si></sst>",
      "xl/worksheets/sheet1.xml":
        "<worksheet><sheetData>" +
        header +
        '<row r="2"><c r="A2" t="s"><v>0</v></c>' +
        '<c r="C2" t="inlineStr"><is><t>Sparse</t><ext:t>99</ext:t></is></c></row>' +
        "</sheetData></worksheet>",
    });
    await expect(read(undeclaredUnnamespacedBytes, "plain-ooxml-unbound.xlsx")).rejects.toThrow(
      /malformed worksheet XML/,
    );
  });

  it.each([
    [
      "duplicate explicit A2 cell",
      '<row r="2"><c r="A2"><v>0012</v></c><c r="A2"><v>9999</v></c></row>',
      "",
    ],
    [
      "duplicate case-insensitive A2 cell",
      '<row r="2"><c r="a2"><v>0012</v></c><c r="A2"><v>9999</v></c></row>',
      "",
    ],
    [
      "implicit then explicit A2 cell",
      '<row r="2"><c><v>0012</v></c><c r="A2"><v>9999</v></c></row>',
      "",
    ],
    [
      "out-of-order implicit cell colliding with B2",
      '<row r="2"><c r="B2"><v>Ana</v></c><c r="A2"><v>0012</v></c><c><v>9999</v></c></row>',
      "",
    ],
    [
      "duplicate row coordinate across rows",
      '<row r="2"><c r="A2"><v>0012</v></c></row><row r="2"><c r="B2"><v>9999</v></c></row>',
      "",
    ],
    ["cell row mismatching parent row attribute", '<row r="2"><c r="A3"><v>0012</v></c></row>', ""],
    [
      "conflicting cell row numbers within one row",
      '<row><c r="A2"><v>0012</v></c><c r="B3"><v>Ana</v></c></row>',
      "",
    ],
    ["invalid cell coordinate", '<row r="2"><c r="A0"><v>0012</v></c></row>', ""],
    ["empty cell coordinate", '<row r="2"><c r=""><v>0012</v></c></row>', ""],
    ["double sibling v", '<row r="2"><c r="A2"><v>0012</v><v>9999</v></c></row>', ""],
    [
      "double sibling is",
      '<row r="2"><c r="A2" t="inlineStr"><is><t>0012</t></is><is><t>99</t></is></c></row>',
      "",
    ],
    [
      "mixed is and v on inlineStr cell",
      '<row r="2"><c r="A2" t="inlineStr"><is><t>0012</t></is><v>99</v></c></row>',
      "",
    ],
    [
      "out-of-range shared string reference",
      '<row r="2"><c r="A2" t="s"><v>1</v></c></row>',
      "<si><t>0012</t></si>",
    ],
    [
      "negative shared string reference",
      '<row r="2"><c r="A2" t="s"><v>-1</v></c></row>',
      "<si><t>0012</t></si>",
    ],
    [
      "non-numeric shared string reference",
      '<row r="2"><c r="A2" t="s"><v>abc</v></c></row>',
      "<si><t>0012</t></si>",
    ],
    [
      "empty shared string v element",
      '<row r="2"><c r="A2" t="s"><v/></c></row>',
      "<si><t>0012</t></si>",
    ],
    [
      "shared string index 0 when table is empty",
      '<row r="2"><c r="A2" t="s"><v>0</v></c></row>',
      "",
    ],
  ])(
    "rejects ambiguous coordinates, values, or shared refs (%s)",
    async (_label, badRow, shared) => {
      const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
      await expect(read(workbook("", header + badRow, shared), "ambiguous.xlsx")).rejects.toThrow(
        /malformed worksheet XML/,
      );
    },
  );

  it.each([
    [
      "bare ampersand in inline text",
      `<row r="2">${inline("A2", "0012")}${inline("B2", "A & B")}</row>`,
      {},
    ],
    [
      "bare ampersand in shared string",
      '<row r="2"><c r="A2" t="s"><v>0</v></c></row>',
      { "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><t>A & B</t></si></sst>` },
    ],
    ["bare ampersand in attribute", '<row r="2"><c note="A & B" r="A2"><v>0012</v></c></row>', {}],
    [
      "unknown entity in inline text",
      `<row r="2">${inline("A2", "0012")}${inline("B2", "Ana &nbsp; Cruz")}</row>`,
      {},
    ],
    [
      "uppercase named entity in text",
      `<row r="2">${inline("A2", "0012")}${inline("B2", "A &LT; B")}</row>`,
      {},
    ],
    ["unknown entity in attribute", '<row r="2"><c note="&foo;" r="A2"><v>0012</v></c></row>', {}],
    [
      "literal XML control char in text",
      `<row r="2">${inline("A2", "00\u000112")}${inline("B2", "Ana")}</row>`,
      {},
    ],
    [
      "literal vertical tab in CDATA",
      `<row r="2">${inline("A2", "<![CDATA[00\u000b12]]>")}${inline("B2", "Ana")}</row>`,
      {},
    ],
    [
      "literal control char in attribute",
      '<row r="2"><c note="bad\u001f" r="A2"><v>0012</v></c></row>',
      {},
    ],
    [
      "literal non-character U+FFFE in comment",
      `<!-- \ufffe --><row r="2">${inline("A2", "0012")}</row>`,
      {},
    ],
    ["literal CDATA close token in text", `<row r="2">${inline("A2", "00]]>12")}</row>`, {}],
    [
      "second worksheet root element",
      "",
      {
        "xl/worksheets/sheet1.xml":
          worksheet(`<row r="1">${inline("A1", "0012")}</row>`) +
          worksheet(`<row r="2">${inline("A2", "9999")}</row>`),
      },
    ],
    [
      "second sharedStrings root element",
      '<row r="2"><c r="A2" t="s"><v>0</v></c></row>',
      {
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><t>0012</t></si></sst><sst xmlns="${mainNs}"/>`,
      },
    ],
    [
      "second workbook root element",
      `<row r="2">${inline("A2", "0012")}</row>`,
      {
        "xl/workbook.xml":
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook><extra/>',
      },
    ],
    [
      "trailing non-whitespace text after worksheet root",
      "",
      {
        "xl/worksheets/sheet1.xml":
          worksheet(`<row r="1">${inline("A1", "0012")}</row>`) + "trailing",
      },
    ],
    [
      "CDATA outside document root",
      "",
      {
        "xl/worksheets/sheet1.xml":
          "<![CDATA[x]]>" + worksheet(`<row r="1">${inline("A1", "0012")}</row>`),
      },
    ],
  ])(
    "rejects invalid XML character data and extra document roots (%s)",
    async (_label, badRow, overrides) => {
      const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
      const bytes = zip({
        "xl/workbook.xml":
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="rId1" Type="${docNs}/worksheet"` +
          ' Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><t>Ok</t></si></sst>`,
        "xl/worksheets/sheet1.xml": worksheet(header + badRow),
        ...overrides,
      });
      await expect(read(bytes, "invalid-xml.xlsx")).rejects.toThrow(/malformed worksheet XML/);
    },
  );

  it("rejects repeated roots within bounded scanner steps", () => {
    const metrics: XmlScanMetrics = { steps: 0 };
    expect(() => Array.from(scanXmlElements("<a/>".repeat(256), ["a"], false, metrics))).toThrow(
      /malformed worksheet XML/,
    );
    expect(metrics.steps).toBeLessThanOrEqual(32);
  });

  it("preserves deferred inlineStr context, shadowing, aliases, and default resets", async () => {
    const makeSingleSheet = (sheetXml: string, sharedXml = `<sst xmlns="${mainNs}"/>`) =>
      zip({
        "xl/workbook.xml":
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="rId1" Type="${docNs}/worksheet"` +
          ' Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/sharedStrings.xml": sharedXml,
        "xl/worksheets/sheet1.xml": sheetXml,
      });

    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const lifetimeSheet =
      `<worksheet xmlns="${mainNs}" xmlns:ext="urn:ext" xmlns:p="urn:ws" xmlns:s="urn:wrong">` +
      `<sheetData xmlns:p="${mainNs}">${header}` +
      `<row r="2" xmlns:p="urn:row">` +
      `<c r="A2" t="inlineStr" xmlns:s="${mainNs}" xmlns:p="${mainNs}">` +
      `<s:is xmlns="" xmlns:a="${mainNs}">` +
      "<a:r><a:t>00</a:t></a:r><t>99</t><s:r><s:t>1</s:t><t>88</t></s:r><p:r><p:t>2</p:t></p:r>" +
      `<r xmlns="${mainNs}"><t>3</t></r>` +
      "</s:is>" +
      '<ext:after xmlns:a="urn:evil" xmlns:s="urn:evil" xmlns="urn:evil">' +
      '<ext:nested xmlns:a="urn:more"/></ext:after></c>' +
      `<c r="B2" t="inlineStr"><is><t>Restored </t><r><t>Name</t></r></is></c>` +
      `<c r="C2" xmlns:a="urn:scoped" a:foo="1"/>` +
      "</row>" +
      `<p:row r="3"><p:c r="A3" t="s"><p:v>0</p:v></p:c>` +
      `<p:c r="B3" t="s"><p:v>1</p:v></p:c></p:row>` +
      "</sheetData></worksheet>";
    const lifetimeShared =
      `<sst xmlns="${mainNs}" xmlns:p="urn:wrong">` +
      `<si xmlns=""><t>IgnoredUnboundSi</t></si>` +
      `<p:si xmlns="" xmlns:p="${mainNs}"><p:t>0045</p:t><t>Drop</t></p:si>` +
      "<si><t>Shared Restored</t></si></sst>";

    const parsed = await read(makeSingleSheet(lifetimeSheet, lifetimeShared), "ns-lifetime.xlsx");
    expect(parsed.rows).toEqual([
      { sourceLine: 2, studentId: "00123", name: "Restored Name", evidence: "" },
      { sourceLine: 3, studentId: "0045", name: "Shared Restored", evidence: "" },
    ]);

    const duplicateDirectAliasSheet = lifetimeSheet.replace(
      "<a:r><a:t>00</a:t></a:r><t>99</t><s:r><s:t>1</s:t><t>88</t></s:r>",
      "<a:t>00</a:t><t>99</t><s:t>1</s:t>",
    );
    await expect(
      read(makeSingleSheet(duplicateDirectAliasSheet, lifetimeShared), "ns-lifetime-dup-t.xlsx"),
    ).rejects.toThrow(/malformed worksheet XML/);

    await expect(
      read(
        makeSingleSheet(
          `<worksheet xmlns="${mainNs}" xmlns:a="urn:shared-alias"><sheetData>${header}` +
            '<row r="2"><c xmlns:b="urn:shared-alias" a:k="1" b:k="2" r="A2">' +
            "<v>0012</v></c></row></sheetData></worksheet>",
        ),
        "cross-scope-alias-dup.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);

    const shadowedAliasSheet =
      `<worksheet xmlns="${mainNs}" xmlns:a="urn:alias" xmlns:b="urn:alias"><sheetData>${header}` +
      '<row r="2" xmlns:a="urn:shadow"><c a:k="1" b:k="2" r="A2"><v>0012</v></c>' +
      `${inline("B2", "Ana")}</row>` +
      '<row r="3"><c xmlns:a="urn:cell-shadow" a:k="1" b:k="2" r="A3"/>' +
      '<c a:k="1" b:other="2" r="B3"><v>0013</v></c></row>' +
      "</sheetData></worksheet>";
    expect((await read(makeSingleSheet(shadowedAliasSheet), "shadow-alias-ok.xlsx")).rows).toEqual([
      { sourceLine: 2, studentId: "0012", name: "Ana", evidence: "" },
      { sourceLine: 3, studentId: "", name: "0013", evidence: "" },
    ]);

    await expect(
      read(
        makeSingleSheet(
          `<worksheet xmlns="${mainNs}" xmlns:a="urn:alias" xmlns:b="urn:alias">` +
            `<sheetData>${header}` +
            '<row r="2" xmlns:a="urn:shadow"><c a:k="1" b:k="2" r="A2"><v>0012</v></c></row>' +
            '<row r="3"><c a:k="1" b:k="2" r="A3"><v>0013</v></c></row>' +
            "</sheetData></worksheet>",
        ),
        "restored-alias-dup.xlsx",
      ),
    ).rejects.toThrow(/malformed worksheet XML/);
  });

  it("bounds scoped namespace work linearly across inherited declarations and rows", async () => {
    const makeSheetBook = (sheetXml: string, sharedXml = `<sst xmlns="${mainNs}"/>`) =>
      zip({
        "xl/workbook.xml":
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="rId1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="rId1" Type="${docNs}/worksheet"` +
          ' Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/sharedStrings.xml": sharedXml,
        "xl/worksheets/sheet1.xml": sheetXml,
      });

    const buildUnnamespacedRowsBook = (n: number) => {
      const decls = Array.from({ length: n }, (_, i) => `xmlns:k${i}="urn:n${i}"`).join(" ");
      const rows = Array.from(
        { length: n },
        (_, i) => `<row><c xmlns:y="urn:local${i}"><v>1</v></c></row>`,
      ).join("");
      return makeSheetBook(`<worksheet ${decls}><sheetData>${rows}</sheetData></worksheet>`);
    };

    const buildInlineRowsBook = (n: number) => {
      const decls = Array.from({ length: n }, (_, i) => `xmlns:k${i}="urn:n${i}"`).join(" ");
      const rows = Array.from(
        { length: n },
        (_, i) =>
          `<row xmlns:r${i}="urn:row${i}">` +
          `<c t="inlineStr" xmlns:y="urn:cell${i}">` +
          `<is xmlns:z="urn:is${i}"><t>v${i}</t></is>` +
          `<ext:after xmlns:z="urn:evil${i}"/></c></row>`,
      ).join("");
      return makeSheetBook(
        `<worksheet xmlns="${mainNs}" xmlns:ext="urn:ext" ${decls}>` +
          `<sheetData>${rows}</sheetData></worksheet>`,
      );
    };

    const buildSharedStringsBook = (n: number) => {
      const decls = Array.from({ length: n }, (_, i) => `xmlns:k${i}="urn:n${i}"`).join(" ");
      const items = Array.from(
        { length: n },
        (_, i) => `<si xmlns:y="urn:si${i}"><r><t xmlns:z="urn:t${i}">s${i}</t></r></si>`,
      ).join("");
      return makeSheetBook(
        worksheet('<row><c t="s"><v>0</v></c></row>'),
        `<sst xmlns="${mainNs}" ${decls}>${items}</sst>`,
      );
    };

    const buildSingleRowCellsBook = (n: number) => {
      const decls = Array.from({ length: n }, (_, i) => `xmlns:k${i}="urn:n${i}"`).join(" ");
      const cells = Array.from(
        { length: n },
        (_, i) => `<c xmlns:y="urn:c${i}"><v>${i}</v></c>`,
      ).join("");
      return makeSheetBook(
        `<worksheet xmlns="${mainNs}" ${decls}><sheetData><row>${cells}</row>` +
          "</sheetData></worksheet>",
      );
    };

    for (const [label, build, smallN, largeN, expectedRows] of [
      ["unnamespaced rows", buildUnnamespacedRowsBook, 32, 128, (n: number) => n],
      ["inlineStr rows", buildInlineRowsBook, 32, 128, (n: number) => n],
      ["shared strings", buildSharedStringsBook, 32, 128, () => 1],
      ["single-row cells", buildSingleRowCellsBook, 32, 128, () => 1],
    ] as const) {
      const smallMetrics: XmlScanMetrics = { steps: 0, namespaceOps: 0 };
      const largeMetrics: XmlScanMetrics = { steps: 0, namespaceOps: 0 };
      const smallBook = await parseRosterFileBytes(
        build(smallN),
        `${label}-small.xlsx`,
        smallMetrics,
      );
      const largeBook = await parseRosterFileBytes(
        build(largeN),
        `${label}-large.xlsx`,
        largeMetrics,
      );

      expect(smallBook.sheets[0].rows).toHaveLength(expectedRows(smallN));
      expect(largeBook.sheets[0].rows).toHaveLength(expectedRows(largeN));
      expect(smallMetrics.namespaceOps!).toBeGreaterThan(0);
      expect(largeMetrics.namespaceOps!).toBeGreaterThan(0);
      expect(largeMetrics.namespaceOps! / smallMetrics.namespaceOps!).toBeLessThanOrEqual(5);
      expect(largeMetrics.steps / smallMetrics.steps).toBeLessThanOrEqual(5);
    }
  });

  it.each([
    [
      "duplicate direct t in inlineStr",
      {
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            '<row r="2"><c r="A2" t="inlineStr"><is><t>0012</t><t>99</t></is></c>' +
            `${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "duplicate direct t in sharedStrings",
      {
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><t>0012</t><t>99</t></si></sst>`,
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            `<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "duplicate direct t separated by rich run",
      {
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            '<row r="2"><c r="A2" t="inlineStr"><is><t>0012</t><r><t>A</t></r><t>99</t></is></c>' +
            `${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "duplicate t inside one inlineStr rich run",
      {
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            '<row r="2"><c r="A2" t="inlineStr"><is><r><t>0012</t><t>99</t></r></is></c>' +
            `${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "duplicate t inside one sharedStrings rich run",
      {
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><r><t>0012</t><t>99</t></r></si></sst>`,
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            `<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "empty duplicate direct t in inlineStr",
      {
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            '<row r="2"><c r="A2" t="inlineStr"><is><t>0012</t><t/></is></c>' +
            `${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "two empty direct t siblings in inlineStr",
      {
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            `<row r="2"><c r="A2" t="inlineStr"><is><t/><t/></is></c>${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "empty duplicate direct t in sharedStrings",
      {
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><t></t><t>0012</t></si></sst>`,
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            `<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "empty duplicate t inside one rich run",
      {
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            '<row r="2"><c r="A2" t="inlineStr"><is><r><t>0012</t><t/></r></is></c>' +
            `${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "two empty t siblings inside one shared rich run",
      {
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><r><t/><t/></r></si></sst>`,
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            `<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "namespace-aliased duplicate direct t in inlineStr",
      {
        "xl/worksheets/sheet1.xml":
          `<worksheet xmlns="${mainNs}" xmlns:s="${mainNs}"><sheetData>` +
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
          '<row r="2"><c r="A2" t="inlineStr"><is><t>0012</t><s:t>99</s:t></is></c>' +
          `${inline("B2", "Ana")}</row>` +
          "</sheetData></worksheet>",
      },
    ],
    [
      "namespace-aliased duplicate direct t in sharedStrings",
      {
        "xl/sharedStrings.xml":
          `<sst xmlns="${mainNs}" xmlns:s="${mainNs}">` + "<si><t>0012</t><s:t>99</s:t></si></sst>",
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
            `<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
      },
    ],
    [
      "namespace-aliased duplicate t inside one rich run",
      {
        "xl/worksheets/sheet1.xml":
          `<worksheet xmlns="${mainNs}"><sheetData>` +
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
          `<row r="2"><c r="A2" t="inlineStr"><is><r xmlns:s="${mainNs}">` +
          `<t>0012</t><s:t>99</s:t></r></is></c>${inline("B2", "Ana")}</row>` +
          "</sheetData></worksheet>",
      },
    ],
    [
      "unnamespaced duplicate direct t",
      {
        "xl/workbook.xml": '<workbook><sheets><sheet name="Students" id="r1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
        "xl/worksheets/sheet1.xml":
          "<worksheet><sheetData>" +
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
          '<row r="2"><c r="A2" t="inlineStr"><is><t>0012</t><t>99</t></is></c>' +
          `${inline("B2", "Ana")}</row>` +
          "</sheetData></worksheet>",
      },
    ],
    [
      "duplicate package Relationship Id with different targets",
      {
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      },
    ],
    [
      "duplicate package Relationship Id via namespace alias",
      {
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<p:Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      },
    ],
    [
      "duplicate package Relationship Id via inline namespace alias",
      {
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<p:Relationship xmlns:p="${packageNs}" Id="r1" Type="${docNs}/worksheet"` +
          ' Target="worksheets/sheet2.xml"/>' +
          "</Relationships>",
      },
    ],
    [
      "duplicate package Relationship Id with empty then real target",
      {
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          '<Relationship Id="r1"/>' +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          "</Relationships>",
      },
    ],
    [
      "duplicate package Relationship Id mixing external and internal targets",
      {
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/hyperlink"` +
          ' Target="https://example.invalid" TargetMode="External"/>' +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          "</Relationships>",
      },
    ],
    [
      "duplicate empty package Relationship Id",
      {
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      },
    ],
    [
      "duplicate unnamespaced package Relationship Id",
      {
        "xl/_rels/workbook.xml.rels":
          "<Relationships>" +
          '<Relationship Id="r1" Target="worksheets/sheet1.xml"/>' +
          '<Relationship Id="r1" Target="worksheets/sheet2.xml"/>' +
          "</Relationships>",
      },
    ],
  ])(
    "rejects ambiguous duplicate text nodes and relationship IDs (%s)",
    async (_label, overrides) => {
      const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
      const bytes = zip({
        "xl/workbook.xml":
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="r1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          "</Relationships>",
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"/>`,
        "xl/worksheets/sheet1.xml": worksheet(
          `${header}<row r="2">${inline("A2", "0012")}${inline("B2", "Ana")}</row>`,
        ),
        "xl/worksheets/sheet2.xml": worksheet(
          `${header}<row r="2">${inline("A2", "9999")}${inline("B2", "Shadowed")}</row>`,
        ),
        ...overrides,
      });
      await expect(read(bytes, "ambiguous-dup.xlsx")).rejects.toThrow(/malformed worksheet XML/);
    },
  );

  it("allows valid rich runs, foreign nodes, phonetics, and mixed runs linearly", async () => {
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const validBytes = zip({
      "xl/workbook.xml":
        `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
        '<sheet name="Students" sheetId="1" r:id="r1"/></sheets></workbook>',
      "xl/_rels/workbook.xml.rels":
        `<Relationships xmlns="${packageNs}" xmlns:ext="urn:ext">` +
        '<ext:Relationship Id="r1" Target="worksheets/sheet2.xml"/>' +
        '<Relationship xmlns="urn:ext" Id="r1" Target="worksheets/sheet2.xml"/>' +
        '<Relationship xmlns="" Id="r1" Target="worksheets/sheet2.xml"/>' +
        '<ext:box><Relationship Id="r1" Target="worksheets/sheet2.xml"/></ext:box>' +
        `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
        "</Relationships>",
      "xl/sharedStrings.xml":
        `<sst xmlns="${mainNs}" xmlns:ext="urn:ext">` +
        '<si><r><t>Dela </t><ext:t>99</ext:t></r><r><t>Cruz</t><t xmlns="urn:ext">88</t></r>' +
        '<rPh sb="0" eb="4"><t>Ph1</t><t>Ph2</t></rPh></si>' +
        '<si><t>0013</t><ext:t>99</ext:t><rPh sb="0" eb="4"><t>Ph</t></rPh></si>' +
        "</sst>",
      "xl/worksheets/sheet1.xml":
        `<worksheet xmlns="${mainNs}" xmlns:ext="urn:ext"><sheetData>${header}` +
        '<row r="2"><c r="A2" t="inlineStr"><is><r><t>0012</t><ext:t>99</ext:t></r>' +
        '<r><t>99</t><t xmlns="">88</t></r></is></c>' +
        '<c r="B2" t="s"><v>0</v></c></row>' +
        '<row r="3"><c r="A3" t="s"><v>1</v></c>' +
        '<c r="B3" t="inlineStr"><is><t>Mixed </t><ext:t>77</ext:t>' +
        '<r><t>One</t></r><r><t> Two</t></r><rPh sb="0" eb="2"><t>Ph</t></rPh></is></c></row>' +
        "</sheetData></worksheet>",
      "xl/worksheets/sheet2.xml": worksheet(
        `${header}<row r="2">${inline("A2", "9999")}${inline("B2", "Wrong Sheet")}</row>`,
      ),
    });

    expect((await read(validBytes, "valid-runs-and-rels.xlsx")).rows).toEqual([
      { sourceLine: 2, studentId: "001299", name: "Dela Cruz", evidence: "" },
      { sourceLine: 3, studentId: "0013", name: "Mixed One Two", evidence: "" },
    ]);

    const buildDupRelsBook = (count: number) =>
      zip({
        "xl/workbook.xml":
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="r1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>`.repeat(
            count,
          ) +
          "</Relationships>",
        "xl/worksheets/sheet1.xml": worksheet(
          `${header}<row r="2">${inline("A2", "0012")}${inline("B2", "Ana")}</row>`,
        ),
      });
    const relsSmallMetrics: XmlScanMetrics = { steps: 0, namespaceOps: 0 };
    const relsLargeMetrics: XmlScanMetrics = { steps: 0, namespaceOps: 0 };
    await expect(
      parseRosterFileBytes(buildDupRelsBook(32), "dup-rels-32.xlsx", relsSmallMetrics),
    ).rejects.toThrow(/malformed worksheet XML/);
    await expect(
      parseRosterFileBytes(buildDupRelsBook(256), "dup-rels-256.xlsx", relsLargeMetrics),
    ).rejects.toThrow(/malformed worksheet XML/);
    expect(relsLargeMetrics.steps).toBe(relsSmallMetrics.steps);

    const buildRunsBook = (count: number) =>
      zip({
        "xl/workbook.xml":
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="r1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          "</Relationships>",
        "xl/worksheets/sheet1.xml": worksheet(
          `${header}<row r="2"><c r="A2" t="inlineStr"><is>` +
            Array.from({ length: count }, (_, i) => `<r xmlns:z="urn:r${i}"><t>a</t></r>`).join(
              "",
            ) +
            `</is></c>${inline("B2", "Ana")}</row>`,
        ),
      });
    const runsSmallMetrics: XmlScanMetrics = { steps: 0, namespaceOps: 0 };
    const runsLargeMetrics: XmlScanMetrics = { steps: 0, namespaceOps: 0 };
    const smallRuns = await parseRosterFileBytes(
      buildRunsBook(32),
      "runs-32.xlsx",
      runsSmallMetrics,
    );
    const largeRuns = await parseRosterFileBytes(
      buildRunsBook(128),
      "runs-128.xlsx",
      runsLargeMetrics,
    );
    expect(smallRuns.sheets[0].rows[1][0]).toHaveLength(32);
    expect(largeRuns.sheets[0].rows[1][0]).toHaveLength(128);
    expect(runsLargeMetrics.steps / runsSmallMetrics.steps).toBeLessThanOrEqual(5);
    expect(runsLargeMetrics.namespaceOps! / runsSmallMetrics.namespaceOps!).toBeLessThanOrEqual(5);
  });

  it("rejects unbound expected prefixes while preserving aliases and foreign nodes", async () => {
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const xSi = "<x:si><t>0012</t></x:si><si><t>9999</t></si>";
    const sst = (a: string, b: string) => `<sst xmlns="${mainNs}"${a}>${b}</sst>`;
    const tag = (xNs: string) => `<ext:m xmlns:ext="urn:e" xmlns:x="${xNs}"/>`;
    const makeBook = (overrides: Record<string, string>) =>
      zip({
        "xl/workbook.xml":
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="r1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}"><Relationship Id="r1"` +
          ` Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`,
        "xl/sharedStrings.xml": sst("", "<si><t>0012</t></si>"),
        "xl/worksheets/sheet1.xml": worksheet(
          `${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
        ...overrides,
      });

    const okCases: readonly [string, string, string][] = [
      ["alias", sst(` xmlns:x="${mainNs}"`, xSi), "0012"],
      ["restored-alias", sst(` xmlns:x="${mainNs}"`, `${tag("urn:o")}${xSi}`), "0012"],
      ["foreign", sst(' xmlns:x="urn:ext"', xSi), "9999"],
      ["restored-foreign", sst(' xmlns:x="urn:ext"', `${tag(mainNs)}${xSi}`), "9999"],
      [
        "foreign-subtree",
        sst(' xmlns:ext="urn:e"', "<ext:b><x:si><t>0012</t></x:si></ext:b><si><t>9999</t></si>"),
        "9999",
      ],
    ];
    for (const [label, sharedXml, expected] of okCases) {
      const parsed = await read(makeBook({ "xl/sharedStrings.xml": sharedXml }), `${label}.xlsx`);
      expect(parsed.rows[0].studentId).toBe(expected);
    }

    const rejectCases: readonly [string, Record<string, string>][] = [
      ["unbound-si", { "xl/sharedStrings.xml": sst("", xSi) }],
      ["restored-unbound-si", { "xl/sharedStrings.xml": sst("", `${tag(mainNs)}${xSi}`) }],
      [
        "restored-el-unbound",
        { "xl/sharedStrings.xml": sst("", `<x:si xmlns:x="${mainNs}"><t>0012</t></x:si>${xSi}`) },
      ],
      [
        "unbound-inline-t",
        {
          "xl/worksheets/sheet1.xml": worksheet(
            `${header}<row r="2"><c r="A2" t="inlineStr"><is><x:t>0012</x:t><t>9999</t></is></c>` +
              `${inline("B2", "Ana")}</row>`,
          ),
        },
      ],
      [
        "unbound-sheetData",
        {
          "xl/worksheets/sheet1.xml":
            `<worksheet xmlns="${mainNs}"><x:sheetData>${header}</x:sheetData>` +
            `<sheetData>${header}<row r="2"><c r="A2"><v>9999</v></c></row>` +
            "</sheetData></worksheet>",
        },
      ],
      [
        "unbound-rel",
        {
          "xl/_rels/workbook.xml.rels":
            `<Relationships xmlns="${packageNs}">` +
            '<x:Relationship Id="r1" Target="worksheets/sheet2.xml"/>' +
            `<Relationship Id="r1" Type="${docNs}/worksheet"` +
            ' Target="worksheets/sheet1.xml"/></Relationships>',
        },
      ],
    ];
    for (const [label, overrides] of rejectCases) {
      await expect(read(makeBook(overrides), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }
  });

  it("rejects unbound expected prefixes in bare roots while preserving bare and bound extensions", async () => {
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const bareSheet = (body: string, rootAttrs = "") =>
      `<worksheet${rootAttrs}><sheetData>${body}</sheetData></worksheet>`;
    const makeBareBook = (overrides: Record<string, string>) =>
      zip({
        "xl/workbook.xml": '<workbook><sheets><sheet name="Students" id="r1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/>' +
          '<Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>',
        "xl/sharedStrings.xml": "<sst><si><t>0012</t></si></sst>",
        "xl/worksheets/sheet1.xml": bareSheet(
          `${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
        "xl/worksheets/sheet2.xml": bareSheet(
          `${header}<row r="2">${inline("A2", "9999")}${inline("B2", "Shadow")}</row>`,
        ),
        ...overrides,
      });

    const okCases: readonly [string, Record<string, string>, string][] = [
      ["bare-plain", {}, "0012"],
      [
        "bare-bound-foreign-si",
        {
          "xl/sharedStrings.xml":
            '<sst xmlns:x="urn:ext"><x:si><t>9999</t></x:si><si><t>0012</t></si></sst>',
        },
        "0012",
      ],
      [
        "bare-inline-bound-foreign-si",
        {
          "xl/sharedStrings.xml":
            '<sst><x:si xmlns:x="urn:ext"><t>9999</t></x:si><si><t>0012</t></si></sst>',
        },
        "0012",
      ],
      [
        "bare-bound-alias-si",
        {
          "xl/sharedStrings.xml": `<sst xmlns:x="${mainNs}"><x:si><t>0012</t></x:si><si><t>9999</t></si></sst>`,
        },
        "0012",
      ],
      [
        "bare-bound-foreign-subtree",
        {
          "xl/sharedStrings.xml":
            '<sst xmlns:ext="urn:e"><ext:box><x:si><t>9999</t></x:si></ext:box><si><t>0012</t></si></sst>',
        },
        "0012",
      ],
      [
        "bare-bound-foreign-t-and-rel",
        {
          "xl/_rels/workbook.xml.rels":
            '<Relationships xmlns:ext="urn:e">' +
            '<ext:Relationship Id="r1" Target="worksheets/sheet2.xml"/>' +
            '<Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
          "xl/worksheets/sheet1.xml": bareSheet(
            `${header}<row r="2"><c r="A2" t="inlineStr"><is><t>0012</t><ext:t>99</ext:t></is></c>` +
              `${inline("B2", "Ana")}</row>`,
            ' xmlns:ext="urn:e"',
          ),
        },
        "0012",
      ],
    ];
    for (const [label, overrides, expected] of okCases) {
      const parsed = await read(makeBareBook(overrides), `${label}.xlsx`);
      expect(parsed.rows[0].studentId).toBe(expected);
    }

    const rejectCases: readonly [string, Record<string, string>][] = [
      [
        "bare-unbound-x-si",
        {
          "xl/sharedStrings.xml": "<sst><x:si><t>0012</t></x:si><si><t>9999</t></si></sst>",
        },
      ],
      [
        "bare-unbound-x-si-self-closing",
        {
          "xl/sharedStrings.xml": "<sst><x:si/><si><t>9999</t></si></sst>",
        },
      ],
      [
        "bare-restored-unbound-x-si",
        {
          "xl/sharedStrings.xml":
            '<sst><x:si xmlns:x="urn:e"><t>88</t></x:si><x:si><t>0012</t></x:si><si><t>9999</t></si></sst>',
        },
      ],
      [
        "bare-unbound-shared-t",
        {
          "xl/sharedStrings.xml": "<sst><si><x:t>0012</x:t><t>9999</t></si></sst>",
        },
      ],
      [
        "bare-unbound-shared-run-t",
        {
          "xl/sharedStrings.xml": "<sst><si><r><x:t>0012</x:t><t>9999</t></r></si></sst>",
        },
      ],
      [
        "bare-unbound-inline-t",
        {
          "xl/worksheets/sheet1.xml": bareSheet(
            `${header}<row r="2"><c r="A2" t="inlineStr"><is><x:t>0012</x:t><t>9999</t></is></c>` +
              `${inline("B2", "Ana")}</row>`,
          ),
        },
      ],
      [
        "bare-unbound-cell-v",
        {
          "xl/worksheets/sheet1.xml": bareSheet(
            `${header}<row r="2"><c r="A2"><x:v>0012</x:v><v>9999</v></c>${inline("B2", "Ana")}</row>`,
          ),
        },
      ],
      [
        "bare-unbound-row-c",
        {
          "xl/worksheets/sheet1.xml": bareSheet(
            `${header}<row r="2"><x:c r="A2"><v>0012</v></x:c><c r="A2"><v>9999</v></c>${inline("B2", "Ana")}</row>`,
          ),
        },
      ],
      [
        "bare-unbound-sheetData",
        {
          "xl/worksheets/sheet1.xml":
            `<worksheet><x:sheetData>${header}</x:sheetData>` +
            `<sheetData>${header}<row r="2">${inline("A2", "9999")}${inline("B2", "Ana")}</row></sheetData></worksheet>`,
        },
      ],
      [
        "bare-unbound-workbook-sheet",
        {
          "xl/workbook.xml":
            '<workbook><sheets><x:sheet name="Bad" id="r2"/><sheet name="Students" id="r1"/></sheets></workbook>',
        },
      ],
      [
        "bare-unbound-workbook-sheets",
        {
          "xl/workbook.xml":
            '<workbook><x:sheets><sheet name="Bad" id="r2"/></x:sheets>' +
            '<sheets><sheet name="Students" id="r1"/></sheets></workbook>',
        },
      ],
      [
        "bare-unbound-rel",
        {
          "xl/_rels/workbook.xml.rels":
            '<Relationships><x:Relationship Id="r1" Target="worksheets/sheet2.xml"/>' +
            '<Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>',
        },
      ],
    ];
    for (const [label, overrides] of rejectCases) {
      await expect(read(makeBareBook(overrides), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }
  });

  it("rejects ambiguous strict and transitional office relationship IDs in either order", async () => {
    const strictDocNs = "http://purl.oclc.org/ooxml/officeDocument/relationships";
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const makeRelBook = (workbookXml: string) =>
      zip({
        "xl/workbook.xml": workbookXml,
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
        "xl/worksheets/sheet1.xml": worksheet(
          `${header}<row r="2">${inline("A2", "0012")}${inline("B2", "Ana")}</row>`,
        ),
        "xl/worksheets/sheet2.xml": worksheet(
          `${header}<row r="2">${inline("A2", "9999")}${inline("B2", "Shadow")}</row>`,
        ),
      });

    for (const [label, workbookXml] of [
      [
        "transitional-then-strict",
        `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:s="${strictDocNs}">` +
          '<sheets><sheet name="Students" sheetId="1" r:id="r1" s:id="r2"/></sheets></workbook>',
      ],
      [
        "strict-then-transitional",
        `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:s="${strictDocNs}">` +
          '<sheets><sheet name="Students" sheetId="1" s:id="r2" r:id="r1"/></sheets></workbook>',
      ],
      [
        "same-value-strict-and-transitional",
        `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:s="${strictDocNs}">` +
          '<sheets><sheet name="Students" sheetId="1" r:id="r1" s:id="r1"/></sheets></workbook>',
      ],
      [
        "empty-and-nonempty-recognized",
        `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:s="${strictDocNs}">` +
          '<sheets><sheet name="Students" sheetId="1" r:id="" s:id="r1"/></sheets></workbook>',
      ],
      [
        "inline-strict-after-attrs",
        `<workbook xmlns="${mainNs}" xmlns:r="${docNs}">` +
          `<sheets><sheet name="Students" sheetId="1" s:id="r2" r:id="r1" xmlns:s="${strictDocNs}"/></sheets></workbook>`,
      ],
      [
        "unnamespaced-root-mixed-rel-ids",
        `<workbook xmlns:r="${docNs}" xmlns:s="${strictDocNs}">` +
          '<sheets><sheet name="Students" sheetId="1" s:id="r2" r:id="r1"/></sheets></workbook>',
      ],
      [
        "restored-after-shadowed-sheet",
        `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:s="${strictDocNs}">` +
          '<sheets><sheet name="Notes" sheetId="1" xmlns:s="urn:ext" s:id="r2" r:id="r1"/>' +
          '<sheet name="Students" sheetId="2" s:id="r2" r:id="r1"/></sheets></workbook>',
      ],
    ] as const) {
      await expect(read(makeRelBook(workbookXml), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }

    for (const workbookXml of [
      `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:ext="urn:other">` +
        '<sheets><sheet name="Students" sheetId="1" r:id="r1" ext:id="r2"/></sheets></workbook>',
      `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:ext="urn:other">` +
        '<sheets><sheet name="Students" sheetId="1" ext:id="r2" r:id="r1"/></sheets></workbook>',
      `<workbook xmlns="${mainNs}" xmlns:r="urn:other" xmlns:s="${strictDocNs}">` +
        '<sheets><sheet name="Students" sheetId="1" s:id="r1" r:id="r2"/></sheets></workbook>',
      `<workbook xmlns="${mainNs}" xmlns:r="urn:other" xmlns:s="${strictDocNs}">` +
        '<sheets><sheet name="Students" sheetId="1" r:id="r2" s:id="r1"/></sheets></workbook>',
      `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:s="${strictDocNs}">` +
        '<sheets xmlns:s="urn:other"><sheet name="Students" sheetId="1" s:id="r2" r:id="r1"/></sheets></workbook>',
    ]) {
      expect((await read(makeRelBook(workbookXml), "single-rel-ok.xlsx")).rows).toEqual([
        { sourceLine: 2, studentId: "0012", name: "Ana", evidence: "" },
      ]);
    }

    for (const xml of [
      `<workbook xmlns:r="${docNs}" xmlns:s="${strictDocNs}"><sheets><sheet r:id="r1" s:id="r2"/></sheets></workbook>`,
      `<workbook xmlns:r="${docNs}" xmlns:s="${strictDocNs}"><sheets><sheet s:id="r2" r:id="r1"/></sheets></workbook>`,
    ]) {
      expect(() => Array.from(scanXmlElements(xml, ["sheet"], true))).toThrow(
        /malformed worksheet XML/,
      );
    }
    const scannedStrict = Array.from(
      scanXmlElements(
        `<workbook xmlns:ext="urn:other" xmlns:s="${strictDocNs}"><sheets><sheet ext:id="r2" s:id="r1"/></sheets></workbook>`,
        ["sheet"],
        true,
      ),
    );
    expect(scannedStrict[0].attributes?.id).toBe("r1");
  });

  it("rejects distinct undeclared non-r :id fallbacks unless a stronger tier wins", async () => {
    const strictDocNs = "http://purl.oclc.org/ooxml/officeDocument/relationships";
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const makeAliasBook = (workbookXml: string) =>
      zip({
        "xl/workbook.xml": workbookXml,
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          `<Relationship Id="r3" Type="${docNs}/worksheet" Target="worksheets/sheet3.xml"/>` +
          "</Relationships>",
        "xl/worksheets/sheet1.xml": worksheet(
          `${header}<row r="2">${inline("A2", "0012")}${inline("B2", "Ana")}</row>`,
        ),
        "xl/worksheets/sheet2.xml": worksheet(
          `${header}<row r="2">${inline("A2", "9988")}${inline("B2", "Shadow")}</row>`,
        ),
        "xl/worksheets/sheet3.xml": worksheet(
          `${header}<row r="2">${inline("A2", "7777")}${inline("B2", "Decoy")}</row>`,
        ),
      });

    for (const [label, workbookXml] of [
      [
        "distinct-xy",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" x:id="r1" y:id="r2"/></sheets></workbook>',
      ],
      [
        "distinct-yx",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" y:id="r2" x:id="r1"/></sheets></workbook>',
      ],
      [
        "bare-distinct-xy",
        '<workbook><sheets><sheet name="Students" x:id="r1" y:id="r2"/></sheets></workbook>',
      ],
      [
        "bare-distinct-yx",
        '<workbook><sheets><sheet name="Students" y:id="r2" x:id="r1"/></sheets></workbook>',
      ],
      [
        "empty-vs-nonempty-xy",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" x:id="" y:id="r1"/></sheets></workbook>',
      ],
      [
        "empty-vs-nonempty-yx",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" y:id="r1" x:id=""/></sheets></workbook>',
      ],
      [
        "three-aliases-one-distinct",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" x:id="r1" y:id="r1" z:id="r2"/></sheets></workbook>',
      ],
      [
        "foreign-bound-r-does-not-win",
        `<workbook xmlns="${mainNs}" xmlns:r="urn:other"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="r3" x:id="r1" y:id="r2"/></sheets></workbook>',
      ],
      [
        "restored-undeclared-after-bound-sheet",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Notes" sheetId="1" xmlns:y="urn:other" x:id="r1" y:id="r2"/>' +
          '<sheet name="Students" sheetId="2" x:id="r1" y:id="r2"/></sheets></workbook>',
      ],
    ] as const) {
      await expect(read(makeAliasBook(workbookXml), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }

    const okCases: readonly [string, string, string][] = [
      [
        "single-fallback",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" x:id="r2"/></sheets></workbook>',
        "9988",
      ],
      [
        "equal-xy",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" x:id="r1" y:id="r1"/></sheets></workbook>',
        "0012",
      ],
      [
        "equal-yx",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" y:id="r1" x:id="r1"/></sheets></workbook>',
        "0012",
      ],
      [
        "equal-entity-decoded",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" x:id="r&#49;" y:id="r1"/></sheets></workbook>',
        "0012",
      ],
      [
        "foreign-bound-before-single-fallback",
        `<workbook xmlns="${mainNs}" xmlns:ext="urn:other"><sheets>` +
          '<sheet name="Students" sheetId="1" ext:id="r2" x:id="r1"/></sheets></workbook>',
        "0012",
      ],
      [
        "foreign-bound-after-single-fallback",
        `<workbook xmlns="${mainNs}" xmlns:ext="urn:other"><sheets>` +
          '<sheet name="Students" sheetId="1" x:id="r1" ext:id="r2"/></sheets></workbook>',
        "0012",
      ],
      [
        "inline-foreign-bound-y",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" x:id="r1" y:id="r2" xmlns:y="urn:other"/>' +
          "</sheets></workbook>",
        "0012",
      ],
      [
        "xml-id-and-single-fallback",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" xml:id="r2" x:id="r1"/></sheets></workbook>',
        "0012",
      ],
      [
        "foreign-bound-r-and-single-fallback",
        `<workbook xmlns="${mainNs}" xmlns:r="urn:other"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="r2" x:id="r1"/></sheets></workbook>',
        "0012",
      ],
      [
        "declared-transitional-before-distinct-fallbacks",
        `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="r1" x:id="r2" y:id="r3"/></sheets></workbook>',
        "0012",
      ],
      [
        "declared-transitional-after-distinct-fallbacks",
        `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" y:id="r3" x:id="r2" r:id="r1"/></sheets></workbook>',
        "0012",
      ],
      [
        "declared-strict-inline-after-distinct-fallbacks",
        `<workbook xmlns="${mainNs}"><sheets><sheet name="Students" sheetId="1"` +
          ` x:id="r2" y:id="r3" s:id="r1" xmlns:s="${strictDocNs}"/></sheets></workbook>`,
        "0012",
      ],
      [
        "undeclared-r-before-distinct-fallbacks",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="r1" x:id="r2" y:id="r3"/></sheets></workbook>',
        "0012",
      ],
      [
        "undeclared-r-after-distinct-fallbacks",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" y:id="r3" x:id="r2" r:id="r1"/></sheets></workbook>',
        "0012",
      ],
      [
        "unqualified-id-before-distinct-fallbacks",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" id="r2" x:id="r1" y:id="r3"/></sheets></workbook>',
        "9988",
      ],
      [
        "unqualified-id-after-distinct-fallbacks",
        `<workbook xmlns="${mainNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" y:id="r3" x:id="r1" id="r2"/></sheets></workbook>',
        "9988",
      ],
    ];
    for (const [label, workbookXml, expected] of okCases) {
      const parsed = await read(makeAliasBook(workbookXml), `${label}.xlsx`);
      expect(parsed.rows[0].studentId).toBe(expected);
    }

    for (const xml of [
      '<workbook><sheets><sheet x:id="r1" y:id="r2"/></sheets></workbook>',
      '<workbook><sheets><sheet y:id="r2" x:id="r1"/></sheets></workbook>',
    ]) {
      expect(() => Array.from(scanXmlElements(xml, ["sheet"], true))).toThrow(
        /malformed worksheet XML/,
      );
    }
    for (const [xml, expectedId] of [
      ['<workbook><sheets><sheet x:id="r1" y:id="r1"/></sheets></workbook>', "r1"],
      ['<workbook><sheets><sheet x:id="r2" y:id="r3" r:id="r1"/></sheets></workbook>', "r1"],
      ['<workbook><sheets><sheet x:id="r2" y:id="r3" id="r1"/></sheets></workbook>', "r1"],
      [
        `<workbook xmlns:r="${docNs}"><sheets>` +
          '<sheet x:id="r2" y:id="r3" r:id="r1"/></sheets></workbook>',
        "r1",
      ],
      [
        '<workbook xmlns:ext="urn:other"><sheets>' +
          '<sheet ext:id="r2" x:id="r1"/></sheets></workbook>',
        "r1",
      ],
    ] as const) {
      const scanned = Array.from(scanXmlElements(xml, ["sheet"], true));
      expect(scanned[0].attributes?.id).toBe(expectedId);
    }
  });

  it("rejects unbound prefixes on selected worksheet and relationship attrs", async () => {
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const makeSheet = (rows: string, rootAttrs = ` xmlns="${mainNs}"`) =>
      `<worksheet${rootAttrs}><sheetData>${rows}</sheetData></worksheet>`;
    const makeBook = (overrides: Record<string, string>, bare = false) =>
      zip({
        "xl/workbook.xml": bare
          ? '<workbook><sheets><sheet name="Students" id="r1"/></sheets></workbook>'
          : `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
            '<sheet name="Students" sheetId="1" r:id="r1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": bare
          ? '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/>' +
            '<Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>'
          : `<Relationships xmlns="${packageNs}">` +
            `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
            `<Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
            "</Relationships>",
        "xl/sharedStrings.xml": bare
          ? "<sst><si><t>0012</t></si></sst>"
          : `<sst xmlns="${mainNs}"><si><t>0012</t></si></sst>`,
        "xl/worksheets/sheet1.xml": makeSheet(
          `${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          bare ? "" : ` xmlns="${mainNs}"`,
        ),
        "xl/worksheets/sheet2.xml": makeSheet(
          `${header}<row r="2">${inline("A2", "9999")}${inline("B2", "Shadow")}</row>`,
          bare ? "" : ` xmlns="${mainNs}"`,
        ),
        ...overrides,
      });

    for (const bare of [false, true]) {
      const rootAttrs = bare ? "" : ` xmlns="${mainNs}"`;
      const nsPrefix = bare ? "bare" : "ns";
      const rejectSheets: readonly [string, string][] = [
        [
          "unbound-cell-t",
          makeSheet(
            `${header}<row r="2"><c r="A2" x:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            rootAttrs,
          ),
        ],
        [
          "unbound-cell-r",
          makeSheet(
            `${header}<row r="2"><c x:r="C2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            rootAttrs,
          ),
        ],
        [
          "unbound-cell-t-with-bare-t",
          makeSheet(
            `${header}<row r="2"><c r="A2" t="s" x:t="n"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            rootAttrs,
          ),
        ],
        [
          "unbound-cell-r-with-bare-r",
          makeSheet(
            `${header}<row r="2"><c r="A2" x:r="C2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            rootAttrs,
          ),
        ],
        [
          "unbound-self-closing-cell-t",
          makeSheet(
            `${header}<row r="2"><c r="A2" x:t="s"/>${inline("B2", "Ana")}</row>`,
            rootAttrs,
          ),
        ],
        [
          "restored-unbound-cell-t-after-sibling",
          makeSheet(
            `${header}<row r="2"><c xmlns:x="urn:ext" x:t="s" r="C2"/>` +
              `<c r="A2" x:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            rootAttrs,
          ),
        ],
        [
          "restored-unbound-cell-r-after-row",
          makeSheet(
            `${header}<row r="2" xmlns:x="urn:ext"><c x:r="C2" t="s"><v>0</v></c>` +
              `${inline("B2", "Ana")}</row><row r="3"><c x:r="C3" t="s"><v>0</v></c></row>`,
            rootAttrs,
          ),
        ],
        [
          "explicit-unbound-cell-t",
          makeSheet(
            `${header}<row r="2"><c xmlns:x="" r="A2" x:t="s"><v>0</v></c>` +
              `${inline("B2", "Ana")}</row>`,
            `${rootAttrs} xmlns:x="urn:ext"`,
          ),
        ],
        [
          "unbound-row-r",
          makeSheet(
            `${header}<row x:r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            rootAttrs,
          ),
        ],
        [
          "unbound-row-r-with-bare-r",
          makeSheet(
            `${header}<row r="2" x:r="9"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            rootAttrs,
          ),
        ],
        [
          "unbound-self-closing-row-r",
          makeSheet(
            `${header}<row x:r="2"/><row r="3"><c r="A3" t="s"><v>0</v></c></row>`,
            rootAttrs,
          ),
        ],
        [
          "explicit-unbound-row-r",
          makeSheet(
            `${header}<row xmlns:x="" x:r="2"><c r="A2" t="s"><v>0</v></c></row>`,
            `${rootAttrs} xmlns:x="urn:ext"`,
          ),
        ],
      ];
      for (const [label, sheetXml] of rejectSheets) {
        const bytes = makeBook({ "xl/worksheets/sheet1.xml": sheetXml }, bare);
        await expect(read(bytes, `${nsPrefix}-${label}.xlsx`)).rejects.toThrow(
          /malformed worksheet XML/,
        );
      }

      const relRoot = bare ? "<Relationships>" : `<Relationships xmlns="${packageNs}">`;
      for (const [label, relsXml] of [
        [
          "unbound-rel-id",
          `${relRoot}<Relationship x:Id="r1" Target="worksheets/sheet1.xml"/>` +
            '<Relationship Id="r1" Target="worksheets/sheet2.xml"/></Relationships>',
        ],
        [
          "unbound-rel-target",
          `${relRoot}<Relationship Id="r1" x:Target="worksheets/sheet1.xml"/>` +
            '<Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>',
        ],
        [
          "unbound-rel-target-mode",
          `${relRoot}<Relationship Id="r1" Target="worksheets/sheet1.xml"` +
            ' x:TargetMode="External"/></Relationships>',
        ],
      ] as const) {
        await expect(
          read(
            makeBook({ "xl/_rels/workbook.xml.rels": relsXml }, bare),
            `${nsPrefix}-${label}.xlsx`,
          ),
        ).rejects.toThrow(/malformed worksheet XML/);
      }
    }

    const okCases: readonly [string, Record<string, string>, boolean, string, string[]][] = [
      ["ordinary-ns", {}, false, "0012", ["0012", "Ana"]],
      ["ordinary-bare", {}, true, "0012", ["0012", "Ana"]],
      [
        "declared-foreign-cell-t",
        {
          "xl/worksheets/sheet1.xml": makeSheet(
            `${header}<row r="2"><c r="A2" x:t="s" xmlns:x="urn:ext"><v>0</v></c>` +
              `${inline("B2", "Ana")}</row>`,
          ),
        },
        false,
        "0",
        ["0", "Ana"],
      ],
      [
        "declared-foreign-cell-r-and-row-r",
        {
          "xl/worksheets/sheet1.xml": makeSheet(
            `${header}<row x:r="9" xmlns:x="urn:ext"><c x:r="C2" t="s"><v>0</v></c>` +
              `${inline("B2", "Ana")}</row>`,
          ),
        },
        false,
        "0012",
        ["0012", "Ana"],
      ],
      [
        "bare-declared-foreign-cell-t-and-r",
        {
          "xl/worksheets/sheet1.xml": makeSheet(
            `${header}<row x:r="9"><c x:r="C2" x:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            ' xmlns:x="urn:ext"',
          ),
        },
        true,
        "0",
        ["0", "Ana"],
      ],
      [
        "xml-prefix-and-xmlns-decl-names",
        {
          "xl/worksheets/sheet1.xml": makeSheet(
            `${header}<row xml:r="9" xmlns:r="urn:ext" xmlns:t="urn:ext" r="2">` +
              `<c xml:r="C2" xml:t="n" r="A2" t="s" x:note="ok"><v>0</v></c>` +
              `${inline("B2", "Ana")}</row>`,
          ),
        },
        false,
        "0012",
        ["0012", "Ana"],
      ],
      [
        "ignored-subtrees-and-declared-rel-extensions",
        {
          "xl/_rels/workbook.xml.rels":
            `<Relationships xmlns="${packageNs}" xmlns:ext="urn:ext">` +
            '<ext:Relationship x:Id="r1" x:Target="worksheets/sheet2.xml"' +
            ' x:TargetMode="External"/>' +
            `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"` +
            ' ext:Id="r2" ext:Target="worksheets/sheet2.xml" ext:TargetMode="External"/>' +
            "</Relationships>",
          "xl/worksheets/sheet1.xml":
            `<worksheet xmlns="${mainNs}" xmlns:ext="urn:ext">` +
            '<extLst><ext uri="{1}"><sheetData><row x:r="2"><c x:r="C2" x:t="s"/></row>' +
            "</sheetData></ext></extLst>" +
            '<sheetData><ext:row x:r="2"><c x:r="C2" x:t="s"/></ext:row>' +
            `${header}<row r="2"><ext:c x:r="C2" x:t="s"><v>0</v></ext:c>` +
            `<c xmlns="urn:ext" x:r="C2" x:t="s"><v>0</v></c>` +
            `<c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row></sheetData></worksheet>`,
        },
        false,
        "0012",
        ["0012", "Ana"],
      ],
      [
        "existing-undeclared-sheet-id-compat",
        {
          "xl/workbook.xml":
            `<workbook xmlns="${mainNs}"><sheets>` +
            '<sheet name="Students" sheetId="1" x:id="r1"/></sheets></workbook>',
        },
        false,
        "0012",
        ["0012", "Ana"],
      ],
    ];
    for (const [label, overrides, bare, expectedId, expectedRow] of okCases) {
      const parsed = await read(makeBook(overrides, bare), `${label}.xlsx`);
      expect(parsed.rows[0].studentId).toBe(expectedId);
      expect(parsed.book.sheets[0].rows[1]).toEqual(expectedRow);
    }

    const genericScan = Array.from(
      scanXmlElements('<row x:r="2"><c x:r="C2" x:t="s"><v>0</v></c></row>', ["c"], true),
    );
    expect(genericScan[0].attributes).toMatchObject({ "x:r": "C2", "x:t": "s" });
  });

  it("enforces XML comment and PI lexical rules across inline and shared strings", async () => {
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const makeTextBook = (mode: "inline" | "shared", text: string) =>
      mode === "inline"
        ? workbook("", `${header}<row r="2">${inline("A2", text)}${inline("B2", "Ana")}</row>`, "")
        : workbook(
            "",
            `${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            `<si><t>${text}</t></si>`,
          );

    const healthyCases: readonly [string, string, string][] = [
      ["plain", "0012", "0012"],
      ["good-comment", "00<!--ok-->12", "0012"],
      ["empty-comment", "00<!---->12", "0012"],
      ["single-hyphen-comment", "00<!-- -a- -->12", "0012"],
      ["named-pi-with-data", "00<?pi ok?>12", "0012"],
      ["named-pi-empty", "00<?pi?>12", "0012"],
      ["xml-stylesheet-pi", '00<?xml-stylesheet type="text/xsl" href="a.xsl"?>12', "0012"],
      ["cdata-literal-markup", "00<![CDATA[<!--bad--!><??>]]>12", "00<!--bad--!><??>12"],
    ];
    for (const mode of ["inline", "shared"] as const) {
      for (const [label, text, expected] of healthyCases) {
        const parsed = await read(makeTextBook(mode, text), `${label}-${mode}.xlsx`);
        expect(parsed.rows[0].studentId).toBe(expected);
      }
    }

    const faultCases: readonly [string, string][] = [
      ["comment-double-hyphen-bang", "00<!--bad--!>12<!--ok-->34"],
      ["comment-interior-double-hyphen", "00<!--a--b-->12"],
      ["comment-trailing-triple-hyphen", "00<!--a--->12"],
      ["comment-short-delimiter", "00<!--->12"],
      ["pi-empty-target", "00<??>12"],
      ["pi-leading-space", "00<? pi ?>12"],
      ["pi-digit-start", "00<?1pi?>12"],
      ["pi-colon-target", "00<?a:b?>12"],
      ["pi-invalid-delim-bang", "00<?pi!?>12"],
      ["pi-invalid-delim-qmark", "00<?pi?x?>12"],
      ["pi-xml-decl-in-text", '00<?xml version="1.0"?>12'],
      ["pi-reserved-uppercase-xml", "00<?XML ok?>12"],
    ];
    for (const mode of ["inline", "shared"] as const) {
      for (const [label, text] of faultCases) {
        await expect(read(makeTextBook(mode, text), `${label}-${mode}.xlsx`)).rejects.toThrow(
          /malformed worksheet XML/,
        );
      }
      for (const [label, text] of [
        ["restored-plain", "0012"],
        ["restored-comment", "00<!--ok-->12"],
        ["restored-pi", "00<?pi ok?>12"],
      ] as const) {
        expect(
          (await read(makeTextBook(mode, text), `${label}-${mode}.xlsx`)).rows[0].studentId,
        ).toBe("0012");
      }
    }

    const makeDeclBook = (sheetXml: string) =>
      zip({
        "xl/workbook.xml":
          '<?xml version="1.0" encoding="UTF-8"?>' +
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="r1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          "</Relationships>",
        "xl/worksheets/sheet1.xml": sheetXml,
      });
    const okSheet = worksheet(
      `${header}<row r="2">${inline("A2", "0012")}${inline("B2", "Ana")}</row>`,
    );
    expect(
      (
        await read(
          makeDeclBook(`<?xml version="1.0" encoding="UTF-8"?><?pi ok?>${okSheet}`),
          "decl-ok.xlsx",
        )
      ).rows[0].studentId,
    ).toBe("0012");

    for (const [label, badSheet] of [
      ["xml-decl-empty", `<?xml?>${okSheet}`],
      ["xml-decl-uppercase", `<?XML version="1.0"?>${okSheet}`],
      ["xml-decl-duplicate", `<?xml version="1.0"?><?xml version="1.0"?>${okSheet}`],
      ["comment-bad-before-root", `<!--bad--!><!--ok-->${okSheet}`],
      ["pi-empty-before-root", `<??>${okSheet}`],
    ] as const) {
      await expect(read(makeDeclBook(badSheet), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }

    for (const malformed of [
      `<!--bad--!>${"x".repeat(256)}<!--ok-->`,
      `<??>${"x".repeat(256)}`,
      `<?a:b?>${"x".repeat(256)}`,
    ]) {
      const metrics: XmlScanMetrics = { steps: 0 };
      expect(() =>
        Array.from(scanXmlElements(`<r>${malformed}</r>`, ["r"], false, metrics)),
      ).toThrow(/malformed worksheet XML/);
      expect(metrics.steps).toBeLessThanOrEqual(32);
    }
    const boundedXml = '<?xml version="1.0"?><sheetData><!-- ok --><?pi ok?><row/></sheetData>';
    const boundedMetrics: XmlScanMetrics = { steps: 0 };
    expect(Array.from(scanXmlElements(boundedXml, ["row"], false, boundedMetrics))).toHaveLength(1);
    expect(boundedMetrics.steps).toBeLessThanOrEqual(boundedXml.length);
  });

  it("rejects SpreadsheetML core-qualified cell r/t and row r while keeping foreign extensions and sheet id aliases", async () => {
    const strictMainNs = "http://purl.oclc.org/ooxml/spreadsheetml/main";
    const strictDocNs = "http://purl.oclc.org/ooxml/officeDocument/relationships";
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const makeSheet = (rows: string, rootAttrs = ` xmlns="${mainNs}"`) =>
      `<worksheet${rootAttrs}><sheetData>${rows}</sheetData></worksheet>`;
    const makeBook = (overrides: Record<string, string>) =>
      zip({
        "xl/workbook.xml":
          `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
          '<sheet name="Students" sheetId="1" r:id="r1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels":
          `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
          "</Relationships>",
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}"><si><t>0012</t></si></sst>`,
        "xl/worksheets/sheet1.xml": makeSheet(
          `${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
        ...overrides,
      });

    const coreRejectCases: readonly [string, string][] = [
      [
        "transitional-cell-t-shared",
        makeSheet(
          `${header}<row r="2"><c r="A2" x:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:x="${mainNs}"`,
        ),
      ],
      [
        "strict-cell-t-shared",
        makeSheet(
          `${header}<row r="2"><c r="A2" x:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:x="${strictMainNs}"`,
        ),
      ],
      [
        "strict-root-prefixed-cell-t",
        `<s:worksheet xmlns:s="${strictMainNs}"><s:sheetData>` +
          `<s:row r="1"><s:c r="A1" t="inlineStr"><s:is><s:t>Student ID</s:t></s:is></s:c>` +
          `<s:c r="B1" t="inlineStr"><s:is><s:t>Name</s:t></s:is></s:c></s:row>` +
          `<s:row r="2"><s:c r="A2" s:t="s"><s:v>0</s:v></s:c>` +
          `<s:c r="B2" t="inlineStr"><s:is><s:t>Ana</s:t></s:is></s:c></s:row>` +
          "</s:sheetData></s:worksheet>",
      ],
      [
        "transitional-cell-t-inline-after-attr",
        makeSheet(
          `${header}<row r="2"><c r="A2" x:t="inlineStr" xmlns:x="${mainNs}"><is><t>0012</t></is></c>${inline("B2", "Ana")}</row>`,
        ),
      ],
      [
        "transitional-cell-r-and-bare-r",
        makeSheet(
          `${header}<row r="2"><c r="A2" x:r="C2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:x="${mainNs}"`,
        ),
      ],
      [
        "strict-cell-r-self-closing",
        makeSheet(
          `${header}<row r="2"><c x:r="C2"/><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:x="${strictMainNs}"`,
        ),
      ],
      [
        "transitional-row-r",
        makeSheet(
          `${header}<row x:r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:x="${mainNs}"`,
        ),
      ],
      [
        "strict-row-r-self-closing",
        makeSheet(
          `${header}<row x:r="2"/><row r="3"><c r="A3" t="s"><v>0</v></c>${inline("B3", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:x="${strictMainNs}"`,
        ),
      ],
      [
        "bare-root-core-cell-t",
        makeSheet(
          `${header}<row r="2"><c r="A2" x:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns:x="${mainNs}"`,
        ),
      ],
      [
        "restored-core-cell-t-after-foreign-sibling",
        makeSheet(
          `${header}<row r="2"><c xmlns:x="urn:ext" r="C2" x:t="s"/>` +
            `<c r="A2" x:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:x="${mainNs}"`,
        ),
      ],
      [
        "restored-core-row-r-after-foreign-row",
        makeSheet(
          `${header}<row r="2" xmlns:x="urn:ext" x:r="9"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>` +
            `<row x:r="3"><c r="A3" t="s"><v>0</v></c>${inline("B3", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:x="${strictMainNs}"`,
        ),
      ],
    ];
    for (const [label, sheetXml] of coreRejectCases) {
      await expect(
        read(makeBook({ "xl/worksheets/sheet1.xml": sheetXml }), `${label}.xlsx`),
      ).rejects.toThrow(/malformed worksheet XML/);
    }

    const okCases: readonly [string, Record<string, string>, string][] = [
      [
        "declared-foreign-cell-t-shared",
        {
          "xl/worksheets/sheet1.xml": makeSheet(
            `${header}<row r="2"><c r="A2" x:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            ` xmlns="${mainNs}" xmlns:x="urn:ext"`,
          ),
        },
        "0",
      ],
      [
        "shadowed-to-foreign-cell-t",
        {
          "xl/worksheets/sheet1.xml": makeSheet(
            `${header}<row r="2"><c xmlns:x="urn:ext" r="A2" x:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            ` xmlns="${mainNs}" xmlns:x="${mainNs}"`,
          ),
        },
        "0",
      ],
      [
        "restored-foreign-after-core-sibling",
        {
          "xl/worksheets/sheet1.xml": makeSheet(
            `${header}<row r="2"><c xmlns:x="${mainNs}" r="C2"/>` +
              `<c r="A2" x:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
            ` xmlns="${mainNs}" xmlns:x="urn:ext"`,
          ),
        },
        "0",
      ],
      [
        "non-selected-core-attrs-and-foreign-subtrees",
        {
          "xl/worksheets/sheet1.xml":
            `<worksheet xmlns="${mainNs}" xmlns:x="${mainNs}" xmlns:ext="urn:ext">` +
            '<extLst><ext uri="{1}"><sheetData><row x:r="2"><c x:r="A2" x:t="s"/></row></sheetData></ext></extLst>' +
            `<sheetData>${header}<row r="2" x:spans="1:2"><ext:c x:r="C2" x:t="s"><v>0</v></ext:c>` +
            `<c r="A2" t="s" x:note="ok"><v>0</v></c>${inline("B2", "Ana")}</row></sheetData></worksheet>`,
        },
        "0012",
      ],
      [
        "sheet-id-aliases-preserved",
        {
          "xl/workbook.xml":
            `<workbook xmlns="${mainNs}" xmlns:s="${strictDocNs}"><sheets>` +
            '<sheet name="Students" sheetId="1" s:id="r1"/></sheets></workbook>',
        },
        "0012",
      ],
    ];
    for (const [label, overrides, expected] of okCases) {
      expect((await read(makeBook(overrides), `${label}.xlsx`)).rows[0].studentId).toBe(expected);
    }
  });

  it("rejects unsupported explicit cell types while preserving supported types and foreign extensions", async () => {
    const strictMainNs = "http://purl.oclc.org/ooxml/spreadsheetml/main";
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const makeSheet = (rows: string, rootAttrs = ` xmlns="${mainNs}"`) =>
      `<worksheet${rootAttrs}><sheetData>${rows}</sheetData></worksheet>`;
    const makeBook = (sheetXml: string, bare = false) =>
      zip({
        "xl/workbook.xml": bare
          ? '<workbook><sheets><sheet name="Students" id="r1"/></sheets></workbook>'
          : `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
            '<sheet name="Students" sheetId="1" r:id="r1"/></sheets></workbook>',
        "xl/_rels/workbook.xml.rels": bare
          ? '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>'
          : `<Relationships xmlns="${packageNs}">` +
            `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
            "</Relationships>",
        "xl/sharedStrings.xml": bare
          ? "<sst><si><t>0012</t></si></sst>"
          : `<sst xmlns="${mainNs}"><si><t>0012</t></si></sst>`,
        "xl/worksheets/sheet1.xml": sheetXml,
      });
    const makeStrictSheet = (cellA2: string, extraCells = "") =>
      `<s:worksheet xmlns:s="${strictMainNs}"><s:sheetData>` +
      `<s:row r="1"><s:c r="A1" t="inlineStr"><s:is><s:t>Student ID</s:t></s:is></s:c>` +
      `<s:c r="B1" t="inlineStr"><s:is><s:t>Name</s:t></s:is></s:c></s:row>` +
      `<s:row r="2">${cellA2}<s:c r="B2" t="inlineStr"><s:is><s:t>Ana</s:t></s:is></s:c>${extraCells}</s:row>` +
      "</s:sheetData></s:worksheet>";

    const rejectCases: readonly [string, string, boolean][] = [
      [
        "space-trailing",
        makeSheet(`${header}<row r="2"><c r="A2" t="s "><v>0</v></c>${inline("B2", "Ana")}</row>`),
        false,
      ],
      [
        "space-leading",
        makeSheet(`${header}<row r="2"><c r="A2" t=" s"><v>0</v></c>${inline("B2", "Ana")}</row>`),
        false,
      ],
      [
        "space-entity",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="s&#32;"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
        false,
      ],
      [
        "tab-entity",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="s&#9;"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
        false,
      ],
      [
        "blank",
        makeSheet(`${header}<row r="2"><c r="A2" t=""><v>0</v></c>${inline("B2", "Ana")}</row>`),
        false,
      ],
      [
        "whitespace-only",
        makeSheet(`${header}<row r="2"><c r="A2" t=" "><v>0</v></c>${inline("B2", "Ana")}</row>`),
        false,
      ],
      [
        "upper-S",
        makeSheet(`${header}<row r="2"><c r="A2" t="S"><v>0</v></c>${inline("B2", "Ana")}</row>`),
        false,
      ],
      [
        "upper-N",
        makeSheet(`${header}<row r="2"><c r="A2" t="N"><v>0</v></c>${inline("B2", "Ana")}</row>`),
        false,
      ],
      [
        "upper-B",
        makeSheet(`${header}<row r="2"><c r="A2" t="B"><v>1</v></c>${inline("B2", "Ana")}</row>`),
        false,
      ],
      [
        "upper-D",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="D"><v>2026-01-15</v></c>${inline("B2", "Ana")}</row>`,
        ),
        false,
      ],
      [
        "upper-E",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="E"><v>#N/A</v></c>${inline("B2", "Ana")}</row>`,
        ),
        false,
      ],
      [
        "upper-STR",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="STR"><v>0012</v></c>${inline("B2", "Ana")}</row>`,
        ),
        false,
      ],
      [
        "mixed-InlineStr",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="InlineStr"><is><t>0012</t></is></c>${inline("B2", "Ana")}</row>`,
        ),
        false,
      ],
      [
        "unknown",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="unknown"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
        false,
      ],
      [
        "prototype-name",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="toString"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
        false,
      ],
      [
        "self-closing-unknown",
        makeSheet(`${header}<row r="2"><c r="A2" t="unknown"/>${inline("B2", "Ana")}</row>`),
        false,
      ],
      [
        "self-closing-blank-in-blank-row",
        makeSheet(
          `${header}<row r="2"><c r="A2" t=""/></row>` +
            `<row r="3"><c r="A3" t="s"><v>0</v></c>${inline("B3", "Ana")}</row>`,
        ),
        false,
      ],
      [
        "beyond-max-cols-empty-invalid-t",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}` +
            '<c r="GT2" t="unknown"/></row>',
        ),
        false,
      ],
      [
        "foreign-t-with-invalid-bare-t",
        makeSheet(
          `${header}<row r="2"><c r="A2" ext:t="s" t="s "><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:ext="urn:ext"`,
        ),
        false,
      ],
      ["strict-prefixed-space-t", makeStrictSheet('<s:c r="A2" t="s "><s:v>0</s:v></s:c>'), false],
      [
        "bare-unnamespaced-unknown-t",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="unknown"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          "",
        ),
        true,
      ],
      [
        "date-cell-with-inline-body",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}` +
            '<c r="C2" t="d"><is><t>2026-01-15</t></is></c></row>',
        ),
        false,
      ],
      [
        "numeric-cell-with-inline-body",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="n"><is><t>0012</t></is></c>${inline("B2", "Ana")}</row>`,
        ),
        false,
      ],
    ];
    for (const [label, sheetXml, bare] of rejectCases) {
      await expect(read(makeBook(sheetXml, bare), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }

    const okSingleCases: readonly [string, string, boolean, string][] = [
      [
        "shared",
        makeSheet(`${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`),
        false,
        "0012",
      ],
      [
        "shared-entity-decoded",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="&#115;"><v>0</v></c>${inline("B2", "Ana")}</row>`,
        ),
        false,
        "0012",
      ],
      [
        "numeric",
        makeSheet(`${header}<row r="2"><c r="A2" t="n"><v>0</v></c>${inline("B2", "Ana")}</row>`),
        false,
        "0",
      ],
      [
        "omitted",
        makeSheet(`${header}<row r="2"><c r="A2"><v>0</v></c>${inline("B2", "Ana")}</row>`),
        false,
        "0",
      ],
      [
        "foreign-t-s",
        makeSheet(
          `${header}<row r="2"><c r="A2" ext:t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:ext="urn:ext"`,
        ),
        false,
        "0",
      ],
      [
        "foreign-t-unknown",
        makeSheet(
          `${header}<row r="2"><c r="A2" ext:t="unknown"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:ext="urn:ext"`,
        ),
        false,
        "0",
      ],
      [
        "foreign-t-unknown-with-valid-bare-s",
        makeSheet(
          `${header}<row r="2"><c r="A2" ext:t="unknown" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          ` xmlns="${mainNs}" xmlns:ext="urn:ext"`,
        ),
        false,
        "0012",
      ],
      [
        "foreign-subtrees-with-unknown-t",
        `<worksheet xmlns="${mainNs}" xmlns:ext="urn:ext">` +
          '<extLst><ext uri="{1}"><sheetData><row r="2"><c r="A2" t="unknown"><v>0</v></c></row></sheetData></ext></extLst>' +
          `<sheetData>${header}<row r="2"><ext:c r="A2" t="unknown"><v>0</v></ext:c>` +
          `<c xmlns="urn:ext" r="A2" t="unknown"><v>0</v></c>` +
          `<c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row></sheetData></worksheet>`,
        false,
        "0012",
      ],
      [
        "beyond-max-cols-empty-valid-t",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}<c r="GT2" t="s"/></row>`,
        ),
        false,
        "0012",
      ],
      [
        "restored-transitional",
        makeSheet(`${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`),
        false,
        "0012",
      ],
      ["restored-strict", makeStrictSheet('<s:c r="A2" t="s"><s:v>0</s:v></s:c>'), false, "0012"],
      [
        "restored-bare",
        makeSheet(
          `${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
          "",
        ),
        true,
        "0012",
      ],
    ];
    for (const [label, sheetXml, bare, expected] of okSingleCases) {
      expect((await read(makeBook(sheetXml, bare), `${label}.xlsx`)).rows[0].studentId).toBe(
        expected,
      );
    }

    const supportedTypesSheet = makeSheet(
      `${header}<row r="2">` +
        '<c r="A2" t="s"><v>0</v></c>' +
        `${inline("B2", "Ana")}` +
        '<c r="C2" t="str"><f>"00"&amp;"12"</f><v>0012</v></c>' +
        '<c r="D2" t="b"><v>1</v></c>' +
        '<c r="E2" t="b"><v>0</v></c>' +
        '<c r="F2" t="b"/>' +
        '<c r="G2" t="e"><f>1/0</f><v>#DIV/0!</v></c>' +
        '<c r="H2" t="e"/>' +
        '<c r="I2" t="d"><v>2026-01-15</v></c>' +
        '<c r="J2" t="d"><v> 2026-01-15T08:30:00Z </v></c>' +
        '<c r="K2" t="d"/>' +
        '<c r="L2" t="n"><v>260001.0</v></c>' +
        '<c r="M2"><v>2.60002E5</v></c>' +
        '<c r="N2" t="inlineStr"/>' +
        '<c r="O2" t="str"/>' +
        '<c r="P2" t="s"/>' +
        "</row>",
    );
    const supported = await read(makeBook(supportedTypesSheet), "supported-types.xlsx");
    expect(supported.rows[0].studentId).toBe("0012");
    expect(supported.book.sheets[0].rows[1]).toEqual([
      "0012",
      "Ana",
      "0012",
      "TRUE",
      "FALSE",
      "",
      "",
      "",
      "2026-01-15",
      "2026-01-15T08:30:00Z",
      "",
      "260001",
      "260002",
      "",
      "",
      "",
    ]);

    const strictDate = await read(
      makeBook(
        makeStrictSheet(
          '<s:c r="A2" t="s"><s:v>0</s:v></s:c>',
          '<s:c r="C2" t="d"><s:v>2026-01-15</s:v></s:c>',
        ),
      ),
      "strict-date.xlsx",
    );
    expect(strictDate.book.sheets[0].rows[1]).toEqual(["0012", "Ana", "2026-01-15"]);

    await expect(
      read(
        makeBook(
          makeSheet(
            `${header}<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}` +
              '<c r="GT2" t="s"><v>0</v></c></row>',
          ),
        ),
        "beyond-max-cols-nonempty-valid-t.xlsx",
      ),
    ).rejects.toThrow(/Keep roster columns within the first 201 columns/);

    const genericScan = Array.from(
      scanXmlElements('<row><c r="A2" t="unknown"><v>0</v></c></row>', ["c"], true),
    );
    expect(genericScan[0].attributes).toMatchObject({ r: "A2", t: "unknown" });
  });

  it("rejects package-core qualified Relationship Id/Target/TargetMode while preserving External/Internal, foreign extensions, and legacy sheet IDs", async () => {
    const strictDocNs = "http://purl.oclc.org/ooxml/officeDocument/relationships";
    const header = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const sheetOne = worksheet(
      `${header}<row r="2">${inline("A2", "9001")}${inline("B2", "External Target")}</row>`,
    );
    const sheetTwo = worksheet(
      `${header}<row r="2">${inline("A2", "0012")}${inline("B2", "Ana")}</row>`,
    );
    const defaultWorkbook =
      `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets>` +
      '<sheet name="ExternalRoster" sheetId="1" r:id="r1"/>' +
      '<sheet name="LocalRoster" sheetId="2" r:id="r2"/>' +
      "</sheets></workbook>";
    const makeBook = (relsXml: string, workbookXml = defaultWorkbook) =>
      zip({
        "xl/workbook.xml": workbookXml,
        "xl/_rels/workbook.xml.rels": relsXml,
        "xl/worksheets/sheet1.xml": sheetOne,
        "xl/worksheets/sheet2.xml": sheetTwo,
      });

    // Control: bare TargetMode="External" skips local sheet1 and loads only sheet2.
    const externalControl = await read(
      makeBook(
        `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml" TargetMode="External"/>` +
          `<Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ),
      "bare-external-control.xlsx",
    );
    expect(externalControl.book.sheets.map((s) => s.name)).toEqual(["LocalRoster"]);
    expect(externalControl.rows[0].studentId).toBe("0012");

    for (const mode of ["External ", "external", "unknown", ""]) {
      const rels =
        `<Relationships xmlns="${packageNs}">` +
        `<Relationship Id="r1" Target="worksheets/sheet1.xml" TargetMode="${mode}"/>` +
        '<Relationship Id="r2" Target="worksheets/sheet2.xml"/>' +
        "</Relationships>";
      await expect(read(makeBook(rels), "ambiguous-mode.xlsx")).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }

    // Reject ambiguous package-core qualified Id, Target, and TargetMode across package variants.
    const rejectCases: readonly [string, string][] = [
      [
        "default-ns-p-targetmode-external",
        `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml" p:TargetMode="External"/>` +
          `<Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ],
      [
        "default-ns-p-targetmode-internal",
        `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml" p:TargetMode="Internal"/>` +
          `<Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ],
      [
        "default-ns-bare-and-p-targetmode",
        `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml" TargetMode="Internal" p:TargetMode="External"/>` +
          `<Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ],
      [
        "default-ns-p-id",
        `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}">` +
          `<Relationship p:Id="r1" Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="r2" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ],
      [
        "default-ns-bare-and-p-id",
        `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}">` +
          `<Relationship Id="r2" p:Id="r1" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ],
      [
        "default-ns-p-target",
        `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}">` +
          `<Relationship Id="r1" p:Target="worksheets/sheet1.xml"/>` +
          `<Relationship Id="r2" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ],
      [
        "default-ns-bare-and-p-target",
        `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}">` +
          `<Relationship Id="r2" Target="worksheets/sheet2.xml" p:Target="worksheets/sheet1.xml"/>` +
          "</Relationships>",
      ],
      [
        "prefixed-root-p-targetmode-external",
        `<p:Relationships xmlns:p="${packageNs}">` +
          `<p:Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml" p:TargetMode="External"/>` +
          `<p:Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</p:Relationships>",
      ],
      [
        "prefixed-root-p-id-and-target",
        `<p:Relationships xmlns:p="${packageNs}">` +
          `<p:Relationship p:Id="r2" p:Target="worksheets/sheet2.xml"/>` +
          "</p:Relationships>",
      ],
      [
        "inline-xmlns-after-p-targetmode",
        `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Target="worksheets/sheet1.xml" p:TargetMode="External" xmlns:p="${packageNs}"/>` +
          `<Relationship Id="r2" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ],
      [
        "open-close-relationship-p-targetmode",
        `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}">` +
          `<Relationship Id="r1" Target="worksheets/sheet1.xml" p:TargetMode="External"></Relationship>` +
          `<Relationship Id="r2" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ],
      [
        "bare-root-p-targetmode-external",
        `<Relationships xmlns:p="${packageNs}">` +
          `<Relationship Id="r1" Target="worksheets/sheet1.xml" p:TargetMode="External"/>` +
          `<Relationship Id="r2" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ],
      [
        "restored-package-prefix-after-foreign-sibling",
        `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}">` +
          '<Relationship xmlns:p="urn:ext" Id="r2" Target="worksheets/sheet2.xml" p:TargetMode="External"/>' +
          '<Relationship Id="r1" Target="worksheets/sheet1.xml" p:TargetMode="External"/>' +
          "</Relationships>",
      ],
    ];
    for (const [label, relsXml] of rejectCases) {
      await expect(read(makeBook(relsXml), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }

    // Restored bare TargetMode="Internal" loads both distinct local roster sheets across variants.
    for (const [label, relsXml] of [
      [
        "restored-internal-default-ns",
        `<Relationships xmlns="${packageNs}">` +
          `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml" TargetMode="Internal"/>` +
          `<Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</Relationships>",
      ],
      [
        "restored-internal-prefixed-root",
        `<p:Relationships xmlns:p="${packageNs}">` +
          `<p:Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml" TargetMode="Internal"/>` +
          `<p:Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
          "</p:Relationships>",
      ],
    ] as const) {
      const restored = await read(makeBook(relsXml), `${label}.xlsx`);
      expect(restored.book.sheets.map((s) => s.name)).toEqual(["ExternalRoster", "LocalRoster"]);
      expect(restored.book.sheets[0].rows[1]).toEqual(["9001", "External Target"]);
      expect(restored.book.sheets[1].rows[1]).toEqual(["0012", "Ana"]);
    }

    // Real foreign extensions, shadowed prefixes, foreign subtrees, and non-selected package attrs stay valid.
    for (const [label, relsXml] of [
      [
        "real-foreign-ext-attrs",
        `<Relationships xmlns="${packageNs}" xmlns:ext="urn:ext">` +
          `<Relationship Id="r1" Target="worksheets/sheet1.xml" TargetMode="External" ext:TargetMode="Internal"/>` +
          `<Relationship Id="r2" Target="worksheets/sheet2.xml" ext:Id="r1" ext:Target="worksheets/sheet1.xml" ext:TargetMode="External"/>` +
          "</Relationships>",
      ],
      [
        "shadowed-p-to-foreign-and-non-selected-core",
        `<Relationships xmlns="${packageNs}" xmlns:p="${packageNs}" xmlns:ext="urn:ext">` +
          '<ext:Relationship p:Id="r1" p:Target="worksheets/sheet1.xml" p:TargetMode="External"/>' +
          `<Relationship Id="r1" Target="worksheets/sheet1.xml" TargetMode="External" p:note="ok"/>` +
          '<Relationship xmlns:p="urn:ext" Id="r2" Target="worksheets/sheet2.xml" p:TargetMode="External"/>' +
          "</Relationships>",
      ],
    ] as const) {
      const parsed = await read(makeBook(relsXml), `${label}.xlsx`);
      expect(parsed.book.sheets.map((s) => s.name)).toEqual(["LocalRoster"]);
      expect(parsed.rows[0].studentId).toBe("0012");
    }

    // Preserve bare and valid legacy sheet ID behaviors.
    const bareRels =
      '<Relationships><Relationship Id="r1" Target="worksheets/sheet1.xml" TargetMode="External"/>' +
      '<Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>';
    const bareWb =
      '<workbook><sheets><sheet name="ExternalRoster" id="r1"/><sheet name="LocalRoster" id="r2"/></sheets></workbook>';
    const bareParsed = await read(makeBook(bareRels, bareWb), "bare-legacy-sheet-id.xlsx");
    expect(bareParsed.book.sheets.map((s) => s.name)).toEqual(["LocalRoster"]);
    expect(bareParsed.rows[0].studentId).toBe("0012");

    const stdRels =
      `<Relationships xmlns="${packageNs}">` +
      `<Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
      "</Relationships>";
    for (const [label, wbXml] of [
      [
        "legacy-undeclared-r-id",
        `<workbook xmlns="${mainNs}"><sheets><sheet name="LocalRoster" sheetId="1" r:id="r2"/></sheets></workbook>`,
      ],
      [
        "legacy-undeclared-x-id",
        `<workbook xmlns="${mainNs}"><sheets><sheet name="LocalRoster" sheetId="1" x:id="r2"/></sheets></workbook>`,
      ],
      [
        "strict-s-id",
        `<workbook xmlns="${mainNs}" xmlns:s="${strictDocNs}"><sheets><sheet name="LocalRoster" sheetId="1" s:id="r2"/></sheets></workbook>`,
      ],
    ] as const) {
      const parsed = await read(makeBook(stdRels, wbXml), `${label}.xlsx`);
      expect(parsed.book.sheets.map((s) => s.name)).toEqual(["LocalRoster"]);
      expect(parsed.rows[0].studentId).toBe("0012");
    }
  });

  it("rejects ambiguous core sheet identifiers and unresolved internal references while preserving External skipping, foreign extensions, legacy IDs, and positional fallback", async () => {
    const strictMainNs = "http://purl.oclc.org/ooxml/spreadsheetml/main";
    const strictDocNs = "http://purl.oclc.org/ooxml/officeDocument/relationships";
    const hdr = `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>`;
    const s1 = worksheet(`${hdr}<row r="2">${inline("A2", "9001")}${inline("B2", "First")}</row>`);
    const s2 = worksheet(`${hdr}<row r="2">${inline("A2", "0012")}${inline("B2", "Ana")}</row>`);
    const stdRels =
      `<Relationships xmlns="${packageNs}">` +
      `<Relationship Id="r1" Type="${docNs}/worksheet" Target="worksheets/sheet1.xml"/>` +
      `<Relationship Id="r2" Type="${docNs}/worksheet" Target="worksheets/sheet2.xml"/>` +
      "</Relationships>";
    const wb = (sheets: string, attrs = `xmlns="${mainNs}" xmlns:r="${docNs}"`) =>
      `<workbook ${attrs}><sheets>${sheets}</sheets></workbook>`;
    const makeBook = (
      workbookXml: string,
      relsXml: string | null = stdRels,
      sheets: Record<string, string> = {
        "xl/worksheets/sheet1.xml": s1,
        "xl/worksheets/sheet2.xml": s2,
      },
    ) =>
      zip({
        "xl/workbook.xml": workbookXml,
        ...(relsXml === null ? {} : { "xl/_rels/workbook.xml.rels": relsXml }),
        ...sheets,
      });
    const mAttrs = `xmlns="${mainNs}" xmlns:m="${mainNs}" xmlns:r="${docNs}"`;
    const pAttrs = `xmlns="${mainNs}" xmlns:p="${packageNs}" xmlns:r="${docNs}"`;
    const s2Tag = '<sheet name="Second" sheetId="2" r:id="r2"/>';

    const rejectCases: readonly [string, string, (string | null)?, Record<string, string>?][] = [
      ["spreadsheetml-m-id", wb(`<sheet name="First" sheetId="1" m:id="r1"/>${s2Tag}`, mAttrs)],
      [
        "strict-spreadsheetml-m-id",
        wb(
          `<sheet name="First" sheetId="1" m:id="r1"/>${s2Tag}`,
          `xmlns="${mainNs}" xmlns:m="${strictMainNs}" xmlns:r="${docNs}"`,
        ),
      ],
      [
        "prefixed-strict-s-id",
        `<s:workbook xmlns:s="${strictMainNs}" xmlns:r="${strictDocNs}"><s:sheets><s:sheet name="First" sheetId="1" s:id="r1"/><s:sheet name="Second" sheetId="2" r:id="r2"/></s:sheets></s:workbook>`,
      ],
      [
        "inline-m-id",
        wb(`<sheet name="First" sheetId="1" m:id="r1" xmlns:m="${mainNs}"/>${s2Tag}`),
      ],
      [
        "bare-root-m-id",
        wb('<sheet name="First" m:id="r1"/><sheet name="Second" id="r2"/>', `xmlns:m="${mainNs}"`),
      ],
      [
        "restored-m-id-after-shadowed",
        wb(
          '<sheet name="First" sheetId="1" xmlns:m="urn:ext" m:id="r2" r:id="r1"/><sheet name="Second" sheetId="2" m:id="r2" r:id="r2"/>',
          mAttrs,
        ),
      ],
      [
        "m-id-with-valid-r-id",
        wb(`<sheet name="First" sheetId="1" r:id="r1" m:id="r2"/>${s2Tag}`, mAttrs),
      ],
      ["package-rels-p-id", wb(`<sheet name="First" sheetId="1" p:id="r1"/>${s2Tag}`, pAttrs)],
      [
        "package-rels-p-id-with-r-id",
        wb(`<sheet name="First" sheetId="1" p:id="r2" r:id="r1"/>${s2Tag}`, pAttrs),
      ],
      [
        "bare-id-with-declared-r-id",
        wb(`<sheet name="First" sheetId="1" id="r2" r:id="r1"/>${s2Tag}`),
      ],
      [
        "same-bare-id-with-declared-r-id",
        wb(`<sheet name="First" sheetId="1" id="r1" r:id="r1"/>${s2Tag}`),
      ],
      [
        "bare-id-with-undeclared-r-id",
        wb(`<sheet name="First" sheetId="1" id="r2" r:id="r1"/>${s2Tag}`, `xmlns="${mainNs}"`),
      ],
      ["core-m-name", wb(`<sheet m:name="First" sheetId="1" r:id="r1"/>${s2Tag}`, mAttrs)],
      ["unbound-x-name", wb(`<sheet x:name="First" sheetId="1" r:id="r1"/>${s2Tag}`)],
      ["core-m-sheetId", wb(`<sheet name="First" m:sheetId="1" r:id="r1"/>${s2Tag}`, mAttrs)],
      ["unbound-x-sheetId", wb(`<sheet name="First" x:sheetId="1" r:id="r1"/>${s2Tag}`)],
      ["missing-rel-id", wb(`<sheet name="First" sheetId="1"/>${s2Tag}`)],
      ["empty-rel-id", wb(`<sheet name="First" sheetId="1" r:id=""/>${s2Tag}`)],
      [
        "foreign-only-ext-id",
        wb(
          `<sheet name="First" sheetId="1" ext:id="r1"/>${s2Tag}`,
          `xmlns="${mainNs}" xmlns:ext="urn:ext" xmlns:r="${docNs}"`,
        ),
      ],
      ["dangling-rel-id", wb(`<sheet name="First" sheetId="1" r:id="rMissing"/>${s2Tag}`)],
      [
        "internal-rel-missing-target",
        wb(`<sheet name="First" sheetId="1" r:id="r1"/>${s2Tag}`),
        `<Relationships xmlns="${packageNs}"><Relationship Id="r1"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>`,
      ],
      [
        "external-rel-missing-target",
        wb(`<sheet name="First" sheetId="1" r:id="r1"/>${s2Tag}`),
        `<Relationships xmlns="${packageNs}"><Relationship Id="r1" TargetMode="External"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/></Relationships>`,
      ],
      [
        "internal-rel-missing-entry",
        wb(`<sheet name="First" sheetId="1" r:id="r1"/>${s2Tag}`),
        stdRels,
        { "xl/worksheets/sheet2.xml": s2 },
      ],
      [
        "positional-missing-sheet1",
        wb('<sheet name="First"/><sheet name="Second"/>', `xmlns="${mainNs}"`),
        null,
        { "xl/worksheets/sheet2.xml": s2 },
      ],
    ];
    for (const [label, workbookXml, relsXml, sheets] of rejectCases) {
      await expect(read(makeBook(workbookXml, relsXml, sheets), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }
    for (const xml of [
      `<workbook xmlns:m="${mainNs}"><sheets><sheet m:id="r1"/></sheets></workbook>`,
      `<workbook xmlns:r="${docNs}"><sheets><sheet id="r2" r:id="r1"/></sheets></workbook>`,
    ]) {
      expect(() => Array.from(scanXmlElements(xml, ["sheet"], true))).toThrow(
        /malformed worksheet XML/,
      );
    }

    const okCases: readonly [string, string, (string | null)?, string[]?, string?][] = [
      [
        "external-skip-with-unreferenced-rel",
        wb(`<sheet name="External" sheetId="1" r:id="r1"/>${s2Tag}`),
        `<Relationships xmlns="${packageNs}"><Relationship Id="r1" Target="worksheets/sheet1.xml" TargetMode="External"/><Relationship Id="r2" Target="worksheets/sheet2.xml"/><Relationship Id="r3" Target="styles.xml"/></Relationships>`,
        ["Second"],
        "0012",
      ],
      [
        "foreign-extensions-and-xml-id",
        wb(
          `<sheet name="First" sheetId="1" ext:id="r2" ext:name="Fake" ext:sheetId="9" xml:id="r2" r:id="r1"/>${s2Tag}`,
          `xmlns="${mainNs}" xmlns:ext="urn:ext" xmlns:r="${docNs}"`,
        ),
      ],
      [
        "shadowed-core-and-non-selected-core",
        wb(
          '<sheet name="First" sheetId="1" xmlns:m="urn:ext" m:id="r2" m:name="Fake" m:sheetId="9" r:id="r1"/><sheet name="Second" sheetId="2" m:note="ok" r:id="r2"/>',
          mAttrs,
        ),
      ],
      [
        "foreign-r-with-bare-id",
        wb(
          '<sheet name="First" sheetId="1" r:id="r2" id="r1"/><sheet name="Second" sheetId="2" id="r2"/>',
          `xmlns="${mainNs}" xmlns:r="urn:other"`,
        ),
      ],
      [
        "legacy-bare-and-undeclared-x-id",
        wb('<sheet name="First" id="r1"/><sheet name="Second" x:id="r2"/>', `xmlns="${mainNs}"`),
      ],
      [
        "legacy-undeclared-r-id",
        wb(`<sheet name="First" sheetId="1" r:id="r1"/>${s2Tag}`, `xmlns="${mainNs}"`),
      ],
      [
        "strict-rel-id",
        wb(
          '<sheet name="First" sheetId="1" s:id="r1"/><sheet name="Second" sheetId="2" s:id="r2"/>',
          `xmlns="${mainNs}" xmlns:s="${strictDocNs}"`,
        ),
      ],
      [
        "positional-fallback-bare",
        wb('<sheet name="First"/><sheet name="Second"/>', `xmlns="${mainNs}"`),
        null,
      ],
      [
        "positional-fallback-with-r-id",
        wb(`<sheet name="First" sheetId="1" r:id="r1"/>${s2Tag}`),
        null,
      ],
    ];
    for (const [
      label,
      workbookXml,
      relsXml,
      expectedSheets = ["First", "Second"],
      expectedId = "9001",
    ] of okCases) {
      const parsed = await read(makeBook(workbookXml, relsXml), `${label}.xlsx`);
      expect(parsed.book.sheets.map((s) => s.name)).toEqual(expectedSheets);
      expect(parsed.rows[0].studentId).toBe(expectedId);
    }
  });

  it("rejects illegal reserved xml/xmlns bindings at declaration ingestion while preserving legal xml bindings, core aliases, and foreign extensions", async () => {
    const strictMainNs = "http://purl.oclc.org/ooxml/spreadsheetml/main";
    const xmlNs = "http://www.w3.org/XML/1998/namespace";
    const xmlnsNs = "http://www.w3.org/2000/xmlns/";
    const sheetXml = worksheet(
      `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
        `<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
    );
    const stdWb = `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets><sheet name="Roster" sheetId="1" r:id="r1"/></sheets></workbook>`;
    const stdRels = `<Relationships xmlns="${packageNs}"><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>`;
    const makeBook = (
      sharedStringsXml: string,
      overrides: Partial<Record<"wb" | "rels" | "sheet", string>> = {},
    ) =>
      zip({
        "xl/workbook.xml": overrides.wb ?? stdWb,
        "xl/_rels/workbook.xml.rels": overrides.rels ?? stdRels,
        "xl/sharedStrings.xml": sharedStringsXml,
        "xl/worksheets/sheet1.xml": overrides.sheet ?? sheetXml,
      });

    const rejectSsts: readonly [string, string][] = [
      [
        "sst-xml-bound-spreadsheetml",
        `<sst xmlns="${mainNs}" xmlns:xml="${mainNs}"><xml:si><t>0012</t></xml:si><si><t>9999</t></si></sst>`,
      ],
      [
        "sst-xml-bound-strict-spreadsheetml",
        `<sst xmlns="${strictMainNs}" xmlns:xml="${strictMainNs}"><xml:si><t>0012</t></xml:si><si><t>9999</t></si></sst>`,
      ],
      [
        "sst-xml-bound-foreign",
        `<sst xmlns="${mainNs}" xmlns:xml="urn:ext"><si><t>0012</t></si></sst>`,
      ],
      [
        "sst-xml-bound-xmlns-uri",
        `<sst xmlns="${mainNs}" xmlns:xml="${xmlnsNs}"><si><t>0012</t></si></sst>`,
      ],
      ["sst-xml-undeclared", `<sst xmlns="${mainNs}" xmlns:xml=""><si><t>0012</t></si></sst>`],
      [
        "sst-hostile-xml-rebinding-on-child",
        `<sst xmlns="${mainNs}" xmlns:xml="${xmlNs}"><si xmlns:xml="${mainNs}"><t>0012</t></si></sst>`,
      ],
      [
        "sst-hostile-xml-rebinding-inside-si",
        `<sst xmlns="${mainNs}" xmlns:xml="${xmlNs}"><si><t xmlns:xml="urn:ext">0012</t></si></sst>`,
      ],
      [
        "sst-xmlns-prefix-xmlns-uri",
        `<sst xmlns="${mainNs}" xmlns:xmlns="${xmlnsNs}"><si><t>0012</t></si></sst>`,
      ],
      [
        "sst-xmlns-prefix-main-uri",
        `<sst xmlns="${mainNs}" xmlns:xmlns="${mainNs}"><si><t>0012</t></si></sst>`,
      ],
      [
        "sst-xmlns-prefix-xml-uri",
        `<sst xmlns="${mainNs}" xmlns:xmlns="${xmlNs}"><si><t>0012</t></si></sst>`,
      ],
      [
        "sst-xmlns-prefix-empty",
        `<sst xmlns="${mainNs}" xmlns:xmlns=""><si><t>0012</t></si></sst>`,
      ],
      [
        "sst-alias-to-xml-uri",
        `<sst xmlns="${mainNs}" xmlns:x="${xmlNs}"><si><t>0012</t></si></sst>`,
      ],
      [
        "sst-entity-alias-to-xml-uri",
        `<sst xmlns="${mainNs}" xmlns:x="http://www.w3.org/XML/1998/namespac&#x65;"><si><t>0012</t></si></sst>`,
      ],
      [
        "sst-child-rebind-alias-to-xml-uri",
        `<sst xmlns="${mainNs}" xmlns:m="${mainNs}"><m:si xmlns:m="${xmlNs}"><t>0012</t></m:si></sst>`,
      ],
      [
        "sst-alias-to-xmlns-uri",
        `<sst xmlns="${mainNs}" xmlns:x="${xmlnsNs}"><si><t>0012</t></si></sst>`,
      ],
      [
        "sst-entity-alias-to-xmlns-uri",
        `<sst xmlns="${mainNs}" xmlns:x="http://www.w3.org/2000/xmln&#x73;/"><si><t>0012</t></si></sst>`,
      ],
      ["sst-default-xml-uri", `<sst xmlns="${mainNs}"><si xmlns="${xmlNs}"><t>0012</t></si></sst>`],
      [
        "sst-default-xmlns-uri",
        `<sst xmlns="${mainNs}"><si xmlns="${xmlnsNs}"><t>0012</t></si></sst>`,
      ],
      ["sst-root-default-xml-uri", `<sst xmlns="${xmlNs}"><si><t>0012</t></si></sst>`],
      ["sst-root-default-xmlns-uri", `<sst xmlns="${xmlnsNs}"><si><t>0012</t></si></sst>`],
      [
        "sst-xmlns-prefixed-element",
        `<sst xmlns="${mainNs}"><xmlns:si><t>0012</t></xmlns:si><si><t>9999</t></si></sst>`,
      ],
    ];
    for (const [label, sstXml] of rejectSsts) {
      await expect(read(makeBook(sstXml), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }

    const okSst = `<sst xmlns="${mainNs}"><si><t>0012</t></si></sst>`;
    for (const [label, overrides] of [
      [
        "workbook-hostile-xml-binding",
        {
          wb: `<workbook xmlns="${mainNs}" xmlns:r="${docNs}" xmlns:xml="${mainNs}"><sheets><sheet name="Roster" sheetId="1" r:id="r1"/></sheets></workbook>`,
        },
      ],
      [
        "rels-default-xmlns-uri",
        {
          rels: `<Relationships xmlns="${packageNs}"><Relationship xmlns="${xmlnsNs}" Id="r1" Target="worksheets/sheet1.xml"/></Relationships>`,
        },
      ],
      [
        "sheet-alias-xml-uri",
        {
          sheet: `<worksheet xmlns="${mainNs}" xmlns:x="${xmlNs}"><sheetData><row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row><row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row></sheetData></worksheet>`,
        },
      ],
    ] as const) {
      await expect(read(makeBook(okSst, overrides), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }
    for (const xml of [
      `<sst xmlns:xml="${mainNs}"><xml:si><t>0012</t></xml:si></sst>`,
      `<sst xmlns:xmlns="${xmlnsNs}"><si/></sst>`,
      `<sst xmlns="${xmlNs}"><si/></sst>`,
      `<sst xmlns:a="${xmlnsNs}"><si/></sst>`,
      `<sst><xmlns:si/></sst>`,
    ]) {
      expect(() => Array.from(scanXmlElements(xml, ["si"], false))).toThrow(
        /malformed worksheet XML/,
      );
    }

    const okCases: readonly [string, string, string][] = [
      [
        "legal-xml-binding-preserving-0012",
        `<sst xmlns="${mainNs}" xmlns:xml="${xmlNs}"><si><t xml:space="preserve">0012</t></si><si><t>9999</t></si></sst>`,
        "0012",
      ],
      [
        "legal-xml-binding-with-xml-prefixed-foreign-si",
        `<sst xmlns="${mainNs}" xmlns:xml="${xmlNs}"><xml:si><t>0012</t></xml:si><si><t>9999</t></si></sst>`,
        "9999",
      ],
      [
        "ordinary-core-alias-transitional",
        `<sst xmlns="${mainNs}" xmlns:x="${mainNs}"><x:si><t>0012</t></x:si><si><t>9999</t></si></sst>`,
        "0012",
      ],
      [
        "ordinary-core-alias-strict",
        `<sst xmlns="${strictMainNs}" xmlns:x="${strictMainNs}"><x:si><x:t>0012</x:t></x:si><si><t>9999</t></si></sst>`,
        "0012",
      ],
      [
        "true-foreign-extension-yielding-9999",
        `<sst xmlns="${mainNs}" xmlns:ext="urn:ext"><ext:si><t>0012</t></ext:si><si><t>9999</t></si></sst>`,
        "9999",
      ],
      [
        "shadowed-core-alias-as-foreign-yielding-9999",
        `<sst xmlns="${mainNs}" xmlns:x="${mainNs}"><x:si xmlns:x="urn:ext"><t>0012</t></x:si><si><t>9999</t></si></sst>`,
        "9999",
      ],
    ];
    for (const [label, sstXml, expectedId] of okCases) {
      const parsed = await read(makeBook(sstXml), `${label}.xlsx`);
      expect(parsed.rows[0].studentId).toBe(expectedId);
    }
  });

  it("rejects core rich-text <r> runs without exactly one direct core <t> in shared strings", async () => {
    const strictMainNs = "http://purl.oclc.org/ooxml/spreadsheetml/main";
    const sheetXml = worksheet(
      `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
        `<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}</row>`,
    );
    const stdWb = `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets><sheet name="Roster" sheetId="1" r:id="r1"/></sheets></workbook>`;
    const stdRels = `<Relationships xmlns="${packageNs}"><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>`;
    const makeSstBook = (sharedStringsXml: string) =>
      zip({
        "xl/workbook.xml": stdWb,
        "xl/_rels/workbook.xml.rels": stdRels,
        "xl/sharedStrings.xml": sharedStringsXml,
        "xl/worksheets/sheet1.xml": sheetXml,
      });

    const malformedRuns: readonly [string, string][] = [
      ["sst-empty-self-closing-r", `<sst xmlns="${mainNs}"><si><r/><r><t>12</t></r></si></sst>`],
      ["sst-empty-paired-r", `<sst xmlns="${mainNs}"><si><r></r><r><t>12</t></r></si></sst>`],
      [
        "sst-r-rpr-only-missing-t",
        `<sst xmlns="${mainNs}"><si><r><rPr><b/></rPr></r><r><t>12</t></r></si></sst>`,
      ],
      [
        "sst-r-misplaced-t-in-rpr",
        `<sst xmlns="${mainNs}"><si><r><rPr><t>00</t></rPr></r><r><t>12</t></r></si></sst>`,
      ],
      [
        "sst-r-foreign-t-only",
        `<sst xmlns="${mainNs}" xmlns:ext="urn:ext"><si><r><ext:t>00</ext:t></r><r><t>12</t></r></si></sst>`,
      ],
      [
        "sst-r-multiple-direct-t",
        `<sst xmlns="${mainNs}"><si><r><t>00</t><t>12</t></r></si></sst>`,
      ],
      [
        "sst-strict-r-missing-t",
        `<sst xmlns="${strictMainNs}" xmlns:x="${strictMainNs}"><x:si><x:r><x:rPr><x:t>00</x:t></x:rPr></x:r><x:r><x:t>12</x:t></x:r></x:si></sst>`,
      ],
    ];
    for (const [label, sstXml] of malformedRuns) {
      await expect(read(makeSstBook(sstXml), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }
  });

  it("rejects core rich-text <r> runs without exactly one direct core <t> in inline strings", async () => {
    const strictMainNs = "http://purl.oclc.org/ooxml/spreadsheetml/main";
    const stdWb = `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets><sheet name="Roster" sheetId="1" r:id="r1"/></sheets></workbook>`;
    const stdRels = `<Relationships xmlns="${packageNs}"><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>`;
    const makeInlineBook = (sheetXml: string) =>
      zip({
        "xl/workbook.xml": stdWb,
        "xl/_rels/workbook.xml.rels": stdRels,
        "xl/worksheets/sheet1.xml": sheetXml,
      });
    const wrapInline = (isBody: string, extraNs = "") =>
      `<worksheet xmlns="${mainNs}"${extraNs}><sheetData>` +
      `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}</row>` +
      `<row r="2"><c r="A2" t="inlineStr"><is>${isBody}</is></c>${inline("B2", "Ana")}</row>` +
      `</sheetData></worksheet>`;

    const malformedRuns: readonly [string, string][] = [
      ["inline-empty-self-closing-r", wrapInline("<r/><r><t>12</t></r>")],
      ["inline-empty-paired-r", wrapInline("<r></r><r><t>12</t></r>")],
      ["inline-r-rpr-only-missing-t", wrapInline("<r><rPr><b/></rPr></r><r><t>12</t></r>")],
      ["inline-r-misplaced-t-in-rpr", wrapInline("<r><rPr><t>00</t></rPr></r><r><t>12</t></r>")],
      [
        "inline-r-foreign-t-only",
        wrapInline("<r><ext:t>00</ext:t></r><r><t>12</t></r>", ' xmlns:ext="urn:ext"'),
      ],
      ["inline-r-multiple-direct-t", wrapInline("<r><t>00</t><t>12</t></r>")],
      [
        "inline-strict-r-missing-t",
        `<worksheet xmlns="${strictMainNs}" xmlns:x="${strictMainNs}"><sheetData>` +
          `<row r="1"><c r="A1" t="inlineStr"><is><t>Student ID</t></is></c><c r="B1" t="inlineStr"><is><t>Name</t></is></c></row>` +
          `<row r="2"><c r="A2" t="inlineStr"><x:is><x:r><x:rPr><x:t>00</x:t></x:rPr></x:r><x:r><x:t>12</x:t></x:r></x:is></c>` +
          `<c r="B2" t="inlineStr"><is><t>Ana</t></is></c></row>` +
          `</sheetData></worksheet>`,
      ],
    ];
    for (const [label, sheetXml] of malformedRuns) {
      await expect(read(makeInlineBook(sheetXml), `${label}.xlsx`)).rejects.toThrow(
        /malformed worksheet XML/,
      );
    }
  });

  it("preserves empty <r><t/></r>, <rPr> formatting, foreign <ext:r>, and <rPh> exclusions in shared and inline strings", async () => {
    const stdWb = `<workbook xmlns="${mainNs}" xmlns:r="${docNs}"><sheets><sheet name="Roster" sheetId="1" r:id="r1"/></sheets></workbook>`;
    const stdRels = `<Relationships xmlns="${packageNs}"><Relationship Id="r1" Target="worksheets/sheet1.xml"/></Relationships>`;
    const validFragments: readonly [string, string, string][] = [
      ["empty-self-closing-t-run", "<r><t/></r><r><t>0012</t></r>", "0012"],
      ["empty-paired-t-run", "<r><t></t></r><r><t>0012</t></r>", "0012"],
      ["rpr-formatting-run", "<r><rPr><b/></rPr><t>0012</t></r>", "0012"],
      [
        "foreign-ext-r-ignored",
        "<ext:r/><ext:r><rPr><t>99</t></rPr></ext:r><r><t>0012</t></r>",
        "0012",
      ],
      [
        "rph-phonetic-excluded",
        '<r><rPr><b/></rPr><t>00</t></r><r><t>12</t></r><rPh sb="0" eb="2"><t>99</t></rPh>',
        "0012",
      ],
    ];

    for (const [label, fragment, expectedId] of validFragments) {
      const sstBook = zip({
        "xl/workbook.xml": stdWb,
        "xl/_rels/workbook.xml.rels": stdRels,
        "xl/sharedStrings.xml": `<sst xmlns="${mainNs}" xmlns:ext="urn:ext"><si>${fragment}</si><si><r><t/></r></si></sst>`,
        "xl/worksheets/sheet1.xml": worksheet(
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}${inline("C1", "Middle Name")}</row>` +
            `<row r="2"><c r="A2" t="s"><v>0</v></c>${inline("B2", "Ana")}<c r="C2" t="s"><v>1</v></c></row>`,
        ),
      });
      const sstParsed = await read(sstBook, `sst-${label}.xlsx`);
      expect(sstParsed.rows[0].studentId).toBe(expectedId);
      expect(sstParsed.rows[0].name).toBe("Ana");
      expect(sstParsed.book.sheets[0].rows[1][2]).toBe("");

      const inlineBook = zip({
        "xl/workbook.xml": stdWb,
        "xl/_rels/workbook.xml.rels": stdRels,
        "xl/worksheets/sheet1.xml":
          `<worksheet xmlns="${mainNs}" xmlns:ext="urn:ext"><sheetData>` +
          `<row r="1">${inline("A1", "Student ID")}${inline("B1", "Name")}${inline("C1", "Middle Name")}</row>` +
          `<row r="2"><c r="A2" t="inlineStr"><is>${fragment}</is></c>${inline("B2", "Ana")}` +
          `<c r="C2" t="inlineStr"><is><r><t></t></r></is></c></row>` +
          `</sheetData></worksheet>`,
      });
      const inlineParsed = await read(inlineBook, `inline-${label}.xlsx`);
      expect(inlineParsed.rows[0].studentId).toBe(expectedId);
      expect(inlineParsed.rows[0].name).toBe("Ana");
      expect(inlineParsed.book.sheets[0].rows[1][2]).toBe("");
    }
  });
});
