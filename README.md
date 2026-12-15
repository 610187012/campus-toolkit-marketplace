# campus-toolkit marketplace

[![Validate marketplace index](https://github.com/takan003/campus-toolkit-marketplace/actions/workflows/validate-marketplace.yml/badge.svg)](https://github.com/takan003/campus-toolkit-marketplace/actions/workflows/validate-marketplace.yml)

This repository is the external module marketplace for the `campus-toolkit` host app.

It provides:

- a public marketplace index: `index.json`
- one or more module metadata definitions under `modules/`
- release assets under `releases/`

The host app reads the marketplace index and installs modules from the listed download URLs.

## Governance

- The host app (`campus-toolkit`) is **closed maintenance**: only the trusted team can open/merge PRs. Everyone else forks the host and syncs upstream.
- This marketplace is **open for recruitment with invitation-based review**: anyone may open an issue (using the module submission / invitation request form) describing the module, repository and maintainer. After the maintainer reviews the application and sends an invitation, invited authors may submit a fork PR; PRs sent without an invitation are closed without review. An invitation is not a guarantee of approval.
- Invited submissions use a **PR review model**: the PR must stay `experimental` until a maintainer reviews it and promotes it to `reviewed`／`official`.
- A module author's own repository follows the author's own PR/review policy; that is outside this marketplace's governance.
- Modules placed directly into a fork's `src/modules` are local modules and are not governed by this marketplace.

## Planning docs

- [模組起始模板](https://github.com/takan003/campus-toolkit-module-template) — 按 **Use this template** 建立自己的模組 repo（骨架、`module.json`、`AGENTS.md`、Hello 頁面與 API 都已放好）
- [功能模組開發指南（人類作者＋AI Agent）](./功能模組開發指南.md) — 從零開始的準備步驟、完整契約、AI 規則與可直接複製的 `AGENTS.md` 範例
- [模組開發與發布指南（精簡版）](./模組開發與發布指南.md) — module developers start here; full guide: `takan003/campus-toolkit` → `docs/選用功能模組開發者指南.md`
- [模組投稿與審核流程（B+，公開招募＋邀請審核）](./docs/投稿與審核流程.md)
- [公開邀請前就緒檢查](https://github.com/takan003/campus-toolkit/blob/main/docs/%E5%85%AC%E9%96%8B%E9%82%80%E8%AB%8B%E5%89%8D%E5%B0%B1%E7%B7%92%E6%AA%A2%E6%9F%A5.md) — 公開邀請外部作者前的 P0／P1 待辦
- [外部模組市集架設規劃書](./MARKETPLACE-PLAN.md)
- [主題市集規劃書](./主題市集規劃書.md)
- [模組市集精進方案規劃書（V2）](./模組市集精進方案規劃書.md)

## Directory structure

```text
campus-toolkit-marketplace/
├─ index.json
├─ keys.json
├─ README.md
├─ docs/
│  └─ 投稿與審核流程.md
├─ modules/
│  └─ examRegistration/
│     └─ module.json
├─ releases/
│  └─ examRegistration.zip
├─ .gitignore
└─ MARKETPLACE-PLAN.md
```

## Contract

Each `index.json` entry includes:

- `id`
- `name`
- `description`
- `status`（`official`／`reviewed`／`experimental`）
- `version`
- `latestVersion`
- `minHostVersion`
- `repoUrl`
- `downloadUrl`
- `checksumSha256`
- `category`
- `tags`
- `signature`／`publicKey`（`reviewed` 必填；ed25519 簽 zip sha256）

## Author keys (`keys.json`)

Each key record contains `author`, `keyId` (auto-computed from the public key),
`publicKey` (base64 ed25519 SPKI), `status` (`active`／`revoked`), and optional
`addedAt`, `note`, `repos`.

```bash
npm run keys:list          # list keys and status
npm run keys:validate      # validate keys.json (also runs in CI)
npm run keys:add -- --author <name> --public-key <base64> --repos owner/repo
npm run keys:revoke -- --key-id sha256:... --author <name>
npm run keys:rotate -- --author <name> --public-key <new-base64>
npm run keys:affected -- --key-id sha256:...
npm run keys:export-trust  # output MODULE_MARKET_TRUSTED_KEYS JSON for a host
```

Rotation uses an overlap window: add the new key first, re-sign and republish all
modules, then revoke the old key. Revoking a key makes every module signed with it
fail validation until it is re-signed or removed. See
[`docs/投稿與審核流程.md`](./docs/投稿與審核流程.md) for the full workflow.

## Security

- download URL must be trusted
- checksum must be validated before install
- `reviewed` must carry a valid ed25519 signature
- `publicKey` must match an active key in `keys.json` for the same author
- host version must satisfy `minHostVersion`
- only HTTPS URLs are recommended for production

For vulnerability reporting, see [`SECURITY.md`](SECURITY.md).
Do not open a public issue with reproducible attack details.

## Publishing checklist (required)

Before merging marketplace changes, make sure every module release passes all checks below.

Run a full preflight without writing anything (use `node` directly when passing flags;
some npm versions do not forward `--dry-run`／`--sign-key`, or set `PUBLISH_SIGN_KEY`／`PUBLISH_DRY_RUN`):

```bash
node scripts/publish-module.mjs <module path> --dry-run [--sign-key <ed25519 key>]
```

Invited authors sign their own `experimental` submission with their own private key:

```bash
node scripts/publish-module.mjs <module path> --skip-commit --status experimental --sign-key <author key>
```

After review, a maintainer promotes the status without re-signing or rebuilding (preserves the author signature):

```bash
node scripts/promote-module.mjs <moduleId> --status reviewed --push
```

The preflight now enforces:

1. `module:check` (host authoritative scanner; fails if unavailable unless `--skip-check`)
2. required paths: `module.json`, `admin/`, `student/`, `api/`, `components/`, `lib/`, `types/`
3. no sensitive files in the package (`.env*` except example/sample/template, `*.key`, `*.pem`, `.module-signing/`, etc.)
4. zip content verification: required paths exist, forbidden dirs (`node_modules`, `.git`, `.next`, `dist`, `build`) absent, and `module.json` inside the zip matches the source
5. 500KB zip limit and checksum calculation

Then confirm:

1. `releases/<moduleId>.zip` contains a complete module package.
2. `index.json` and `site/index.json` use identical `modules[]` records.
3. `version`, `latestVersion`, `minHostVersion` are valid semver (`x.y.z`).
4. `checksumSha256` is lowercase 64-hex and matches the actual zip digest.
5. `modules/<moduleId>/module.json` stays consistent with `index.json` (`value`, `author.version`, `minHostVersion`).
6. If `status=official` or `reviewed`, `signature` and `publicKey` are present, the key is active in `keys.json`, and the signature verifies the zip digest. If the zip content changed, `--sign-key` is required (old signatures cannot be reused).

Validation is enforced by CI workflow:

- [`.github/workflows/validate-marketplace.yml`](./.github/workflows/validate-marketplace.yml)
- [`scripts/validate-marketplace-index.mjs`](./scripts/validate-marketplace-index.mjs)

Run the same checks locally:

```bash
node scripts/validate-marketplace-index.mjs
node scripts/test-trusted-keys.mjs
node scripts/test-release-check.mjs
```

## Maintainer: required status checks

In GitHub **Settings → Branches**, make the `validate` check (workflow
`Validate marketplace index`) a required status check so a broken `index.json` or
`releases/*.zip` cannot reach `main`.

## License

[MIT](LICENSE)
