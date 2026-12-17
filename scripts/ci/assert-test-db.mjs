import { execFileSync } from 'node:child_process';
const value = process.env.TEST_DATABASE_URL;
if (!value) throw Error('TEST_DATABASE_URL is required');
const url = new URL(value);
const container = process.env.ITEM_HIERARCHY_TEST_CONTAINER;
if (process.env.SESSION_TEST_DB) {
  // Session acceptance replays a fresh database inside the dedicated CI stack.
  // Require both URLs to agree and prove the fixed container/port before use.
  if (
    value !== process.env.SESSION_TEST_DB ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' ||
    url.port !== '55422' ||
    !/^\/session_monitor_test_[0-9]+$/.test(url.pathname) ||
    container
  )
    throw Error('Invalid isolated Session Monitor rehearsal target');
  const image = execFileSync(
    'docker',
    ['inspect', '--format', '{{.Config.Image}}', 'supabase_db_garments-erp-ci'],
    { encoding: 'utf8' },
  ).trim();
  const ports = execFileSync('docker', ['port', 'supabase_db_garments-erp-ci', '5432/tcp'], {
    encoding: 'utf8',
  })
    .trim()
    .split('\n');
  if (
    !image.startsWith('public.ecr.aws/supabase/postgres:') ||
    !ports.some((port) => /^(127[.]0[.]0[.]1|0[.]0[.]0[.]0):55422$/.test(port))
  )
    throw Error('Disposable session container and database URL differ');
} else if (container) {
  // An explicit local rehearsal may use a Docker-assigned port. Prove that it
  // belongs to our dedicated disposable Postgres container; never accept a URL alone.
  if (
    !/^garments-item-hierarchy-\d+$/.test(container) ||
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    url.hostname !== '127.0.0.1' ||
    url.pathname !== '/item_hierarchy_replay'
  )
    throw Error('Invalid isolated Item hierarchy rehearsal target');
  const image = execFileSync('docker', ['inspect', '--format', '{{.Config.Image}}', container], {
    encoding: 'utf8',
  }).trim();
  const ports = execFileSync('docker', ['port', container, '5432/tcp'], { encoding: 'utf8' })
    .trim()
    .split('\n');
  if (
    !image.startsWith('public.ecr.aws/supabase/postgres:') ||
    !ports.includes(`127.0.0.1:${url.port}`)
  )
    throw Error('Disposable container and database URL differ');
} else if (
  !['postgres:', 'postgresql:'].includes(url.protocol) ||
  !['127.0.0.1', 'localhost', '[::1]'].includes(url.hostname) ||
  url.port !== '55422' ||
  url.pathname !== '/postgres'
)
  throw Error('Database tests accept only the dedicated localhost:55422/postgres test database');
if (
  process.env.SUPABASE_ACCESS_TOKEN ||
  process.env.SUPABASE_DB_PASSWORD ||
  process.env.PRODUCTION_DATABASE_URL
)
  throw Error('Production credentials must not be present in database-test jobs');
console.log('Isolated database target verified');
