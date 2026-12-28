export function parseCsvText(text: string): unknown[][] {
  const normalized = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  if (!normalized.trim()) throw new Error("CSV-файл пустой");

  function countDelimiters(line: string, delimiter: string): number {
    let inQuotes = false;
    let count = 0;
    for (let index = 0; index < line.length; index += 1) {
      const character = line[index];
      if (character === '"') {
        if (inQuotes && line[index + 1] === '"') index += 1;
        else inQuotes = !inQuotes;
      } else if (character === delimiter && !inQuotes) count += 1;
    }
    return count;
  }

  const firstLine = normalized.split("\n", 1)[0];
  const delimiter = countDelimiters(firstLine, ";") > countDelimiters(firstLine, ",") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;

  for (let index = 0; index < normalized.length; index += 1) {
    const character = normalized[index];
    if (character === '"') {
      if (inQuotes && normalized[index + 1] === '"') {
        field += '"';
        index += 1;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (character === delimiter && !inQuotes) {
      row.push(field);
      field = "";
    } else if (character === "\n" && !inQuotes) {
      row.push(field);
      rows.push(row);
      row = [];
      field = "";
    } else {
      field += character;
    }
  }
  if (inQuotes) throw new Error("CSV содержит незакрытое поле в кавычках");
  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }
  return rows;
}

export async function readOrderImportFile(file: File): Promise<unknown[][]> {
  const extension = file.name.toLowerCase().split(".").pop();
  if (file.size === 0) throw new Error("Выбран пустой файл");
  if (file.size > 5 * 1024 * 1024) throw new Error("Максимальный размер файла — 5 МБ");

  let rows: unknown[][];
  if (extension === "csv") {
    const buffer = await file.arrayBuffer();
    let content: string;
    try {
      content = new TextDecoder("utf-8", { fatal: true }).decode(buffer);
    } catch {
      try {
        content = new TextDecoder("windows-1251", { fatal: true }).decode(buffer);
      } catch {
        throw new Error("Не удалось определить кодировку CSV. Сохраните файл в UTF-8");
      }
    }
    rows = parseCsvText(content);
  } else if (extension === "xlsx") {
    try {
      const { readSheet } = await import("read-excel-file/browser");
      rows = await readSheet(file, { worker: false }) as unknown[][];
    } catch {
      throw new Error("Не удалось прочитать XLSX. Проверьте, что файл не повреждён и сохранён в формате .xlsx");
    }
  } else {
    throw new Error("Поддерживаются только файлы .csv и .xlsx");
  }

  if (!Array.isArray(rows) || rows.length < 2) throw new Error("В файле нет строк с позициями");
  if (rows.length > 501) throw new Error("В одном файле допускается не более 500 строк позиций");
  if (rows.some((row) => !Array.isArray(row) || row.length > 40)) {
    throw new Error("В файле слишком много столбцов или некорректная структура листа");
  }
  // Convert XLSX date cells to calendar-only strings before JSON serialization.
  // read-excel-file normalizes Excel date serials to UTC timestamps.
  return rows.map((row) => row.map((value) => {
    if (!(value instanceof Date)) return value;
    if (!Number.isFinite(value.getTime())) return value;
    return value.toISOString().slice(0, 10);
  }));
}
