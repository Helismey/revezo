import { describe, expect, it } from 'vitest';
import {
  renderAssignmentNoticeMessage,
  renderPasswordResetMessage,
  renderSwapRejectedNoticeMessage,
} from '../src/index';

const slot = {
  programTitle: 'Culto <b>',
  departmentName: 'Mídia',
  startsAt: new Date('2030-01-06T12:00:00Z'),
  endsAt: new Date('2030-01-06T14:00:00Z'),
};

describe('mensagens de eventos', () => {
  it('escapa HTML de texto dinâmico e inclui o link de confirmação', () => {
    const m = renderAssignmentNoticeMessage({
      ...slot,
      volunteerName: '<script>x</script> Ana',
      confirmationUrl: 'https://app/confirmar/abc',
      reason: 'ASSIGNED',
    });
    expect(m.bodyHtml).not.toContain('<script>x');
    expect(m.bodyHtml).not.toContain('Culto <b>');
    expect(m.actionUrl).toBe('https://app/confirmar/abc');
  });

  it('redefinição informa a validade do link', () => {
    const m = renderPasswordResetMessage({ userName: 'Ana', resetUrl: 'https://app/r?token=t', validMinutes: 30 });
    expect(m.bodyText).toContain('30 minutos');
    expect(m.subject).toBe('Redefinição de senha no Revezo');
  });

  it('rejeição de troca não carrega motivo', () => {
    const m = renderSwapRejectedNoticeMessage({ ...slot, recipientName: 'Ana', role: 'REQUESTER', scheduleUrl: 'https://app/x' });
    expect(m.bodyText.toLowerCase()).not.toContain('motivo');
  });
});
