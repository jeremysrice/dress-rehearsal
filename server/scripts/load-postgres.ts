import { readFile } from "node:fs/promises";
import path from "node:path";
import { DefaultEmbeddingFunction } from "@chroma-core/default-embed";
import type { Pool } from "pg";

// Loads the chunks written by ingest.ts into Postgres. Safe to run again.
const chunksFile = path.resolve(
  import.meta.dirname,
  "../corpus-clean/chunks.json",
);

type Chunk = { id: string; source: string; text: string };

// Prints only the message, because the full error can carry DATABASE_URL.
function printError(error: unknown): void {
  let message = "Unknown error";
  if (error instanceof Error) {
    // A refused connection to localhost has an empty message, only a code.
    const code = "code" in error ? String(error.code) : error.name;
    message = error.message || code;
  }
  console.error(message);
  process.exitCode = 1;
}

// The model and batches must match ingest.ts.
async function embed(chunks: Chunk[]): Promise<number[][]> {
  const batchSize = 32;
  const embedder = new DefaultEmbeddingFunction();
  const vectors: number[][] = [];

  for (let i = 0; i < chunks.length; i += batchSize) {
    const batch = chunks.slice(i, i + batchSize);
    vectors.push(...(await embedder.generate(batch.map((chunk) => chunk.text))));
  }

  if (vectors.length !== chunks.length) {
    throw new Error(
      `Embedding mismatch: ${chunks.length} chunks but ${vectors.length} vectors`,
    );
  }
  return vectors;
}

// One transaction, so a failure leaves the old rows in place.
async function replaceRows(
  pool: Pool,
  chunks: Chunk[],
  vectors: number[][],
): Promise<void> {
  const client = await pool.connect();
  // Without this listener, a dropped connection would print the full error.
  // The query in progress, or the next one, still fails and is reported.
  client.on("error", () => {});

  try {
    await client.query("BEGIN");
    await client.query("DELETE FROM trailhead_chunks");
    // pgvector reads a vector as text like "[0.1,0.2]", the same as JSON.
    await client.query(
      `INSERT INTO trailhead_chunks (id, source, text, embedding)
       SELECT id, source, text, embedding::vector
       FROM unnest($1::text[], $2::text[], $3::text[], $4::text[])
         AS chunk (id, source, text, embedding)`,
      [
        chunks.map((chunk) => chunk.id),
        chunks.map((chunk) => chunk.source),
        chunks.map((chunk) => chunk.text),
        vectors.map((vector) => JSON.stringify(vector)),
      ],
    );
    await client.query("COMMIT");
  } catch (error) {
    // If the rollback fails too, report the first error, not this one.
    await client.query("ROLLBACK").catch(() => {});
    throw error;
  } finally {
    // true closes the connection, which also ends any unfinished transaction.
    client.release(true);
  }
}

try {
  const chunks: Chunk[] = JSON.parse(await readFile(chunksFile, "utf8"));
  if (chunks.length === 0) throw new Error("chunks.json has no chunks in it");

  // Imported here, not at the top, so a missing or invalid setting is caught too.
  const { pool } = await import("../src/db.js");
  try {
    await pool.query(
      `CREATE TABLE IF NOT EXISTS trailhead_chunks (
         id text PRIMARY KEY,
         source text NOT NULL,
         text text NOT NULL,
         embedding vector(384) NOT NULL
       )`,
    );
    await replaceRows(pool, chunks, await embed(chunks));

    const { rows } = await pool.query<{ database: string; count: number }>(
      `SELECT current_database() AS database, count(*)::int AS count
       FROM trailhead_chunks`,
    );
    console.log(`Database: ${rows[0]?.database}`);
    console.log(`Rows in trailhead_chunks: ${rows[0]?.count}`);
  } finally {
    await pool.end();
  }
} catch (error) {
  printError(error);
}
