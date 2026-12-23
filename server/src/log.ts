import { pino } from "pino";
import { logLevel, type LogLevel } from "./config.js";

const logger = pino({
  level: logLevel,
  // Leaves out pid and hostname.
  base: undefined,
  messageKey: "event",
  timestamp: pino.stdTimeFunctions.isoTime,
  // Writes the level as a word instead of a number.
  formatters: { level: (label) => ({ level: label }) },
});

type Details = Record<string, string | number | boolean>;

function write(level: LogLevel) {
  return (event: string, details: Details = {}) => logger[level](details, event);
}

// Never pass a password, token, email, connection string, request header or
// request body in details.
export const log = {
  debug: write("debug"),
  info: write("info"),
  warn: write("warn"),
  error: write("error"),
};

// Log this instead of the error object, which can carry connection details.
export function errorMessage(error: unknown): string {
  if (!(error instanceof Error)) return "Unknown error";
  // A refused connection to localhost has an empty message, only a code.
  if (!error.message && "code" in error) return String(error.code);
  return error.message || error.name;
}
