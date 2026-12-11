# Production system audit — 2026-11-17 UTC

Scope: running Docker deployment through `http://127.0.0.1`, the supplied 43 `FileMau` DOCX files, authentication, role/feature access, chat/notifications, signed storage delivery and desktop UI route smoke. Existing user records and preexisting workspace changes were preserved. No service was restarted by this audit.

## Confirmed and fixed: anonymous object downloads

The initial MinIO startup code gave anonymous clients `s3:GetObject` for every object in `qldanxb`. A non-sensitive audit canary reproduced an unauthenticated HTTP 200 through the public nginx `/qldanxb/` route. The live bucket was empty when enumerated, so this audit does not claim that a sensitive document was exposed.

`backend/src/minio/minio.service.ts` now removes the legacy anonymous bucket policy on startup, including for an existing bucket. The candidate service initializer was run once against the live bucket without restarting the backend. Regression evidence:

| Check | Before | After |
| --- | --- | --- |
| Anonymous canary GET through nginx | 200 (regression failure) | 403 |
| Presigned canary GET through nginx | 200, exact bytes | 200, exact bytes |
| Presigned signing host | `minio:9000` | `minio:9000` |
| Authenticated backend SDK download | Exact bytes | Exact bytes |
| Fetch of presigned nginx URL from actual OnlyOffice container | Not tested before | 200, exact bytes |

Canaries were removed. Presigned URL signatures, credentials and bearer tokens are omitted from the report and JSON artifacts. The storage policy fix still requires the root deployment rebuild to persist the source change into the next container image. The live policy itself was already repaired.

## Authentication, access and collaboration

The supplied initial admin credentials successfully logged into the live API. Profile responses omit the password field. Anonymous requests to profile, users, projects, document statistics, notifications and chat conversations return 401. Invalid document/chat download tokens are rejected.

Two isolated `TEST_AUDIT_*` users were created with random passwords, regular `USER` role and separate book/equipment feature permissions. Their credentials are kept outside the repo in `/home/nxb/backups/dauthau/test-accounts-audit.json`, mode 0600. The audit leaves labeled collaboration fixtures for review and does not reset existing passwords.

Verified against those real users:

- Non-admin RBAC role administration and legacy role permissions return 403.
- An equipment-only user receives 403 for the book-project API.
- Nonmembers receive 403 for project chat messages and members, even when they are the system admin.
- An authenticated recipient joins the assigned project over a real WebSocket through nginx; the notifications namespace sends its initial unread count.
- A sender posts a message mentioning the second user. The recipient receives the exact message ID and a notification over WebSockets, and both are persisted through their REST endpoints.
- Browser navigation to an admin page and the wrong procurement feature redirects regular users to an allowed route.

The final machine-readable results include additional chat retry, read-count and notification ownership assertions. Read their recorded status rather than inferring broader coverage from this summary.

## DOCX and route evidence

All 43 supplied DOCX files passed ZIP CRC checks, required package-part checks, and XML parsing of every XML entry. `system-audit-results.json` records every path, byte size, extracted placeholder set and source filename references. Source filename references are diagnostic; they do not prove correct generator routing or populated values.

The initial generator inspection found absent numbered templates/folders: KHLCNT originals and cover sheets are not in the supplied set; contractor selection used numbered ChiDinhThau filenames; payments used `ThanhToan/` subfolders while originals are top-level `GoiThau*`. The device workflow owner was notified and is correcting registry mappings/fallback behavior. This report does not claim those corrections are deployed.

Admin Playwright smoke navigated 14 desktop routes, including projects, book/device budget and plan pages, contractor selection, payment, approvals, document store, user/permission management, legal library and contractor participation. All returned HTTP 200 with rendered content and no JavaScript page errors. Route redirects are recorded in the final results. Screenshots are under `system-audit-screenshots/`.

Existing test commands in the running backend image:

| Command | Observed result |
| --- | --- |
| `npm run test:approval-chat` | Passed: approval/chat invariant tests |
| `npm run test:dossier-invariants` | Passed: dossier, permission, project and OnlyOffice token invariants |
| `npm run test:device-workflow-docx` | Failed before execution: TS2345 at line 279, fixture missing new LegalDocument original-file metadata fields. Device workflow owner notified. |

These existing-test results describe the initial running image. Root/device-owner rebuild and fresh source tests must supersede them for release signoff.

## Reproduce

Use the dedicated Playwright Python environment. Obtain a login response in a private file (never commit it), or supply `AUDIT_EMAIL` and `AUDIT_PASSWORD` through the environment.

```bash
/home/nxb/.venv-playwright/bin/python scripts/test-system-production.py \
  --templates --api --ui --storage --collaboration \
  --session-file /path/to/private-login-response.json
```

`--templates`, `--api` and `--ui` are read-only. `--storage` creates/removes one harmless canary. `--collaboration` creates isolated users, direct feature grants, labeled projects, messages and notifications. It reuses the private account file on later runs.

## Not tested by this audit

Public DNS/TLS, external-network access, production restart/recovery, backup restore, full procurement approval flows, visual/legal correctness of every generated document, mobile/tablet layouts, push-provider delivery, interactive editing/saving inside OnlyOffice, and all attachment MIME/size combinations. Those are separate from signed server fetch connectivity and token invariant coverage. Other agents own procurement workflow and deployment verification.

## Refreshed deployment / genuine OnlyOffice browser check

A fresh admin login was used after credential rotation and service recreation. The browser opened an isolated `TEST_AUDIT_ONLYOFFICE_BROWSER` dossier through the actual approval workspace and its **Sửa Word** action. The actual OnlyOffice iframe and toolbar rendered, but it immediately displayed **“Không thể lưu tài liệu”**. This is a failed editor roundtrip, not evidence of a fully loaded, editable document.

DocumentServer's callback response was HTTP **201** with `{"error":0}` for status=1. OnlyOffice rejects that status; the Nest POST callback needed an explicit `@HttpCode(200)`. The root agent owns that minimal controller correction and the next rebuild. No browser was left open during replacement.

Evidence: `onlyoffice-browser-loaded.png` shows the real failure modal. `onlyoffice-callback-before.json` records a failing HTTP200 assertion against the genuine scoped callback URL. `scripts/test-onlyoffice-production.py` reproduces the real browser path, observes the actual SDK document-ready event, types through the document canvas, closes the editor, then checks both the callback-created version and the typed marker in the downloaded DOCX. The successful replay, if achieved, is recorded separately in `onlyoffice-browser-results.json`; the initial failure must not be treated as a passed interactive editing test.

## Final deployed replay

18/11/2026 (Asia/Bangkok): **60/60** system checks passed after image recreation, private storage, patched dependencies and Next.js16/React19. Actual OnlyOffice iframe editing/save/download passed **7/7**, including exact saved marker and callback-created revision (`onlyoffice-browser-results.json`). Callback HTTP201 and missing customization were fixed. Real multi-hop dossier approval passed **18/18** (`dossier-chain-results.json`). PDF.js ESM worker plus actual Vietnamese OCR completed in the browser, filling7fields with no page errors; this checks pipeline operation, not semantic accuracy of automatically extracted legal fields.
