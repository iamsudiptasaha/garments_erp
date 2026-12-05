# Garments ERP

React 18/Vite ERP backed by Supabase PostgreSQL, Auth and private Storage, served by Cloudflare Workers. Live modules coexist with explicitly local spreadsheet/prototype entrypoints. Code availability and passing CI do not establish production acceptance.

Start with [project instructions](AGENTS.md), the [documentation index](docs/README.md), [architecture](docs/architecture.md) and [verification commands](docs/code-quality.md). The [reporting API catalogue](supabase-edge-function.md) covers only registered read-only reports.

## Local development

Use the Node version in `.nvmrc` and locked dependencies:

```sh
npm --prefix fabric-poc ci
npm --prefix fabric-poc run quality
npm --prefix fabric-poc run dev
```

Local development binds `127.0.0.1:8766`. `/fabric.html` is the ERP workspace, `/access.html` its shared login. `?live=1&qrItem=<item.id>` uses the same ERP authentication and opens the existing Item Viewer. Demo mode uses local sample records; it is not shared persistence. See `.env.example` for browser-safe configuration; never supply service credentials to Vite.

## Review and release

Work in isolated branches from latest `dev`, open reviewed PRs to `dev`, and release only through reviewed `main` merges and the existing [GitHub Actions process](docs/secure-ci-setup.md). The release job applies reviewed migrations, deploys managed Edge Functions and publishes/verifies the Worker after all required gates. Never deploy or apply hosted migrations from a local CLI. This documentation change performs no deployment.

Historical implementation checkpoints are indexed in the [archive](docs/archive/README.md); they are not current instructions. A developer's private/uncommitted handover is context, not a substitute for current Git source and verified hosted evidence.
