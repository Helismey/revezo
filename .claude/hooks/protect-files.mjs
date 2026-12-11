// Hook PreToolUse (Edit, Write, MultiEdit, NotebookEdit).
// Bloqueia (exit 2) alterações em arquivos protegidos pelo AGENTS.md:
// .env*, AGENTS.md, .agent/** e .github/**.
// Só usa módulos nativos do Node; funciona no Windows, macOS e Linux.
import path from 'node:path';

let raw = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (chunk) => (raw += chunk));
process.stdin.on('end', () => {
  let input;
  try {
    input = JSON.parse(raw || '{}');
  } catch {
    // Sem JSON válido não há o que avaliar; não bloqueia.
    process.exit(0);
  }

  const toolInput = input.tool_input ?? {};
  const target = toolInput.file_path ?? toolInput.notebook_path;
  if (typeof target !== 'string' || target.length === 0) process.exit(0);

  const projectDir = path.resolve(process.env.CLAUDE_PROJECT_DIR || input.cwd || process.cwd());
  const absolute = path.resolve(projectDir, target);
  const relative = path.relative(projectDir, absolute).split(path.sep).join('/');

  // Fora do projeto: não é escopo deste hook.
  if (relative.startsWith('../') || relative === '..' || path.isAbsolute(relative)) process.exit(0);

  // Windows e macOS têm sistema de arquivos sem distinção de maiúsculas.
  const rel = relative.toLowerCase();
  const base = path.posix.basename(rel);

  const protectedMatch =
    base.startsWith('.env') ||
    rel === 'agents.md' ||
    rel === '.agent' ||
    rel.startsWith('.agent/') ||
    rel === '.github' ||
    rel.startsWith('.github/');

  if (protectedMatch) {
    process.stderr.write(
      `Bloqueado: "${relative}" é um arquivo protegido do projeto (.env*, AGENTS.md, .agent/** e .github/**). ` +
        'Só pode ser alterado com pedido explícito e direto do responsável pelo projeto, e fora do agente. ' +
        'Não tente contornar usando outro comando; explique ao usuário o que precisaria mudar.\n'
    );
    process.exit(2);
  }

  process.exit(0);
});
