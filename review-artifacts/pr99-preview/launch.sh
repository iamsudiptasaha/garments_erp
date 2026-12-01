#!/bin/sh
set -eu
cd "$(dirname "$0")/../../fabric-poc"
export VITE_PR99_PREVIEW=1 VITE_DATA_MODE=demo
export VITE_SUPABASE_URL=https://example.invalid
export VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_ci_fixture
exec npm run dev -- --port 18766
