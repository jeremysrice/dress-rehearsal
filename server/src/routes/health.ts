import { Router } from "express";
import { pool } from "../db.js";

export const healthRouter = Router();

healthRouter.get("/", async (_req, res) => {
  try {
    await pool.query("SELECT 1");
    res.json({ server: "ok", database: "ok" });
  } catch (error) {
    // Details stay in the server log. The browser gets a generic message.
    console.error("Health check failed:", error);
    res.status(503).json({
      server: "ok",
      database: "unavailable",
      message: "Database unavailable",
    });
  }
});
