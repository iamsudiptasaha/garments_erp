// Validate downloaded evidence without loading the processing engine or original input.
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
const engine = fileURLToPath(
  new URL('../../integrations/firstcry/browser-engine.zip', import.meta.url),
);

export function verifyFirstcryDiagnostics(output, expectedPOs) {
  return JSON.parse(
    execFileSync(
      'python3',
      [
        '-c',
        `
import json,sys,zipfile
with zipfile.ZipFile(sys.argv[1]) as engine:
    manifest=json.loads(engine.read('ENGINE.json'))
    scope={'__name__':'diagnostic_acceptance'}
    exec(compile(engine.read('diagnostic_replay.py'),'diagnostic_replay.py','exec'),scope)
with zipfile.ZipFile(sys.argv[2]) as output:
    assert 'Input Inventory.json' not in output.namelist()
    data=output.read('Validation Diagnostics.json')
    diagnostic=json.loads(data)
    expanded=scope['expand'](diagnostic)
    assert expanded['software']==manifest
    assert expanded['complete']
    assert expanded['inventory']['counts']['POs found']==int(sys.argv[3])
    result=scope['replay'](diagnostic)
    assert result['ok'],result['failures']
    print(json.dumps({'bytes':len(data),'compressed_bytes':output.getinfo('Validation Diagnostics.json').compress_size,'replay':True,'statuses':result['statuses']}))
`,
        engine,
        output,
        String(expectedPOs),
      ],
      { encoding: 'utf8', maxBuffer: 1024 * 1024 },
    ),
  );
}
