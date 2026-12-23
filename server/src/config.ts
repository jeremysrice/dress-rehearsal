function requireEnv(name: string): string {
  const value = process.env[name];
  if (!value) {
    throw new Error(`Missing environment variable: ${name}`);
  }
  return value;
}

export const databaseUrl = requireEnv("DATABASE_URL");

// Browsers send the origin without a trailing slash, so normalize to match.
// This also rejects "*", which isn't a valid URL.
export const clientOrigin = new URL(requireEnv("CLIENT_URL")).origin;

export const port = Number(process.env.PORT) || 3001;
