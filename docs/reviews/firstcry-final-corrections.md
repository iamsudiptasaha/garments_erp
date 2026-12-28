# FirstCry final corrective acceptance

This follows merged ERP PR #148 and updates the authoritative validator in existing draft Validator PR #2. The ERP change is a new corrective PR against dev because #148 is already merged. React/worker/permissions interfaces remain unchanged. Engine version 1.1.2; the reviewed lock and deterministic exported archive are the source of package provenance.

## Verified outcomes

- Reconstructed 10-PO fixture: 10 passed, 100 matched FCIDs, 1,410 garments, 2,820 expected/actual tags; all 10 original PO PDFs organized alongside their Excel files. The 23 individual hangtag ZIPs are valid, genuinely unmatched inputs: their PO identity has no workbook in the supplied batch. ZIP errors are zero; these files remain accounted for and preserved.
- Representative 100-PO fixture: 100 unique POs passed, 1,000 matched FCIDs, 14,100 garments, 28,200 expected/actual tags; all 100 PO PDFs organized. Input ZIP 326,690,625 bytes, cumulative archive expansion 1,001,950,006 bytes; unchanged browser safety limits apply.
- Colour checks: 45 exact / 55 substring matches for 10 POs, 450 / 550 for 100. Novelle Peach/T matches Novelle Peach/Tuscany through the existing normalized substring rule. Explicit Color: fields can share the Quantity line; description/Item Name text is never substituted. Missing/mismatched values fail.
- Native/browser diagnostics independently replay with no original documents or engine imports. Source inventories/hashes, source cells, parsed PO/tag fields, page counts/occurrence positions, associations, comparisons, execution logs, report data, colours and totals agree. Raw extracted PDF text has platform-dependent line wrapping in non-validation description text; actual raw evidence is retained, not rewritten to force byte equality.
- Native/browser copied files match byte-for-byte: 166 / 1,453 copied files in these outputs, including preserved unresolved originals. All Excel sheets/cells and PDF report text agree, except generation timestamps. ON/OFF standard outputs are equivalent apart from the optional JSON. The 100-PO fixture also proves unmatched duplicate PDF copies are recognized across directories; original unresolved ZIP containers remain preserved for investigation.
- Section 04 has the three colour columns within the original register, per-FCID original values and Yes/No/Missing outcomes, quantities once per PO/style, destinations, original ZIP filenames, alphabetical styles, subtotals and grand totals. Long lists of ZIP filenames split over rows. First register page and final subtotal/grand-total page were rendered with Poppler and visually inspected: no clipping or overlap. The 10-PO PDF is 12 landscape pages.
- Actual ERP page runs used the real React page and Pyodide worker, not an isolated engine harness. Local production-complexity runs used the existing demo-access mode; fresh-schema authenticated RBAC/revocation checks run separately in the existing isolated-database CI job. No document POSTs/business writes occurred in local page acceptance. Workers and Blob URLs were released after completion/navigation. Existing independent recovery, cancellation, worker-error/timeout and Export permission architecture is unchanged.

## Resource measurements on the final processing code

All four native runs were sequential. Native wall time and peak process RSS are sampled immediately after ZIP-in/out processing, before independent output/replay verification. The ERP observations run the real page/worker through completion; browser memory is a 250 ms sampled aggregate including browser baseline/shared pages and garbage-collection differences. Timings remain machine/load dependent; negative peak differences are measurement variation, not a diagnostic memory improvement.

| Environment | POs | OFF seconds | ON seconds | Additional seconds | Peak MiB OFF / ON |
| --- | ---: | ---: | ---: | ---: | ---: |
| Native ZIP in/out | 10 | 1.96 | 37.86 | 35.90 | 124.0 / 112.1 |
| Actual ERP page | 10 | 5.96 | 98.84 | 92.88 | 652.0 / 701.7 |
| Native ZIP in/out | 100 | 29.11 | 61.63 | 32.52 | 120.4 / 292.2 |
| Actual ERP page | 100 | 66.24 | 156.55 | 90.31 | 1434.8 / 1393.0 |

- 10 POs: native JSON 655,061 bytes; browser JSON 626,127 bytes, 61,889 bytes within Output ZIP.
- 100 POs: native JSON 3,272,730 bytes; browser JSON 3,244,315 bytes, 321,687 bytes within Output ZIP.

The 100-PO browser diagnostic run completed in 156.55 seconds under the unchanged 180-second limit, leaving limited margin on slower/diverse batches. The 100-PO JSON exceeds the advisory 1 MB target; no evidence is dropped. Disabled native 10-PO processing is 1.96 seconds. Enabled work includes every distinct hangtag page and progressive portable snapshots; the old always-enabled slowdown is avoided by the default-OFF path. The reconstructed batch is different from the historical 2.02-second fixture, so that historical value is not an identical-input benchmark. The ON/OFF comparisons above use identical current fixtures.

## Regression and release evidence

86 Python regressions pass. Coverage includes folder-independent/case-insensitive PO PDF pairing; nested workbook/PDF discovery; direct individual ZIPs; identical bytes under renamed files/containers; unmatched duplicates; distinct same-FCID conflicts; no guessed PDF owners for duplicate workbook stems; explicit/absent/partial colour fields; Yes/No/Missing rows and numeric zero source values; long ZIP filename lists; nested workbook limits; JSON-only replay; diagnostics OFF; failure/cancellation recovery and cleanup; standalone incremental handling. The supplied old 1.1.1 diagnostic still replays successfully. A Windows CI failure exposed two conflict fixtures that could generate identical PDFs in the same second; those fixtures now deliberately contain different colour evidence, and the Windows regression/EXE build/startup job passes after the correction.

Local ERP coherence (22), domain tests (207), CI/security helper tests (35), type/lint/format/unused/duplicate checks and build pass. The initial local build could not write the shared read-only node_modules config cache; the same Vite build passed using --configLoader runner. Hosted CI uses a fresh normal dependency installation and the normal build command. Focused browser coverage includes default-OFF/ON, repeat ZIP/JSON downloads, live logs/manual scrolling, corrupt input, cancellation, worker exceptions/startup failures, and recursive discovery/deduplication/colour evidence. The existing full browser, cross-engine, security and authenticated isolated-database checks remain mandatory in PR CI. Consult the PR Checks tab for the final hosted run, not an earlier commit's success.

Full final 10/100-PO ON/OFF page and native acceptance ran processing source 98c815540329c737476cbca7d8be3a47d9594baa. JSON replay and parity compare all source inventories/hashes, cells, parsed fields, page counts/occurrences, associations, comparisons, logs, colour/report data and totals. Every copied byte, Excel cell and PDF report text matches across native/browser and ON/OFF (generation timestamps excepted). The final acceptance-document update does not modify any engine module; canonical module fingerprints remain identical. Final package provenance and the actual browser matrix are checked against the reviewed export. No validator dependencies, permissions, UI, database processing records, server storage or history are added.

## Limits

The original po hg22.zip was unavailable. This is an equivalent reconstruction, not original-archive reproduction: original leaf XLS/PDF bytes and 23 original individual ZIPs were recovered by hash from Output (2).zip; 10 masters and 100 nested ZIP containers were rebuilt using the original child names/documents. The 100-PO workload reuses PDF bytes with unique rewritten PO identities and does not bound worst-case diverse PDF complexity. Production documents are not committed.

Whole-browser termination, OOM/OS kills, unwritable output and the last unsent checkpoint cannot guarantee recovery. Desktop cancellation remains cooperative. Partial evidence cannot replay unprocessed documents. Originals are still needed to reproduce ZIP/CRC corruption, parser/OCR/font/rendering defects, verify original bytes or inspect data outside captured source cells. Raw text capture is restricted to classified hangtags; PO PDFs retain names, hierarchy, sizes and hashes without extracting unrelated document text. Desktop incremental Output remains preserved as approved. No merge or deployment is authorized by this change.

## CI dependency gate

The first corrective ERP run passed normal quality/build checks but its npm audit gate found the pre-existing postcss-selector-parser 6.1.5 advisory GHSA-67xj-gfww-g738. The ERP lockfile is minimally updated to compatible 6.1.6 inside existing parent ranges; its now-unused cssesc dependency is pruned. No top-level dependency or validator/runtime dependency is added or upgraded. The security threshold and all release gates remain unchanged. [Publisher-reviewed advisory](https://github.com/advisories/GHSA-67xj-gfww-g738). Fresh-install normal build, browser and security verification run in the corrective PR CI.
