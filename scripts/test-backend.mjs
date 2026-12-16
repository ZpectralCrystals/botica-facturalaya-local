import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
const output = mkdtempSync(join(tmpdir(), 'botica-tests-'));
try {
  const compile = spawnSync(process.execPath, ['node_modules/typescript/bin/tsc', 'tests/backend.test.ts', '--outDir', output, '--module', 'commonjs', '--target', 'ES2022', '--moduleResolution', 'node', '--resolveJsonModule', '--esModuleInterop', '--skipLibCheck', '--strict'], { stdio: 'inherit' });
  if (compile.status !== 0) process.exitCode = compile.status || 1;
  else { const result = spawnSync(process.execPath, ['--test', join(output, 'tests/backend.test.js')], { stdio:'inherit' }); process.exitCode = result.status || 0; }
} finally { rmSync(output, { recursive:true, force:true }); }
