import { writeFile } from "node:fs/promises";

const apiKey = process.env.MAPS_EMBED_API_KEY?.trim();
const outputPath = process.argv[2];
if (!apiKey || !outputPath) {
  console.error("MAPS_EMBED_API_KEY and an output path are required.");
  process.exitCode = 1;
} else {
  await writeFile(outputPath, JSON.stringify({ mapsEmbedApiKey: apiKey }));
}
