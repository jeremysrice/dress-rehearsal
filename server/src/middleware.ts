import type { ErrorRequestHandler, RequestHandler } from "express";
import { errorMessage, log } from "./log.js";

export const logRequests: RequestHandler = (req, res, next) => {
  const start = performance.now();
  // req.path has no query string. Copy it now, because Express shortens it
  // inside routers.
  const { method, path: route } = req;

  log.info("request_start", { method, route });
  res.on("finish", () => {
    const ms = Math.round(performance.now() - start);
    log.info("request_done", { method, route, status: res.statusCode, ms });
  });
  next();
};

// Express recognizes an error handler by its four parameters, so keep _next.
export const handleErrors: ErrorRequestHandler = (error, req, res, _next) => {
  log.error("request_failed", {
    route: req.path,
    error: errorMessage(error),
  });

  // The response already started, so a 500 can't be sent. Cut it off instead.
  // Express's own handler would print the whole error.
  if (res.headersSent) {
    res.destroy();
    return;
  }
  res.status(500).json({ message: "Something went wrong" });
};
