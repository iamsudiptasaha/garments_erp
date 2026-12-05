# Security coverage and evidence limits

Scope: common and moderately sophisticated threats for the commercial ERP MVP. Use [OWASP ASVS 5.0](https://asvs.owasp.org/), [Top 10 2025](https://top10.owasp.org/2025/) and [API Top 10 2023](https://api-security.owasp.org/editions/2023/en/0x11-t10/) as requirements/risk references, not a certification label. This matrix identifies coverage families; it is not a claim every ASVS control was independently tested.

| Control family | Repeatable evidence | Remaining assessment |
| --- | --- | --- |
| Authentication, active employee/account, MFA/session revocation | `account-security.mjs`, `employee-security.mjs`, `auth-storage-http.mjs`, `item-qr-access.sql`, portal/QR browser tests | Real device restoration/expiry and external service outage behavior |
| BOLA/IDOR, function/property authorization, RLS/grants | `access-schema-boundary.sql`, domain permission SQL, actual allowed/denied Auth/Storage HTTP and browser checks | Full hosted definer call graph and external consumers; retired sandbox migration remains unapplied until release |
| Injection and unexpected payloads | Registered RPC/save allowlists, invalid-payload SQL tests, fixed report registry/typed input tests, `config-policy.mjs` | Targeted taint review of dynamic SQL and rendered HTML per sink; source pattern absence alone never proves safety |
| HTML/XSS and unsafe redirects | Rich-comment sanitization/report escaping tests, QR/ERP return-path allowlist tests | Real-browser adversarial stored/reflected payload matrix across all rich text, print and document sinks; compatible CSP/frame policy |
| File handling | Closed target/owner routes, server signature/size checks, local Auth/Storage exact-byte and denied access tests, attachment lifecycle browser runner | Signatures are format checks, not malware detection; PDF/polyglot risk, every registered editor state and operational retention acceptance |
| CSRF/CORS and transport | Bearer authentication boundary, production HTTPS/nosniff verifier | Endpoint-specific cross-origin policy review; wildcard CORS alone is not authorization bypass without a usable token; cookie and callback flows require separate review |
| SSRF/command execution | Fixed managed deployment targets/report RPC names; static CodeQL/security tests | Enumerate any user-controlled server fetch/subprocess sink and validate redirects/egress; no production attack probing |
| Supply chain and credentials | Exact versions/locks, npm/Deno audits, SHA-pinned Actions, redacted history secret scan, bundle guard and extended CodeQL | Review platform secret scopes, log retention and ongoing advisories; no claim scanners find all secrets |
| Replay/duplicates/concurrency/integrity | Production/Fabric/stock concurrency tests, idempotent attachment reservations, stale revision rejection; added timeout/disconnect checks | Full HTTP retry/resource-abuse workload and interrupted external-service business scenarios |
| Resource limits and cache isolation | SQL timeouts, file size/pending limits, reporting `no-store`, private preference RLS; added paced RPC stress harness | Real five-year distribution, HTTP rate limiting, expensive report bounds, raw file multipart buffering and memory saturation |
| Error handling/logging/alerts | Generic account/reporting responses, CI failure visibility, native operations runbook | `erp-files` source returns some caught message text; audit leakage and preserve useful approved validation before narrowing. Confirm native alert delivery. |

## Confirmed compatibility risk requiring a consumer migration

The reporting gateway accepts its existing shared access token as a URL query parameter (`supabase/functions/reporting/gateway.js`). That preserves external reporting/Google Sheets compatibility but risks token retention in request histories/logs. Do not print a real URL/token during verification. A change to reject query tokens or rotate the shared token requires explicit consumer coordination and approval; this work does neither. A compatible header option can be prepared separately, followed by a reviewed migration of callers and retirement of URL credentials. Until that is accepted, record this as a **High unresolved exposure risk**, not a remediated finding. `no-store` protects response caching but does not remove credentials from URLs or upstream access logs.

## Safe testing boundary

Run adversarial writes, malformed payloads, connection termination and load only against the guarded disposable localhost database/services with synthetic accounts. Hosted audit is catalogue/settings/runtime metadata read-only. Successful unauthorized operations, corruption, unexpected duplicates or lost acknowledged commits fail acceptance. Do not suppress failures, log sensitive response bodies or weaken constraints to make fixtures pass. Preserve uncertain or externally depended-upon hosted objects; owner approval and a reviewed migration/rollback are required for breaking/destructive changes.

The cross-engine audit also found Safari mouse activation does not automatically focus the image button. Explicitly focusing that existing button before opening the native image dialog fixes focus return without adding a focus trap or changing the viewer design. Existing regression assertions now exercise Escape and the Close button.
