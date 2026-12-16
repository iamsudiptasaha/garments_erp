# FirstCry synthetic fixtures

Both ZIPs were generated exclusively from fake workbooks and ReportLab tag pages. They contain no production documents. PO identities `pin1`…`pin15`, FCIDs 100/101, STYLE-A/STYLE-B and RED/GREEN are artificial. Each normal PO orders one unit and has two tag pages; RED partially matches RED / BLUE.

`firstcry-synthetic.zip` is one passing PO. `firstcry-reconciliation.zip` exercises the cases documented in `docs/modules/firstcry-validator.md`; the adjacent JSON records the native desktop reference counts. Browser tests execute the actual shared engine and assert every count. Production fixtures are supplied only through external environment paths to `integration/firstcry-browser.mjs` and are never stored here.
