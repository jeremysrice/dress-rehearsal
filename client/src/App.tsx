import { useEffect, useState } from "react";
import { SearchBox } from "./SearchBox";

type Health = {
  server: string;
  database: string;
};

async function getStatus(signal: AbortSignal): Promise<string> {
  const baseUrl = String(import.meta.env.VITE_API_URL).replace(/\/+$/, "");
  const response = await fetch(`${baseUrl}/health`, { signal });
  // A 503 also carries this JSON, so there's no need to check response.ok.
  const health = (await response.json()) as Health;
  return `Server: ${health.server}. Database: ${health.database}.`;
}

export function App() {
  const [status, setStatus] = useState("Waking up the server...");

  useEffect(() => {
    const controller = new AbortController();

    getStatus(controller.signal)
      .then(setStatus)
      .catch(() => {
        if (!controller.signal.aborted) {
          setStatus("Couldn't reach the server. Try refreshing the page.");
        }
      });

    return () => controller.abort();
  }, []);

  return (
    <main>
      <h1>Dress Rehearsal</h1>
      <p role="status">{status}</p>
      <SearchBox />
    </main>
  );
}
