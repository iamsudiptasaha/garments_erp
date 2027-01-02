# FirstCry synthetic fixtures

Both ZIPs were generated exclusively from fake workbooks and ReportLab tag pages. They contain no production documents. PO identities `pin1`…`pin15`, FCIDs 100/101, STYLE-A/STYLE-B and RED/GREEN are artificial. Each normal PO orders one unit and has two tag pages; RED partially matches RED / BLUE.

`firstcry-synthetic.zip` is one passing PO. `firstcry-reconciliation.zip` exercises the cases documented in `docs/modules/firstcry-validator.md`; the adjacent JSON records the native desktop reference counts. Browser tests execute the actual shared engine and assert every count. Production fixtures are supplied only through external environment paths to `integration/firstcry-browser.mjs` and are never stored here.

`firstcry-discovery.zip` is a separate two-PO synthetic fixture. It includes PO Excel/PDF pairs in different folders (including a numeric-named wrapper ZIP), a directly supplied individual hangtag ZIP, identical hangtags under different filenames/containers and a renamed loose byte duplicate. Both diagnostic modes must produce two passes and one organized hangtag per PO, with explicit association/duplicate/colour logs. The reconciliation matrix now expects 5 passes / 2 missing / 5 failures / 4 ambiguous: identifiable multi-PO entries and byte-identical nested duplicates are valid; distinct same-FCID documents remain ambiguous.

The discovery fixture also includes a damaged, explicitly identified orphan child in a master that contains a valid PO. Valid POs must still pass; the original partial master must remain preserved with the exact damaged child bytes.

The two discovery workbooks include synthetic Base Cost values (pin1: 120; pin2: 125.50), verified by the browser diagnostic replay.
