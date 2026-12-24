import { mkdir, readFile, writeFile } from "node:fs/promises";
import path from "node:path";
import { DefaultEmbeddingFunction } from "@chroma-core/default-embed";
import { AutoTokenizer } from "@huggingface/transformers";
import {
  ChromaClient,
  ChromaConnectionError,
  ChromaNotFoundError,
} from "chromadb";

// Step 1: clean. Reads the originals and writes clean copies elsewhere.
const sourceDir = path.resolve(import.meta.dirname, "../../trailhead-corpus");
const cleanDir = path.resolve(import.meta.dirname, "../corpus-clean");

const files = [
  "employee-handbook.md",
  "product-faq.md",
  "store-operations-manual.md",
  "returns-shipping-policy.txt",
];

const pageHeader = "Trailhead Supply Co. — Confidential";
const pageNumber = /^Page \d+ of \d+$/;

function isAllCapsHeading(line: string): boolean {
  return /[A-Z]/.test(line) && line === line.toUpperCase();
}

// A paragraph was split if the text before the break stops mid-sentence.
function isSplitParagraph(before: string, after: string): boolean {
  const endsSentence = /[.!?:]["'”’)]*$/.test(before);
  return !endsSentence && !isAllCapsHeading(before) && !isAllCapsHeading(after);
}

function removePageBreaks(lines: string[]): string[] {
  const out: string[] = [];
  let atPageBreak = false;

  for (const line of lines) {
    const text = line.trim();
    if (text === pageHeader || pageNumber.test(text)) {
      atPageBreak = true;
      continue;
    }
    if (!atPageBreak) {
      out.push(line);
      continue;
    }
    if (text === "") continue;

    // First text after the break: join it to the last text before it, or
    // start a new paragraph.
    while (out.at(-1)?.trim() === "") out.pop();
    const previous = out.at(-1);
    if (previous !== undefined && isSplitParagraph(previous.trim(), text)) {
      out[out.length - 1] = `${previous.trimEnd()} ${text}`;
    } else {
      out.push("", line);
    }
    atPageBreak = false;
  }
  return out;
}

function removeMarkdown(lines: string[]): string[] {
  const out: string[] = [];
  let inCodeBlock = false;

  for (const line of lines) {
    if (line.trim().startsWith("```")) {
      inCodeBlock = !inCodeBlock;
      continue;
    }
    if (inCodeBlock) {
      // Keep the org chart's spacing, but drop rows that only draw lines.
      if (!/^[\s|-]*$/.test(line)) out.push(line.trimEnd());
      continue;
    }

    let text = line.trim();
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(text)) continue; // horizontal rule
    if (/^\|[\s|:-]+\|$/.test(text)) continue; // table divider
    if (text.startsWith("|") && text.endsWith("|")) {
      const cells = text.slice(1, -1).split("|");
      text = cells.map((cell) => cell.trim()).join(": ");
    }

    // Numbers on numbered steps stay, because they carry the order.
    out.push(
      text
        .replace(/^#{1,6}\s+/, "") // heading
        .replace(/^>\s?/, "") // quote
        .replace(/^[-*+]\s+(\[[ xX]\]\s+)?/, "") // bullet or checkbox
        .replace(/\*\*(.+?)\*\*/g, "$1") // bold
        .replace(/\*(.+?)\*/g, "$1"), // italic
    );
  }
  return out;
}

function clean(raw: string, isMarkdown: boolean): string {
  let lines = removePageBreaks(raw.split(/\r?\n/));
  if (isMarkdown) lines = removeMarkdown(lines);
  return lines.join("\n").replace(/\n{3,}/g, "\n\n").trim() + "\n";
}

function countWords(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

// Step 2: chunk. Most chunks land near 150 words. These are hard limits, except
// minWords, which is when a chunk is big enough to end at a paragraph.
const minWords = 120;
const maxWords = 165;
const maxTokens = 256;
const overlapWords = 25;

type Chunk = { id: string; source: string; text: string };

// The smallest piece a chunk can hold: a sentence, or the whole org chart.
// Headings are part of the unit that follows them, so they can't be separated.
type Unit = {
  text: string;
  separator: " " | "\n" | "\n\n"; // what goes before it
  heading: string; // the heading it falls under, or "" if text includes it
};

// The embedding model's own tokenizer, so the counts are exact.
const tokenizer = await AutoTokenizer.from_pretrained(
  "Xenova/all-MiniLM-L6-v2",
);

function countTokens(text: string): number {
  return tokenizer.encode(text).length;
}

// Cleaning removes the heading marks, so find the headings in the original.
function findHeadings(raw: string): Set<string> {
  const headings = raw.split(/\r?\n/).filter((line) => {
    const text = line.trim();
    return (
      /^#{1,6}\s/.test(text) ||
      /^\*\*(Q:|\d+\.) .+\*\*$/.test(text) || // FAQ question or numbered value
      isAllCapsHeading(text)
    );
  });
  return new Set(removeMarkdown(headings));
}

function splitSentences(line: string): string[] {
  const out: string[] = [];
  for (const part of line.split(/(?<=[.!?]["'”’)]*)\s+(?=["'“‘(]*[A-Z0-9$])/)) {
    // Keep a step number such as "1." with its sentence.
    if (/^\d+\.$/.test(out.at(-1) ?? "")) out[out.length - 1] += ` ${part}`;
    else out.push(part);
  }
  return out;
}

function toUnits(text: string, headings: Set<string>): Unit[] {
  const units: Unit[] = [];
  let pendingHeadings: string[] = [];
  let heading = "";

  function add(content: string, separator: Unit["separator"]) {
    if (pendingHeadings.length > 0) {
      const withHeadings = [...pendingHeadings, content].join("\n");
      units.push({ text: withHeadings, separator: "\n\n", heading: "" });
      pendingHeadings = [];
    } else {
      units.push({ text: content, separator, heading });
    }
  }

  for (const block of text.trimEnd().split("\n\n")) {
    // Only the org chart is indented. Keep it whole.
    if (/^\s/.test(block)) {
      add(block, "\n\n");
      continue;
    }
    for (const [i, line] of block.split("\n").entries()) {
      if (headings.has(line)) {
        pendingHeadings.push(line);
        heading = line;
        continue;
      }
      for (const [j, sentence] of splitSentences(line).entries()) {
        add(sentence, j > 0 ? " " : i > 0 ? "\n" : "\n\n");
      }
    }
  }
  return units;
}

// A chunk that starts partway through a section repeats the section's heading.
function render(units: Unit[]): string {
  const [first, ...rest] = units;
  if (!first) return "";
  const start = first.heading ? `${first.heading}\n${first.text}` : first.text;
  return start + rest.map((unit) => unit.separator + unit.text).join("");
}

function fits(units: Unit[]): boolean {
  const text = render(units);
  return countWords(text) <= maxWords && countTokens(text) <= maxTokens;
}

// The whole sentences at the end of a chunk that come closest to overlapWords.
function takeOverlap(units: Unit[]): Unit[] {
  let overlap: Unit[] = [];
  let smallestGap = overlapWords;
  for (let i = units.length - 1; i > 0; i--) {
    const tail = units.slice(i);
    const words = countWords(tail.map((unit) => unit.text).join(" "));
    const gap = Math.abs(words - overlapWords);
    if (gap >= smallestGap) break;
    overlap = tail;
    smallestGap = gap;
  }
  return overlap;
}

function chunkText(text: string, headings: Set<string>): string[] {
  const units = toUnits(text, headings);
  const chunks: string[] = [];
  let current: Unit[] = [];

  for (const [i, unit] of units.entries()) {
    let end = i + 1;
    while (units[end]?.separator === " ") end++;
    const paragraph = units.slice(i, end);

    const endAtParagraph =
      unit.separator !== " " &&
      countWords(render(current)) >= minWords &&
      !fits([...current, ...paragraph]);

    if (current.length > 0 && (endAtParagraph || !fits([...current, unit]))) {
      chunks.push(render(current));
      current = takeOverlap(current);
      while (current.length > 0 && !fits([...current, unit])) current.shift();
    }
    current.push(unit);
    if (!fits(current)) {
      throw new Error(`Too long for one chunk: ${unit.text.slice(0, 80)}`);
    }
  }
  if (current.length > 0) chunks.push(render(current));
  return chunks;
}

await mkdir(cleanDir, { recursive: true });

const chunks: Chunk[] = [];

for (const file of files) {
  const raw = await readFile(path.join(sourceDir, file), "utf8");
  const cleaned = clean(raw, file.endsWith(".md"));
  await writeFile(path.join(cleanDir, file), cleaned);
  console.log(`${file}: ${countWords(raw)} -> ${countWords(cleaned)} words`);

  const texts = chunkText(cleaned, findHeadings(raw));
  for (const [i, text] of texts.entries()) {
    const number = String(i + 1).padStart(3, "0");
    chunks.push({ id: `${path.parse(file).name}-${number}`, source: file, text });
  }
  console.log(`${file}: ${texts.length} chunks`);
}

await writeFile(
  path.join(cleanDir, "chunks.json"),
  JSON.stringify(chunks, null, 2) + "\n",
);

const longest = Math.max(...chunks.map((chunk) => countWords(chunk.text)));
console.log(`Total: ${chunks.length} chunks, longest ${longest} words`);

// Step 3: embed. Batches keep memory use low.
const batchSize = 32;
const embedder = new DefaultEmbeddingFunction();
const vectors: number[][] = [];

for (let i = 0; i < chunks.length; i += batchSize) {
  const batch = chunks.slice(i, i + batchSize);
  vectors.push(...(await embedder.generate(batch.map((chunk) => chunk.text))));
}

console.log(`Embedded: ${chunks.length} chunks in, ${vectors.length} vectors out`);
if (vectors.length !== chunks.length) {
  throw new Error(
    `Embedding mismatch: ${chunks.length} chunks but ${vectors.length} vectors`,
  );
}

// Step 4: load.
const collectionName = "trailhead";
const chroma = new ChromaClient({ host: "localhost", port: 8000 });

try {
  await chroma.heartbeat();
} catch (error) {
  if (!(error instanceof ChromaConnectionError)) throw error;
  throw new Error(
    "Chroma isn't running at localhost:8000. Start it in another terminal with: npm run chroma",
    { cause: error },
  );
}

// Start from an empty collection, so no chunks from an earlier run are left.
try {
  await chroma.deleteCollection({ name: collectionName });
} catch (error) {
  // On the first run there is nothing to delete.
  if (!(error instanceof ChromaNotFoundError)) throw error;
}

const collection = await chroma.createCollection({
  name: collectionName,
  configuration: { hnsw: { space: "cosine" } },
  embeddingFunction: embedder,
});

await collection.add({
  ids: chunks.map((chunk) => chunk.id),
  embeddings: vectors,
  documents: chunks.map((chunk) => chunk.text),
  metadatas: chunks.map((chunk) => ({ source: chunk.source })),
});

console.log(`Final chunk count in "${collectionName}": ${await collection.count()}`);
