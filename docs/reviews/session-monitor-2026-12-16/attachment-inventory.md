# Registered attachment acceptance

15 slots inventoried from FILE_TARGETS. 255 individual lifecycle checks passed in Chromium against the disposable local Supabase stack. Results are recorded separately by operation and new/existing record state in [attachment-operations.csv](attachment-operations.csv).

New-record controls are the owning editors exercised by integration/attachment-browser.mjs's creation map; existing-record controls are the registered Files panel: Select File, Review attachment, Confirm save, Download, replacement and removal. The tests assert no mutation before confirmation, the owning FK, exact saved bytes, a private bucket, denied viewer read/stage/remove and anonymous Storage denial for each saved slot. Native record preview consumers were updated for authenticated bytes.

| Slot | Owning record / FK | Permission screen | Editor field |
| --- | --- | --- | --- |
| buyerPO | buyer_po.po_attachment | billingBuyerPO | Buyer PO document |
| contactBankDocument | contact_bank_account.supporting_documents | contactBankAccounts | Contact bank document |
| returnBill | return_bill.bill_attachment | billingReturns | Return bill |
| transportBill | transport_bill.bill_attachment | billingDispatch | Transport bill |
| transportDocket | transport_docket.docket_attachment | billingDispatch | Transport docket |
| labDipShade | lab_dip_version.shade_card_image_attachment | labDips | Lab-dip shade card |
| yarnBill | yarn_bill.bill_attachment | yarn | Yarn bill |
| knittingBill | knitting_bill.bill_attachment | knitting | Knitting bill |
| dyedBill | dyed_fabric_bill.bill_attachment | dyeBills | Dyed fabric bill |
| workerBill | job_worker_bill.bill_attachment | jobWorkerBills | Job worker bill |
| itemImage | item.image_attachment | productionItems | Item image |
| rawMaterialBill | raw_material_check_in.bill_attachment | materialReceipts | Stock receipt bill |
| employeePhoto | employee.employee_photo | employees | Employee photo |
| employeeDocument1 | employee.supporting_document_1_upload | employees | Employee document 1 |
| employeeDocument2 | employee.supporting_document_2_upload | employees | Employee document 2 |

The operation run completed all lifecycle checks; its last new security assertion initially expected only HTTP 403 and received native Auth HTTP 401. Both deny access. That assertion was corrected to accept 401/403; the focused real-token revocation rerun passed, including unaffected sibling reads and exact bytes. This is not a claim that an interrupted Vite-watcher run passed.
