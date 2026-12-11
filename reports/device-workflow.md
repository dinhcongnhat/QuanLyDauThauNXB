# Device procurement workflow verification

Test environment: Docker stack at `http://127.0.0.1`, 17 November 2026 UTC. Only uniquely named `TEST_DEVICE_*` users/projects were created. Existing accounts and unrelated records were not overwritten. Test passwords are kept outside the repository in `/home/nxb/backups/dauthau/test-accounts-devices.json` with mode `0600`.

## Regressions reproduced before fixing

- Initial live run: **22 passed, 38 failed**. Evidence: `artifacts/devices/baseline-results.json`. The live backend had an empty `/app/FileMau` mount even though the host held 43 originals. Recreating the backend restored the mount.
- Budget, direct appointment and payment registries referenced filenames/folders absent from the supplied set. Template/download requests returned HTTP 500. The registries now use the exact originals.
- The original document regression required two absent cover sheets and an absent KHLCNT folder. Missing originals now return an explanatory 404. KHLCNT uses the existing built-in generators and exposes `templateSource: BUILTIN`; the UI identifies that source. Cover download/preview actions are hidden when unavailable; downloaded bundles contain a `Luu-y.txt` explaining what is missing.
- The implementation payment schedule was already an attachment step in the UI, but the backend still advertised a generated DOCX. Its metadata and ZIP inventory now consistently treat it as attachment only.
- Reopening/editing LCNT and payment forms left `attachmentPath` pointing to a previously generated DOCX. The failing regression in `backend/scripts/test-generated-document-refresh.ts` demonstrated the stale preview. Saving edits now invalidates that generated path.
- The supplied budget templates use `SoToTrinh`, `SoQuyetDinh`, `Ngay`, `Thang`, `Nam` rather than the UI's common document identity fields. Content assertions reproduced empty document numbers. Numbers, source proposal references and date components now reach the originals. Budget forms expose additional fields from the actual DOCX and preserve those values when editing existing documents.
- Thirteen originals include malformed tokens such as `{{{MaSoHD}}`. A content regression demonstrated missing contract numbers in settlement documents. Run normalization now repairs the extra brace before extracting/replacing fields. Contract and citation aliases follow current values after late edits.

## Executed cases

- Equipment operator and project manager, separate authorized approver, and an unrelated equipment operator were created through the API.
- Budget proposal → budget decision → separate approval; KHLCNT proposal → decision → separate approval. Pending decision edits were rejected.
- All three LCNT methods: direct appointment (6 steps), competitive quotation (13), open tender (13). Attempts to skip predecessors and outsider mutations were rejected. Attachment steps used real generated DOCX uploads; decision steps used approval requests and a separate approver.
- Consulting payment (4 steps), nonconsulting payment (5), implementation payment (12). Actual DOCX/PDF downloads were checked at each supported template step; the missing schedule original used an uploaded attachment.
- Completed prior LCNT/payment steps were reopened, edited, completed again after later steps existed. An approved budget was reopened, edited and reapproved after the downstream workflows existed. Bundle downloads record missing cover originals.
- Browser pages for the operator: equipment budgets, KHLCNT, three LCNT processes and three payment processes. Screenshots are in `artifacts/devices/`.

The first corrected live run completed **90 passed, 0 failed** (run `20261117184508_2a1f`). Further content and preview regressions were then added for the final build; the latest `artifacts/devices/results.json` is the authoritative live run.

## Source verification and artifacts

- `backend/scripts/test-filemau-inventory.ts`: all **43 supplied originals**, **15 LCNT template mappings**, **20 payment template mappings**, **1 attachment-only payment step**, and both KHLCNT built-in outputs. Checks valid DOCX archives, no unresolved placeholders or object serialization, malformed field keys and stale canonical aliases. Log: `artifacts/devices/filemau-inventory.log`.
- `npm run test:device-workflow-docx`: **41 generated DOCX** for the supplied set, two missing covers explicitly verified as 404, missing schedule explicitly documented, project/package/contract identity assertions, and budget appendices containing tables and images. Logs/report: `artifacts/devices/device-docx-regression.log`, `artifacts/devices/generated-docx-report.md`.
- `backend/scripts/test-generated-document-refresh.ts`: LCNT and payment edits invalidate old generated previews. Log: `artifacts/devices/generated-preview-refresh.log`.
- Backend TypeScript verification: `npx tsc --noEmit` passed after these changes.
- Live replay: `scripts/test-device-production.py --screenshots`. Requires `DEVICE_ADMIN_PASSWORD`; neither passwords nor tokens are written to the report. Generated originals, PDFs, ZIP bundles, screenshots and machine-readable per-case results are in `artifacts/devices/`.

## Limits and absent originals

- No KHLCNT originals or either cover sheet were supplied. Built-in KHLCNT output is identified as such; it is not represented as a supplied FileMau original.
- No `Bảng tiến độ cung cấp.docx` was supplied. The workflow accepts an attachment for this step and does not advertise a generated file.
- The former layout-specific assertions remain in the original document test for a complete original KHLCNT template set; the current supplied-set path checks the files actually present and records unavailable originals explicitly.
- Automated checks validate workflows, authorization outcomes and document data/structure. They do not certify legal correctness or every page of every template. Representative generated PDFs were rasterized for visual inspection; screenshot and `.page1.png` artifacts are included.

## Final deployed replay

18/11/2026 (Asia/Bangkok), patched backend plus Next.js16/React19: **96/96** cases passed. Additional content assertions cover original document IDs, contract numbers and fresh generated document bytes after late edits. All3LCNT methods and21payment steps passed. See `artifacts/devices/results.json`. The standalone original-template generator checks also passed after the dependency changes.
