import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { readSheet } from "read-excel-file/node";
import { describe, expect, it } from "vitest";
import {
  classifyOrderImport,
  createOrderImportIdentityKey,
  parseOrderImportRows,
  parseRublesToKopecks,
} from "../../src/features/persistent-procurement/lib/order-import";
import { parseCsvText } from "../../src/features/persistent-procurement/lib/order-import-file";

const headers = [
  "externalOrderId", "orderNumber", "orderDate", "currency", "payerName", "payerInn", "payerKpp",
  "payerAddress", "payerEmail", "payerNote", "itemPosition", "itemName", "quantity",
  "unit", "unitPriceRub", "supplierName", "supplierSku", "shippingEta",
];

function row(overrides: Record<string, string> = {}) {
  const values: Record<string, string> = {
    externalOrderId: "ERP-1001",
    orderNumber: "TEST-1001",
    orderDate: "",
    currency: "RUB",
    payerName: "Тестовая компания",
    payerInn: "1234567890",
    payerKpp: "123456789",
    payerAddress: "Тестовый адрес",
    payerEmail: "buyer@example.test",
    payerNote: "",
    itemPosition: "1",
    itemName: "Тестовый товар",
    quantity: "3",
    unit: "шт",
    unitPriceRub: "12,50",
    supplierName: "",
    supplierSku: "",
    shippingEta: "",
    ...overrides,
  };
  return headers.map((header) => values[header] ?? "");
}

const organizationId = "11111111-1111-4111-8111-111111111111";

describe("source order import normalization", () => {
  it("groups repeated external order IDs and calculates immutable amount snapshots", () => {
    const result = parseOrderImportRows([
      headers,
      row(),
      row({ itemPosition: "2", itemName: "Вторая позиция", quantity: "2", unitPriceRub: "10.00" }),
    ]);

    expect(result.issues).toEqual([]);
    expect(result.sourceRowCount).toBe(2);
    expect(result.orders).toHaveLength(1);
    expect(result.orders[0]).toMatchObject({
      externalId: "ERP-1001",
      number: "TEST-1001",
      currency: "RUB",
      totalKopecks: 5750,
      items: [
        { position: 1, quantity: 3, unitPriceKopecks: 1250, lineTotalKopecks: 3750 },
        { position: 2, quantity: 2, unitPriceKopecks: 1000, lineTotalKopecks: 2000 },
      ],
    });
    expect(result.orders[0].payloadHash).toMatch(/^[a-f0-9]{64}$/);
  });

  it("allows an item without a price and defaults an empty currency to RUB", () => {
    const result = parseOrderImportRows([
      headers,
      row({ currency: "", unitPriceRub: "" }),
    ]);
    expect(result.issues).toEqual([]);
    expect(result.orders[0].currency).toBe("RUB");
    expect(result.orders[0].sourceOrderDate).toBeNull();
    expect(result.orders[0].totalKopecks).toBe(0);
    expect(result.orders[0].items[0].unitPriceKopecks).toBeNull();
    expect(result.orders[0].items[0].lineTotalKopecks).toBeNull();
  });

  it("rejects unknown currency, invalid quantities and repeated item positions", () => {
    const invalidValues = parseOrderImportRows([headers, row({ currency: "USD", quantity: "1.5" })]);
    expect(invalidValues.issues.map((issue) => issue.field)).toEqual(expect.arrayContaining(["currency", "quantity"]));

    const duplicatePosition = parseOrderImportRows([headers, row(), row({ itemPosition: "1" })]);
    expect(duplicatePosition.issues).toContainEqual(expect.objectContaining({ field: "itemPosition" }));
  });

  it("normalizes an optional source order date and rejects invalid or inconsistent dates", () => {
    const valid = parseOrderImportRows([headers, row({ orderDate: "2026-12-10" })]);
    expect(valid.issues).toEqual([]);
    expect(valid.orders[0].sourceOrderDate?.toISOString()).toBe("2026-12-10T00:00:00.000Z");

    const invalid = parseOrderImportRows([headers, row({ orderDate: "31.12.2026" })]);
    expect(invalid.issues).toContainEqual(expect.objectContaining({ field: "orderDate" }));

    const invalidCalendarDate = parseOrderImportRows([headers, row({ orderDate: "2026-02-29" })]);
    expect(invalidCalendarDate.issues).toContainEqual(expect.objectContaining({ field: "orderDate" }));

    const invalidDateCell = [...row()] as unknown[];
    invalidDateCell[headers.indexOf("orderDate")] = new Date(Number.NaN);
    expect(parseOrderImportRows([headers, invalidDateCell]).issues)
      .toContainEqual(expect.objectContaining({ field: "orderDate" }));

    const localDateCell = [...row()] as unknown[];
    localDateCell[headers.indexOf("orderDate")] = new Date(Date.UTC(2026, 11, 10, 0, 0, 0));
    const localDateResult = parseOrderImportRows([headers, localDateCell]);
    expect(localDateResult.issues).toEqual([]);
    expect(localDateResult.orders[0].sourceOrderDate?.toISOString()).toBe("2026-12-10T00:00:00.000Z");

    const inconsistent = parseOrderImportRows([
      headers,
      row({ orderDate: "2026-12-10" }),
      row({ orderDate: "2026-12-11", itemPosition: "2" }),
    ]);
    expect(inconsistent.issues).toContainEqual(expect.objectContaining({ field: "externalOrderId" }));
  });

  it("rejects inconsistent headers across rows belonging to the same external order", () => {
    const result = parseOrderImportRows([
      headers,
      row(),
      row({ itemPosition: "2", payerName: "Другая компания" }),
    ]);
    expect(result.issues).toContainEqual(expect.objectContaining({
      row: 3,
      field: "externalOrderId",
    }));
  });

  it("rejects repeated external IDs with inconsistent order numbers and number reuse", () => {
    const differentNumber = parseOrderImportRows([
      headers,
      row(),
      row({ orderNumber: "TEST-OTHER", itemPosition: "2" }),
    ]);
    expect(differentNumber.issues).toContainEqual(expect.objectContaining({ field: "externalOrderId" }));

    const numberReuse = parseOrderImportRows([
      headers,
      row(),
      row({ externalOrderId: "ERP-1002", itemPosition: "1" }),
    ]);
    expect(numberReuse.issues).toContainEqual(expect.objectContaining({ field: "orderNumber" }));
  });

  it("rejects malformed, empty or oversized tabular input", () => {
    expect(parseOrderImportRows([]).issues.length).toBeGreaterThan(0);
    expect(parseOrderImportRows([headers, []]).issues[0].message).toContain("не содержит непустых строк");
    expect(parseOrderImportRows([headers, ...Array.from({ length: 501 }, () => row())]).issues[0].field).toBe("file");
    expect(parseOrderImportRows([[...headers, "unexpected"], row()]).issues[0].field).toBe("unexpected");
    expect(parseOrderImportRows([headers, [...row(), "unmapped"]]).issues[0].field).toBe("row");
  });

  it("rejects PostgreSQL-incompatible NUL characters in text fields", () => {
    const result = parseOrderImportRows([headers, row({ itemName: "Товар\u0000ошибка" })]);
    expect(result.issues).toContainEqual(expect.objectContaining({ field: "itemName" }));
  });

  it("parses decimal ruble prices exactly to kopecks", () => {
    expect(parseRublesToKopecks("1 234,50")).toBe(123450);
    expect(parseRublesToKopecks("12.3")).toBe(1230);
    expect(parseRublesToKopecks("0")).toBe(0);
    expect(parseRublesToKopecks("-1.00")).toBeNull();
    expect(parseRublesToKopecks("1.001")).toBeNull();
    expect(parseRublesToKopecks("999999999.99")).toBeNull();
  });
});

describe("source order import identity decisions", () => {
  it("creates tenant-scoped stable unique identity keys", () => {
    const first = createOrderImportIdentityKey(organizationId, "ERP-1001");
    expect(first).toBe(`${organizationId}:CSV_XLSX:ERP-1001`);
    expect(createOrderImportIdentityKey(organizationId, "ERP-1001")).toBe(first);
    expect(createOrderImportIdentityKey("22222222-2222-4222-8222-222222222222", "ERP-1001")).not.toBe(first);
  });

  it("skips a byte-for-byte normalized replay and rejects changed source data", () => {
    const parsed = parseOrderImportRows([headers, row()]);
    const order = parsed.orders[0];
    const existing = [{
      number: order.number,
      organizationId,
      externalSource: "CSV_XLSX",
      externalId: order.externalId,
      externalPayloadHash: order.payloadHash,
    }];
    expect(classifyOrderImport(parsed.orders, existing, organizationId)[0].status).toBe("ALREADY_IMPORTED");

    const changed = parseOrderImportRows([headers, row({ quantity: "4" })]).orders;
    expect(classifyOrderImport(changed, existing, organizationId)[0].status).toBe("CONFLICT");
  });

  it("does not reveal or overwrite an order number already owned by another tenant", () => {
    const order = parseOrderImportRows([headers, row()]).orders;
    const existing = [{
      number: "TEST-1001",
      organizationId: "22222222-2222-4222-8222-222222222222",
      externalSource: null,
      externalId: null,
      externalPayloadHash: null,
    }];
    const result = classifyOrderImport(order, existing, organizationId);
    expect(result[0].status).toBe("CONFLICT");
    expect(result[0].message).not.toContain("22222222");
  });

  it("includes the source order date in the idempotency hash", () => {
    const dated = parseOrderImportRows([headers, row({ orderDate: "2026-12-10" })]).orders;
    const undated = parseOrderImportRows([headers, row()]).orders;
    expect(dated[0].payloadHash).not.toBe(undated[0].payloadHash);
  });

  it("uses stable hashes independent of the order in which item rows are supplied", () => {
    const first = parseOrderImportRows([headers, row(), row({ itemPosition: "2", itemName: "Second" })]).orders[0];
    const reversed = parseOrderImportRows([headers, row({ itemPosition: "2", itemName: "Second" }), row()]).orders[0];
    expect(first.payloadHash).toBe(reversed.payloadHash);
  });
});

describe("CSV source order file parser", () => {
  it("supports UTF-8 BOM, semicolon delimiter and quoted separators", () => {
    const rows = parseCsvText("\uFEFFexternalOrderId;orderNumber;itemName\r\nERP-1;ORD-1;\"Труба; ПВХ, DN110\"");
    expect(rows).toEqual([
      ["externalOrderId", "orderNumber", "itemName"],
      ["ERP-1", "ORD-1", "Труба; ПВХ, DN110"],
    ]);
  });

  it("supports quoted newlines and escaped quotes", () => {
    const rows = parseCsvText('externalOrderId,orderNumber,itemName\nERP-1,ORD-1,"Товар, модель ""А""\nвторая строка"');
    expect(rows[1][2]).toBe('Товар, модель "А"\nвторая строка');
  });

  it("rejects an unclosed quoted field", () => {
    expect(() => parseCsvText('a,b\n1,"broken')).toThrow("незакрытое поле");
  });
});


describe("XLSX source order file parser", () => {
  it("reads the first worksheet, including workbooks with inline strings and no sharedStrings.xml", async () => {
    const workbookPath = fileURLToPath(new URL("../fixtures/upstream-order-import-sample.xlsx", import.meta.url));
    const rows = await readSheet(readFileSync(workbookPath));
    const result = parseOrderImportRows(rows);

    expect(result.issues).toEqual([]);
    expect(result.orders).toHaveLength(1);
    expect(result.orders[0]).toMatchObject({
      externalId: "BC-TEST-INGEST-001",
      number: "BC-TEST-ORDER-001",
      sourceOrderDate: new Date("2026-12-10T00:00:00.000Z"),
      totalKopecks: 45700,
      items: [
        { position: 1, unitPriceKopecks: 12550, lineTotalKopecks: 37650 },
        { position: 2, unitPriceKopecks: 4025, lineTotalKopecks: 8050 },
      ],
    });

    const csvPath = fileURLToPath(new URL("../../docs/examples/upstream-order-import-sample.csv", import.meta.url));
    const csvRows = parseCsvText(readFileSync(csvPath, "utf8"));
    const csvResult = parseOrderImportRows(csvRows);
    expect(csvResult.issues).toEqual([]);
    expect(csvResult.orders[0].payloadHash).toBe(result.orders[0].payloadHash);
  });
});
