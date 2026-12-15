## 模組投稿（公開招募＋邀請審核）

> 本市場採公開招募＋邀請審核：任何人都可先開 issue 申請（使用「模組投稿／邀請申請」表單），維護者審核並邀請後才可送 PR；未取得邀請直接送出的 PR 會關閉。
> 取得邀請的投稿 PR 只能送 `experimental`；維護者審核後才會改 `reviewed`／`official`。
> 模組作者自己 repo 的 PR 由作者自行管理，不在本 PR 處理。

- 模組代碼（value）：
- 版本（author.version）：
- 模組原始碼 repo／tag：
- 邀請申請 issue／邀請紀錄：
- 是否已跑過 `module:check`（A 或 B）：
- 是否已用本人私鑰簽章投稿（`node scripts/publish-module.mjs <模組路徑> --skip-commit --status experimental --sign-key <私鑰檔>`）：
- 這次變更的集合（dataCollections）：
- 是否使用掛勾（公告／行事曆）：

## 投稿作者確認

- [ ] 我已開 issue 申請並取得維護者邀請（未取得邀請請勿送 PR）。
- [ ] 已登記作者公鑰，且本次投稿的 `signature`／`publicKey` 是我本人用自己的私鑰產生（私鑰未提交、未提供給他人）。
- [ ] 這個 PR 的 `status` 是 `experimental`（fork PR 不可自行標成 official／reviewed）。
- [ ] 我只新增或變更自己的模組，沒有修改既有 `official`／`reviewed` 模組、`keys.json`、`scripts/`、`.github/`。
- [ ] 我已在自己的 repo 留下對應的版本 tag 或 commit，可供維護者審核。
- [ ] 我了解實驗模組（`experimental`）不建議在正式環境安裝；審核通過後才會由維護者標為 `reviewed`。

## 維護者審核（由維護者填寫）

- [ ] 已確認作者已取得邀請，且 PR 只新增／變更 `experimental` 模組。
- [ ] 已對照 `docs/投稿與審核流程.md` 的最低限度審核清單。
- [ ] 已確認 `module:check`、版本／changelog、集合宣告與掛勾使用。
- [ ] 已確認作者簽章公鑰在 `keys.json` 為 active，且簽章對 zip 成立（若標為 `reviewed`）。
- [ ] 若升級為 `reviewed`，使用 `promote-module.mjs` 只改狀態並保留作者簽章（不重新簽章）。
- [ ] 已決定是否升級為 `reviewed` 或維持 `experimental`。
