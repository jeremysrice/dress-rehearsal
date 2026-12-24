// Turns on the pgvector extension in the server's database. Safe to run again.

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

try {
  // Imported here, not at the top, so a missing or invalid setting is caught too.
  const { pool } = await import("../src/db.js");
  try {
    await pool.query("CREATE EXTENSION IF NOT EXISTS vector");
    const { rows } = await pool.query<{ database: string; version: string }>(
      `SELECT current_database() AS database, extversion AS version
       FROM pg_extension
       WHERE extname = 'vector'`,
    );
    const row = rows[0];
    if (!row) throw new Error("pgvector is not installed");
    console.log(`Database: ${row.database}`);
    console.log(`pgvector version: ${row.version}`);
  } finally {
    await pool.end();
  }
} catch (error) {
  printError(error);
}
