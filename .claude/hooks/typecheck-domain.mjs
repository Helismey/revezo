// Hook PostToolUse (Edit, Write, MultiEdit), opcional.
// Roda `tsc --noEmit` de @revezo/domain só quando o arquivo editado está em packages/domain/.
// Se houver erro de tipo, sai com 2 e devolve a saída ao agente para corrigir.
import path from 'node:path';
import { spawnSync } from 'node:child_process';

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (raw += chunk));
process.stdin.on('end', () => {
  let input;
  try {
    input = JSON.parse(raw || '{}');
  } catch {
    process.exit(0);
  }

  const target = input.tool_input?.file_path;
  if (typeof target !== 'string' || !/\.(ts|tsx)$/.test(target)) process.exit(0);

  const projectDir = path.resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  const relative = path.relative(projectDir, path.resolve(projectDir, target)).split(path.sep).join('/');
  if (!relative.startsWith('packages/domain/')) process.exit(0);

  // shell: true permite resolver pnpm.cmd no Windows.
  const result = spawnSync('pnpm --filter @revezo/domain typecheck', {
    cwd: projectDir,
    shell: true,
    encoding: 'utf8',
    timeout: 120_000,
  });

  if (result.status !== 0) {
    const output = `${result.stdout ?? ''}${result.stderr ?? ''}`;
    // Só devolve ao agente quando há erro de tipo de verdade; falha de ambiente
    // (dependências não instaladas, pnpm ausente, timeout) não deve travar a edição.
    if (/error TS\d+/.test(output)) {
      process.stderr.write(`Erros de tipo em packages/domain após editar ${relative}:\n${output}\n`);
      process.exit(2);
    }
  }
  process.exit(0);
});
