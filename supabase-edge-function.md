# Reporting API catalogue

Reporting and extraction endpoints only. CI verifies active registrations against migration definitions, including later function removals. Add reports to the predefined gateway registry; SQL stays read-only. All examples use synthetic data and credential placeholders. The existing shared token is retained and must be URL-encoded when substituted. Treat the full URL as a credential; restrict spreadsheet sharing.

## lab_dip — Lab Dip

### Status

Active

### Description

Colours with their linked brands, lab-dip editions, versions and each version’s current status. LEFT JOINs retain colours without linked records. Sorted by Colour, Brand, Edition, Version (PostgreSQL ascending, nulls last). Empty source returns a header-only CSV. Nullable database values become empty CSV cells.

### Endpoint

`GET https://kidvckaicclqvtlddeyz.supabase.co/functions/v1/reporting`

### Parameters

| Name   | Type   | Required | Accepted values        | Description                         |
| ------ | ------ | -------- | ---------------------- | ----------------------------------- |
| report | string | yes      | lab_dip                | Registered report identifier        |
| token  | string | yes      | REPORTING_ACCESS_TOKEN | Existing shared secret, URL-encoded |

No report-specific parameters. Extra query parameters are ignored and never forwarded to PostgreSQL.

### Authentication

Mandatory custom `token` authentication against the existing server-only `REPORTING_ACCESS_TOKEN`. Gateway JWT verification is disabled for this endpoint. No Authorization header is needed. The RPC runs using the server-only service-role credential; anonymous/authenticated RPC execution is revoked. The existing Google Sheets URL-token contract remains unchanged. See [reporting credential rotation](docs/runbooks/reporting-token-rotation.md) for coordinated rotation; no token is rotated by this change.

### Sample request

`https://kidvckaicclqvtlddeyz.supabase.co/functions/v1/reporting?report=lab_dip&token=YOUR_URL_ENCODED_TOKEN`

### Output columns

| Column         | Type              | Description            |
| -------------- | ----------------- | ---------------------- |
| Colour         | text, nullable    | Colour name            |
| Pantone Code   | text, nullable    | Pantone reference      |
| Brand          | text, nullable    | Linked brand name      |
| Edition        | integer, nullable | Lab-dip edition number |
| Version        | integer, nullable | Lab-dip version number |
| Current Status | text, nullable    | Current version status |

CSV uses UTF-8, quoted cells, doubled embedded quotes and CRLF row separators; no trailing row separator. Formula-like string cells (optional leading whitespace followed by `=`, `+`, `-` or `@`) receive a leading apostrophe. Numeric values retain their numeric spelling. Successful responses are `text/csv; charset=utf-8`, `no-store`, `nosniff`.

### Sample output

```csv
"Colour","Pantone Code","Brand","Edition","Version","Current Status"
"Ocean Blue","19-4052","Example Brand","1","2","Approved"
"Unlinked Colour","","","","",""
```

### Google Sheets IMPORTDATA

```text
=IMPORTDATA("https://kidvckaicclqvtlddeyz.supabase.co/functions/v1/reporting?report=lab_dip&token=YOUR_URL_ENCODED_TOKEN")
```

### Google Sheets Named Function

Create `ERP_REPORT(report_id)` with one argument placeholder, `report_id`. Embed the existing reporting token in the Named Function definition by replacing `YOUR_TOKEN` below:

```text
=IMPORTDATA("https://kidvckaicclqvtlddeyz.supabase.co/functions/v1/reporting?report="&ENCODEURL(report_id)&"&token="&ENCODEURL("YOUR_TOKEN"))
```

Cell usage: `=ERP_REPORT("lab_dip")`. The token is stored in the Named Function definition rather than passed as a cell-level argument. Spreadsheet editors can still inspect that definition and read the token; embedding it does not hide it from editors. Restrict editor access accordingly. Keep only the placeholder in repository documentation. Locale settings may require semicolons instead of commas.

### PostgreSQL function

`public.get_lab_dip_report()` returns JSONB; SQL STABLE, SECURITY INVOKER, empty search_path. Execution is limited to owner and service_role. Source: `supabase/migrations/20261203184107_reporting_gateway.sql`. The gateway now pins SDK 2.118.0, matching the account/file services and removing the old auth-js advisory dependency. The existing query, joins, aggregate ordering and null handling are captured unchanged. The migration also supplies the existing service-role SELECT access on its eight source relations for fresh installations; browser roles gain no access.

### Errors

| HTTP | Body                      | Meaning                                                          |
| ---- | ------------------------- | ---------------------------------------------------------------- |
| 400  | Invalid report parameters | A registered typed input is invalid (none currently for lab_dip) |
| 401  | Unauthorized              | Missing/invalid token or unconfigured server token               |
| 404  | Unknown report            | Missing/unregistered report after authentication                 |
| 405  | Method not allowed        | Method other than GET                                            |
| 500  | Report execution failed   | RPC error or unexpected result                                   |

Errors are plain text with `Cache-Control: no-store`. They never include database errors or credentials.
