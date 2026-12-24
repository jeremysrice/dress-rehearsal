import {
  pipeline,
  type FeatureExtractionPipeline,
} from "@huggingface/transformers";
import { Router } from "express";
import { pool } from "../db.js";
import { log } from "../log.js";

export const searchRouter = Router();

const maxQueryLength = 300;
const resultCount = 3;

type SearchResult = {
  id: string;
  source: string;
  text: string;
  similarity: number;
};

let model: Promise<FeatureExtractionPipeline> | undefined;

// Loads the model on the first search, then reuses it.
// DefaultEmbeddingFunction would load it again on every call.
function loadModel(): Promise<FeatureExtractionPipeline> {
  // These settings must match DefaultEmbeddingFunction, which embedded the rows.
  model ??= pipeline("feature-extraction", "Xenova/all-MiniLM-L6-v2", {
    revision: "main",
    dtype: "fp32",
  }).catch((error: unknown) => {
    // Forget a failed load, so the next search tries again.
    model = undefined;
    throw error;
  });
  return model;
}

async function embed(text: string): Promise<number[]> {
  const extract = await loadModel();
  const output = await extract([text], { pooling: "mean", normalize: true });
  return output.tolist()[0];
}

// Express passes anything thrown here to handleErrors.
searchRouter.post("/", async (req, res) => {
  // req.body is undefined if the request wasn't sent as JSON.
  const input: unknown = req.body?.query;
  if (typeof input !== "string") {
    res.status(400).json({ message: "Query must be text" });
    return;
  }
  const query = input.trim();
  if (query === "") {
    res.status(400).json({ message: "Query can't be empty" });
    return;
  }
  if (query.length > maxQueryLength) {
    res.status(400).json({
      message: `Query must be ${maxQueryLength} characters or fewer`,
    });
    return;
  }

  // <=> is pgvector's cosine distance. It reads a vector as JSON-style text.
  const { rows } = await pool.query<SearchResult>(
    `SELECT id, source, text, 1 - (embedding <=> $1::vector) AS similarity
     FROM trailhead_chunks
     ORDER BY embedding <=> $1::vector
     LIMIT $2`,
    [JSON.stringify(await embed(query)), resultCount],
  );

  log.info("search_query", {
    query,
    results: rows.length,
    topId: rows[0]?.id ?? "none",
  });
  res.json({ results: rows });
});
