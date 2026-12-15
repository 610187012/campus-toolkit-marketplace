/**
 * Fork PR 的投稿只能送 experimental。
 *
 * 投稿者可以提出模組，但不能自己把狀態改成 official／reviewed；
 * 這兩個狀態要在維護者審核後，由上游分支變更或由維護者提交。
 *
 * 與 base branch 的 index.json 比較，只限制「新增或變更」的模組：
 * - 未被改動的既有 official／reviewed 模組不影響 fork PR。
 * - 既有 official／reviewed 模組不可由 fork PR 修改（避免覆寫／降級官方模組）。
 * - 新增或變更的模組，狀態只能是 experimental。
 */
import fs from "node:fs";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function fail(message) {
  console.error(`[submission] ${message}`);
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

/**
 * 比較 base 與 head 的 modules[]，回傳被變更的模組與不合格原因。
 * 純函式，供 CLI 與測試共用。
 */
export function findSubmissionViolations(baseModules, headModules) {
  const baseById = new Map();
  for (const item of Array.isArray(baseModules) ? baseModules : []) {
    if (item && typeof item === "object" && typeof item.id === "string") {
      baseById.set(item.id, item);
    }
  }

  const changed = [];
  const violations = [];
  for (const item of Array.isArray(headModules) ? headModules : []) {
    if (!item || typeof item !== "object" || typeof item.id !== "string") continue;
    const base = baseById.get(item.id);
    if (base && isDeepStrictEqual(base, item)) continue;

    changed.push(item.id);
    if (base && base.status !== "experimental") {
      violations.push(`${item.id}：既有 ${String(base.status)} 模組不可由 fork PR 修改`);
    } else if (item.status !== "experimental") {
      violations.push(
        `${item.id}：新增／變更的模組只能送 experimental（目前 ${String(item.status)}）`
      );
    }
  }

  return { changed, violations };
}

function readBaseModules() {
  const baseFile = process.env.SUBMISSION_BASE_INDEX?.trim();
  if (baseFile) {
    const index = readJsonFile(path.resolve(ROOT, baseFile), "SUBMISSION_BASE_INDEX");
    return Array.isArray(index.modules) ? index.modules : [];
  }

  const baseSha = process.env.PR_BASE_SHA?.trim() || process.env.GITHUB_BASE_SHA?.trim();
  if (!baseSha) {
    fail("fork PR 狀態檢查需要 base index：請設定 SUBMISSION_BASE_INDEX 或 PR_BASE_SHA");
  }
  const result = spawnSync("git", ["show", `${baseSha}:index.json`], {
    cwd: ROOT,
    encoding: "utf-8",
  });
  if (result.status !== 0) {
    fail(
      `無法從 git 讀取 base index（${baseSha}:index.json）：${(result.stderr || result.stdout || "").trim()}`
    );
  }
  try {
    const index = JSON.parse((result.stdout || "").replace(/^\uFEFF/, ""));
    return Array.isArray(index.modules) ? index.modules : [];
  } catch (error) {
    fail(`base index 不是合法 JSON：${error instanceof Error ? error.message : String(error)}`);
  }
}

function main() {
  const isForkPr = process.env.HEAD_REPO_FORK === "true";
  if (!isForkPr) {
    console.log("[submission] 非 fork PR，略過狀態限制。");
    return;
  }

  const headIndex = readJsonFile(path.join(ROOT, "index.json"), "index.json");
  const headModules = Array.isArray(headIndex.modules) ? headIndex.modules : [];
  const baseModules = readBaseModules();
  const { changed, violations } = findSubmissionViolations(baseModules, headModules);

  if (violations.length > 0) {
    console.error(
      `[submission] fork PR 只能新增或變更 status=experimental 的模組；不合格：${violations.join("、")}`
    );
    process.exit(1);
  }

  console.log(
    `[submission] fork PR 狀態檢查通過：變更 ${changed.length} 個模組（${changed.join("、") || "無"}），皆為 experimental。`
  );
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main();
}
