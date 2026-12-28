import { createHash } from "node:crypto";

export const ORDER_IMPORT_SOURCE = "CSV_XLSX";

export function createOrderImportIdentityKey(organizationId: string, externalId: string): string {
  return `${organizationId}:${ORDER_IMPORT_SOURCE}:${externalId}`;
}
export const MAX_ORDER_IMPORT_ROWS = 500;
export const ORDER_IMPORT_HEADERS = [
  "externalOrderId",
  "orderNumber",
  "orderDate",
  "currency",
  "payerName",
  "payerInn",
  "payerKpp",
  "payerAddress",
  "payerEmail",
  "payerNote",
  "itemPosition",
  "itemName",
  "quantity",
  "unit",
  "unitPriceRub",
  "supplierName",
  "supplierSku",
  "shippingEta",
] as const;

const requiredHeaders = [
  "externalOrderId",
  "orderNumber",
  "payerName",
  "payerInn",
  "payerAddress",
  "itemPosition",
  "itemName",
  "quantity",
  "unit",
] as const;
const MAX_INT32 = 2_147_483_647;

export type OrderImportIssue = {
  row: number;
  field: string;
  message: string;
};

export type ImportedOrderItem = {
  position: number;
  clientName: string;
  quantity: number;
  unit: string;
  unitPriceKopecks: number | null;
  lineTotalKopecks: number | null;
  supplierName: string | null;
  supplierSku: string | null;
  shippingEta: string | null;
};

export type ImportedOrder = {
  externalId: string;
  number: string;
  sourceOrderDate: Date | null;
  currency: "RUB";
  payer: {
    name: string;
    inn: string;
    kpp: string;
    address: string;
    email: string;
    note: string;
  };
  items: ImportedOrderItem[];
  totalKopecks: number;
  payloadHash: string;
};

export type OrderImportParseResult = {
  orders: ImportedOrder[];
  issues: OrderImportIssue[];
  sourceRowCount: number;
};

function cellText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return "";
    return value.toISOString().slice(0, 10);
  }
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" && Number.isFinite(value)) return String(value);
  if (typeof value === "boolean") return value ? "TRUE" : "FALSE";
  return "";
}

function validText(
  value: unknown,
  field: string,
  row: number,
  issues: OrderImportIssue[],
  options: { required?: boolean; max?: number } = {},
): string {
  const text = cellText(value);
  if (options.required && !text) {
    issues.push({ row, field, message: "Обязательное поле не заполнено" });
  }
  if (text.includes("\u0000")) {
    issues.push({ row, field, message: "Поле содержит недопустимый нулевой символ" });
  }
  if (text.length > (options.max ?? 500)) {
    issues.push({ row, field, message: `Максимальная длина — ${options.max ?? 500} символов` });
  }
  return text;
}

function parseSourceOrderDate(value: unknown): Date | null | undefined {
  if (value === null || value === undefined) return null;

  let dateText: string;
  if (value instanceof Date) {
    if (!Number.isFinite(value.getTime())) return undefined;
    dateText = value.toISOString().slice(0, 10);
  } else {
    const text = cellText(value);
    if (!text) return null;
    if (/^\d{4}-\d{2}-\d{2}$/.test(text)) {
      dateText = text;
    } else if (/^\d{4}-\d{2}-\d{2}T/.test(text)) {
      const timestamp = new Date(text);
      if (!Number.isFinite(timestamp.getTime())) return undefined;
      dateText = timestamp.toISOString().slice(0, 10);
    } else {
      return undefined;
    }
  }

  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateText);
  if (!match) return undefined;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) {
    return undefined;
  }
  return date;
}

function positiveInteger(value: unknown): number | null {
  const text = cellText(value);
  if (!/^[1-9]\d{0,9}$/.test(text)) return null;
  const result = Number(text);
  return Number.isSafeInteger(result) && result <= MAX_INT32 ? result : null;
}

export function parseRublesToKopecks(value: unknown): number | null {
  const text = cellText(value).replace(/[\s\u00a0\u202f]/g, "");
  if (!text) return null;
  const match = /^(\d{1,9})(?:[.,](\d{1,2}))?$/.exec(text);
  if (!match) return null;
  // The accepted input has at most nine whole-number digits and two decimals,
  // so integer arithmetic stays well below Number.MAX_SAFE_INTEGER. Avoid BigInt
  // literals because the project targets ES2017.
  const whole = Number(match[1]);
  const fraction = Number((match[2] ?? "").padEnd(2, "0") || "0");
  const result = whole * 100 + fraction;
  return Number.isSafeInteger(result) && result <= MAX_INT32 ? result : null;
}

function canonicalHash(order: Omit<ImportedOrder, "payloadHash">): string {
  return createHash("sha256").update(JSON.stringify({
    externalId: order.externalId,
    number: order.number,
    sourceOrderDate: order.sourceOrderDate?.toISOString() ?? null,
    currency: order.currency,
    payer: order.payer,
    items: [...order.items].sort((a, b) => a.position - b.position),
    totalKopecks: order.totalKopecks,
  }), "utf8").digest("hex");
}

export function parseOrderImportRows(rawRows: unknown): OrderImportParseResult {
  const issues: OrderImportIssue[] = [];
  if (!Array.isArray(rawRows) || rawRows.length < 2) {
    return {
      orders: [],
      issues: [{ row: 1, field: "file", message: "Файл должен содержать заголовки и хотя бы одну строку позиции" }],
      sourceRowCount: 0,
    };
  }
  if (rawRows.length - 1 > MAX_ORDER_IMPORT_ROWS) {
    return {
      orders: [],
      issues: [{ row: MAX_ORDER_IMPORT_ROWS + 2, field: "file", message: `В одном файле допускается не более ${MAX_ORDER_IMPORT_ROWS} строк позиций` }],
      sourceRowCount: rawRows.length - 1,
    };
  }

  const headerRow = rawRows[0];
  if (!Array.isArray(headerRow)) {
    return { orders: [], issues: [{ row: 1, field: "header", message: "Первая строка должна содержать названия столбцов" }], sourceRowCount: 0 };
  }
  if (headerRow.length > 40) {
    return {
      orders: [],
      issues: [{ row: 1, field: "header", message: "В файле допускается не более 40 столбцов" }],
      sourceRowCount: 0,
    };
  }
  const headers = headerRow.map((value) => cellText(value));
  const duplicates = headers.filter((value, index) => value && headers.indexOf(value) !== index);
  for (const duplicate of [...new Set(duplicates)]) {
    issues.push({ row: 1, field: duplicate, message: "Столбец указан более одного раза" });
  }
  for (const required of requiredHeaders) {
    if (!headers.includes(required)) {
      issues.push({ row: 1, field: required, message: "В шаблоне отсутствует обязательный столбец" });
    }
  }
  for (const header of headers) {
    if (header && !ORDER_IMPORT_HEADERS.includes(header as (typeof ORDER_IMPORT_HEADERS)[number])) {
      issues.push({ row: 1, field: header, message: "Неизвестный столбец. Используйте заголовки из шаблона" });
    }
  }
  if (issues.length > 0) return { orders: [], issues, sourceRowCount: 0 };

  const column = new Map(headers.map((header, index) => [header, index]));
  const read = (row: unknown[], key: (typeof ORDER_IMPORT_HEADERS)[number]) => row[column.get(key) ?? -1];
  const groups = new Map<string, Omit<ImportedOrder, "payloadHash">>();
  const orderNumberOwners = new Map<string, string>();
  const sourceRowCount = rawRows.slice(1).filter((row) =>
    !Array.isArray(row) || row.some((value) => cellText(value) !== ""),
  ).length;
  if (sourceRowCount === 0) {
    return {
      orders: [],
      issues: [{ row: 2, field: "file", message: "Файл не содержит непустых строк позиций" }],
      sourceRowCount: 0,
    };
  }

  rawRows.slice(1).forEach((rawRow, index) => {
    const rowNumber = index + 2;
    if (!Array.isArray(rawRow)) {
      issues.push({ row: rowNumber, field: "row", message: "Строка имеет некорректный формат" });
      return;
    }
    if (rawRow.every((value) => cellText(value) === "")) return;
    if (rawRow.length > 40) {
      issues.push({ row: rowNumber, field: "row", message: "В строке более 40 столбцов" });
      return;
    }
    if (rawRow.length > headers.length && rawRow.slice(headers.length).some((value) => cellText(value) !== "")) {
      issues.push({ row: rowNumber, field: "row", message: "В строке есть данные без заголовков столбцов" });
      return;
    }
    const row = rawRow as unknown[];
    const rowIssueCount = issues.length;

    const externalId = validText(read(row, "externalOrderId"), "externalOrderId", rowNumber, issues, { required: true, max: 120 });
    const number = validText(read(row, "orderNumber"), "orderNumber", rowNumber, issues, { required: true, max: 100 });
    const rawOrderDate = read(row, "orderDate");
    const sourceOrderDate = parseSourceOrderDate(rawOrderDate);
    if (sourceOrderDate === undefined) {
      issues.push({ row: rowNumber, field: "orderDate", message: "Укажите дату в формате YYYY-MM-DD" });
    }
    const currencyValue = validText(read(row, "currency"), "currency", rowNumber, issues, { max: 3 }) || "RUB";
    if (currencyValue !== "RUB") {
      issues.push({ row: rowNumber, field: "currency", message: "В первой версии импорта поддерживается только RUB" });
    }
    const payer = {
      name: validText(read(row, "payerName"), "payerName", rowNumber, issues, { required: true, max: 200 }),
      inn: validText(read(row, "payerInn"), "payerInn", rowNumber, issues, { required: true, max: 20 }),
      kpp: validText(read(row, "payerKpp"), "payerKpp", rowNumber, issues, { max: 20 }),
      address: validText(read(row, "payerAddress"), "payerAddress", rowNumber, issues, { required: true, max: 500 }),
      email: validText(read(row, "payerEmail"), "payerEmail", rowNumber, issues, { max: 254 }),
      note: validText(read(row, "payerNote"), "payerNote", rowNumber, issues, { max: 500 }),
    };
    if (payer.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payer.email)) {
      issues.push({ row: rowNumber, field: "payerEmail", message: "Укажите корректный email" });
    }

    const position = positiveInteger(read(row, "itemPosition"));
    if (position === null) issues.push({ row: rowNumber, field: "itemPosition", message: "Укажите положительный целый номер позиции" });
    const clientName = validText(read(row, "itemName"), "itemName", rowNumber, issues, { required: true, max: 300 });
    const quantity = positiveInteger(read(row, "quantity"));
    if (quantity === null) issues.push({ row: rowNumber, field: "quantity", message: "Укажите положительное целое количество" });
    const unit = validText(read(row, "unit"), "unit", rowNumber, issues, { required: true, max: 40 });
    const rawPrice = read(row, "unitPriceRub");
    const unitPriceText = cellText(rawPrice);
    const unitPriceKopecks = unitPriceText ? parseRublesToKopecks(rawPrice) : null;
    if (unitPriceText && unitPriceKopecks === null) {
      issues.push({ row: rowNumber, field: "unitPriceRub", message: "Цена должна быть неотрицательной суммой RUB с точностью до копеек" });
    }
    const lineTotalKopecks = unitPriceKopecks !== null && quantity !== null
      ? unitPriceKopecks * quantity
      : null;
    if (lineTotalKopecks !== null && lineTotalKopecks > MAX_INT32) {
      issues.push({ row: rowNumber, field: "unitPriceRub", message: "Сумма позиции превышает допустимый предел" });
    }
    const supplierName = validText(read(row, "supplierName"), "supplierName", rowNumber, issues, { max: 200 }) || null;
    const supplierSku = validText(read(row, "supplierSku"), "supplierSku", rowNumber, issues, { max: 120 }) || null;
    const shippingEta = validText(read(row, "shippingEta"), "shippingEta", rowNumber, issues, { max: 200 }) || null;

    if (!externalId || !number || !payer.name || !payer.inn || !payer.address || position === null || !clientName || quantity === null || !unit) return;
    if (issues.length > rowIssueCount) return;

    const existingOwner = orderNumberOwners.get(number);
    if (existingOwner && existingOwner !== externalId) {
      issues.push({ row: rowNumber, field: "orderNumber", message: "Номер заказа повторно используется для другого externalOrderId" });
      return;
    }
    orderNumberOwners.set(number, externalId);

    const existingGroup = groups.get(externalId);
    if (existingGroup) {
      if (
        existingGroup.number !== number ||
        existingGroup.sourceOrderDate?.toISOString() !== sourceOrderDate?.toISOString() ||
        JSON.stringify(existingGroup.payer) !== JSON.stringify(payer)
      ) {
        issues.push({ row: rowNumber, field: "externalOrderId", message: "У строк одного заказа различаются дата, номер или реквизиты плательщика" });
        return;
      }
      if (existingGroup.items.some((item) => item.position === position)) {
        issues.push({ row: rowNumber, field: "itemPosition", message: "Номер позиции повторяется внутри заказа" });
        return;
      }
      existingGroup.items.push({
        position,
        clientName,
        quantity,
        unit,
        unitPriceKopecks,
        lineTotalKopecks,
        supplierName,
        supplierSku,
        shippingEta,
      });
      if (lineTotalKopecks !== null) {
        const nextTotal = existingGroup.totalKopecks + lineTotalKopecks;
        if (nextTotal > MAX_INT32) issues.push({ row: rowNumber, field: "unitPriceRub", message: "Итог заказа превышает допустимый предел" });
        else existingGroup.totalKopecks = nextTotal;
      }
      return;
    }

    groups.set(externalId, {
      externalId,
      number,
      sourceOrderDate: sourceOrderDate ?? null,
      currency: "RUB",
      payer,
      items: [{
        position,
        clientName,
        quantity,
        unit,
        unitPriceKopecks,
        lineTotalKopecks,
        supplierName,
        supplierSku,
        shippingEta,
      }],
      totalKopecks: lineTotalKopecks ?? 0,
    });
  });

  const orders = [...groups.values()]
    .map((order) => ({
      ...order,
      items: [...order.items].sort((a, b) => a.position - b.position),
      payloadHash: canonicalHash(order),
    }))
    .sort((a, b) => a.number.localeCompare(b.number, "en"));

  return { orders, issues: issues.slice(0, 100), sourceRowCount };
}


export type ExistingOrderIdentity = {
  number: string;
  organizationId: string;
  externalSource: string | null;
  externalId: string | null;
  externalPayloadHash: string | null;
};

export type OrderImportDecision = {
  externalOrderId: string;
  orderNumber: string;
  itemCount: number;
  totalKopecks: number;
  status: "NEW" | "ALREADY_IMPORTED" | "CONFLICT";
  message: string;
};

export function classifyOrderImport(
  orders: ImportedOrder[],
  existingOrders: ExistingOrderIdentity[],
  organizationId: string,
): OrderImportDecision[] {
  return orders.map((order) => {
    const existingExternal = existingOrders.find((existing) =>
      existing.organizationId === organizationId &&
      existing.externalSource === ORDER_IMPORT_SOURCE &&
      existing.externalId === order.externalId,
    );
    const existingNumber = existingOrders.find((existing) => existing.number === order.number);

    if (existingExternal) {
      if (
        existingExternal.number === order.number &&
        existingExternal.externalPayloadHash === order.payloadHash
      ) {
        return {
          externalOrderId: order.externalId,
          orderNumber: order.number,
          itemCount: order.items.length,
          totalKopecks: order.totalKopecks,
          status: "ALREADY_IMPORTED",
          message: "Тот же заказ уже импортирован; данные не изменяются",
        };
      }
      return {
        externalOrderId: order.externalId,
        orderNumber: order.number,
        itemCount: order.items.length,
        totalKopecks: order.totalKopecks,
        status: "CONFLICT",
        message: "Этот externalOrderId уже связан с заказом с другими исходными данными",
      };
    }

    if (existingNumber) {
      return {
        externalOrderId: order.externalId,
        orderNumber: order.number,
        itemCount: order.items.length,
        totalKopecks: order.totalKopecks,
        status: "CONFLICT",
        message: "Номер заказа уже используется; существующая запись не будет перезаписана",
      };
    }

    return {
      externalOrderId: order.externalId,
      orderNumber: order.number,
      itemCount: order.items.length,
      totalKopecks: order.totalKopecks,
      status: "NEW",
      message: "Будет создан новый исходный заказ",
    };
  });
}
