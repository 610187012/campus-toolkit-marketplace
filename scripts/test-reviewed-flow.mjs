/**
 * 簽章／reviewed 升級完整流程測試（P0-2 驗收）。
 *
 * 在暫存市集複本中實際執行：
 *   1. 作者用自己的 ed25519 私鑰簽章投稿（experimental）
 *   2. fork PR 狀態檢查（以 base index 比較）通過
 *   3. PR 驗證（跳過遠端 downloadUrl 檢查）通過
 *   4. 維護者只改狀態為 reviewed（不重新打包、不重新簽章）
 *   5. 驗證通過，作者簽章／zip／checksum 均未改變
 *   6. 未簽章的模組不可被升級為 reviewed
 */
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { keyIdOf } from "./lib/trusted-keys.mjs";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), "reviewed-flow-test-"));

function runNode(cwd, script, args, extraEnv = {}) {
  const result = spawnSync(process.execPath, [path.join(cwd, "scripts", script), ...args], {
    cwd,
    encoding: "utf-8",
    env: { ...process.env, ...extraEnv },
  });
  if (result.status !== 0) {
    throw new Error(
      `${script} 失敗（exit ${result.status}）：\n${result.stdout || ""}\n${result.stderr || ""}`
    );
  }
  return result;
}

function readJson(file) {
  return JSON.parse(fs.readFileSync(file, "utf-8").replace(/^\uFEFF/, ""));
}

function writeJson(file, value) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
}

function sha256File(file) {
  return crypto.createHash("sha256").update(fs.readFileSync(file)).digest("hex");
}

try {
  fs.cpSync(path.join(REPO_ROOT, "scripts"), path.join(tempRoot, "scripts"), { recursive: true });
  writeJson(path.join(tempRoot, "index.json"), { generatedAt: "2026-12-16T00:00:00.000Z", modules: [] });
  writeJson(path.join(tempRoot, "site", "index.json"), {
    generatedAt: "2026-12-16T00:00:00.000Z",
    modules: [],
  });
  writeJson(path.join(tempRoot, "base-index.json"), { modules: [] });

  // 作者金鑰（測試用，暫存目錄內；私鑰不進模組目錄）
  const { privateKey, publicKey } = crypto.generateKeyPairSync("ed25519");
  const publicKeyBase64 = publicKey.export({ type: "spki", format: "der" }).toString("base64");
  const keyPath = path.join(tempRoot, "author-test.key");
  fs.writeFileSync(keyPath, privateKey.export({ type: "pkcs8", format: "pem" }), "utf-8");
  writeJson(path.join(tempRoot, "keys.json"), {
    keys: [
      {
        author: "alice",
        keyId: keyIdOf(publicKeyBase64),
        publicKey: publicKeyBase64,
        status: "active",
        addedAt: "2026-12-16",
        repos: ["alice/demo-module"],
      },
    ],
  });

  // 模組來源
  const moduleDir = path.join(tempRoot, "module-src");
  for (const dir of ["admin", "student", "api", "components", "lib", "types"]) {
    fs.mkdirSync(path.join(moduleDir, dir), { recursive: true });
    fs.writeFileSync(path.join(moduleDir, dir, "placeholder.txt"), `${dir}\n`, "utf-8");
  }
  writeJson(path.join(moduleDir, "module.json"), {
    value: "demoModule",
    label: "示範模組",
    description: "測試用模組",
    status: "live",
    href: "/admin/demo",
    contractVersion: 1,
    minHostVersion: "0.704",
    license: "MIT",
    repository: "https://github.com/alice/demo-module",
    author: {
      author: "alice",
      authorUrl: "https://github.com/alice",
      version: "0.1.0",
      releasedAt: "2026-12-16",
    },
    provides: { student: false, parent: false, staff: false, admin: true },
    routes: [{ kind: "page", path: "/admin/demo" }],
    permission: { mode: "new", value: "demoModule", category: "校務資料" },
    dataCollections: [],
    hooks: [],
    changelog: [{ version: "0.1.0", releasedAt: "2026-12-16", notes: ["測試版。"] }],
  });

  // 1. 作者簽章投稿（experimental）
  runNode(
    tempRoot,
    "publish-module.mjs",
    [
      moduleDir,
      "--skip-commit",
      "--skip-check",
      "--status",
      "experimental",
      "--sign-key",
      keyPath,
    ],
    { SKIP_REMOTE_CHECK: "1" }
  );

  const zipPath = path.join(tempRoot, "releases", "demoModule-0.1.0.zip");
  assert.ok(fs.existsSync(zipPath), "應產生 release zip");
  const zipHashBefore = sha256File(zipPath);

  let rootIndex = readJson(path.join(tempRoot, "index.json"));
  let siteIndex = readJson(path.join(tempRoot, "site", "index.json"));
  let entry = rootIndex.modules.find((item) => item.id === "demoModule");
  assert.ok(entry, "index 應有 demoModule");
  assert.equal(entry.status, "experimental");
  assert.equal(entry.publicKey, publicKeyBase64, "應寫入作者公鑰");
  assert.ok(entry.signature, "應寫入作者簽章");
  assert.deepEqual(rootIndex.modules, siteIndex.modules, "兩份 index 的 modules 必須一致");

  // 2. fork PR 狀態檢查（base 是空 index，新增 experimental 應通過）
  runNode(tempRoot, "check-submission-status.mjs", [], {
    HEAD_REPO_FORK: "true",
    SUBMISSION_BASE_INDEX: path.join(tempRoot, "base-index.json"),
  });

  // 3. PR 驗證（本機已有 zip，不查遠端 downloadUrl）
  runNode(tempRoot, "validate-marketplace-index.mjs", [], { SKIP_REMOTE_CHECK: "1" });

  // 4. 維護者只改狀態，不重新打包／不重新簽章
  runNode(tempRoot, "promote-module.mjs", ["demoModule", "--status", "reviewed", "--skip-commit"]);

  rootIndex = readJson(path.join(tempRoot, "index.json"));
  siteIndex = readJson(path.join(tempRoot, "site", "index.json"));
  entry = rootIndex.modules.find((item) => item.id === "demoModule");
  assert.equal(entry.status, "reviewed");
  assert.equal(entry.publicKey, publicKeyBase64, "升級 reviewed 不可改公鑰");
  assert.ok(entry.signature, "升級 reviewed 應保留作者簽章");
  assert.deepEqual(rootIndex.modules, siteIndex.modules, "升級後兩份 index 仍須一致");
  assert.equal(sha256File(zipPath), zipHashBefore, "升級 reviewed 不可改 release zip");

  // 5. 升級後驗證仍通過
  runNode(tempRoot, "validate-marketplace-index.mjs", [], { SKIP_REMOTE_CHECK: "1" });

  // 6. 未簽章模組不可升級 reviewed
  rootIndex.modules = rootIndex.modules.map((item) => {
    if (item.id !== "demoModule") return item;
    const copy = { ...item, status: "experimental" };
    delete copy.signature;
    delete copy.publicKey;
    return copy;
  });
  siteIndex.modules = structuredClone(rootIndex.modules);
  writeJson(path.join(tempRoot, "index.json"), rootIndex);
  writeJson(path.join(tempRoot, "site", "index.json"), siteIndex);

  const denied = spawnSync(
    process.execPath,
    [path.join(tempRoot, "scripts", "promote-module.mjs"), "demoModule", "--status", "reviewed", "--skip-commit"],
    { cwd: tempRoot, encoding: "utf-8", env: { ...process.env, SKIP_REMOTE_CHECK: "1" } }
  );
  assert.notEqual(denied.status, 0, "未簽章模組升級 reviewed 應失敗");
  assert.match(`${denied.stdout}\n${denied.stderr}`, /簽章/);
  assert.equal(
    readJson(path.join(tempRoot, "index.json")).modules.find((item) => item.id === "demoModule").status,
    "experimental",
    "失敗時不可改狀態"
  );

  process.stdout.write(
    "[reviewed-flow] 作者簽章投稿 → fork PR 檢查 → 驗證 → 維護者升 reviewed → 再驗證 全部通過\n"
  );
} finally {
  fs.rmSync(tempRoot, { recursive: true, force: true });
}
