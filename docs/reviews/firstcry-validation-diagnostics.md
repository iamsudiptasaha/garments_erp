# FirstCry validation diagnostics acceptance — 17 December 2026

## Scope and audit

The former inventory contained counts/status/issues but lacked extraction and comparison evidence. Shared engine 1.1.0 now emits Validation Diagnostics.json and uses the same canonical source for desktop and browser. ERP pins commit `88f981bfdf9081d0de3e46b2b147a68cee79ffa6`, archive SHA-256 `af482885286243709e89d039dc0d2b34a0bf2eea79ce37e2fcd9ceaf8752a578`. The engine PR documents its plain-JSON indexed-reference schema and standalone stdlib replay tool. No UI, permission, database or server-processing changes; no new dependency is required by diagnostics. Production documents and diagnostic contents are excluded from Git.

## Replay, output and reconciliation checks

- Exact final engine: 56 native regressions pass, including every existing reconciliation test with independent JSON-only replay. Successful and deliberately altered passes, every matching rule, missing/extra/duplicate/unmatched/ambiguous inputs, corrupt PDFs/ZIPs, invalid headers, distinct later pages, partial report failures, cleanup under diagnostic failures, non-finite values, safe atomic writes and unchanged desktop limits are covered.
- Production inventory: 10 XLS POs, 10 PO PDFs, 10 masters, 110 nested ZIPs, 110 hangtag PDFs and 30 metadata entries. The approved 100-PO fixture has unique PO identities and equivalent document complexity; 1,100 nested ZIPs/label PDFs.
- Native and actual authenticated ERP page replay passes for 10/100 POs. Heavy production measurements were captured at source 596c5de; the final 88f981b package changes only the independent replay helper (typed Excel expiry support) and provenance. Every processing/extraction/diagnostic-capture module is byte-identical, verified by archive comparison; final-package browser and matrix checks reverify provenance/replay without repeating equivalent heavy measurements. All pass; ordered quantities are 1,430 / 14,300 and actual/expected tags 2,860 / 28,600. All 990 collision-preservation records in the 100-PO fixture are retained.
- Original Input Inventory.json information is exactly preserved in the expanded diagnostic inventory. Every copied document byte, Excel sheet/cell and PDF text (except its generation timestamp) matches the original engine. Desktop/native adapter and ERP diagnostics are semantically identical, including exact provenance. Output file counts remain 133 / 1,303, with the JSON filename replaced.
- Real password/TOTP, View denial/revocation, Export revocation, View-only summaries, progress, download, oversize/corrupt input rejection, cancellation, navigation cleanup and two distinct authenticated concurrent 10-PO users pass. Network assertions confirm no document bytes, processing writes or history requests. Worker/Blob cleanup passes. Permission-only controls can use the existing small synthetic fixture; production 10/100 and concurrent 10-PO runs use the complete external fixtures.
- The test now explicitly leaves the route for interruption, waits for authenticated access bootstrap after navigation, asserts submission progress and saves completed measurements immediately. No product gates or deadlines were relaxed.

## File size, time and memory

Minified UTF-8 JSON with indexed repeated values and deduplicated text lines; no binary/Base64 content. Existing output ZIP compression level is unchanged. All sizes below are bytes, with decimal MB used in discussion.

| POs | JSON bytes | Compressed JSON bytes | Native ZIP API seconds (additional) | Native peak RSS MiB | ERP page seconds | Browser aggregate peak RSS MiB |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 10 | 384,767 | 43,976 | 20.81 (+18.79) | 91.2 | 49.57 | 787.5 |
| 100 | 2,252,316 | 222,395 | 30.34 (+5.08) | 268.1 | 70.91 | 1152.6 |

Native baseline 1.0.0 was remeasured with the same Python and inputs: 2.02 / 25.26 seconds, 102.2 / 97.8 MiB peak RSS. Additional native peak memory was not measurable above baseline for 10 POs; the 100-PO sample increased approximately 170 MiB. These are whole single-ZIP-in/out runs, including extraction, reports and packaging, not a claim of pure collector allocation.

The earlier recorded ERP baseline was 5.70 / 34.94 seconds and approximately 607 / 1,143 MiB aggregate RSS. Final observed additional time is about 43.9 / 36.0 seconds. Aggregate browser RSS includes renderer/runtime/shared processes and has substantial run-to-run variation: diagnostic acceptance repeats observed roughly 634–788 MiB for 10 POs and 1,153–1,276 MiB for 100 POs. Apparent sample differences from that earlier baseline are not exact physical-memory allocation measurements. Native macOS RSS uses getrusage; browser process RSS is sampled every 250 ms via CDP/ps.

Two concurrent 10-PO runs completed in 50.54 / 51.03 seconds. ZIP expansion is 94,677,011 / 953,687,170 bytes; validation counts 2,860 / 28,600 hangtag pages. The 100-PO fixture reuses representative PDF bytes across unique PO identities, so evidence-cache reuse helps; these timings are not a worst-case bound for 100 diverse, unrelated PDFs. More diverse/heavier batches may hit the unchanged 180-second browser budget or OS memory limits.

The 100-PO JSON is 2.252 MB, exceeding the advisory 1 MB target. Full inventory, distinct extracted values, actual decisions and 990 collision records take precedence; in the Output ZIP it occupies only about 0.222 MB. No evidence was dropped to meet a size threshold. All-page extraction is the principal added cost; a targeted exact content/resource probe showed production pages differ, so unsafe text reuse was not introduced.

## Verification and security

Local ERP quality passes: 22 coherence checks, 202 domain tests, type checking, lint, formatting, unused/duplicate checks and production build. All 33 CI helper/security tests pass. Windows validator CI passes regressions, deterministic export, executable build and startup. Final-package focused browser tests pass (2), and JSON replay of the downloaded 16-PO ERP matrix passes: 2 passed, 5 failed, 2 missing, 7 ambiguous. Real authenticated synthetic acceptance also passes on patched Vite. Consult the PR checks for final hosted ERP CI status.

ERP CI additionally identified the existing Vite 8.3.5 dependency as affected by [GHSA-p4f5-76q4-ffq7](https://github.com/advisories/GHSA-p4f5-76q4-ffq7). The minimal Vite 8.3.7 patch and its required Rolldown lock changes address that gate; no security gate is bypassed. Diagnostics dependencies and Python pins are unchanged. The pre-existing official Pyodide Pillow codec advisory remains documented in the module security section.

## Recovery boundaries and remaining source needs

PO-level failures remain in the normal downloadable ZIP. Desktop fatal failures save partial JSON. The stateless Python ZIP API attaches partial JSON to its exception before deleting all workspace data. The unchanged ERP fatal-error/cancel UI does not offer a partial download. Hard termination, cancellation, OOM, unreadable bytes and unwritable output can prevent complete evidence recovery.

JSON-only replay independently checks decisions made from retained values, not the fidelity of a parser against unavailable binary originals. Original documents are required for OCR/rendering/font extraction defects, damaged/encrypted archives or spreadsheets, source hash verification, workbook formatting/formulas and cells outside the validation columns. Relevant source cells use engine-reader coordinates; leading blank areas can be trimmed by Calamine. No deployment was performed or authorized by these checks.
