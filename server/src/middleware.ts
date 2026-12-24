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

// Errors from express.json(), by their type.
const bodyErrors = new Map([
  ["entity.parse.failed", { status: 400, message: "Invalid request body" }],
  ["entity.too.large", { status: 413, message: "Request body too large" }],
]);

// Express recognizes an error handler by its four parameters, so keep _next.
export const handleErrors: ErrorRequestHandler = (error, req, res, _next) => {
  const bodyError = bodyErrors.get(error?.type);

  log.error("request_failed", {
    route: req.path,
    // A JSON error's own message can quote the request body, so don't log it.
    error: bodyError?.message ?? errorMessage(error),
  });

  // The response already started, so a 500 can't be sent. Cut it off instead.
  // Express's own handler would print the whole error.
  if (res.headersSent) {
    res.destroy();
    return;
  }
  const { status, message } = bodyError ?? {
    status: 500,
    message: "Something went wrong",
  };
  res.status(status).json({ message });
};
