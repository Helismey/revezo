// @vitest-environment jsdom
import React, { useState } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { act, cleanup, fireEvent, render, renderHook, screen } from '@testing-library/react';
import {
  FieldError,
  ScopedFeedback,
  feedbackReducer,
  scopes,
  useClearFeedbackOnChange,
  useScopedFeedback,
  type FeedbackEntry,
  type FeedbackMap,
} from '@/components/feedback';

afterEach(cleanup);

const erro = (message: string): FeedbackEntry => ({ type: 'erro', message });

describe('feedbackReducer (estado puro)', () => {
  it('guarda mensagens por escopo sem misturar contextos', () => {
    let s: FeedbackMap = {};
    s = feedbackReducer(s, { type: 'set', scope: scopes.item('a'), entry: erro('A falhou') });
    s = feedbackReducer(s, { type: 'set', scope: scopes.item('b'), entry: erro('B falhou') });
    expect(s['item:a'].message).toBe('A falhou');
    expect(s['item:b'].message).toBe('B falhou');
    expect(s['pagina']).toBeUndefined();
  });

  it('clearTree limpa o escopo e os aninhados, mas não vizinhos de nome parecido', () => {
    let s: FeedbackMap = {};
    for (const scope of ['modal:novo', 'modal:novo/campo:nome', 'modal:novo2', 'pagina']) {
      s = feedbackReducer(s, { type: 'set', scope, entry: erro(scope) });
    }
    s = feedbackReducer(s, { type: 'clearTree', scope: 'modal:novo' });
    expect(Object.keys(s).sort()).toEqual(['modal:novo2', 'pagina']);
  });

  it('clearPrefix remove só o grupo; clearAll zera; sem mudança mantém a referência', () => {
    let s: FeedbackMap = {};
    s = feedbackReducer(s, { type: 'set', scope: 'item:1', entry: erro('x') });
    s = feedbackReducer(s, { type: 'set', scope: 'pagina', entry: erro('y') });
    const semItens = feedbackReducer(s, { type: 'clearPrefix', prefix: 'item:' });
    expect(Object.keys(semItens)).toEqual(['pagina']);
    expect(feedbackReducer(semItens, { type: 'clear', scope: 'item:1' })).toBe(semItens);
    expect(feedbackReducer(semItens, { type: 'clearAll' })).toEqual({});
  });
});

describe('useScopedFeedback', () => {
  it('isola escopos: erro de um item não aparece em outro item, na página nem no modal', () => {
    const { result } = renderHook(() => useScopedFeedback());
    act(() => result.current.error(scopes.item('1'), 'Falha no item 1'));
    expect(result.current.get('item:1')?.message).toBe('Falha no item 1');
    expect(result.current.has('item:2')).toBe(false);
    expect(result.current.has(scopes.page)).toBe(false);
    expect(result.current.has(scopes.modal('x'))).toBe(false);
  });

  it('o objeto do hook é estável entre renders', () => {
    const { result } = renderHook(() => useScopedFeedback());
    const first = result.current;
    act(() => first.error('pagina', 'x'));
    expect(result.current).toBe(first);
  });

  it('clearModal limpa o modal e seus campos, preservando a página', () => {
    const { result } = renderHook(() => useScopedFeedback());
    act(() => {
      result.current.error(scopes.page, 'Erro da página');
      result.current.error(scopes.modal('m'), 'Erro do modal');
      result.current.error(scopes.field('nome', scopes.modal('m')), 'Nome obrigatório');
    });
    act(() => result.current.clearModal('m'));
    expect(Object.keys(result.current.entries)).toEqual(['pagina']);
  });

  it('clearField limpa o erro ao corrigir o campo e fieldProps liga aria', () => {
    const { result } = renderHook(() => useScopedFeedback());
    expect(result.current.fieldProps('email')).toEqual({});
    act(() => result.current.error(scopes.field('email'), 'E-mail inválido'));
    const props = result.current.fieldProps('email');
    expect(props['aria-invalid']).toBe(true);
    expect(props['aria-describedby']).toBe(result.current.fieldErrorId('campo:email'));
    act(() => result.current.clearField('email'));
    expect(result.current.fieldProps('email')).toEqual({});
  });

  describe('run', () => {
    it('em sucesso limpa o erro anterior e mostra a mensagem que nomeia o item', async () => {
      const { result } = renderHook(() => useScopedFeedback());
      act(() => result.current.error('item:1', 'erro antigo'));
      let ok = false;
      await act(async () => {
        ok = await result.current.run('item:1', async () => ({ ok: true, message: 'Troca de Maria aprovada' }));
      });
      expect(ok).toBe(true);
      expect(result.current.get('item:1')).toMatchObject({ type: 'sucesso', message: 'Troca de Maria aprovada' });
    });

    it('em falha mostra o erro no escopo da ação e em nenhum outro', async () => {
      const { result } = renderHook(() => useScopedFeedback());
      await act(async () => {
        await result.current.run('item:1', async () => ({ ok: false, error: 'Sem permissão' }));
      });
      expect(result.current.get('item:1')).toMatchObject({ type: 'erro', message: 'Sem permissão' });
      expect(Object.keys(result.current.entries)).toEqual(['item:1']);
    });

    it('exceção de rede usa a mensagem de fallback', async () => {
      const { result } = renderHook(() => useScopedFeedback());
      await act(async () => {
        await result.current.run(
          'pagina',
          async () => {
            throw new Error('offline');
          },
          { networkError: 'Erro de comunicação ao salvar.' },
        );
      });
      expect(result.current.get('pagina')?.message).toBe('Erro de comunicação ao salvar.');
    });

    it('retryable oferece Tentar de novo e, ao ter sucesso na repetição, limpa o erro', async () => {
      const { result } = renderHook(() => useScopedFeedback());
      let attempts = 0;
      const action = async () => (++attempts === 1 ? { ok: false, error: 'Falhou' } : { ok: true });
      await act(async () => {
        await result.current.run('item:9', action, { retryable: true });
      });
      const entry = result.current.get('item:9');
      expect(entry?.retry).toBeTypeOf('function');
      await act(async () => {
        entry!.retry!();
      });
      expect(attempts).toBe(2);
      expect(result.current.has('item:9')).toBe(false);
    });

    it('successScope permite mostrar o sucesso em outro escopo', async () => {
      const { result } = renderHook(() => useScopedFeedback());
      await act(async () => {
        await result.current.run('modal:a', async () => ({ ok: true, message: 'Salvo' }), {
          successScope: scopes.page,
        });
      });
      expect(result.current.get('pagina')?.message).toBe('Salvo');
      expect(result.current.has('modal:a')).toBe(false);
    });
  });
});

describe('ScopedFeedback e FieldError (acessibilidade)', () => {
  function Demo() {
    const fb = useScopedFeedback();
    const [aba, setAba] = useState('a');
    useClearFeedbackOnChange(fb, aba);
    return (
      <div>
        <ScopedFeedback feedback={fb} scope={scopes.page} />
        <button onClick={() => fb.error(scopes.page, 'Erro de página')}>erro-pagina</button>
        <button onClick={() => fb.success(scopes.page, 'Tudo certo')}>sucesso-pagina</button>
        <button onClick={() => fb.error(scopes.item('1'), 'Erro no item 1', { retry: () => fb.clear('item:1') })}>
          erro-item-1
        </button>
        <div data-testid="linha-1">
          <ScopedFeedback feedback={fb} scope={scopes.item('1')} />
        </div>
        <div data-testid="linha-2">
          <ScopedFeedback feedback={fb} scope={scopes.item('2')} />
        </div>
        <label htmlFor="n">Nome</label>
        <input id="n" {...fb.fieldProps('nome')} onChange={() => fb.clearField('nome')} />
        <FieldError feedback={fb} name="nome" />
        <button onClick={() => fb.error(scopes.field('nome'), 'Informe o nome')}>erro-campo</button>
        <button onClick={() => setAba('b')}>trocar-aba</button>
      </div>
    );
  }

  it('erro usa role=alert; sucesso usa role=status', () => {
    render(<Demo />);
    fireEvent.click(screen.getByText('erro-pagina'));
    expect(screen.getByRole('alert').textContent).toContain('Erro de página');
    fireEvent.click(screen.getByText('sucesso-pagina'));
    expect(screen.getByRole('status').textContent).toContain('Tudo certo');
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('erro de item aparece só na linha do item e traz Tentar de novo', () => {
    render(<Demo />);
    fireEvent.click(screen.getByText('erro-item-1'));
    expect(screen.getByTestId('linha-1').textContent).toContain('Erro no item 1');
    expect(screen.getByTestId('linha-2').textContent).toBe('');
    expect(screen.getAllByRole('alert')).toHaveLength(1);
    fireEvent.click(screen.getByRole('button', { name: 'Tentar de novo' }));
    expect(screen.queryByRole('alert')).toBeNull();
  });

  it('erro de campo liga aria-describedby e some ao corrigir o campo', () => {
    render(<Demo />);
    const input = screen.getByLabelText('Nome');
    expect(input.getAttribute('aria-invalid')).toBeNull();
    fireEvent.click(screen.getByText('erro-campo'));
    const msg = screen.getByText('Informe o nome');
    expect(input.getAttribute('aria-invalid')).toBe('true');
    expect(input.getAttribute('aria-describedby')).toBe(msg.id);
    fireEvent.change(input, { target: { value: 'Ana' } });
    expect(screen.queryByText('Informe o nome')).toBeNull();
    expect(input.getAttribute('aria-describedby')).toBeNull();
  });

  it('trocar de aba limpa o feedback (useClearFeedbackOnChange)', () => {
    render(<Demo />);
    fireEvent.click(screen.getByText('erro-pagina'));
    fireEvent.click(screen.getByText('erro-item-1'));
    expect(screen.getAllByRole('alert')).toHaveLength(2);
    fireEvent.click(screen.getByText('trocar-aba'));
    expect(screen.queryByRole('alert')).toBeNull();
  });
});
