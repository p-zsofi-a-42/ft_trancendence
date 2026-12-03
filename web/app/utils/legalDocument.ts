export type LegalBlock =
  | { type: "heading"; level: 1 | 2 | 3; text: string }
  | { type: "paragraph"; text: string }
  | { type: "label"; label: string; text?: string }
  | { type: "list"; items: string[] }
  | { type: "table"; headers: string[]; rows: string[][] };

function stripBold(value: string): string {
  return value.replace(/\*\*/g, "");
}

export function parseLegalDocument(source: string): LegalBlock[] {
  const lines = source.replace(/\r\n/g, "\n").split("\n");
  const blocks: LegalBlock[] = [];

  for (let index = 0; index < lines.length; index++) {
    const line = lines[index].trim();

    if (!line) continue;

    if (line.startsWith("### ")) {
      blocks.push({ type: "heading", level: 3, text: stripBold(line.slice(4)) });
      continue;
    }

    if (line.startsWith("## ")) {
      blocks.push({ type: "heading", level: 2, text: stripBold(line.slice(3)) });
      continue;
    }

    if (line.startsWith("# ")) {
      blocks.push({ type: "heading", level: 1, text: stripBold(line.slice(2)) });
      continue;
    }

    if (line.startsWith("- ")) {
      const items: string[] = [];
      while (index < lines.length) {
        const item = lines[index].trim();
        if (!item.startsWith("- ")) break;
        items.push(stripBold(item.slice(2)));
        index++;
      }
      index--;
      blocks.push({ type: "list", items });
      continue;
    }

    if (line.startsWith("|")) {
      const tableLines: string[] = [];
      while (index < lines.length && lines[index].trim().startsWith("|")) {
        tableLines.push(lines[index].trim());
        index++;
      }
      index--;

      const tableRows = tableLines
        .map((row) => row.slice(1, -1).split("|").map((cell) => stripBold(cell.trim())))
        .filter((row) => row.some((cell) => cell && !/^:?-+:?$/.test(cell)));

      if (tableRows.length) {
        blocks.push({
          type: "table",
          headers: tableRows[0],
          rows: tableRows.slice(1),
        });
      }
      continue;
    }

    const labelMatch = line.match(/^\*\*(.+?):\*\*\s*(.*)$/);
    if (labelMatch) {
      blocks.push({
        type: "label",
        label: `${labelMatch[1]}:`,
        text: labelMatch[2] || undefined,
      });
      continue;
    }

    const standaloneLabel = line.match(/^\*\*(.+?)\*\*\s*$/);
    if (standaloneLabel) {
      blocks.push({ type: "label", label: standaloneLabel[1] });
      continue;
    }

    const paragraphLines = [stripBold(line)];
    while (index + 1 < lines.length) {
      const next = lines[index + 1].trim();
      if (!next
        || next.startsWith("#")
        || next.startsWith("- ")
        || next.startsWith("|")
        || /^\*\*.+?\*\*:?\s*/.test(next)) {
        break;
      }
      paragraphLines.push(stripBold(next));
      index++;
    }
    blocks.push({ type: "paragraph", text: paragraphLines.join(" ") });
  }

  return blocks;
}
