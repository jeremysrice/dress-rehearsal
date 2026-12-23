import cors from "cors";
import express from "express";
import { clientOrigin, port } from "./config.js";
import { log } from "./log.js";
import { handleErrors, logRequests } from "./middleware.js";
import { healthRouter } from "./routes/health.js";

const app = express();

// First, so it also logs the requests that cors answers itself.
app.use(logRequests);

app.use(cors({ origin: clientOrigin }));

// Each resource gets its own file in routes/ and one line here.
app.use("/health", healthRouter);

// Must stay last, so it catches errors from every route above.
app.use(handleErrors);

app.listen(port, (error) => {
  if (error) throw error;
  log.info("server_started", { port });
});
