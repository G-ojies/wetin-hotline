// Load .env if present (Node 20.12+). Imported first by the server so every module sees the values.
try {
  process.loadEnvFile();
} catch {
  /* no .env file: rely on the real environment */
}
