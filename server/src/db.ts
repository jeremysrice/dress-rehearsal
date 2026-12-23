import { Pool } from "pg";
import { databaseUrl } from "./config.js";
import { errorMessage, log } from "./log.js";

const url = new URL(databaseUrl);

// Render's external hostnames end in .render.com and need SSL.
// Its internal hostnames (Render to Render) and localhost don't.
const needsSsl = url.hostname.endsWith(".render.com");

// An sslmode in the URL would override the ssl option below.
url.searchParams.delete("sslmode");

export const pool = new Pool({
  connectionString: url.toString(),
  // Encrypts the connection but doesn't verify the server's certificate,
  // because Render doesn't document a CA to verify it against.
  ssl: needsSsl ? { rejectUnauthorized: false } : false,
  connectionTimeoutMillis: 10_000,
  query_timeout: 10_000,
});

// Without this listener, a dropped idle connection would crash the server.
pool.on("error", (error) => {
  log.error("db_idle_connection_failed", { error: errorMessage(error) });
});
