import { describe, expect, it } from 'vitest';
import { contactForViewer } from '../src/lib/pii-view';

describe('contactForViewer (mascara PII no servidor)', () => {
  const user = { email: 'maria.silva@igreja.com', phonePrimary: '+55 62 98765-4321' };

  it('entrega o contato completo a quem pode ver', () => {
    expect(contactForViewer(user, true)).toEqual({
      email: 'maria.silva@igreja.com',
      phone: '+55 62 98765-4321',
    });
  });

  it('mascara e-mail e telefone para quem não pode ver', () => {
    const r = contactForViewer(user, false);
    expect(r.email).not.toContain('maria.silva');
    expect(r.email).toBe('m***a@igreja.com');
    expect(r.phone).toBe('+55 62 98****-4321');
    expect(r.phone).not.toContain('8765');
  });

  it('retorna null quando não há telefone', () => {
    expect(contactForViewer({ email: 'a@b.com', phonePrimary: null }, false).phone).toBeNull();
    expect(contactForViewer({ email: 'a@b.com', phonePrimary: null }, true).phone).toBeNull();
  });
});
