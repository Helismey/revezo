import { describe, expect, it } from 'vitest';
import {
  canEditManagerAccountFields,
  renderRegistrationRejectedMessage,
  renderSwapRequestNoticeMessage,
  wrapEmailHtmlLayout,
} from '../src/index';

const XSS = '<script>alert(1)</script>';

describe('M2: templates antigos escapam HTML de motivo e nomes', () => {
  it('pedido de troca: motivo, solicitante, departamento e título do culto', () => {
    const m = renderSwapRequestNoticeMessage({
      targetVolunteerName: `${XSS} Bia`,
      requesterName: `<b>Carlos</b>`,
      programTitle: 'Culto <i>da noite</i>',
      departmentName: 'Mídia & Som',
      functionName: '<u>Câmera</u>',
      startsAt: new Date('2030-01-06T12:00:00Z'),
      endsAt: new Date('2030-01-06T14:00:00Z'),
      swapsUrl: 'https://app/trocas',
      reason: XSS,
    } as never);

    expect(m.bodyHtml).not.toContain('<script>alert');
    expect(m.bodyHtml).not.toContain('<b>Carlos');
    expect(m.bodyHtml).not.toContain('<i>da noite');
    expect(m.bodyHtml).not.toContain('<u>Câmera');
    expect(m.bodyHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(m.bodyHtml).toContain('Mídia &amp; Som');
  });

  it('cadastro recusado: motivo e nome da igreja escapados', () => {
    const m = renderRegistrationRejectedMessage({
      volunteerName: `${XSS} Ana`,
      churchName: 'Igreja <b>Central</b>',
      reason: XSS,
    } as never);

    expect(m.bodyHtml).not.toContain('<script>alert');
    expect(m.bodyHtml).not.toContain('<b>Central');
    expect(m.bodyHtml).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
  });

  it('layout: título, pré-visualização e nome da igreja escapados', () => {
    const html = wrapEmailHtmlLayout({
      title: '<script>t</script>',
      previewText: '<img src=x>',
      churchName: '<svg onload=x>',
      contentHtml: '<p>ok</p>',
    });
    expect(html).not.toContain('<script>t');
    expect(html).not.toContain('<img src=x>');
    expect(html).not.toContain('<svg onload');
    expect(html).toContain('<p>ok</p>');
  });
});

describe('M4: canEditManagerAccountFields por perfil', () => {
  const casos: [string, Parameters<typeof canEditManagerAccountFields>[0], boolean, boolean, boolean][] = [
    // perfil, papel, alvoÉGestor, self, esperado
    ['USER (gestor) x gestor', 'USER', true, false, false],
    ['USER (gestor) x membro', 'USER', false, false, true],
    ['USER em si mesmo', 'USER', true, true, true],
    ['ELDER x gestor', 'ELDER', true, false, true],
    ['PASTOR x gestor', 'PASTOR', true, false, true],
    ['ADMIN_MASTER x gestor', 'ADMIN_MASTER', true, false, true],
  ];
  for (const [nome, papel, alvoGestor, self, esperado] of casos) {
    it(`${nome} => ${esperado}`, () => {
      expect(canEditManagerAccountFields(papel, { targetIsDepartmentManager: alvoGestor, isSelf: self })).toBe(esperado);
    });
  }
});
