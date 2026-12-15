/**
 * 維護者審核後升級／調整模組狀態（不重新打包、不重新簽章）。
 *
 * 只修改 index.json 與 site/index.json 的 status 欄位，保留作者既有的
 * signature／publicKey／checksumSha256／version／releaseNotes 與 release zip。
 * 簽章必須由作者本人用自己的私鑰產生；維護者不應持有或代用作者私鑰。
 *
 * 用法：
 *   node scripts/promote-module.mjs <moduleId> --status reviewed [--push] [--skip-commit]
 *   node scripts/promote-module.mjs <moduleId> --status experimental --skip-commit
 */
import fs from "node:fs";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const STATUSES = ["official", "reviewed", "experimental"];

function fail(message) {
  console.error(`[promote] ${message}`);
  process.exit(1);
}

function readJsonFile(filePath, label) {
  let text;
  try {
    text = fs.readFileSync(filePath, "utf-8").replace(/^\uFEFF/, "");
  } catch {
    fail(`找不到 ${label}：${filePath}`);
  }
  try {
    return JSON.parse(text);
  } catch (error) {
    fail(`${label} 不是合法 JSON：${error instanceof Error ? error.message : String(error)}`);
  }
}

function parseArgs(argv) {
  const options = {
    id: null,
    status: null,
    push: false,
    commit: true,
    validate: true,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === "--status") options.status = argv[++i] ?? null;
    else if (arg === "--push") options.push = true;
    else if (arg === "--skip-commit" || arg === "--no-commit") options.commit = false;
    else if (arg === "--skip-validate" || arg === "--no-validate") options.validate = false;
    else if (arg === "--help" || arg === "-h") {
      console.log(
        [
          "用法：node scripts/promote-module.mjs <moduleId> --status reviewed|official|experimental [--push] [--skip-commit] [--skip-validate]",
          "",
          "只改 index.json／site/index.json 的 status，保留作者的 signature／publicKey 與 release zip。",
          "  --push          驗證通過後 commit 並 push",
          "  --skip-commit   只寫入檔案不 commit",
          "  --skip-validate 跳過驗證（不建議）",
        ].join("\n")
      );
      process.exit(0);
    } else if (arg.startsWith("--")) {
      fail(`未知參數：${arg}`);
    } else if (!options.id) {
      options.id = arg;
    } else {
      fail(`只能指定一個模組 id，多出來的是：${arg}`);
    }
  }
  if (!options.id) fail("缺少 <moduleId>");
  if (!options.status) fail("缺少 --status（official／reviewed／experimental）");
  if (!STATUSES.includes(options.status)) {
    fail(`status 需為 official／reviewed／experimental，實得：${options.status}`);
  }
  return options;
}

/**
 * 在兩份 index 中設定指定模組狀態（純函式，回傳更新後的 index 物件）。
 * 只改 status（與 generatedAt），其餘欄位保持不變。
 */
export function setModuleStatusInIndexes(rootIndex, siteIndex, id, status, now = new Date().toISOString()) {
  for (const [name, index] of [["index.json", rootIndex], ["site/index.json", siteIndex]]) {
    if (!index || typeof index !== "object" || !Array.isArray(index.modules)) {
      throw new Error(`${name} 必須包含 modules 陣列`);
    }
  }
  const rootEntry = rootIndex.modules.find((item) => item && item.id === id);
  const siteEntry = siteIndex.modules.find((item) => item && item.id === id);
  if (!rootEntry || !siteEntry) {
    throw new Error(`找不到模組「${id}」（index.json 與 site/index.json 都必須有）`);
  }
  if ((status === "reviewed" || status === "official") && !(rootEntry.signature && rootEntry.publicKey)) {
    throw new Error(
      `模組「${id}」尚未有作者簽章（signature／publicKey），無法設定為 ${status}；請作者用自己的私鑰簽章後再送 PR，維護者不可代簽`
    );
  }
  if ((status === "reviewed" || status === "official") && !(siteEntry.signature && siteEntry.publicKey)) {
    throw new Error(
      `模組「${id}」在 site/index.json 尚未有作者簽章（signature／publicKey），無法設定為 ${status}`
    );
  }

  const update = (modules) =>
    modules.map((item) => (item && item.id === id ? { ...item, status } : item));

  return {
    rootIndex: { ...rootIndex, modules: update(rootIndex.modules), generatedAt: now },
    siteIndex: { ...siteIndex, modules: update(siteIndex.modules), generatedAt: now },
  };
}

function writeJson(filePath, value) {
  fs.writeFileSync(filePath, `${JSON.stringify(value, null, 2)}\n`, "utf-8");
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

function main() {
  const options = parseArgs(process.argv.slice(2));
  const indexFile = path.join(ROOT, "index.json");
  const siteIndexFile = path.join(ROOT, "site", "index.json");
  const rootRaw = fs.readFileSync(indexFile, "utf-8");
  const siteRaw = fs.readFileSync(siteIndexFile, "utf-8");
  const rootIndex = readJsonFile(indexFile, "index.json");
  const siteIndex = readJsonFile(siteIndexFile, "site/index.json");

  const before = (rootIndex.modules || []).find((item) => item && item.id === options.id);
  const previousStatus = before?.status ?? null;
  let next;
  try {
    next = setModuleStatusInIndexes(rootIndex, siteIndex, options.id, options.status);
  } catch (error) {
    fail(error instanceof Error ? error.message : String(error));
  }

  const entry = next.rootIndex.modules.find((item) => item && item.id === options.id);
  if (!entry) fail(`找不到模組「${options.id}」`);
  if (
    before &&
    (before.signature !== entry.signature ||
      before.publicKey !== entry.publicKey ||
      before.checksumSha256 !== entry.checksumSha256 ||
      before.version !== entry.version)
  ) {
    fail("內部錯誤：狀態更新不應修改簽章、公鑰、checksum 或版本");
  }

  writeJson(indexFile, next.rootIndex);
  writeJson(siteIndexFile, next.siteIndex);

  const rollback = () => {
    fs.writeFileSync(indexFile, rootRaw, "utf-8");
    fs.writeFileSync(siteIndexFile, siteRaw, "utf-8");
  };

  if (options.validate) {
    const result = spawnSync(process.execPath, [path.join(ROOT, "scripts", "validate-marketplace-index.mjs")], {
      cwd: ROOT,
      env: { ...process.env, SKIP_REMOTE_CHECK: "1" },
      stdio: "inherit",
    });
    if (result.status !== 0) {
      rollback();
      fail("驗證失敗，已還原 index.json 與 site/index.json");
    }
  }

  const message = `review: set ${options.id} status to ${options.status}`;
  if (options.commit) {
    run("git", ["add", "--", "index.json", "site/index.json"]);
    const staged = spawnSync("git", ["diff", "--cached", "--quiet"], { cwd: ROOT });
    if (staged.status === 0) {
      console.log("[promote] 沒有變更需要 commit。");
    } else {
      run("git", ["commit", "-m", message]);
      console.log(`[promote] 已 commit：${message}`);
    }
    if (options.push) {
      run("git", ["push"]);
      console.log("[promote] 已 push。");
    }
  } else {
    console.log("[promote] 未 commit（--skip-commit）。");
  }

  console.log(
    `[promote] ${options.id}：${previousStatus ?? "(無)"} → ${options.status}（保留作者簽章與 release zip）`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
