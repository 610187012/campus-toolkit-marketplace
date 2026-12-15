/**
 * Fork PR 投稿狀態檢查測試。
 * 覆蓋：未改動的既有 official 模組不影響 fork PR、新增／變更只能是 experimental、
 * 既有 official／reviewed 模組不可由 fork PR 修改。
 */
import assert from "node:assert/strict";
import { findSubmissionViolations } from "./check-submission-status.mjs";

const base = [
  { id: "officialModule", status: "official", version: "1.0.0" },
  { id: "reviewedModule", status: "reviewed", version: "1.0.0" },
  { id: "draftModule", status: "experimental", version: "0.1.0" },
];

// 未改動任何模組（包含 official／reviewed 原封不動）→ 通過
let result = findSubmissionViolations(base, structuredClone(base));
assert.deepEqual(result.changed, []);
assert.deepEqual(result.violations, []);

// 新增 experimental 模組 → 通過
result = findSubmissionViolations(base, [
  ...structuredClone(base),
  { id: "newModule", status: "experimental", version: "0.1.0" },
]);
assert.deepEqual(result.changed, ["newModule"]);
assert.deepEqual(result.violations, []);

// 新增 official -> 拒絕
result = findSubmissionViolations(base, [
  ...structuredClone(base),
  { id: "newModule", status: "official", version: "0.1.0" },
]);
assert.equal(result.violations.length, 1);
assert.match(result.violations[0], /newModule.*experimental/);

// 變更既有 experimental 模組且維持 experimental → 通過
const updatedBase = structuredClone(base);
updatedBase[2].version = "0.2.0";
result = findSubmissionViolations(base, updatedBase);
assert.deepEqual(result.changed, ["draftModule"]);
assert.deepEqual(result.violations, []);

// 修改既有 official 模組（即使改成 experimental）→ 拒絕
const hijack = structuredClone(base);
hijack[0] = { id: "officialModule", status: "experimental", version: "9.9.9" };
result = findSubmissionViolations(base, hijack);
assert.equal(result.violations.length, 1);
assert.match(result.violations[0], /officialModule.*既有 official 模組不可/);

// 修改既有 reviewed 模組（維持 reviewed）→ 拒絕
const tamper = structuredClone(base);
tamper[1].version = "1.0.1";
result = findSubmissionViolations(base, tamper);
assert.equal(result.violations.length, 1);
assert.match(result.violations[0], /reviewedModule.*既有 reviewed 模組不可/);

// 既有 experimental 模組被改成 reviewed → 拒絕
const promoteSelf = structuredClone(base);
promoteSelf[2].status = "reviewed";
result = findSubmissionViolations(base, promoteSelf);
assert.equal(result.violations.length, 1);
assert.match(result.violations[0], /draftModule.*只能送 experimental/);

process.stdout.write("[submission-status] fork PR 狀態比較全部通過\n");
