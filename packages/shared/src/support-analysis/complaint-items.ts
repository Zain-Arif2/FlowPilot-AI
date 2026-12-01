export interface ParsedComplaintItem {
  readonly text: string;
  readonly customerName: string | null;
}

const COMPLAINT_HEADER = /^\s*Complaint\s+\d+\s*(?:[-:]\s*(.+?))?\s*$/i;

function nonEmptyLines(text: string): string[] {
  return text
    .replace(/\r\n?/g, "\n")
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);
}

export function parseComplaintItems(text: string): ParsedComplaintItem[] {
  const lines = text.replace(/\r\n?/g, "\n").split("\n");
  const headers = lines.flatMap((line, index) => {
    const match = COMPLAINT_HEADER.exec(line);
    return match ? [{ index, customerName: match[1]?.trim() || null }] : [];
  });

  if (headers.length > 0) {
    const items: ParsedComplaintItem[] = [];
    const preamble = lines.slice(0, headers[0]!.index).join("\n").trim();
    if (preamble) items.push({ text: preamble, customerName: null });
    for (const [headerIndex, header] of headers.entries()) {
      const next = headers[headerIndex + 1];
      const body = lines
        .slice(header.index + 1, next?.index ?? lines.length)
        .join("\n")
        .trim();
      if (body) items.push({ text: body, customerName: header.customerName });
    }
    return items;
  }

  const normalized = text.replace(/\r\n?/g, "\n").trim();
  if (!normalized) return [];
  const blocks = normalized
    .split(/\n\s*\n+/)
    .map((block) => block.trim())
    .filter(Boolean);
  if (blocks.length > 1) {
    return blocks.map((block) => ({ text: block, customerName: null }));
  }
  return nonEmptyLines(normalized).map((line) => ({
    text: line,
    customerName: null,
  }));
}
