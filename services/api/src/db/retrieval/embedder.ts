import crypto from "node:crypto";

export const EMBEDDING_DIMENSIONS = 64;

export interface Embedder {
  readonly version: string;
  readonly dimensions: number;
  embed(text: string): Promise<number[]>;
}

/**
 * Deterministic local embedder producing normalized 64-dimensional vectors.
 * Enables repeatable offline tests and local development without external APIs.
 */
export class DeterministicEmbedder implements Embedder {
  public readonly version: string;
  public readonly dimensions = EMBEDDING_DIMENSIONS;

  constructor(version = "deterministic-v1") {
    this.version = version;
  }

  async embed(text: string): Promise<number[]> {
    const vector = new Array<number>(this.dimensions).fill(0);
    const tokens = text
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length >= 2);

    if (tokens.length === 0) {
      vector[0] = 1;
      return vector;
    }

    for (const token of tokens) {
      const digest = crypto
        .createHash("sha256")
        .update(`${this.version}:${token}`)
        .digest();
      const primaryIdx = digest[0] % this.dimensions;
      const secondaryIdx = digest[1] % this.dimensions;
      const sign = (digest[2] & 1) === 0 ? 1 : -1;
      vector[primaryIdx] += sign * 1.0;
      vector[secondaryIdx] += sign * 0.5;
    }

    const norm = Math.sqrt(vector.reduce((sum, v) => sum + v * v, 0));
    if (norm === 0) {
      vector[0] = 1;
      return vector;
    }
    return vector.map((v) => Number((v / norm).toFixed(6)));
  }
}

export function cosineSimilarity(a: number[], b: number[]): number {
  if (a.length !== b.length || a.length === 0) {
    throw new Error("Vectors must have equal non-zero dimensions.");
  }

  let dot = 0;
  let normA = 0;
  let normB = 0;
  for (let i = 0; i < a.length; i += 1) {
    dot += a[i] * b[i];
    normA += a[i] * a[i];
    normB += b[i] * b[i];
  }

  if (normA === 0 || normB === 0) {
    return 0;
  }
  return dot / (Math.sqrt(normA) * Math.sqrt(normB));
}

export function toPgVectorLiteral(vector: number[]): string {
  return `[${vector.map((v) => v.toFixed(6)).join(",")}]`;
}
