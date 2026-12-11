# Book procurement workflow verification

Scope: `backend/src/dat-sach/**`, book detail and assignment pages, and `scripts/test-book-production.py`. Existing uncommitted changes were preserved. This report distinguishes the actual current contract: GDN and PCDI are completed by their creator; the book decision (QĐ) enters the shared review/reject/approve workflow.

## Baseline evidence (2026-11-17)

Local production containers, through `http://127.0.0.1/api`, using a dedicated editor, two quantity contributors, a designated approver, and a same-feature outsider. All accounts and projects carry a unique `TEST_books_` prefix. No existing user credentials or permissions were modified.

The regression reproduced:

- Quantity `-1` was persisted (HTTP 200); `1.5` silently became `1`; string `"50"` caused HTTP 500.
- Creator could complete a GDN with one filled assignment and another untouched assignment.
- Replacing assignments with an unknown user returned HTTP 500 after deleting the existing assignments. Duplicate users also caused HTTP 500.
- While QĐ was pending, creator could reopen both GDN and PCDI (HTTP 201), allowing source content to change during review.
- Budget auto-fill rejected existing `APPROVED` GDN/PCDI records (HTTP 400), although those records were treated as complete elsewhere.
- The assignment page displayed no editable quantity input for an already filled assignment after its GDN was reopened (Playwright, exact project card). The UI text advertised Enter to save, but only a blur handler existed.
- A same-feature user outside the project could read the book dossier, edit GDN/QĐ, replace assignments, and obtain a signed OnlyOffice preview token (HTTP 200/201).
- All three DOCX endpoints returned HTTP 404. Investigation found the running backend's `/app/FileMau` mount empty while the host FileMau directory contained the expected DatSach templates. This requires backend recreation, rather than renaming templates.

Existing behavior that already passed: assignment access restriction; completed-document API write locks; owner reopening/editing GDN, PCDI and QĐ; wrong user denied QĐ approval; designated reviewer rejection with reason, revision, resubmission, approval; completion reflected in parent project summary; rendered owner reopen controls.

Additional visual rendering caught supplied-template defects: GDN cover price used the stock placeholder; QĐ contained a fixed example title, publication registration, edition, expiry, and signer identities. Original FileMau files remain unchanged.

## Fixes

- Validate integer quantity range before Prisma writes.
- Validate assignment lists and users before deleting anything; atomically replace assignments and reset the GDN state in a database transaction.
- Require every contributor to have completed their quantity assignment before the creator completes GDN.
- Block reopening GDN/PCDI during pending QĐ review. Reopening an approved source atomically resets the parent QĐ approval state and appends its history, requiring reapproval.
- Accept both `COMPLETED` and historical `APPROVED` sources in book budget auto-fill and completion controls.
- Show filled quantity inputs again while their GDN is editable; Enter now invokes the save path.
- Hide QĐ save while the decision is pending review.
- Apply project isolation to reads, downloads, signed previews, auto-fill, dossier linking, and mutations. Keep member collaboration, reviewer access, and an external assignee's own GDN preview/quantity entry; external assignees cannot access the complete dossier or edit base content.
- Block adding new sources while QĐ is pending or approved.
- Normalize supplied template defects during generation; bind cover price, actual title, registration metadata, edition, expiry, and signers. Add form fields without sample defaults and require complete publication metadata plus valid ISO dates through the shared approval submission endpoint.

## Repeatable regression

```sh
/home/nxb/.venv-playwright/bin/python scripts/test-book-production.py --ui
```

The script creates five isolated users with only direct project/book permissions; only the designated approver receives review/final permissions. It exercises both contributors (300 + 200 copies), creator completion, edit/reopen, QĐ rejection and reapproval, source locking, legacy sources, parent summary, DOCX ZIP/XML validity with populated data, and native Python Playwright UI checks in four independent browser sessions. It also verifies outsider access denials, scoped external assignments, signed OnlyOffice document downloads, missing publication metadata, impossible dates, and absence of sample identities in DOCX output. It writes JSON evidence and screenshots under `reports/artifacts/books/`.

Reviewable test account credentials are stored outside the repository in `/home/nxb/backups/dauthau/test-accounts-books.json` with mode `0600`. Tokens and passwords are not included in the report or screenshots.

## Verification status

Initial rebuilt-stack full regression: 40 passed, 5 failed (the five confirmed outsider ACL tests were intentionally added before the ACL build). All original data-loss, quantity, completion, pending-source, legacy, template availability, and four-session browser checks passed. All three DOCX files converted through LibreOffice to parseable PDFs. New source-generator checks on all three supplied templates confirm populated metadata/price and no sample identities.

All changed backend TS files and the detail TSX passed syntax checks using the container TypeScript compiler API. Final typecheck/build and expanded regression against the final rebuilt containers are pending; no production readiness claim is made until that run completes.

## Final deployed replay

18/11/2026 (Asia/Bangkok), patched backend plus Next.js16/React19: **75/75** cases passed. The evidence includes full edit/save/recomplete UI interactions, four real browser sessions, ownership guards, mandatory publication metadata, populated original DOCX and legacy APPROVED source compatibility. See `artifacts/books/results.json`.
