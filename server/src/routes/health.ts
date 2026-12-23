import { Router } from "express";
import { pool } from "../db.js";
import { errorMessage, log } from "../log.js";

export const healthRouter = Router();

healthRouter.get("/", async (req, res) => {
  try {
    const start = performance.now();
    await pool.query("SELECT 1");
    log.debug("db_ping", { ms: Math.round(performance.now() - start) });
    res.json({ server: "ok", database: "ok" });
  } catch (error) {
    // Details stay in the server log. The browser gets a generic message.
    log.error("request_failed", {
      route: req.baseUrl,
      error: errorMessage(error),
    });
    res.status(503).json({
      server: "ok",
      database: "unavailable",
      message: "Database unavailable",
    });
  }
});
