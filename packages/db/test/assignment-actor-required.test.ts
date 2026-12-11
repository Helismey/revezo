import { describe, expect, it } from 'vitest';
import { confirmAssignmentWithAudit, declineAssignmentWithAudit } from '../src/transactions';

describe('confirm/declineAssignmentWithAudit exigem actorId (anti-IDOR, SEC-02)', () => {
  it('confirmAssignmentWithAudit recusa chamada sem actorId antes de abrir transação', async () => {
    await expect(
      confirmAssignmentWithAudit({ assignmentId: 'a1' } as never)
    ).rejects.toThrow(/actorId/);
    await expect(
      confirmAssignmentWithAudit({ assignmentId: 'a1', actorId: '' })
    ).rejects.toThrow(/actorId/);
  });

  it('declineAssignmentWithAudit recusa chamada sem actorId antes de abrir transação', async () => {
    await expect(
      declineAssignmentWithAudit({ assignmentId: 'a1' } as never)
    ).rejects.toThrow(/actorId/);
    await expect(
      declineAssignmentWithAudit({ assignmentId: 'a1', actorId: '' })
    ).rejects.toThrow(/actorId/);
  });
});
