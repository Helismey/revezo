import { describe, expect, it } from 'vitest';
import * as webpush from 'web-push';
import { generateKeyPairSync, randomBytes } from 'node:crypto';

/**
 * Contrato com a biblioteca REAL (sem mock): o push-channel.test.ts mocka o módulo e não
 * detectaria uma mudança de formato (web-push 4 virou ESM e perdeu o export `default`).
 * Nada aqui usa rede.
 */
describe('web-push 4 — contrato real', () => {
  it('expõe as funções usadas pelo canal como exports nomeados', () => {
    expect(typeof webpush.setVapidDetails).toBe('function');
    expect(typeof webpush.sendNotification).toBe('function');
    expect(typeof webpush.generateVAPIDKeys).toBe('function');
    expect(typeof webpush.generateRequestDetails).toBe('function');
    // O código não deve voltar a depender de um `default` que a biblioteca não tem.
    expect((webpush as unknown as { default?: unknown }).default).toBeUndefined();
  });

  it('valida as chaves VAPID e rejeita assunto inválido', () => {
    const { publicKey, privateKey } = webpush.generateVAPIDKeys();
    expect(() => webpush.setVapidDetails('mailto:notificacoes@revezo.local', publicKey, privateKey)).not.toThrow();
    expect(() => webpush.setVapidDetails('assunto-invalido', publicKey, privateKey)).toThrow();
    expect(() => webpush.setVapidDetails('mailto:notificacoes@revezo.local', 'curta', privateKey)).toThrow();
  });

  it('monta a requisição criptografada (aes128gcm) com cabeçalho VAPID', () => {
    const { publicKey, privateKey } = webpush.generateVAPIDKeys();
    webpush.setVapidDetails('mailto:notificacoes@revezo.local', publicKey, privateKey);

    // Inscrição fictícia do navegador: chave pública P-256 (65 bytes) e segredo de autenticação.
    const browser = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    const jwk = browser.publicKey.export({ format: 'jwk' }) as { x: string; y: string };
    const p256dh = Buffer.concat([
      Buffer.from([0x04]),
      Buffer.from(jwk.x, 'base64url'),
      Buffer.from(jwk.y, 'base64url'),
    ]).toString('base64url');

    const details = webpush.generateRequestDetails(
      {
        endpoint: 'https://push.exemplo.invalid/send/abc',
        keys: { p256dh, auth: randomBytes(16).toString('base64url') },
      },
      JSON.stringify({ title: 'Escala', body: 'Você foi escalado', url: '/minha-escala' })
    );

    expect(details.method).toBe('POST');
    expect(details.endpoint).toBe('https://push.exemplo.invalid/send/abc');
    expect(details.headers['Content-Encoding']).toBe('aes128gcm');
    expect(String(details.headers.Authorization)).toMatch(/^vapid t=/);
    expect(Buffer.isBuffer(details.body)).toBe(true);
    expect((details.body as Buffer).length).toBeGreaterThan(0);
  });
});
