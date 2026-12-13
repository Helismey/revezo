'use client';

import React, { useState } from 'react';
import Link from 'next/link';
import { FieldError, ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import { Logo } from '@/components/Logo';
import { Check } from '@/components/Icons';
import { REGISTRATION_TERMS_TEXT } from '@revezo/contracts';
export default function RegisterPage() {
  const [churches, setChurches] = useState<{ id: string; name: string; slug: string }[]>([]);
  const [formData, setFormData] = useState({
    churchId: '',
    name: '',
    email: '',
    password: '',
    birthDate: '',
    gender: 'MASCULINO',
    maritalStatus: 'SOLTEIRO',
    phonePrimary: '+55',
    phoneSecondary: '',
    whatsapp: '+55',
    street: '',
    number: '',
    neighborhood: '',
    city: 'Goiânia',
    state: 'GO',
    postalCode: '',
    emergencyName: '',
    emergencyRelationship: '',
    emergencyPhone: '+55',
    joinedAt: '',
    preferredChannel: 'WHATSAPP',
    notes: '',
    isMinor: false,
    guardianName: '',
    guardianPhone: '+55',
    termsAccepted: false,
  });

  React.useEffect(() => {
    fetch('/api/public/igrejas')
      .then((res) => res.json())
      .then((data) => {
        if (data.success && data.churches) {
          setChurches(data.churches);
          if (data.churches.length > 0) {
            setFormData((prev) => ({ ...prev, churchId: prev.churchId || data.churches[0].id }));
          }
        }
      })
      .catch(() => {});
  }, []);

  const [loading, setLoading] = useState(false);
  const fb = useScopedFeedback();
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => {
    const { name, value, type } = e.target;
    fb.clear(scopes.page);
    if (name === 'termsAccepted') fb.clearField('termos');
    if (type === 'checkbox') {
      const checked = (e.target as HTMLInputElement).checked;
      setFormData((prev) => ({ ...prev, [name]: checked }));
    } else {
      setFormData((prev) => ({ ...prev, [name]: value }));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    fb.clearAll();
    setLoading(true);

    if (!formData.termsAccepted) {
      fb.error(scopes.field('termos'), 'Você deve concordar com os termos de privacidade para prosseguir.');
      setLoading(false);
      return;
    }

    try {
      const payload = {
        name: formData.name,
        email: formData.email,
        password: formData.password,
        birthDate: formData.birthDate || undefined,
        gender: formData.gender,
        maritalStatus: formData.maritalStatus,
        phonePrimary: formData.phonePrimary,
        phoneSecondary: formData.phoneSecondary || undefined,
        whatsapp: formData.whatsapp || undefined,
        address: formData.street
          ? {
              street: formData.street,
              number: formData.number,
              neighborhood: formData.neighborhood,
              city: formData.city,
              state: formData.state,
              postalCode: formData.postalCode || '74000-000',
            }
          : undefined,
        emergencyContact: formData.emergencyName
          ? {
              name: formData.emergencyName,
              relationship: formData.emergencyRelationship,
              phone: formData.emergencyPhone,
            }
          : undefined,
        joinedAt: formData.joinedAt || undefined,
        preferredChannel: formData.preferredChannel,
        churchId: formData.churchId || undefined,
        notes: formData.notes || undefined,
        isMinor: formData.isMinor,
        guardianName: formData.isMinor ? formData.guardianName : undefined,
        guardianPhone: formData.isMinor ? formData.guardianPhone : undefined,
        termsAccepted: formData.termsAccepted,
      };

      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      const data = await res.json();

      if (!res.ok || !data.success) {
        fb.error(scopes.page, data.error || 'Ocorreu um erro no envio do cadastro.');
        return;
      }

      setSuccessMessage(data.message || 'Cadastro enviado com sucesso.');
    } catch {
      fb.error(scopes.page, 'Erro de conexão. Verifique sua internet e tente novamente.');
    } finally {
      setLoading(false);
    }
  };

  if (successMessage) {
    return (
      <div className="min-h-[80vh] flex flex-col justify-center items-center py-12 px-4">
        <div className="card w-full max-w-md p-8 text-center">
          <div className="w-16 h-16 bg-success-soft text-success rounded-full flex items-center justify-center mx-auto mb-4">
            <Check size={32} aria-hidden="true" />
          </div>
          <h1 className="page-title mb-2">Cadastro enviado</h1>
          <p className="meta-text mb-6 leading-relaxed">
            {successMessage}
          </p>
          <Link
            href="/login"
            className="btn btn-primary w-full"
          >
            Voltar para o Login
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl py-4">
      <div className="card p-6 sm:p-8">
        <div className="text-center mb-8">
          <Logo type="icon" variant="light" className="mx-auto mb-3 h-12 w-auto" />
          <h1 className="page-title">Cadastro de Voluntário</h1>
          <p className="meta-text mt-1">Preencha seus dados para servir nos departamentos</p>
        </div>

        <ScopedFeedback feedback={fb} scope={scopes.page} className="mb-6" />

        <form onSubmit={handleSubmit} className="space-y-6">
          {/* Seção 1: Dados de Acesso e Congregação */}
          <div className="border-b border-line pb-6">
            <h2 className="section-title mb-4">Dados de Acesso e Congregação</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              {churches.length > 0 && (
                <div className="sm:col-span-2">
                  <label className="field-label" htmlFor="churchId">
                    Sua Congregação / Igreja Local *
                  </label>
                  <select
                    id="churchId"
                    name="churchId"
                    required
                    value={formData.churchId}
                    onChange={handleChange}
                    className="input"
                  >
                    <option value="">Selecione sua congregação</option>
                    {churches.map((c) => (
                      <option key={c.id} value={c.id}>
                        {c.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="sm:col-span-2">
                <label className="field-label" htmlFor="name">
                  Nome Completo *
                </label>
                <input
                  id="name"
                  name="name"
                  type="text"
                  required
                  value={formData.name}
                  onChange={handleChange}
                  className="input"
                  placeholder="Seu nome completo"
                />
              </div>

              <div>
                <label className="field-label" htmlFor="email">
                  E-mail *
                </label>
                <input
                  id="email"
                  name="email"
                  type="email"
                  required
                  value={formData.email}
                  onChange={handleChange}
                  className="input"
                  placeholder="exemplo@igreja.org.br"
                />
              </div>

              <div>
                <label className="field-label" htmlFor="password">
                  Senha (mínimo 12 caracteres) *
                </label>
                <input
                  id="password"
                  name="password"
                  type="password"
                  required
                  minLength={12}
                  value={formData.password}
                  onChange={handleChange}
                  className="input"
                  placeholder="••••••••••••"
                />
              </div>
            </div>
          </div>

          {/* Seção 2: Contatos */}
          <div className="border-b border-line pb-6">
            <h2 className="section-title mb-4">Telefones e Comunicação</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
              <div>
                <label className="field-label" htmlFor="phonePrimary">
                  Telefone Principal (com DDD) *
                </label>
                <input
                  id="phonePrimary"
                  name="phonePrimary"
                  type="text"
                  required
                  value={formData.phonePrimary}
                  onChange={handleChange}
                  className="input"
                  placeholder="+5562999990000"
                />
              </div>

              <div>
                <label className="field-label" htmlFor="whatsapp">
                  WhatsApp (com DDD)
                </label>
                <input
                  id="whatsapp"
                  name="whatsapp"
                  type="text"
                  value={formData.whatsapp}
                  onChange={handleChange}
                  className="input"
                  placeholder="+5562999990000"
                />
              </div>

              <div>
                <label className="field-label" htmlFor="preferredChannel">
                  Canal de Notificação Preferido
                </label>
                <select
                  id="preferredChannel"
                  name="preferredChannel"
                  value={formData.preferredChannel}
                  onChange={handleChange}
                  className="input"
                >
                  <option value="WHATSAPP">WhatsApp</option>
                  <option value="EMAIL">E-mail</option>
                  <option value="PUSH">Notificação no Celular (Push)</option>
                </select>
              </div>

              <div>
                <label className="field-label" htmlFor="birthDate">
                  Data de Nascimento
                </label>
                <input
                  id="birthDate"
                  name="birthDate"
                  type="date"
                  value={formData.birthDate}
                  onChange={handleChange}
                  className="input"
                />
              </div>
            </div>
          </div>

          {/* Seção 3: Contato de Emergência */}
          <div className="border-b border-line pb-6">
            <h2 className="section-title mb-4">Contato de Emergência</h2>
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
              <div>
                <label className="field-label" htmlFor="emergencyName">
                  Nome do Contato
                </label>
                <input
                  id="emergencyName"
                  name="emergencyName"
                  type="text"
                  value={formData.emergencyName}
                  onChange={handleChange}
                  className="input"
                  placeholder="Nome do parente"
                />
              </div>

              <div>
                <label className="field-label" htmlFor="emergencyRelationship">
                  Parentesco
                </label>
                <input
                  id="emergencyRelationship"
                  name="emergencyRelationship"
                  type="text"
                  value={formData.emergencyRelationship}
                  onChange={handleChange}
                  className="input"
                  placeholder="Ex: Cônjuge, Mãe, Irmão"
                />
              </div>

              <div>
                <label className="field-label" htmlFor="emergencyPhone">
                  Telefone de Emergência
                </label>
                <input
                  id="emergencyPhone"
                  name="emergencyPhone"
                  type="text"
                  value={formData.emergencyPhone}
                  onChange={handleChange}
                  className="input"
                  placeholder="+5562988880000"
                />
              </div>
            </div>
          </div>

          {/* Consentimento de Menor de Idade (LGPD Art. 14) */}
          <div className="border-b border-line pb-6 space-y-4">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                name="isMinor"
                checked={formData.isMinor}
                onChange={handleChange}
                {...fb.fieldProps('termos')}
                className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded-[4px] border-field-border accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              />
              <span className="text-sm font-medium text-ink">
                Sou menor de 18 anos (requer ciência e consentimento de responsável legal)
              </span>
            </label>

            {formData.isMinor && (
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 pt-2">
                <div>
                  <label className="field-label" htmlFor="guardianName">
                    Nome do Responsável Legal *
                  </label>
                  <input
                    id="guardianName"
                    name="guardianName"
                    type="text"
                    required={formData.isMinor}
                    value={formData.guardianName}
                    onChange={handleChange}
                    className="input"
                    placeholder="Nome completo do pai, mãe ou tutor"
                  />
                </div>

                <div>
                  <label className="field-label" htmlFor="guardianPhone">
                    Telefone do Responsável (com DDD) *
                  </label>
                  <input
                    id="guardianPhone"
                    name="guardianPhone"
                    type="text"
                    required={formData.isMinor}
                    value={formData.guardianPhone}
                    onChange={handleChange}
                    className="input"
                    placeholder="+5562999990000"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Termos de Privacidade e Consentimento LGPD */}
          <div className="pt-2">
            <label className="flex cursor-pointer items-start gap-3">
              <input
                type="checkbox"
                name="termsAccepted"
                required
                checked={formData.termsAccepted}
                onChange={handleChange}
                {...fb.fieldProps('termos')}
                className="mt-0.5 h-5 w-5 shrink-0 cursor-pointer rounded-[4px] border-field-border accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
              />
              <span className="text-sm text-ink-muted leading-relaxed">
                {REGISTRATION_TERMS_TEXT}
              </span>
            </label>
            <FieldError feedback={fb} name="termos" />
          </div>

          <button
            type="submit"
            disabled={loading}
            className="btn btn-primary w-full"
          >
            {loading ? 'Enviando cadastro...' : 'Enviar cadastro para aprovação'}
          </button>
        </form>

        <div className="mt-6 pt-6 border-t border-line text-center">
          <p className="meta-text">
            Já possui cadastro aprovado?{' '}
            <Link href="/login" className="font-medium text-ink underline underline-offset-2">
              Fazer login
            </Link>
          </p>
        </div>
      </div>
    </div>
  );
}
