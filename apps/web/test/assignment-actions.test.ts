import { describe, expect, it, vi, beforeEach } from 'vitest';

vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));
vi.mock('@revezo/db', () => ({
  confirmAssignmentWithAudit: vi.fn(),
  declineWithAutoSubstitution: vi.fn(),
}));
vi.mock('../src/lib/auth-service', () => ({ getSession: vi.fn() }));
const afterTasks = vi.hoisted(() => ({ labels: [] as string[], deferred: [] as Array<() => Promise<unknown>> }));
vi.mock('../src/services/notifications/event-notifications', () => ({
  // Captura a tarefa: prova que o envio só roda depois da resposta (não dentro da action)
  runAfterResponse: (label: string, task: () => Promise<unknown>) => {
    afterTasks.labels.push(label);
    afterTasks.deferred.push(task);
  },
}));
vi.mock('../src/services/notifications/swap-and-sub-notifications', () => ({
  notifyAutoSubstitution: vi.fn().mockResolvedValue(undefined),
  notifyManagerOpenSlot: vi.fn().mockResolvedValue(undefined),
}));

import { revalidatePath } from 'next/cache';
import { confirmAssignmentWithAudit, declineWithAutoSubstitution } from '@revezo/db';
import * as authService from '../src/lib/auth-service';
import {
  notifyAutoSubstitution,
  notifyManagerOpenSlot,
} from '../src/services/notifications/swap-and-sub-notifications';
import {
  confirmAssignmentAction,
  declineAssignmentAction,
  confirmAssignmentWithResult,
  declineAssignmentWithResult,
} from '../src/app/_actions/assignment-actions';

function form(fields: Record<string, string>) {
  const fd = new FormData();
  for (const [k, v] of Object.entries(fields)) fd.set(k, v);
  return fd;
}

const revalidated = () => vi.mocked(revalidatePath).mock.calls.map((c) => c[0]);

describe('server actions de escala do voluntário (módulo único)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    afterTasks.labels.length = 0;
    afterTasks.deferred.length = 0;
    vi.spyOn(console, 'error').mockImplementation(() => {});
    vi.mocked(authService.getSession).mockResolvedValue({ userId: 'u-sessao', name: 'Ana' } as never);
  });

  it('confirmar: usa o ator da sessão (ignora actorId do formulário) e revalida /, /minha-escala e /escalas', async () => {
    vi.mocked(confirmAssignmentWithAudit).mockResolvedValue({} as never);

    await confirmAssignmentAction(form({ assignmentId: 'a1', actorId: 'forjado' }));

    expect(confirmAssignmentWithAudit).toHaveBeenCalledWith({ assignmentId: 'a1', actorId: 'u-sessao' });
    expect(revalidated()).toEqual(expect.arrayContaining(['/', '/minha-escala', '/escalas']));
  });

  it('sem sessão: não chama o banco', async () => {
    vi.mocked(authService.getSession).mockResolvedValue(null as never);

    await confirmAssignmentAction(form({ assignmentId: 'a1' }));
    await declineAssignmentAction(form({ assignmentId: 'a1' }));

    expect(confirmAssignmentWithAudit).not.toHaveBeenCalled();
    expect(declineWithAutoSubstitution).not.toHaveBeenCalled();
  });

  it('escala alheia negada pelo banco: não lança exceção e ainda revalida as telas', async () => {
    vi.mocked(confirmAssignmentWithAudit).mockRejectedValue(new Error('Operação negada'));
    vi.mocked(declineWithAutoSubstitution).mockRejectedValue(new Error('Operação negada'));

    await expect(confirmAssignmentAction(form({ assignmentId: 'a1' }))).resolves.toBeUndefined();
    await expect(declineAssignmentAction(form({ assignmentId: 'a1', reason: 'x' }))).resolves.toBeUndefined();

    expect(notifyAutoSubstitution).not.toHaveBeenCalled();
    expect(notifyManagerOpenSlot).not.toHaveBeenCalled();
    expect(revalidated()).toEqual(expect.arrayContaining(['/', '/minha-escala', '/escalas']));
  });

  it('desmarcar com substituto: notifica o substituto, passa actorId da sessão e revalida', async () => {
    vi.mocked(declineWithAutoSubstitution).mockResolvedValue({
      autoSubstituted: true,
      newAssignment: { id: 'novo' },
      diagnosis: undefined,
    } as never);

    await declineAssignmentAction(form({ assignmentId: 'a1', reason: 'Viagem' }));
    await Promise.all(afterTasks.deferred.map((t) => t()));

    expect(declineWithAutoSubstitution).toHaveBeenCalledWith({
      assignmentId: 'a1',
      reason: 'Viagem',
      actorId: 'u-sessao',
    });
    expect(notifyAutoSubstitution).toHaveBeenCalledWith(
      expect.objectContaining({ substituteAssignmentId: 'novo', originalAssignmentId: 'a1', actorId: 'u-sessao' })
    );
    expect(notifyManagerOpenSlot).not.toHaveBeenCalled();
    expect(revalidated()).toEqual(expect.arrayContaining(['/', '/minha-escala', '/escalas']));
    expect(revalidated()).not.toContain('/slots-abertos');
  });

  it('desmarcar sem substituto: avisa o gestor da vaga aberta', async () => {
    vi.mocked(declineWithAutoSubstitution).mockResolvedValue({
      autoSubstituted: false,
      newAssignment: null,
      diagnosis: 'Sem candidatos',
    } as never);

    await declineAssignmentAction(form({ assignmentId: 'a1', reason: 'Doença' }));
    await Promise.all(afterTasks.deferred.map((t) => t()));

    expect(notifyManagerOpenSlot).toHaveBeenCalledWith({
      assignmentId: 'a1',
      reason: 'Doença',
      diagnosis: 'Sem candidatos',
    });
    expect(notifyAutoSubstitution).not.toHaveBeenCalled();
  });

  it('falha de notificação não derruba a ação', async () => {
    vi.mocked(declineWithAutoSubstitution).mockResolvedValue({
      autoSubstituted: false,
      newAssignment: null,
      diagnosis: 'x',
    } as never);
    vi.mocked(notifyManagerOpenSlot).mockRejectedValue(new Error('smtp fora'));

    await expect(declineAssignmentAction(form({ assignmentId: 'a1' }))).resolves.toBeUndefined();
  });

  it('notificação roda via runAfterResponse: não é chamada dentro da action, só quando a tarefa agendada executa', async () => {
    vi.mocked(declineWithAutoSubstitution).mockResolvedValue({
      autoSubstituted: true,
      newAssignment: { id: 'novo' },
    } as never);

    await declineAssignmentAction(form({ assignmentId: 'a1' }));

    expect(afterTasks.labels).toEqual(['substituição automática']);
    expect(notifyAutoSubstitution).not.toHaveBeenCalled();
    await afterTasks.deferred[0]();
    expect(notifyAutoSubstitution).toHaveBeenCalledTimes(1);
  });

  it('motivo é limitado a 200 caracteres antes de ir ao banco', async () => {
    vi.mocked(declineWithAutoSubstitution).mockResolvedValue({ autoSubstituted: false, newAssignment: null } as never);

    await declineAssignmentAction(form({ assignmentId: 'a1', reason: 'x'.repeat(5000) }));

    const arg = vi.mocked(declineWithAutoSubstitution).mock.calls[0][0] as { reason: string };
    expect(arg.reason).toHaveLength(200);
  });

  it('erro técnico (ex.: Prisma) nunca vai cru ao usuário: devolve mensagem genérica em pt-BR e loga o real', async () => {
    const tecnico = 'Invalid `prisma.assignment.update()` invocation: connection pool timeout';
    vi.mocked(confirmAssignmentWithAudit).mockRejectedValue(new Error(tecnico));
    vi.mocked(declineWithAutoSubstitution).mockRejectedValue(new Error(tecnico));

    const r1 = await confirmAssignmentWithResult(form({ assignmentId: 'a1' }));
    const r2 = await declineAssignmentWithResult(form({ assignmentId: 'a1' }));

    for (const r of [r1, r2]) {
      expect(r).toEqual({ ok: false, error: 'Não foi possível concluir a ação. Tente novamente.' });
    }
    expect(console.error).toHaveBeenCalledWith(expect.any(String), tecnico);
  });

  it('negativa do banco vira mensagem pt-BR própria (sem repassar o texto original)', async () => {
    vi.mocked(confirmAssignmentWithAudit).mockRejectedValue(
      new Error('Operação negada: você só pode confirmar escalas atribuídas a você.')
    );
    await expect(confirmAssignmentWithResult(form({ assignmentId: 'a1' }))).resolves.toEqual({
      ok: false,
      error: 'Você não tem permissão para alterar esta escala.',
    });
  });

  it('ignora assignmentId ausente ou que não seja texto', async () => {
    const fd = new FormData();
    fd.set('assignmentId', new File(['x'], 'x.txt'));
    await confirmAssignmentAction(fd);
    await declineAssignmentAction(new FormData());
    expect(confirmAssignmentWithAudit).not.toHaveBeenCalled();
    expect(declineWithAutoSubstitution).not.toHaveBeenCalled();
  });

  describe('variantes com resultado (para o cartão mostrar o erro e "Tentar de novo")', () => {
    it('sucesso: devolve ok e revalida as telas', async () => {
      vi.mocked(confirmAssignmentWithAudit).mockResolvedValue({} as never);
      vi.mocked(declineWithAutoSubstitution).mockResolvedValue({ autoSubstituted: false, newAssignment: null } as never);

      await expect(confirmAssignmentWithResult(form({ assignmentId: 'a1' }))).resolves.toEqual({ ok: true });
      await expect(declineAssignmentWithResult(form({ assignmentId: 'a1', reason: 'Viagem' }))).resolves.toEqual({
        ok: true,
      });
      expect(confirmAssignmentWithAudit).toHaveBeenCalledWith({ assignmentId: 'a1', actorId: 'u-sessao' });
      expect(declineWithAutoSubstitution).toHaveBeenCalledWith({
        assignmentId: 'a1',
        reason: 'Viagem',
        actorId: 'u-sessao',
      });
      expect(revalidated()).toEqual(expect.arrayContaining(['/', '/minha-escala']));
    });

    it('falha do banco: devolve a mensagem em vez de lançar exceção', async () => {
      vi.mocked(declineWithAutoSubstitution).mockRejectedValue(new Error('Esta escala já foi desmarcada.'));
      await expect(declineAssignmentWithResult(form({ assignmentId: 'a1' }))).resolves.toEqual({
        ok: false,
        error: 'Esta escala já foi desmarcada.',
      });
    });

    it('sem sessão: recusa e não chama o banco', async () => {
      vi.mocked(authService.getSession).mockResolvedValue(null as never);
      await expect(confirmAssignmentWithResult(form({ assignmentId: 'a1' }))).resolves.toEqual({
        ok: false,
        error: 'Sessão expirada. Entre novamente.',
      });
      expect(confirmAssignmentWithAudit).not.toHaveBeenCalled();
    });
  });
});
