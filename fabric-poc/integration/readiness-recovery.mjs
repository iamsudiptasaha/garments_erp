import pg from 'pg';
import { isDeepStrictEqual } from 'node:util';
import { readFileSync, writeFileSync } from 'node:fs';
import '../../scripts/ci/assert-test-db.mjs';
const verify = process.argv[2] === 'verify';
if (!verify && process.argv[2] !== 'capture') throw Error('Use capture or verify');
const url = new URL(process.env.TEST_DATABASE_URL);
if (verify) url.pathname = '/erp_ci_restore';
const db = new pg.Client({ connectionString: url.href });
await db.connect();
const quote = (name) => '"' + name.replaceAll('"', '""') + '"';
try {
  await db.query('begin isolation level repeatable read read only');
  const tables = (
    await db.query(`select n.nspname schema,c.relname name,c.relrowsecurity rls,c.relforcerowsecurity force_rls,has_table_privilege('anon',c.oid,'SELECT') anon_select,has_table_privilege('authenticated',c.oid,'SELECT') authenticated_select from pg_class c
    join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('auth','storage','garments_erp','garments_access','public') and c.relkind='r'
    order by 1,2`)
  ).rows;
  const evidence = [];
  for (const table of tables) {
    // Hash only synthetic local fixture rows; never emit values or upload a data dump.
    const result = (
      await db.query(`select count(*)::text rows,
      md5(coalesce(string_agg(hash,'' order by hash),'')) digest
      from (select md5(row_to_json(t)::text) hash from ${quote(table.schema)}.${quote(table.name)} t) rows`)
    ).rows[0];
    evidence.push({ ...table, ...result });
  }
  const routines = (
    await db.query(`select n.nspname schema,p.proname name,pg_get_function_identity_arguments(p.oid) arguments,md5(pg_get_functiondef(p.oid)) definition_digest,p.prosecdef definer,p.proconfig config,has_function_privilege('anon',p.oid,'EXECUTE') anon_execute,has_function_privilege('authenticated',p.oid,'EXECUTE') authenticated_execute
    from pg_proc p join pg_namespace n on n.oid=p.pronamespace
    where n.nspname in ('garments_erp','garments_access','public') and p.prokind in ('f','p','w') order by 1,2,3`)
  ).rows;
  const constraints = (
    await db.query(`select n.nspname schema,c.relname name,k.conname constraint_name,k.contype type,pg_get_constraintdef(k.oid,true) definition
    from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace
    where n.nspname in ('garments_erp','garments_access','public') order by 1,2,3`)
  ).rows;
  await db.query('commit');
  const snapshot = { evidence, routines, constraints };
  if (verify) {
    const expected = JSON.parse(readFileSync('/tmp/erp-readiness-recovery.json', 'utf8'));
    if (!isDeepStrictEqual(snapshot, expected)) {
      writeFileSync(
        '/tmp/erp-readiness-recovery-mismatch.json',
        JSON.stringify({ expected, observed: snapshot }),
        { mode: 0o600 },
      );
      throw Error(
        'Synthetic restore metadata/data fingerprints differ; inspect the local metadata-only /tmp/erp-readiness-recovery-mismatch.json. No record values are printed.',
      );
    }
    console.log(
      `PASS synthetic restore reconciled ${tables.length} tables, ${routines.length} routines and ${constraints.length} constraints`,
    );
  } else {
    writeFileSync('/tmp/erp-readiness-recovery.json', JSON.stringify(snapshot), { mode: 0o600 });
    console.log(`Captured synthetic recovery fingerprints for ${tables.length} tables`);
  }
} finally {
  await db.end();
}
