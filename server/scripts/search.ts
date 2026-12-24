import { DefaultEmbeddingFunction } from "@chroma-core/default-embed";
import {
  ChromaClient,
  ChromaConnectionError,
  ChromaNotFoundError,
} from "chromadb";

// Read-only: prints the chunks closest to a question.
// The address, collection and embedding model must match ingest.ts.
const collectionName = "trailhead";
const resultCount = 3;

async function search(question: string): Promise<void> {
  const chroma = new ChromaClient({ host: "localhost", port: 8000 });
  await chroma.heartbeat();

  const embedder = new DefaultEmbeddingFunction();
  const collection = await chroma.getCollection({
    name: collectionName,
    embeddingFunction: embedder,
  });

  const result = await collection.query({
    queryEmbeddings: await embedder.generate([question]),
    nResults: resultCount,
    include: ["documents", "distances"],
  });

  // One question in, so one list of matches out. Chroma sorts it closest first.
  const matches = result.rows()[0] ?? [];
  if (matches.length === 0) {
    console.log(`No chunks found in "${collectionName}".`);
  }

  for (const [i, match] of matches.entries()) {
    if (match.distance == null) {
      throw new Error(`Chroma returned no distance for ${match.id}`);
    }
    console.log(`\nRank: ${i + 1}`);
    console.log(`Chunk ID: ${match.id}`);
    console.log(`distance (lower is closer): ${match.distance.toFixed(4)}`);
    console.log(
      `similarity (higher is closer): ${(1 - match.distance).toFixed(4)}`,
    );
    console.log(`\n${match.document ?? "(no text stored)"}`);
  }
}

const question = process.argv.slice(2).join(" ").trim();

if (question === "") {
  console.log('Usage: npm run search "my question here"');
  process.exitCode = 1;
} else {
  try {
    await search(question);
  } catch (error) {
    if (error instanceof ChromaConnectionError) {
      console.error(
        "Chroma isn't running at localhost:8000. Start it in another terminal with: npm run chroma",
      );
    } else if (error instanceof ChromaNotFoundError) {
      console.error(
        `There is no "${collectionName}" collection yet. Create it with: npm run ingest`,
      );
    } else {
      throw error;
    }
    process.exitCode = 1;
  }
}
