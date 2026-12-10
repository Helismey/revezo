'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { validateChurchThemeColor, ThemeContrastReport } from '@revezo/domain';
import { AlertBanner } from '@/components/AlertBanner';

interface ChurchSettingsData {
  name: string;
  logoUrl?: string | null;
  primaryColor: string;
  secondaryColor: string;
}

export function ConfiguracoesClient({ initialSettings }: { initialSettings: ChurchSettingsData }) {
  const router = useRouter();
  const [name, setName] = useState(initialSettings.name);
  const [logoUrl, setLogoUrl] = useState(initialSettings.logoUrl || '');
  const [primaryColor, setPrimaryColor] = useState(initialSettings.primaryColor);
  const [secondaryColor, setSecondaryColor] = useState(initialSettings.secondaryColor);
  const [message, setMessage] = useState<{ type: 'sucesso' | 'erro'; text: string } | null>(null);
  const [loading, setLoading] = useState(false);

  // Validação em tempo real de contraste WCAG AA da cor da igreja
  let contrastReport: ThemeContrastReport = {
    primaryHex: primaryColor,
    contrastWithWhite: 9.5,
    contrastWithLightBg: 8.0,
    passesWhiteText: true,
    passesLightBg: true,
    suggestedHex: undefined,
  };

  try {
    contrastReport = validateChurchThemeColor(primaryColor);
  } catch {
    // Hex em edição incompleta
  }

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setMessage(null);
    setLoading(true);

    try {
      const res = await fetch('/api/configuracoes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name,
          logoUrl: logoUrl || undefined,
          primaryColor,
          secondaryColor,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        setMessage({ type: 'erro', text: data.error || 'Erro ao salvar configurações.' });
        return;
      }

      if (typeof document !== 'undefined') {
        document.documentElement.style.setProperty('--color-primary', primaryColor);
        document.documentElement.style.setProperty('--color-secondary', secondaryColor);
      }

      setMessage({ type: 'sucesso', text: 'Configurações e tema da igreja atualizados com sucesso.' });
      router.refresh();
    } catch {
      setMessage({ type: 'erro', text: 'Erro de comunicação ao salvar.' });
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-2xl space-y-6">
      {message && <AlertBanner type={message.type} message={message.text} />}

      <div className="card p-6">
        <h2 className="section-title mb-2">Identidade Visual da Igreja</h2>
        <p className="meta-text mb-6">
          Personalize o nome e as cores principais do sistema. As cores de sinalização (sucesso, erro, advertência) permanecem fixas para garantir clareza e acessibilidade.
        </p>

        <form onSubmit={handleSave} className="space-y-6">
          <div>
            <label htmlFor="igreja-nome" className="field-label">
              Nome da Igreja *
            </label>
            <input
              id="igreja-nome"
              type="text"
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="input"
            />
          </div>

          <div>
            <label htmlFor="igreja-logo" className="field-label">
              URL da Logomarca (opcional)
            </label>
            <input
              id="igreja-logo"
              type="url"
              placeholder="https://sua-igreja.com/logo.png"
              value={logoUrl}
              onChange={(e) => setLogoUrl(e.target.value)}
              className="input"
            />
          </div>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="igreja-cor-primaria" className="field-label">
                Cor Primária da Igreja (Hexadecimal) *
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Selecionar cor primária"
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="h-14 w-14 shrink-0 cursor-pointer rounded-control border border-field-border bg-surface p-1 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                />
                <input
                  id="igreja-cor-primaria"
                  type="text"
                  required
                  maxLength={7}
                  value={primaryColor}
                  onChange={(e) => setPrimaryColor(e.target.value)}
                  className="input flex-1 tabular-nums"
                />
              </div>
            </div>

            <div>
              <label htmlFor="igreja-cor-secundaria" className="field-label">
                Cor Secundária (Destaque) *
              </label>
              <div className="flex items-center gap-2">
                <input
                  type="color"
                  aria-label="Selecionar cor secundária"
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="h-14 w-14 shrink-0 cursor-pointer rounded-control border border-field-border bg-surface p-1 focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                />
                <input
                  id="igreja-cor-secundaria"
                  type="text"
                  required
                  maxLength={7}
                  value={secondaryColor}
                  onChange={(e) => setSecondaryColor(e.target.value)}
                  className="input flex-1 tabular-nums"
                />
              </div>
            </div>
          </div>

          {/* Verificador de acessibilidade e contraste WCAG 2.1 */}
          <div className="panel-soft space-y-2 p-4">
            <span className="block text-sm font-medium text-ink">
              Verificador de Acessibilidade (WCAG AA)
            </span>
            <p className="meta-text">
              Razão de contraste com texto branco:{' '}
              <strong
                className={`font-semibold tabular-nums ${
                  contrastReport.passesWhiteText ? 'text-success-ink' : 'text-danger-ink'
                }`}
              >
                {contrastReport.contrastWithWhite}:1
              </strong>{' '}
              (Mínimo exigido: 4.5:1)
            </p>

            {!contrastReport.passesWhiteText && (
              <div className="pt-2">
                <AlertBanner
                  type="advertencia"
                  message="Esta cor é muito clara para botões com texto branco e causará dificuldade de leitura."
                />
                {contrastReport.suggestedHex && (
                  <button
                    type="button"
                    onClick={() => setPrimaryColor(contrastReport.suggestedHex!)}
                    className="btn btn-ghost btn-sm mt-2 underline"
                  >
                    Aplicar tom acessível sugerido ({contrastReport.suggestedHex})
                  </button>
                )}
              </div>
            )}

            {/* Pré-visualização ao vivo */}
            <div className="flex items-center gap-3 pt-3">
              <span className="meta-text">Prévia do Botão:</span>
              <span
                aria-hidden="true"
                style={{ backgroundColor: primaryColor }}
                className="btn btn-sm pointer-events-none text-white"
              >
                Confirmar Presença
              </span>
            </div>
          </div>

          <button type="submit" disabled={loading} className="btn btn-primary w-full">
            {loading ? 'Salvando...' : 'Salvar Alterações'}
          </button>
        </form>
      </div>
    </div>
  );
}
