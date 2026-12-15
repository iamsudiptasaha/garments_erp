# SQL review drafts

These are historical or unapproved review material, not the release migration queue. Do not execute them as deployment instructions. Immutable reviewed SQL remains in [`supabase/migrations/`](../../supabase/migrations/).

The [15 December cleanup inventory](../../docs/reviews/repository-cleanup-2026-12-15/removed-draft-copies.json) maps seven removed duplicate drafts to their identical migration SQL. Git history preserves the former copies and their comments.

Retained pending a focused business/schema review:

- `stock-receipt-order-item.sql`: referenced Inventory proposal; no implementation approval is implied.
- `private-file-storage.sql`: distinct historical proposal referenced by the Files record.
- `admin-rbac.sql`: explicitly superseded historical proposal, distinct from the applied implementation. Its header's former `user-management.sql` refers to migration `20261027173551_create_user_management_structure.sql`.
