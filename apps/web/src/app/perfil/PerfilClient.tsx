'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { ScopedFeedback, scopes, useClearFeedbackOnChange, useScopedFeedback } from '@/components/feedback';
import { ScrollTabs } from '@/components/ScrollTabs';
import { useDialogBehavior } from '@/components/useDialogBehavior';
import { PushNotificationManager } from '@/components/PushNotificationManager';
import { Warning } from '@/components/Icons';

interface MemberProfileData {
  id: string;
  name: string;
  email: string;
  photoUrl?: string | null;
  birthDate?: string;
  gender?: string;
  maritalStatus?: string;
  phonePrimary?: string;
  phoneSecondary?: string;
  whatsapp?: string;
  address: {
    street?: string;
    number?: string;
    complement?: string;
    neighborhood?: string;
    city?: string;
    state?: string;
    postalCode?: string;
  };
  emergencyContact: {
    name?: string;
    relationship?: string;
    phone?: string;
  };
  joinedAt?: string;
  preferredChannel: 'WHATSAPP' | 'EMAIL' | 'PUSH' | 'SMS';
  notes?: string;
  globalRole: string;
  status: string;
  optOutWhatsapp: boolean;
  optOutEmail: boolean;
  optOutPush: boolean;
  optOutSms: boolean;
  termsAcceptedAt?: string | null;
  termsVersion?: string | null;
  mfaEnabled?: boolean;
  recoveryCodesCount?: number;
  memberships: {
    departmentName: string;
    role: string;
    functions: string[];
  }[];
}

type TabKey = 'pessoal' | 'contato' | 'endereco' | 'seguranca' | 'privacidade';

function getSafeHttpsImageUrl(rawUrl: string): string | null {
  const trimmed = rawUrl.trim();
  if (!trimmed) return null;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol !== 'https:') return null;
    return parsed.href;
  } catch {
    return null;
  }
}

export function PerfilClient({ initialData }: { initialData: MemberProfileData }) {
  const [activeTab, setActiveTab] = useState<TabKey>('pessoal');

  // Dados Pessoais
  const [name, setName] = useState(initialData.name);
  const [photoUrl, setPhotoUrl] = useState(initialData.photoUrl || '');
  const [birthDate, setBirthDate] = useState(initialData.birthDate || '');
  const [gender, setGender] = useState(initialData.gender || '');
  const [maritalStatus, setMaritalStatus] = useState(initialData.maritalStatus || '');
  const [joinedAt, setJoinedAt] = useState(initialData.joinedAt || '');
  const [notes, setNotes] = useState(initialData.notes || '');

  // Contato
  const [phonePrimary, setPhonePrimary] = useState(initialData.phonePrimary || '');
  const [phoneSecondary, setPhoneSecondary] = useState(initialData.phoneSecondary || '');
  const [whatsapp, setWhatsapp] = useState(initialData.whatsapp || '');
  const [preferredChannel, setPreferredChannel] = useState<'WHATSAPP' | 'EMAIL' | 'PUSH' | 'SMS'>(
    initialData.preferredChannel
  );

  // Notificações e Opt-outs
  const [optOutWhatsapp, setOptOutWhatsapp] = useState(initialData.optOutWhatsapp);
  const [optOutEmail, setOptOutEmail] = useState(initialData.optOutEmail);
  const [optOutPush, setOptOutPush] = useState(initialData.optOutPush);
  const [optOutSms, setOptOutSms] = useState(initialData.optOutSms);

  // Endereço
  const [street, setStreet] = useState(initialData.address?.street || '');
  const [number, setNumber] = useState(initialData.address?.number || '');
  const [complement, setComplement] = useState(initialData.address?.complement || '');
  const [neighborhood, setNeighborhood] = useState(initialData.address?.neighborhood || '');
  const [city, setCity] = useState(initialData.address?.city || '');
  const [state, setState] = useState(initialData.address?.state || '');
  const [postalCode, setPostalCode] = useState(initialData.address?.postalCode || '');

  // Contato de emergência
  const [emergencyName, setEmergencyName] = useState(initialData.emergencyContact?.name || '');
  const [emergencyRel, setEmergencyRel] = useState(initialData.emergencyContact?.relationship || '');
  const [emergencyPhone, setEmergencyPhone] = useState(initialData.emergencyContact?.phone || '');

  // MFA / 2FA
  const [mfaEnabled, setMfaEnabled] = useState(initialData.mfaEnabled || false);
  const [recoveryCodesCount, setRecoveryCodesCount] = useState(initialData.recoveryCodesCount || 0);

  // Modal de Setup de MFA
  const [setupModalOpen, setSetupModalOpen] = useState(false);
  const [setupLoading, setSetupLoading] = useState(false);
  const [setupData, setSetupData] = useState<{
    secret: string;
    formattedSecret: string;
    otpauthUri: string;
    qrCodeDataUrl: string;
    plainRecoveryCodes: string[];
    recoveryCodeHashes: string[];
  } | null>(null);
  const [verificationCode, setVerificationCode] = useState('');
  const [enablingMfa, setEnablingMfa] = useState(false);
  const [copiedSecret, setCopiedSecret] = useState(false);
  const [copiedCodes, setCopiedCodes] = useState(false);

  // Modal de Desativação de MFA
  const [disableModalOpen, setDisableModalOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState('');
  const [disablingMfa, setDisablingMfa] = useState(false);

  // Modal de Exclusão de Dados (LGPD)
  const [eraseModalOpen, setEraseModalOpen] = useState(false);
  const [erasePassword, setErasePassword] = useState('');
  const [eraseReason, setEraseReason] = useState('');
  const [eraseLoading, setEraseLoading] = useState(false);

  // Estado da UI
  const [saving, setSaving] = useState(false);
  const fb = useScopedFeedback();
  const setupDialogRef = useDialogBehavior(setupModalOpen && setupData !== null, () => {
    if (enablingMfa) return;
    setSetupModalOpen(false);
    setSetupData(null);
    fb.clearModal('mfa-ativar');
  });
  const disableDialogRef = useDialogBehavior(disableModalOpen, () => {
    if (disablingMfa) return;
    fb.clearModal('mfa-desativar');
    setDisableModalOpen(false);
  });
  const eraseDialogRef = useDialogBehavior(eraseModalOpen, () => {
    if (eraseLoading) return;
    fb.clearModal('excluir-dados');
    setEraseModalOpen(false);
  });
  const SETUP_SCOPE = scopes.modal('mfa-ativar');
  const DISABLE_SCOPE = scopes.modal('mfa-desativar');
  const ERASE_SCOPE = scopes.modal('excluir-dados');
  const MFA_SCOPE = scopes.item('mfa');
  const EXPORT_SCOPE = scopes.item('exportar');
  useClearFeedbackOnChange(fb, activeTab);
  const [exporting, setExporting] = useState(false);
  const safePhotoSrc = getSafeHttpsImageUrl(photoUrl);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    fb.clear(scopes.page);
    setSaving(true);

    try {
      // Monta objeto de endereço se preenchido
      let addressPayload: any = null;
      if (street || number || city || state || postalCode) {
        addressPayload = {
          street: street.trim(),
          number: number.trim(),
          complement: complement.trim() || undefined,
          neighborhood: neighborhood.trim(),
          city: city.trim(),
          state: state.trim().toUpperCase(),
          postalCode: postalCode.trim(),
        };
      }

      // Monta objeto de emergência se preenchido
      let emergencyPayload: any = null;
      if (emergencyName || emergencyPhone) {
        emergencyPayload = {
          name: emergencyName.trim(),
          relationship: emergencyRel.trim(),
          phone: emergencyPhone.trim(),
        };
      }

      const payload = {
        name: name.trim(),
        photoUrl: photoUrl.trim() || null,
        birthDate: birthDate || null,
        gender: gender || null,
        maritalStatus: maritalStatus || null,
        phonePrimary: phonePrimary.trim(),
        phoneSecondary: phoneSecondary.trim() || null,
        whatsapp: whatsapp.trim() || null,
        address: addressPayload,
        emergencyContact: emergencyPayload,
        joinedAt: joinedAt || null,
        preferredChannel,
        notes: notes.trim() || null,
        optOutWhatsapp,
        optOutEmail,
        optOutPush,
        optOutSms,
      };

      const res = await fetch('/api/perfil', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        fb.error(scopes.page, data.error || 'Não foi possível atualizar o perfil. Verifique os campos e tente novamente.');
        return;
      }

      fb.success(scopes.page, 'Seu perfil foi atualizado com sucesso.');
    } catch {
      fb.error(scopes.page, 'Erro de comunicação com o servidor. Verifique sua conexão e tente novamente.');
    } finally {
      setSaving(false);
    }
  };

  const handleExportData = async () => {
    setExporting(true);
    fb.clear(EXPORT_SCOPE);
    try {
      const response = await fetch('/api/perfil/exportar');
      if (!response.ok) {
        throw new Error('Falha ao exportar dados.');
      }
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `revezo-meus-dados-${new Date().toISOString().split('T')[0]}.json`;
      document.body.appendChild(a);
      a.click();
      window.URL.revokeObjectURL(url);
      document.body.removeChild(a);
    } catch {
      fb.error(EXPORT_SCOPE, 'Não foi possível gerar a cópia dos dados no momento. Tente novamente mais tarde.', {
        retry: () => void handleExportData(),
      });
    } finally {
      setExporting(false);
    }
  };

  const handleStartMfaSetup = async () => {
    setSetupLoading(true);
    fb.clear(MFA_SCOPE);
    setVerificationCode('');
    setCopiedSecret(false);
    setCopiedCodes(false);

    try {
      const res = await fetch('/api/auth/mfa/setup', {
        method: 'POST',
      });
      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(MFA_SCOPE, data.error || 'Não foi possível gerar a configuração de 2FA.');
        setSetupLoading(false);
        return;
      }
      setSetupData(data);
      setSetupModalOpen(true);
    } catch {
      fb.error(MFA_SCOPE, 'Erro de conexão ao iniciar configuração.');
    } finally {
      setSetupLoading(false);
    }
  };

  const handleConfirmEnableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!setupData || verificationCode.trim().length !== 6) return;

    setEnablingMfa(true);
    fb.clear(SETUP_SCOPE);

    try {
      const res = await fetch('/api/auth/mfa/enable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: verificationCode.trim(),
          secret: setupData.secret,
          recoveryCodeHashes: setupData.recoveryCodeHashes,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(SETUP_SCOPE, data.error || 'Código incorreto. Confira seu aplicativo autenticador.');
        return;
      }

      setMfaEnabled(true);
      setRecoveryCodesCount(setupData.recoveryCodeHashes.length);
      setSetupModalOpen(false);
      setSetupData(null);
      fb.clearModal('mfa-ativar');
      fb.success(MFA_SCOPE, 'Verificação em duas etapas (2FA) ativada com sucesso. Guarde seus códigos de recuperação.');
    } catch {
      fb.error(SETUP_SCOPE, 'Erro de conexão ao ativar verificação em duas etapas.');
    } finally {
      setEnablingMfa(false);
    }
  };

  const handleConfirmDisableMfa = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!disablePassword) return;

    setDisablingMfa(true);
    fb.clear(DISABLE_SCOPE);

    try {
      const res = await fetch('/api/auth/mfa/disable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: disablePassword,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(DISABLE_SCOPE, data.error || 'Senha incorreta. Não foi possível desativar o 2FA.');
        return;
      }

      setMfaEnabled(false);
      setRecoveryCodesCount(0);
      setDisableModalOpen(false);
      setDisablePassword('');
      fb.clearModal('mfa-desativar');
      fb.success(MFA_SCOPE, 'Verificação em duas etapas desativada.');
    } catch {
      fb.error(DISABLE_SCOPE, 'Erro de conexão ao desativar verificação em duas etapas.');
    } finally {
      setDisablingMfa(false);
    }
  };

  const handleConfirmEraseData = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!erasePassword) return;

    setEraseLoading(true);
    fb.clear(ERASE_SCOPE);

    try {
      const res = await fetch('/api/perfil/excluir', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password: erasePassword,
          reason: eraseReason.trim() || undefined,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(ERASE_SCOPE, data.error || 'Não foi possível processar a exclusão dos dados.');
        return;
      }

      // Redireciona para login informando encerramento
      window.location.href = '/login';
    } catch {
      fb.error(ERASE_SCOPE, 'Erro de conexão ao solicitar exclusão dos dados.');
    } finally {
      setEraseLoading(false);
    }
  };

  const handleCopySecret = () => {
    if (!setupData) return;
    navigator.clipboard.writeText(setupData.secret);
    setCopiedSecret(true);
    setTimeout(() => setCopiedSecret(false), 2500);
  };

  const handleCopyCodes = () => {
    if (!setupData) return;
    navigator.clipboard.writeText(setupData.plainRecoveryCodes.join('\n'));
    setCopiedCodes(true);
    setTimeout(() => setCopiedCodes(false), 2500);
  };

  const handleDownloadCodes = () => {
    if (!setupData) return;
    const text = `CÓDIGOS DE RECUPERAÇÃO - ESCALA IGREJA\nConta: ${initialData.email}\nData: ${new Date().toLocaleDateString('pt-BR')}\n\nGuarde estes códigos em local seguro. Cada código pode ser usado uma única vez.\n\n` + setupData.plainRecoveryCodes.join('\n');
    const blob = new Blob([text], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `codigos-recuperacao-escala-${initialData.name.toLowerCase().replace(/\s+/g, '-')}.txt`;
    link.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-page space-y-6">
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,1fr)_320px]">
        {/* Cartão lateral: resumo e ações (fixo ao rolar no desktop) */}
        <aside className="lg:sticky lg:top-6 lg:order-2">
          <div className="card p-6 flex flex-col gap-6">
            <div className="flex flex-col gap-4">
              <div className="relative w-20 h-20 rounded-full bg-surface-strong text-ink flex items-center justify-center font-medium text-3xl overflow-hidden">
                {safePhotoSrc ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={safePhotoSrc}
                    alt={name}
                    className="w-full h-full object-cover"
                    onError={(e) => {
                      (e.target as HTMLElement).style.display = 'none';
                    }}
                  />
                ) : (
                  name.charAt(0).toUpperCase()
                )}
              </div>
              <div>
                <h2 className="section-title">{name}</h2>
                <p className="meta-text">{initialData.email}</p>
                <div className="flex flex-wrap gap-1.5 mt-1.5">
                  <span className="badge-soft">
                    {initialData.globalRole === 'ADMIN_MASTER'
                      ? 'Administrador Geral'
                      : 'Voluntário'}
                  </span>
                  {initialData.memberships.map((m, idx) => (
                    <span
                      key={idx}
                      className="badge-soft"
                    >
                      {m.departmentName}
                      {m.role === 'MANAGER' && ' (Gestor)'}
                      {m.functions.length > 0 && ` • ${m.functions.join(', ')}`}
                    </span>
                  ))}
                </div>
              </div>
            </div>

            <Link
              href="/minha-escala?aba=disponibilidade"
              className="btn btn-secondary justify-center"
            >
              Minha Disponibilidade →
            </Link>
          </div>
        </aside>

        <div className="min-w-0 space-y-6 lg:order-1">
          <ScopedFeedback feedback={fb} scope={scopes.page} />

          {/* Abas de Navegação */}
          <ScrollTabs ariaLabel="Seções do perfil">
            <button
              type="button"
              onClick={() => setActiveTab('pessoal')}
              role="tab" id="aba-perfil-pessoal" aria-selected={activeTab === 'pessoal'} className="tab whitespace-nowrap"
            >
              Dados Pessoais
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('contato')}
              role="tab" id="aba-perfil-contato" aria-selected={activeTab === 'contato'} className="tab whitespace-nowrap"
            >
              Contato & Notificações
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('endereco')}
              role="tab" id="aba-perfil-endereco" aria-selected={activeTab === 'endereco'} className="tab whitespace-nowrap"
            >
              Endereço & Emergência
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('seguranca')}
              role="tab" id="aba-perfil-seguranca" aria-selected={activeTab === 'seguranca'} className="tab whitespace-nowrap"
            >
              <span>Segurança & 2FA</span>
              {initialData.globalRole === 'ADMIN_MASTER' && !mfaEnabled && (
                <span className="w-2 h-2 rounded-full bg-danger inline-block" title="Ação recomendada para administradores" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('privacidade')}
              role="tab" id="aba-perfil-privacidade" aria-selected={activeTab === 'privacidade'} className="tab whitespace-nowrap"
            >
              Privacidade & LGPD
            </button>
          </ScrollTabs>

          {/* Formulário Principal */}
          <form onSubmit={handleSave} className="space-y-6">
            {/* ABA: DADOS PESSOAIS */}
            {activeTab === 'pessoal' && (
              <div className="card p-5 sm:p-6 space-y-4">
                <h3 className="font-semibold text-lg text-ink">Informações Básicas</h3>
                <p className="meta-text">
                  Seus dados pessoais para identificação na escala de voluntários.
                </p>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2">
                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="field-label">
                      Nome Completo *
                    </label>
                    <input
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="field-label">
                      URL da Foto de Perfil
                    </label>
                    <input
                      type="url"
                      placeholder="https://exemplo.com/sua-foto.jpg"
                      value={photoUrl}
                      onChange={(e) => setPhotoUrl(e.target.value)}
                      className="input"
                    />
                    <span className="block meta-text">
                      Insira o link seguro (HTTPS) de sua foto para exibição no aplicativo.
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <label className="field-label">
                      Data de Nascimento
                    </label>
                    <input
                      type="date"
                      value={birthDate}
                      onChange={(e) => setBirthDate(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5">
                    <label className="field-label">
                      Sexo
                    </label>
                    <select
                      value={gender}
                      onChange={(e) => setGender(e.target.value)}
                      className="input"
                    >
                      <option value="">Selecione...</option>
                      <option value="MASCULINO">Masculino</option>
                      <option value="FEMININO">Feminino</option>
                      <option value="OUTRO">Outro</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="field-label">
                      Estado Civil
                    </label>
                    <select
                      value={maritalStatus}
                      onChange={(e) => setMaritalStatus(e.target.value)}
                      className="input"
                    >
                      <option value="">Selecione...</option>
                      <option value="SOLTEIRO">Solteiro(a)</option>
                      <option value="CASADO">Casado(a)</option>
                      <option value="DIVORCIADO">Divorciado(a)</option>
                      <option value="VIUVO">Viúvo(a)</option>
                      <option value="OUTRO">Outro</option>
                    </select>
                  </div>

                  <div className="space-y-1.5">
                    <label className="field-label">
                      Data de Batismo ou Entrada
                    </label>
                    <input
                      type="date"
                      value={joinedAt}
                      onChange={(e) => setJoinedAt(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="field-label">
                      Observações ou Restrições
                    </label>
                    <textarea
                      rows={3}
                      value={notes}
                      maxLength={500}
                      onChange={(e) => setNotes(e.target.value)}
                      placeholder="Restrições alimentares, alergias, necessidades de acessibilidade ou observações para a equipe."
                      className="input"
                    />
                    <span className="text-right block meta-text">
                      {notes.length}/500 caracteres
                    </span>
                  </div>
                </div>
              </div>
            )}

            {/* ABA: CONTATO E NOTIFICAÇÕES */}
            {activeTab === 'contato' && (
              <div className="card p-5 sm:p-6 space-y-6">
                <div>
                  <h3 className="font-semibold text-lg text-ink">Telefones e WhatsApp</h3>
                  <p className="meta-text">
                    Dados de contato usados para avisos e convocações da escala.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="field-label">
                      Telefone Principal (Celular) *
                    </label>
                    <input
                      type="text"
                      required
                      placeholder="+5511999998888"
                      value={phonePrimary}
                      onChange={(e) => setPhonePrimary(e.target.value)}
                      className="input"
                    />
                    <span className="block meta-text">
                      Formato internacional com código do país (ex.: +55...)
                    </span>
                  </div>

                  <div className="space-y-1.5">
                    <label className="field-label">
                      WhatsApp (se diferente do principal)
                    </label>
                    <input
                      type="text"
                      placeholder="+5511999998888"
                      value={whatsapp}
                      onChange={(e) => setWhatsapp(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="field-label">
                      Telefone Secundário / Residencial (Opcional)
                    </label>
                    <input
                      type="text"
                      placeholder="+551133334444"
                      value={phoneSecondary}
                      onChange={(e) => setPhoneSecondary(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2 pt-2">
                    <label className="field-label">
                      Canal Preferido de Lembrete
                    </label>
                    <select
                      value={preferredChannel}
                      onChange={(e) =>
                        setPreferredChannel(e.target.value as 'WHATSAPP' | 'EMAIL' | 'PUSH' | 'SMS')
                      }
                      className="input"
                    >
                      <option value="WHATSAPP">WhatsApp (Recomendado)</option>
                      <option value="EMAIL">E-mail</option>
                      <option value="PUSH">Notificação Push (App)</option>
                      <option value="SMS">SMS</option>
                    </select>
                  </div>
                </div>

                <div className="border-t border-line pt-5 space-y-3">
                  <h4 className="font-semibold text-sm text-ink">Preferências de Envio (Opt-out)</h4>
                  <p className="meta-text">
                    Você pode desligar canais específicos pelos quais não deseja receber avisos automáticos:
                  </p>

                  <div className="space-y-2.5 pt-1">
                    <label className="flex items-center space-x-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!optOutWhatsapp}
                        onChange={(e) => setOptOutWhatsapp(!e.target.checked)}
                        className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
                      />
                      <span className="text-sm text-ink">Receber avisos e lembretes por WhatsApp</span>
                    </label>

                    <label className="flex items-center space-x-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!optOutEmail}
                        onChange={(e) => setOptOutEmail(!e.target.checked)}
                        className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
                      />
                      <span className="text-sm text-ink">Receber avisos e escalas por E-mail</span>
                    </label>

                    <label className="flex items-center space-x-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!optOutPush}
                        onChange={(e) => setOptOutPush(!e.target.checked)}
                        className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
                      />
                      <span className="text-sm text-ink">Receber notificações Push no celular/navegador</span>
                    </label>

                    {!optOutPush && (
                      <div className="pt-2">
                        <PushNotificationManager />
                      </div>
                    )}

                    <label className="flex items-center space-x-3 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={!optOutSms}
                        onChange={(e) => setOptOutSms(!e.target.checked)}
                        className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
                      />
                      <span className="text-sm text-ink">Receber alertas de emergência por SMS</span>
                    </label>
                  </div>
                </div>
              </div>
            )}

            {/* ABA: ENDEREÇO E EMERGÊNCIA */}
            {activeTab === 'endereco' && (
              <div className="card p-5 sm:p-6 space-y-6">
                <div>
                  <h3 className="font-semibold text-lg text-ink">Endereço Residencial</h3>
                  <p className="meta-text">
                    Utilizado para organização de caronas e contato pastoral em caso de necessidade.
                  </p>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1.5 sm:col-span-1">
                    <label className="field-label">
                      CEP
                    </label>
                    <input
                      type="text"
                      placeholder="00000-000"
                      value={postalCode}
                      onChange={(e) => setPostalCode(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="field-label">
                      Logradouro / Rua
                    </label>
                    <input
                      type="text"
                      placeholder="Rua, Avenida, Alameda..."
                      value={street}
                      onChange={(e) => setStreet(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-1">
                    <label className="field-label">
                      Número
                    </label>
                    <input
                      type="text"
                      placeholder="123"
                      value={number}
                      onChange={(e) => setNumber(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-2">
                    <label className="field-label">
                      Complemento
                    </label>
                    <input
                      type="text"
                      placeholder="Apto 101, Bloco B..."
                      value={complement}
                      onChange={(e) => setComplement(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-1">
                    <label className="field-label">
                      Bairro
                    </label>
                    <input
                      type="text"
                      placeholder="Bairro"
                      value={neighborhood}
                      onChange={(e) => setNeighborhood(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-1">
                    <label className="field-label">
                      Cidade
                    </label>
                    <input
                      type="text"
                      placeholder="Cidade"
                      value={city}
                      onChange={(e) => setCity(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div className="space-y-1.5 sm:col-span-1">
                    <label className="field-label">
                      Estado (UF)
                    </label>
                    <input
                      type="text"
                      maxLength={2}
                      placeholder="UF"
                      value={state}
                      onChange={(e) => setState(e.target.value.toUpperCase())}
                      className="input"
                    />
                  </div>
                </div>

                <div className="border-t border-line pt-5 space-y-4">
                  <div>
                    <h4 className="font-semibold text-sm text-ink">Contato de Emergência</h4>
                    <p className="meta-text">
                      Pessoa para contato rápido caso ocorra algum imprevisto ou emergência durante o serviço.
                    </p>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                    <div className="space-y-1.5 sm:col-span-1">
                      <label className="field-label">
                        Nome do Contato
                      </label>
                      <input
                        type="text"
                        placeholder="Nome completo"
                        value={emergencyName}
                        onChange={(e) => setEmergencyName(e.target.value)}
                        className="input"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-1">
                      <label className="field-label">
                        Grau de Parentesco
                      </label>
                      <input
                        type="text"
                        placeholder="Cônjuge, Mãe, Pai, Irmão(ã)..."
                        value={emergencyRel}
                        onChange={(e) => setEmergencyRel(e.target.value)}
                        className="input"
                      />
                    </div>

                    <div className="space-y-1.5 sm:col-span-1">
                      <label className="field-label">
                        Telefone de Emergência
                      </label>
                      <input
                        type="text"
                        placeholder="+5511999998888"
                        value={emergencyPhone}
                        onChange={(e) => setEmergencyPhone(e.target.value)}
                        className="input"
                      />
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* ABA: SEGURANÇA E 2FA */}
            {activeTab === 'seguranca' && (
              <div className="card p-5 sm:p-6 space-y-6">
                <div>
                  <h3 className="font-semibold text-lg text-ink">
                    Autenticação em Duas Etapas (2FA / TOTP)
                  </h3>
                  <p className="meta-text">
                    Proteja sua conta exigindo um código gerado no celular além da sua senha ao fazer login.
                  </p>
                </div>

                {/* Aviso para ADMIN_MASTER caso MFA não esteja ativo */}
                {initialData.globalRole === 'ADMIN_MASTER' && !mfaEnabled && (
                  <div className="p-4 bg-danger-soft border border-danger/30 rounded-control flex items-start space-x-3">
                    <Warning size={20} className="text-danger shrink-0 mt-0.5" />
                    <div>
                      <h4 className="text-sm font-semibold text-danger-ink">Ação recomendada para Administradores</h4>
                      <p className="text-sm text-danger-ink mt-0.5 leading-relaxed">
                        Por políticas de segurança e privacidade da igreja (LGPD), administradores com acesso geral devem ativar a verificação em duas etapas.
                      </p>
                    </div>
                  </div>
                )}

                {/* Card com status atual do MFA */}
                <div className="p-5 space-y-4 panel-soft">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <div className="flex items-center space-x-2">
                        <span className="text-sm font-semibold text-ink">Status da proteção:</span>
                        <span
                          className={`badge-soft ${
                            mfaEnabled
                              ? 'bg-success-soft text-success-ink'
                              : 'bg-warning-soft text-warning-ink'
                          }`}
                        >
                          {mfaEnabled ? 'Ativado' : 'Desativado'}
                        </span>
                      </div>
                      <p className="leading-relaxed meta-text">
                        {mfaEnabled
                          ? 'Sua conta está protegida. Ao entrar, solicitaremos o código do seu aplicativo autenticador.'
                          : 'Nenhum segundo fator configurado. Sua conta depende exclusivamente da senha.'}
                      </p>
                    </div>

                    <div>
                      {mfaEnabled ? (
                        <button
                          type="button"
                          onClick={() => {
                            fb.clearModal('mfa-desativar');
                            setDisablePassword('');
                            setDisableModalOpen(true);
                          }}
                          className="btn btn-secondary btn-sm text-danger-ink border-danger"
                        >
                          Desativar verificação em duas etapas
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={handleStartMfaSetup}
                          disabled={setupLoading}
                          className="btn btn-primary btn-sm"
                        >
                          {setupLoading ? 'Preparando configuração...' : 'Configurar autenticação em duas etapas'}
                        </button>
                      )}
                    </div>
                  </div>

                  <ScopedFeedback feedback={fb} scope={MFA_SCOPE} />

                  {mfaEnabled && (
                    <div className="border-t border-line pt-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2 meta-text">
                      <span>
                        Códigos de recuperação disponíveis:{' '}
                        <strong className="text-ink font-semibold">{recoveryCodesCount}</strong> de 8
                      </span>
                      <span className="italic">
                        Use os códigos de recuperação caso perca o celular ou fique sem bateria.
                      </span>
                    </div>
                  )}
                </div>

                {/* Como funciona */}
                <div className="border-t border-line pt-4 space-y-3">
                  <h4 className="font-semibold text-sm text-ink">Aplicativos suportados</h4>
                  <p className="leading-relaxed meta-text">
                    Você pode usar qualquer aplicativo autenticador padrão do mercado, como <strong>Google Authenticator</strong>, <strong>Microsoft Authenticator</strong>, <strong>1Password</strong>, <strong>Bitwarden</strong> ou <strong>Authy</strong>.
                  </p>
                </div>
              </div>
            )}

            {/* ABA: PRIVACIDADE E LGPD */}
            {activeTab === 'privacidade' && (
              <div className="card p-5 sm:p-6 space-y-6">
                <div>
                  <h3 className="font-semibold text-lg text-ink">Privacidade e Proteção de Dados (LGPD)</h3>
                  <p className="meta-text">
                    Em conformidade com a Lei Geral de Proteção de Dados (Lei nº 13.709/2018), você tem controle total sobre suas informações.
                  </p>
                </div>

                <div className="p-4 space-y-3 panel-soft">
                  <h4 className="font-semibold text-sm text-ink">Direito de Portabilidade de Dados (Art. 18)</h4>
                  <p className="leading-relaxed meta-text">
                    Você pode baixar a qualquer momento uma cópia estruturada de todos os seus dados cadastrais, histórico de escalas, participações e departamentos vinculados.
                  </p>
                  <button
                    type="button"
                    onClick={handleExportData}
                    disabled={exporting}
                    className="btn btn-secondary btn-sm justify-center"
                  >
                    {exporting ? 'Gerando arquivo...' : 'Baixar cópia dos meus dados (JSON)'}
                  </button>
                  <ScopedFeedback feedback={fb} scope={EXPORT_SCOPE} />
                </div>

                {/* Direito de Eliminação de Dados (Art. 18 LGPD) */}
                <div className="bg-surface-soft rounded-control p-4 border border-danger/30 space-y-3">
                  <h4 className="font-semibold text-sm text-danger-ink">Direito de Eliminação e Anonimização (Art. 18)</h4>
                  <p className="leading-relaxed meta-text">
                    Você pode solicitar o encerramento da sua conta e a eliminação definitiva dos seus dados pessoais. Informações cadastrais serão apagadas e os registros de escalas anteriores serão anonimizados para preservar o histórico interno da igreja sem reter dados identificáveis.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      fb.clearModal('excluir-dados');
                      setErasePassword('');
                      setEraseReason('');
                      setEraseModalOpen(true);
                    }}
                    className="btn btn-secondary btn-sm text-danger-ink border-danger justify-center"
                  >
                    Solicitar eliminação dos meus dados
                  </button>
                </div>

                <div className="border-t border-line pt-4 space-y-2">
                  <h4 className="font-semibold text-sm text-ink">Consentimento e Termos</h4>
                  <p className="meta-text">
                    {initialData.termsAcceptedAt ? (
                      <>
                        Termos de privacidade aceitos em{' '}
                        <span className="font-semibold text-ink">
                          {new Date(initialData.termsAcceptedAt).toLocaleDateString('pt-BR')}
                        </span>{' '}
                        (Versão {initialData.termsVersion || '1.0'}).
                      </>
                    ) : (
                      'Termos pendentes de confirmação.'
                    )}
                  </p>
                  <p className="meta-text">
                    Seus dados de contato só ficam visíveis para a liderança e gestores dos departamentos aos quais você pertence. Outros voluntários veem apenas seu nome e função na escala.
                  </p>
                </div>
              </div>
            )}

            {/* Botão de Submissão Fixo (apenas nas abas de formulário) */}
            {activeTab !== 'seguranca' && (
              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="submit"
                  disabled={saving}
                  className="btn btn-primary"
                >
                  {saving ? 'Salvando alterações...' : 'Salvar alterações'}
                </button>
              </div>
            )}
          </form>
        </div>
      </div>

      {/* Modal de Setup do MFA */}
      {setupModalOpen && setupData && (
        <div
          role="dialog"
          aria-modal="true"
          ref={setupDialogRef}
          aria-label="Configurar Autenticação em Duas Etapas"
          className="scrim overflow-y-auto"
        >
          <div className="menu-panel max-w-lg w-full p-6 space-y-6 my-8">
            <div>
              <h3 className="section-title">
                Configurar Autenticação em Duas Etapas (2FA)
              </h3>
              <p className="mt-1 meta-text">
                Conclua os 3 passos abaixo para vincular seu aplicativo autenticador.
              </p>
            </div>

            <ScopedFeedback feedback={fb} scope={SETUP_SCOPE} />

            {/* Passo 1 */}
            <div className="space-y-3 p-4 panel-soft">
              <span className="text-sm font-semibold text-ink block">
                Passo 1: Escaneie o QR Code
              </span>
              <p className="leading-relaxed meta-text">
                Abra seu aplicativo autenticador (Google Authenticator, Microsoft Authenticator, 1Password, etc.) e aponte a câmera:
              </p>
              <div className="flex flex-col sm:flex-row items-center gap-4 pt-1">
                <div className="bg-white p-2 rounded-surface border border-line shrink-0">
                  {/* eslint-disable-next-line @next/next/no-img-element */}
                  <img
                    src={setupData.qrCodeDataUrl}
                    alt="QR Code para Autenticador"
                    className="w-36 h-36 object-contain"
                  />
                </div>
                <div className="space-y-2 text-center sm:text-left">
                  <span className="block meta-text">
                    Não consegue escanear? Digite o código manualmente:
                  </span>
                  <div className="btn btn-secondary btn-sm">
                    {setupData.formattedSecret}
                  </div>
                  <button
                    type="button"
                    onClick={handleCopySecret}
                    className="text-sm text-ink font-semibold underline underline-offset-2"
                  >
                    {copiedSecret ? 'Chave copiada' : 'Copiar chave'}
                  </button>
                </div>
              </div>
            </div>

            {/* Passo 2 */}
            <div className="space-y-3 p-4 panel-soft">
              <div className="flex items-center justify-between">
                <span className="text-sm font-semibold text-ink block">
                  Passo 2: Guarde seus códigos de recuperação
                </span>
                <span className="text-sm font-semibold text-danger">
                  Muito importante
                </span>
              </div>
              <p className="leading-relaxed meta-text">
                Se você perder o celular, estes códigos permitirão recuperar o acesso. Cada código só funciona 1 vez:
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 font-mono text-sm text-center font-semibold text-ink p-3 card">
                {setupData.plainRecoveryCodes.map((code, idx) => (
                  <div key={idx} className="p-1 bg-surface-soft rounded-control select-all">
                    {code}
                  </div>
                ))}
              </div>
              <div className="flex items-center space-x-3 pt-1">
                <button
                  type="button"
                  onClick={handleCopyCodes}
                  className="btn btn-secondary btn-sm"
                >
                  {copiedCodes ? 'Códigos copiados' : 'Copiar todos'}
                </button>
                <button
                  type="button"
                  onClick={handleDownloadCodes}
                  className="btn btn-secondary btn-sm"
                >
                  Baixar arquivo (.txt)
                </button>
              </div>
            </div>

            {/* Passo 3 */}
            <form onSubmit={handleConfirmEnableMfa} className="space-y-4">
              <div className="space-y-1.5">
                <span className="text-sm font-semibold text-ink block">
                  Passo 3: Digite o código de 6 dígitos gerado
                </span>
                <p className="meta-text">
                  Digite o código exibido agora no aplicativo para confirmar:
                </p>
                <input
                  type="text"
                  maxLength={6}
                  required
                  placeholder="000000"
                  value={verificationCode}
                  onChange={(e) => setVerificationCode(e.target.value.replace(/\D/g, ''))}
                  className="input font-mono text-center"
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    setSetupModalOpen(false);
                    setSetupData(null);
                    fb.clearModal('mfa-ativar');
                  }}
                  className="btn btn-ghost btn-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={enablingMfa || verificationCode.length !== 6}
                  className="btn btn-primary btn-sm"
                >
                  {enablingMfa ? 'Confirmando...' : 'Confirmar e ativar 2FA'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Desativação do MFA */}
      {disableModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          ref={disableDialogRef}
          aria-label="Desativar verificação em duas etapas"
          className="scrim"
        >
          <div className="menu-panel max-w-md w-full p-6 space-y-4">
            <div>
              <h3 className="font-semibold text-lg text-ink">
                Desativar verificação em duas etapas
              </h3>
              <p className="mt-1 leading-relaxed meta-text">
                Tem certeza? Sua conta ficará protegida apenas por senha. Para confirmar, digite sua senha atual:
              </p>
            </div>

            <ScopedFeedback feedback={fb} scope={DISABLE_SCOPE} />

            <form onSubmit={handleConfirmDisableMfa} className="space-y-4">
              <div className="space-y-1">
                <label className="field-label" htmlFor="disable-pass">
                  Sua senha atual
                </label>
                <input
                  id="disable-pass"
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={disablePassword}
                  onChange={(e) => setDisablePassword(e.target.value)}
                  className="input"
                  autoFocus
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    fb.clearModal('mfa-desativar');
                    setDisableModalOpen(false);
                  }}
                  className="btn btn-ghost btn-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={disablingMfa || !disablePassword}
                  className="btn btn-danger btn-sm"
                >
                  {disablingMfa ? 'Desativando...' : 'Confirmar desativação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal de Exclusão de Dados (LGPD) */}
      {eraseModalOpen && (
        <div
          role="dialog"
          aria-modal="true"
          ref={eraseDialogRef}
          aria-label="Eliminar Dados da Conta (LGPD)"
          className="scrim"
        >
          <div className="menu-panel max-w-md w-full p-6 space-y-4">
            <div>
              <h3 className="font-semibold text-lg text-danger">
                Eliminar Dados da Conta (LGPD)
              </h3>
              <p className="mt-1 leading-relaxed meta-text">
                Esta ação é irreversível. Todos os seus dados cadastrais (telefones, endereços, notas e acessos) serão removidos permanentemente. Para confirmar, digite sua senha:
              </p>
            </div>

            <ScopedFeedback feedback={fb} scope={ERASE_SCOPE} />

            <form onSubmit={handleConfirmEraseData} className="space-y-4">
              <div className="space-y-1">
                <label className="field-label" htmlFor="erase-pass">
                  Sua senha atual *
                </label>
                <input
                  id="erase-pass"
                  type="password"
                  required
                  placeholder="••••••••••••"
                  value={erasePassword}
                  onChange={(e) => setErasePassword(e.target.value)}
                  className="input"
                  autoFocus
                />
              </div>

              <div className="space-y-1">
                <label className="field-label" htmlFor="erase-reason">
                  Motivo da saída (opcional)
                </label>
                <input
                  id="erase-reason"
                  type="text"
                  placeholder="Ex: Mudança de congregação, saída da equipe..."
                  value={eraseReason}
                  onChange={(e) => setEraseReason(e.target.value)}
                  className="input"
                />
              </div>

              <div className="flex items-center justify-end space-x-3 pt-2">
                <button
                  type="button"
                  onClick={() => {
                    fb.clearModal('excluir-dados');
                    setEraseModalOpen(false);
                  }}
                  className="btn btn-ghost btn-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={eraseLoading || !erasePassword}
                  className="btn btn-danger btn-sm"
                >
                  {eraseLoading ? 'Excluindo...' : 'Confirmar exclusão definitiva'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
