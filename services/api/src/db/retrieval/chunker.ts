import crypto from "node:crypto";

export interface TextChunk {
  index: number;
  content: string;
  tokenEstimate: number;
}

export function computeContentHash(content: string): string {
  return crypto
    .createHash("sha256")
    .update(content.trim().replace(/\s+/g, " "))
    .digest("hex");
}

export function chunkText(
  text: string,
  options: { maxChars?: number; overlapChars?: number } = {}
): TextChunk[] {
  const maxChars = options.maxChars ?? 360;
  const overlapChars = options.overlapChars ?? 60;

  if (maxChars <= overlapChars) {
    throw new Error("maxChars must be greater than overlapChars.");
  }

  const normalized = text.trim().replace(/\s+/g, " ");
  if (normalized.length === 0) {
    return [];
  }

  const chunks: TextChunk[] = [];
  let cursor = 0;
  let index = 0;

  while (cursor < normalized.length) {
    let end = Math.min(cursor + maxChars, normalized.length);
    if (end < normalized.length) {
      const lastSpace = normalized.lastIndexOf(" ", end);
      if (lastSpace > cursor + Math.floor(maxChars / 2)) {
        end = lastSpace;
      }
    }

    const slice = normalized.slice(cursor, end).trim();
    if (slice.length > 0) {
      chunks.push({
        index,
        content: slice,
        tokenEstimate: Math.max(1, Math.ceil(slice.length / 4)),
      });
      index += 1;
    }

    if (end >= normalized.length) {
      break;
    }
    cursor = Math.max(end - overlapChars, cursor + 1);
  }

  return chunks;
}
