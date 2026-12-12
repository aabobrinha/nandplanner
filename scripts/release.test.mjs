import test from "node:test";
import assert from "node:assert/strict";
import { makeManifest } from "./release-manifest.mjs";

test("manifesto aponta para o instalador assinado da mesma versão", () => {
  const manifest = makeManifest({ version: "0.2.0", filename: "nandplanner_0.2.0_x64-setup.exe", signature: "YWJjZA==\n", notes: "Quadros na nuvem", date: "2026-12-12T12:00:00Z" });
  assert.equal(manifest.platforms["windows-x86_64"].signature, "YWJjZA==");
  assert.equal(manifest.platforms["windows-x86_64"].url, "https://github.com/aabobrinha/nandplanner/releases/download/v0.2.0/nandplanner_0.2.0_x64-setup.exe");
  assert.equal(manifest.version, "0.2.0");
  assert.equal(manifest.notes, "Quadros na nuvem");
});
test("recusa artefato sem assinatura, versão inválida e caminhos externos", () => {
  const valid = { version: "0.2.0", filename: "nandplanner_0.2.0_x64-setup.exe", signature: "YWJjZA==" };
  assert.throws(() => makeManifest({ ...valid, signature: "" }));
  assert.throws(() => makeManifest({ ...valid, version: "../../latest" }));
  assert.throws(() => makeManifest({ ...valid, filename: "../other-setup.exe" }));
});
