import test from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("../scripts/create-pages-config.js", import.meta.url));

test("公開設定を環境変数から生成し、未設定時は失敗する", async () => {
  const directory = await mkdtemp(join(tmpdir(), "bus-pages-test-"));
  const output = join(directory, "maps-config.json");
  try {
    const success = spawnSync(process.execPath, [script, output], {
      env: { ...process.env, MAPS_EMBED_API_KEY: "test-key" },
      encoding: "utf8"
    });
    assert.equal(success.status, 0, success.stderr);
    assert.deepEqual(JSON.parse(await readFile(output, "utf8")), { mapsEmbedApiKey: "test-key" });
    assert.doesNotMatch(success.stdout + success.stderr, /test-key/);
    await rm(output);
    const missing = spawnSync(process.execPath, [script, output], {
      env: { ...process.env, MAPS_EMBED_API_KEY: "" },
      encoding: "utf8"
    });
    assert.notEqual(missing.status, 0);
    assert.match(missing.stderr, /MAPS_EMBED_API_KEY/);
    await assert.rejects(readFile(output), { code: "ENOENT" });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
});
