import cors from "cors";
import express from "express";
import { clientOrigin, port } from "./config.js";
import { healthRouter } from "./routes/health.js";

const app = express();

app.use(cors({ origin: clientOrigin }));

// Each resource gets its own file in routes/ and one line here.
app.use("/health", healthRouter);

app.listen(port, (error) => {
  if (error) throw error;
  console.log(`Server listening on port ${port}`);
});
