export const TELEGRAM_MESSAGE_LIMIT = 4096;

type Piece = { separator: string; text: string };

export function splitMessage(text: string, limit = TELEGRAM_MESSAGE_LIMIT): string[] {
  const messages: string[] = [];
  let current = "";
  for (const { separator, text: piece } of pieces(text, limit)) {
    const joined = current ? current + separator + piece : piece;
    if (joined.length <= limit) {
      current = joined;
      continue;
    }
    messages.push(current);
    current = piece;
  }
  if (current) messages.push(current);
  return messages;
}

function pieces(text: string, limit: number): Piece[] {
  return paragraphs(text).flatMap((paragraph) => {
    if (paragraph.length <= limit) return [{ separator: "\n\n", text: paragraph }];
    return paragraph.split("\n").flatMap((line, index) => {
      const separator = index === 0 ? "\n\n" : "\n";
      return cut(line, limit).map((part, partIndex) => ({
        separator: partIndex === 0 ? separator : "",
        text: part,
      }));
    });
  });
}

function cut(line: string, limit: number): string[] {
  const parts: string[] = [];
  for (let start = 0; start < line.length; start += limit)
    parts.push(line.slice(start, start + limit));
  return parts.length > 0 ? parts : [""];
}

function paragraphs(text: string): string[] {
  const merged: string[] = [];
  for (const paragraph of text.split("\n\n")) {
    const previous = merged.at(-1);
    if (previous !== undefined && isInsideQuote(previous)) {
      merged[merged.length - 1] = `${previous}\n\n${paragraph}`;
    } else {
      merged.push(paragraph);
    }
  }
  return merged;
}

function isInsideQuote(text: string): boolean {
  const opened = text.match(/<blockquote\b/g)?.length ?? 0;
  const closed = text.match(/<\/blockquote>/g)?.length ?? 0;
  return opened > closed;
}
