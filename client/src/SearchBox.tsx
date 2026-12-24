import { useState } from "react";

type SearchResult = {
  id: string;
  source: string;
  text: string;
};

// The server sends results, or a message if something went wrong.
type SearchResponse = {
  results?: SearchResult[];
  message?: string;
};

async function postSearch(query: string): Promise<SearchResponse> {
  const baseUrl = String(import.meta.env.VITE_API_URL).replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}/search`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ query }),
  });
  // Errors also carry JSON, so there's no need to check response.ok.
  return (await response.json()) as SearchResponse;
}

export function SearchBox() {
  const [query, setQuery] = useState("");
  const [searching, setSearching] = useState(false);
  const [status, setStatus] = useState("");
  const [results, setResults] = useState<SearchResult[]>([]);

  async function search() {
    setSearching(true);
    setStatus("Searching...");
    setResults([]);
    try {
      const { results: found, message } = await postSearch(query);
      if (found) {
        setResults(found);
        setStatus(found.length === 0 ? "No results found." : "");
      } else {
        setStatus(message ?? "Something went wrong");
      }
    } catch {
      // The request failed, or the reply wasn't JSON, so it wasn't our server.
      setStatus("Couldn't reach the server. Try again in a minute.");
    } finally {
      setSearching(false);
    }
  }

  return (
    <section>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          void search();
        }}
      >
        <label htmlFor="search-query">Search the Trailhead documents</label>{" "}
        <input
          id="search-query"
          type="text"
          maxLength={300}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />{" "}
        <button type="submit" disabled={searching}>
          Search
        </button>
      </form>
      <p role="status">{status}</p>
      {results.map((result) => (
        <article key={result.id}>
          <h2>{result.source}</h2>
          {/* pre-wrap keeps the text's line breaks. */}
          <p style={{ whiteSpace: "pre-wrap" }}>{result.text}</p>
        </article>
      ))}
    </section>
  );
}
