import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import crypto from "node:crypto";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import {
  assertNoSensitiveFiles,
  assertRequiredModulePaths,
  verifyZipArchive,
} from "./lib/release-check.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAX_ZIP_BYTES = 500 * 1024;
const MAX_NOTES = 3;
const EXCLUDED_NAMES = new Set([".git", "node_modules", ".next", "package-lock.json"]);
const RAW_RELEASES_BASE =
  "https://raw.githubusercontent.com/takan003/campus-toolkit-marketplace/main/releases";
const GITHUB_BASE = "https://github.com/takan003";

function fail(message) {
  console.error(`[publish] ${message}`);
  process.exit(1);
}

function readJson(filePath) {
  const text = fs.readFileSync(filePath, "utf-8").replace(/^\uFEFF/, "");
  try {
    return JSON.parse(text);
  } catch (error) {
    fail(`${path.relative(ROOT, filePath)} 不是合法 JSON：${error instanceof Error ? error.message : String(error)}`);
  }
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
}

function sha256File(filePath) {
  return crypto.createHash("sha256").update(fs.readFileSync(filePath)).digest("hex");
}

function run(command, args, options = {}) {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    encoding: "utf-8",
    ...options,
  });
  if (result.status !== 0) {
    fail(
      `${command} ${args.join(" ")} 失敗：\n${(result.stderr || "").trim()}\n${(result.stdout || "").trim()}`
    );
  }
  return result;
}

function git(args, options = {}) {
  return run("git", args, options);
}

/** 找宿主 module-check（優先用 A，其次 SDK）；找不到就要求 --skip-check */
function resolveModuleChecker() {
  const candidates = [
    process.env.MODULE_CHECK_SCRIPT,
    path.resolve(ROOT, "..", "campus-toolkit", "scripts", "module-check.mjs"),
    path.resolve(ROOT, "..", "module-sdk", "bin", "module-check.mjs"),
  ].filter(Boolean);
  return candidates.find((candidate) => fs.existsSync(candidate)) ?? null;
}

function runModuleCheck(modulePath, enabled) {
  if (!enabled) {
    console.warn("[publish] 已跳過 module-check（--skip-check）——不建議用於正式上架。");
    return;
  }
  const checker = resolveModuleChecker();
  if (!checker) {
    fail(
      "找不到 module-check（請設定 MODULE_CHECK_SCRIPT，或把 campus-toolkit／module-sdk 放在 C 的上一層）；確定要跳過請加 --skip-check"
    );
  }
  console.log(`[publish] 執行 module-check：${checker}`);
  run(process.execPath, [checker, modulePath], { stdio: "inherit" });
}

function quotePowerShell(value) {
  return `'${value.replace(/'/g, "''")}'`;
}

function createZip(sourceDir, zipPath) {
  fs.rmSync(zipPath, { force: true });

  if (process.platform === "win32") {
    const items = fs
      .readdirSync(sourceDir, { withFileTypes: true })
      .filter((entry) => !EXCLUDED_NAMES.has(entry.name) && !entry.name.endsWith(".log"))
      .map((entry) => path.join(sourceDir, entry.name));
    if (items.length === 0) {
      fail(`模組目錄是空的：${sourceDir}`);
    }
    const pathList = items.map((item) => quotePowerShell(item)).join(",");
    const command = `Compress-Archive -Path @(${pathList}) -DestinationPath ${quotePowerShell(zipPath)} -Force`;
    run("powershell", ["-NoProfile", "-ExecutionPolicy", "Bypass", "-Command", command]);
    return;
  }

  run("zip", [
    "-r",
    "-q",
    zipPath,
    ".",
    "-x",
    "node_modules/*",
    ".git/*",
    ".next/*",
    "package-lock.json",
    "*.log",
  ], { cwd: sourceDir });
}

function envFlag(name) {
  const value = process.env[name]?.trim().toLowerCase();
  return value === "1" || value === "true";
}

function envString(name) {
  const value = process.env[name]?.trim();
  return value ? value : null;
}

function parseArgs(argv) {
  const options = {
    modulePath: null,
    push: envFlag("PUBLISH_PUSH"),
    commit: !envFlag("PUBLISH_SKIP_COMMIT"),
    validate: !envFlag("PUBLISH_SKIP_VALIDATE"),
    category: envString("PUBLISH_CATEGORY"),
    tags: envString("PUBLISH_TAGS"),
    status: envString("PUBLISH_STATUS"),
    signKey: envString("PUBLISH_SIGN_KEY"),
    dryRun: envFlag("PUBLISH_DRY_RUN"),
    skipCheck: envFlag("PUBLISH_SKIP_CHECK"),
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--push") options.push = true;
    else if (arg === "--skip-commit" || arg === "--no-commit") options.commit = false;
    else if (arg === "--skip-validate" || arg === "--no-validate") options.validate = false;
    else if (arg === "--category") options.category = argv[++i] ?? null;
    else if (arg === "--tags") options.tags = argv[++i] ?? null;
    else if (arg === "--status") options.status = argv[++i] ?? null;
    else if (arg === "--sign-key") options.signKey = argv[++i] ?? null;
    else if (arg === "--dry-run") options.dryRun = true;
    else if (arg === "--skip-check" || arg === "--no-check") options.skipCheck = true;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "用法：node scripts/publish-module.mjs <模組 repo 路徑> [--push] [--skip-commit] [--skip-validate] [--skip-check] [--dry-run] [--category 類別] [--tags a,b] [--status official|reviewed|experimental] [--sign-key <ed25519私鑰檔>]",
          "",
          "建議用 node 直接執行（部分 npm 版本不會把 --dry-run／--sign-key 等旗標傳進腳本）。",
          "也可用環境變數傳遞旗標：PUBLISH_SIGN_KEY、PUBLISH_STATUS、PUBLISH_DRY_RUN、PUBLISH_PUSH、PUBLISH_SKIP_COMMIT、PUBLISH_SKIP_VALIDATE、PUBLISH_SKIP_CHECK。",
          "",
          "自動完成：module-check、必要目錄／敏感檔檢查、壓縮 release、zip 內容比對、複製 module.json、更新 index/site、產生 notes.txt、驗證。",
          "  --dry-run       只做檢查與暫存 zip，不寫入 index／release／commit",
          "  --skip-check    跳過 module-check（不建議）",
          "  --sign-key      作者用自己的 ed25519 私鑰對 release zip 簽章並寫入 signature／publicKey",
        ].join("\n")
      );
      process.exit(0);
    } else if (arg.startsWith("--")) {
      fail(`未知參數：${arg}`);
    } else if (!options.modulePath) {
      options.modulePath = arg;
    } else {
      fail(`只能指定一個模組路徑，多出來的是：${arg}`);
    }
  }

  if (!options.modulePath) {
    fail("請指定模組 repo 路徑，例如：node scripts/publish-module.mjs ..\\selfDirectedLearning");
  }
  return options;
}

const options = parseArgs(process.argv.slice(2));
const moduleDir = path.resolve(process.cwd(), options.modulePath);
const manifestPath = path.join(moduleDir, "module.json");
if (!fs.existsSync(manifestPath)) {
  fail(`找不到 module.json：${manifestPath}`);
}

const manifest = readJson(manifestPath);
const id = typeof manifest.value === "string" ? manifest.value.trim() : "";
const version =
  manifest && manifest.author && typeof manifest.author.version === "string"
    ? manifest.author.version.trim()
    : "";
const minHostVersion =
  typeof manifest.minHostVersion === "string" ? manifest.minHostVersion.trim() : "";
const marketName =
  typeof manifest.marketName === "string" ? manifest.marketName.trim() : "";

if (marketName.length > 120) {
  fail("module.json 的 marketName 不可超過 120 字");
}

if (!/^[A-Za-z][A-Za-z0-9]*$/.test(id)) {
  fail(`module.json 的 value 不合法：${id || "(空)"}`);
}
if (!/^\d+\.\d+(?:\.\d+)?$/.test(version)) {
  fail(`module.json 的 author.version 不是版本格式：${version || "(空)"}`);
}
if (!/^\d+\.\d+(?:\.\d+)?$/.test(minHostVersion)) {
  fail(`module.json 的 minHostVersion 不是版本格式：${minHostVersion || "(空)"}`);
}

const changelog = Array.isArray(manifest.changelog) ? manifest.changelog : [];
const latestEntry = changelog[0];
if (!latestEntry || latestEntry.version !== version) {
  fail(
    `module.json 的 changelog[0].version（${latestEntry?.version ?? "缺少"}）必須等於 author.version（${version}）`
  );
}
if (!Array.isArray(latestEntry.notes)) {
  fail("module.json 的 changelog[0].notes 必須是陣列");
}

let releaseNotes = latestEntry.notes
  .map((note) => (typeof note === "string" ? note.trim() : ""))
  .filter(Boolean);
if (releaseNotes.length === 0) {
  fail("module.json 的 changelog[0].notes 沒有可用內容");
}
if (releaseNotes.length > MAX_NOTES) {
  console.warn(
    `[publish] changelog[0].notes 有 ${releaseNotes.length} 點，依規則只取前 ${MAX_NOTES} 點；其餘請刪除或合併。`
  );
  releaseNotes = releaseNotes.slice(0, MAX_NOTES);
}

assertRequiredModulePaths(moduleDir);
assertNoSensitiveFiles(moduleDir);
runModuleCheck(moduleDir, !options.skipCheck);

const indexFiles = [path.join(ROOT, "index.json"), path.join(ROOT, "site", "index.json")];
const indexes = indexFiles.map((filePath) => {
  if (!fs.existsSync(filePath)) fail(`缺少 ${path.relative(ROOT, filePath)}`);
  const index = readJson(filePath);
  if (!Array.isArray(index.modules)) fail(`${path.relative(ROOT, filePath)} 缺少 modules 陣列`);
  return index;
});

const existing =
  indexes[0].modules.find((entry) => entry && entry.id === id) ??
  indexes[1].modules.find((entry) => entry && entry.id === id) ??
  null;

const name = marketName || existing?.name || manifest.label || id;
const description = existing?.description ?? manifest.description ?? name;
const repoUrl = existing?.repoUrl ?? manifest.repository ?? `${GITHUB_BASE}/${id}`;
const category = options.category ?? existing?.category ?? "academics";
const tags =
  options.tags
    ?.split(",")
    .map((tag) => tag.trim())
    .filter(Boolean) ??
  existing?.tags ??
  (Array.isArray(manifest.keywords) ? manifest.keywords.filter((tag) => typeof tag === "string" && tag.trim()) : null) ??
  [id];

if (tags.length === 0) fail("tags 不可為空");

const status = options.status ?? existing?.status ?? "experimental";
if (!["official", "reviewed", "experimental"].includes(status)) {
  fail(`status 需為 official／reviewed／experimental，實得：${status}`);
}

const zipName = `${id}-${version}.zip`;
const zipDir = options.dryRun
  ? fs.mkdtempSync(path.join(os.tmpdir(), "campus-market-publish-"))
  : path.join(ROOT, "releases");
fs.mkdirSync(zipDir, { recursive: true });
const zipPath = path.join(zipDir, zipName);
createZip(moduleDir, zipPath);

const zipSize = fs.statSync(zipPath).size;
if (zipSize > MAX_ZIP_BYTES) {
  fail(`release 壓縮檔 ${(zipSize / 1024).toFixed(1)}KB 超過 500KB 上限`);
}
const zipCheck = verifyZipArchive(zipPath, moduleDir);
const checksumSha256 = sha256File(zipPath);

let signature;
let publicKey;
if (options.signKey) {
  if (!fs.existsSync(options.signKey)) fail(`簽章私鑰不存在：${options.signKey}`);
  const privateKey = crypto.createPrivateKey(fs.readFileSync(options.signKey));
  signature = crypto.sign(null, Buffer.from(checksumSha256, "hex"), privateKey).toString("base64");
  publicKey = crypto.createPublicKey(privateKey).export({ type: "spki", format: "der" }).toString("base64");
}

const checksumChanged = !existing || existing.checksumSha256 !== checksumSha256;
const hasValidExistingSignature = !checksumChanged && Boolean(existing?.signature && existing?.publicKey);
const signedStatus = status === "official" || status === "reviewed";
if (signedStatus && !signature && !hasValidExistingSignature) {
  fail(
    checksumChanged
      ? "status=official／reviewed 且套件內容已變更，必須用 --sign-key 重新簽章"
      : "status=official／reviewed 需要 --sign-key（目前沒有可沿用的簽章）"
  );
}

if (options.dryRun) {
  fs.rmSync(zipDir, { recursive: true, force: true });
  console.log(
    `[publish] dry-run：${id} v${version} 檢查通過（${(zipSize / 1024).toFixed(1)}KB、${zipCheck.files} 個檔案），未寫入 index／release／commit。`
  );
  process.exit(0);
}

const manifestDest = path.join(ROOT, "modules", id, "module.json");
fs.mkdirSync(path.dirname(manifestDest), { recursive: true });
fs.copyFileSync(manifestPath, manifestDest);

const entry = {
  ...(existing ?? {}),
  ...(signature && publicKey ? { signature, publicKey } : {}),
  id,
  name,
  description,
  status,
  version,
  latestVersion: version,
  minHostVersion,
  repoUrl,
  downloadUrl: `${RAW_RELEASES_BASE}/${zipName}`,
  checksumSha256,
  category,
  tags,
  releaseNotes,
};
if (checksumChanged && !signature) {
  // 內容已變更但沒有重新簽章：不能沿用舊簽章（會對不上新 zip）
  delete entry.signature;
  delete entry.publicKey;
}

const now = new Date().toISOString();
for (const index of indexes) {
  const position = index.modules.findIndex((item) => item && item.id === id);
  if (position >= 0) index.modules[position] = entry;
  else index.modules.push(entry);
  index.generatedAt = now;
}
writeJson(indexFiles[0], indexes[0]);
writeJson(indexFiles[1], indexes[1]);

const today = now.slice(0, 10);
const notesText = `${id} v${version}（${today}）\n\n${releaseNotes.map((note) => `- ${note}`).join("\n")}\n`;
fs.writeFileSync(path.join(ROOT, "releases", "notes.txt"), notesText, "utf-8");

if (options.validate) {
  run(process.execPath, [path.join(ROOT, "scripts", "validate-marketplace-index.mjs")], {
    env: { ...process.env, SKIP_REMOTE_CHECK: "1" },
    stdio: "inherit",
  });
}

const commitMessage = `release: publish ${id} v${version}`;
const filesToCommit = [
  "index.json",
  "site/index.json",
  `modules/${id}/module.json`,
  `releases/${zipName}`,
  "releases/notes.txt",
];

if (options.commit) {
  git(["add", "--", ...filesToCommit]);
  const staged = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: ROOT });
  if (staged.status === 0) {
    console.log("[publish] 沒有變更需要 commit。");
  } else {
    git(["commit", "-m", commitMessage]);
    console.log(`[publish] 已 commit：${commitMessage}`);
  }
  if (options.push) {
    git(["push"]);
    console.log("[publish] 已 push。");
  }
}

console.log(`[publish] ${id} v${version}`);
console.log(`[publish] release：releases/${zipName}（${(zipSize / 1024).toFixed(1)}KB）`);
console.log(`[publish] releaseNotes：${releaseNotes.length} 點`);
for (const note of releaseNotes) console.log(`  - ${note}`);
if (!options.commit) console.log("[publish] 未 commit（--no-commit）。");
