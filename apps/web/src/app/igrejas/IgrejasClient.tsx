'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import { useDialogBehavior } from '@/components/useDialogBehavior';
import { apiFailure, messageFromError } from '@/lib/api-error';
import { Church, UsersThree, SquaresFour, CalendarBlank, MapPin, Phone, CheckCircle, ArrowsLeftRight, Gear, Cross, X } from '@/components/Icons';

export interface PastorOption {
  id: string;
  name: string;
  email: string;
}

export interface ChurchListItem {
  id: string;
  name: string;
  slug: string;
  phone?: string | null;
  logoUrl?: string | null;
  primaryColor: string;
  secondaryColor: string;
  active: boolean;
  address?: {
    logradouro: string;
    numero: string;
    complemento?: string | null;
    bairro: string;
    cidade: string;
    uf: string;
    cep?: string | null;
  } | null;
  pastors: PastorOption[];
  counts: {
    members: number;
    departments: number;
    programs: number;
  };
}

interface IgrejasClientProps {
  initialChurches: ChurchListItem[];
  availablePastors: PastorOption[];
  activeChurchId?: string;
  userRole: string;
  userId: string;
}

const ESTADOS_BRASIL = [
  'AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO',
  'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI',
  'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'
];

function generateSlug(text: string): string {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

const MODAL_ID = 'igreja';
const MODAL_SCOPE = scopes.modal(MODAL_ID);

export function IgrejasClient({
  initialChurches,
  availablePastors,
  activeChurchId: currentActiveId,
  userRole,
  userId,
}: IgrejasClientProps) {
  const router = useRouter();
  const [churches, setChurches] = useState<ChurchListItem[]>(initialChurches);
  const [activeChurchId, setActiveChurchId] = useState<string | undefined>(currentActiveId);
  const [showModal, setShowModal] = useState(false);
  const [editingChurch, setEditingChurch] = useState<ChurchListItem | null>(null);
  const [loading, setLoading] = useState(false);
  const [switchingId, setSwitchingId] = useState<string | null>(null);
  const fb = useScopedFeedback();
  const churchDialogRef = useDialogBehavior(showModal, () => closeModal());

  // Campos do formulário
  const [name, setName] = useState('');
  const [slug, setSlug] = useState('');
  const [phone, setPhone] = useState('');
  const [primaryColor, setPrimaryColor] = useState('#1E40AF');
  const [secondaryColor, setSecondaryColor] = useState('#F59E0B');
  const [logradouro, setLogradouro] = useState('');
  const [numero, setNumero] = useState('');
  const [complemento, setComplemento] = useState('');
  const [bairro, setBairro] = useState('');
  const [cidade, setCidade] = useState('');
  const [uf, setUf] = useState('GO');
  const [cep, setCep] = useState('');
  const [selectedPastorIds, setSelectedPastorIds] = useState<string[]>([]);
  const [isSlugManuallyEdited, setIsSlugManuallyEdited] = useState(false);

  const isMaster = userRole === 'ADMIN_MASTER';

  const resetForm = () => {
    setEditingChurch(null);
    setName('');
    setSlug('');
    setPhone('');
    setPrimaryColor('#1E40AF');
    setSecondaryColor('#F59E0B');
    setLogradouro('');
    setNumero('');
    setComplemento('');
    setBairro('');
    setCidade('');
    setUf('GO');
    setCep('');
    setSelectedPastorIds([]);
    setIsSlugManuallyEdited(false);
  };

  const closeModal = () => {
    fb.clearModal(MODAL_ID);
    setShowModal(false);
  };

  const handleOpenCreateModal = () => {
    fb.clearModal(MODAL_ID);
    resetForm();
    setShowModal(true);
  };

  const handleOpenEditModal = (church: ChurchListItem) => {
    fb.clearModal(MODAL_ID);
    setEditingChurch(church);
    setName(church.name);
    setSlug(church.slug);
    setPhone(church.phone || '');
    setPrimaryColor(church.primaryColor);
    setSecondaryColor(church.secondaryColor);
    setLogradouro(church.address?.logradouro || '');
    setNumero(church.address?.numero || '');
    setComplemento(church.address?.complemento || '');
    setBairro(church.address?.bairro || '');
    setCidade(church.address?.cidade || '');
    setUf(church.address?.uf || 'GO');
    setCep(church.address?.cep || '');
    setSelectedPastorIds(church.pastors.map((p) => p.id));
    setIsSlugManuallyEdited(true);
    setShowModal(true);
  };

  const handleNameChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setName(val);
    if (!isSlugManuallyEdited && !editingChurch) {
      setSlug(generateSlug(val));
    }
  };

  const handlePastorToggle = (pId: string) => {
    setSelectedPastorIds((prev) =>
      prev.includes(pId) ? prev.filter((id) => id !== pId) : [...prev, pId]
    );
  };

  const handleSwitchChurch = async (churchId: string) => {
    setSwitchingId(churchId);
    fb.clear(scopes.item(churchId));
    try {
      const res = await fetch('/api/igrejas/alternar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ churchId }),
      });
      const data = await res.json().catch(() => null);
      if (res.ok && data?.success) {
        setActiveChurchId(churchId);
        fb.success(scopes.item(churchId), 'Congregação ativa alterada com sucesso.');
        router.refresh();
      } else {
        fb.error(scopes.item(churchId), apiFailure(res, data, 'Erro ao alternar congregação.').message, {
          retry: () => void handleSwitchChurch(churchId),
        });
      }
    } catch {
      fb.error(scopes.item(churchId), 'Erro de conexão ao alternar congregação. Verifique sua internet e tente de novo.', {
        retry: () => void handleSwitchChurch(churchId),
      });
    } finally {
      setSwitchingId(null);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    fb.clear(MODAL_SCOPE);

    const hasAddress = logradouro || numero || bairro || cidade;
    const addressPayload = hasAddress
      ? {
          logradouro: logradouro.trim(),
          numero: numero.trim(),
          complemento: complemento.trim() || null,
          bairro: bairro.trim(),
          cidade: cidade.trim(),
          uf: uf.trim().toUpperCase(),
          cep: cep.trim() || null,
        }
      : null;

    try {
      if (editingChurch) {
        // Atualização
        const res = await fetch('/api/igrejas', {
          method: 'PUT',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            churchId: editingChurch.id,
            name: name.trim(),
            slug: slug.trim(),
            phone: phone.trim() || null,
            primaryColor,
            secondaryColor,
            address: addressPayload,
            pastorIds: isMaster ? selectedPastorIds : undefined,
          }),
        });

        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          throw apiFailure(res, data, 'Não foi possível atualizar a congregação.');
        }

        setChurches((prev) =>
          prev.map((c) =>
            c.id === editingChurch.id
              ? {
                  ...c,
                  name: data.church.name,
                  slug: data.church.slug,
                  phone: data.church.phone,
                  primaryColor: data.church.primaryColor,
                  secondaryColor: data.church.secondaryColor,
                  address: data.church.address,
                  pastors: isMaster
                    ? availablePastors.filter((p) => selectedPastorIds.includes(p.id))
                    : c.pastors,
                }
              : c
          )
        );

        closeModal();
        fb.success(scopes.page, `Congregação “${name}” atualizada com sucesso.`);
      } else {
        // Criação
        const res = await fetch('/api/igrejas', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            name: name.trim(),
            slug: slug.trim(),
            phone: phone.trim() || null,
            primaryColor,
            secondaryColor,
            address: addressPayload,
            pastorIds: isMaster ? selectedPastorIds : undefined,
          }),
        });

        const data = await res.json().catch(() => null);
        if (!res.ok || !data?.success) {
          throw apiFailure(res, data, 'Não foi possível cadastrar a congregação.');
        }

        const newChurchItem: ChurchListItem = {
          id: data.church.id,
          name: data.church.name,
          slug: data.church.slug,
          phone: data.church.phone,
          logoUrl: data.church.logoUrl,
          primaryColor: data.church.primaryColor,
          secondaryColor: data.church.secondaryColor,
          active: data.church.active,
          address: data.church.address,
          pastors: isMaster
            ? availablePastors.filter((p) => selectedPastorIds.includes(p.id))
            : [{ id: userId, name: 'Você (Pastor)', email: '' }],
          counts: {
            members: 0,
            departments: 0,
            programs: 0,
          },
        };

        setChurches((prev) => [...prev, newChurchItem]);
        closeModal();
        fb.success(scopes.page, `Congregação “${name}” cadastrada com sucesso.`);
      }
    } catch (err: unknown) {
      fb.error(MODAL_SCOPE, messageFromError(err, 'Erro de conexão. Verifique sua internet e tente de novo.'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="space-y-6">
      {/* Cabeçalho da Página */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="page-title">Congregações</h1>
            <span className="badge-soft">
              {churches.length} {churches.length === 1 ? 'igreja' : 'igrejas'}
            </span>
          </div>
          <p className="mt-1 meta-text">
            Gerencie congregações, identidade visual, endereços e a equipe pastoral responsável.
          </p>
        </div>

        <button
          onClick={handleOpenCreateModal}
          className="btn btn-primary btn-sm justify-center"
        >
          <Church size={18} weight="bold" />
          <span>Nova Congregação</span>
        </button>
      </div>

      {/* Alerta de Feedback */}
      <ScopedFeedback feedback={fb} scope={scopes.page} />

      {/* Grid de Congregações */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
        {churches.map((church) => {
          const isActive = church.id === activeChurchId;

          return (
            <div
              key={church.id}
              className={`card card-hover flex flex-col justify-between overflow-hidden ${
                isActive ? 'border-ink ring-1 ring-ink' : ''
              }`}
            >
              <div>
                <div className="p-5 space-y-4">
                  {/* Topo do Card */}
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <div
                        aria-hidden="true"
                        className="flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-surface-strong text-base font-medium text-ink"
                      >
                        {church.name.charAt(0).toUpperCase()}
                      </div>
                      <div className="min-w-0">
                        <h2 className="line-clamp-1 text-lg font-semibold text-ink">
                          {church.name}
                        </h2>
                        <span className="font-mono meta-text">
                          /{church.slug}
                        </span>
                      </div>
                    </div>

                    {isActive ? (
                      <span className="badge-soft bg-success-soft text-success-ink inline-flex">
                        <CheckCircle size={12} weight="fill" />
                        <span>Ativa</span>
                      </span>
                    ) : (
                      <span className="badge-soft">
                        {church.active ? 'Habilitada' : 'Inativa'}
                      </span>
                    )}
                  </div>

                  {/* Informações de Endereço e Contato */}
                  <div className="space-y-1.5 pt-1 border-t border-line meta-text">
                    {church.address ? (
                      <div className="flex items-start gap-1.5">
                        <MapPin size={15} className="text-ink-muted shrink-0 mt-0.5" />
                        <span className="line-clamp-2">
                          {church.address.logradouro}, {church.address.numero}
                          {church.address.bairro ? ` - ${church.address.bairro}` : ''}, {church.address.cidade}/{church.address.uf}
                        </span>
                      </div>
                    ) : (
                      <div className="flex items-center gap-1.5 text-ink-muted italic">
                        <MapPin size={14} />
                        <span>Endereço não informado</span>
                      </div>
                    )}

                    {church.phone ? (
                      <div className="flex items-center gap-1.5">
                        <Phone size={14} className="text-ink-muted shrink-0" />
                        <span>{church.phone}</span>
                      </div>
                    ) : null}
                  </div>

                  {/* Pastores Responsáveis */}
                  <div className="pt-2 border-t border-line">
                    <span className="text-sm font-semibold text-ink-muted">
                      Pastores Vinculados
                    </span>
                    <div className="mt-1.5 flex flex-wrap gap-1.5">
                      {church.pastors.length > 0 ? (
                        church.pastors.map((p) => (
                          <span
                            key={p.id}
                            className="badge-soft inline-flex"
                          >
                            <Cross size={12} className="text-ink-muted shrink-0" />
                            <span>{p.name}</span>
                          </span>
                        ))
                      ) : (
                        <span className="italic meta-text">
                          Nenhum pastor vinculado
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Estatísticas Rápidas */}
                  <div className="grid grid-cols-3 gap-2 pt-3 border-t border-line text-center">
                    <div className="panel-soft p-2">
                      <div className="flex items-center justify-center gap-1 meta-text">
                        <UsersThree size={14} />
                      </div>
                      <span className="font-semibold text-sm text-ink tabular-nums">{church.counts.members}</span>
                      <p className="meta-text">Membros</p>
                    </div>

                    <div className="panel-soft p-2">
                      <div className="flex items-center justify-center gap-1 meta-text">
                        <SquaresFour size={14} />
                      </div>
                      <span className="font-semibold text-sm text-ink tabular-nums">{church.counts.departments}</span>
                      <p className="meta-text">Depts</p>
                    </div>

                    <div className="panel-soft p-2">
                      <div className="flex items-center justify-center gap-1 meta-text">
                        <CalendarBlank size={14} />
                      </div>
                      <span className="font-semibold text-sm text-ink tabular-nums">{church.counts.programs}</span>
                      <p className="meta-text">Programas</p>
                    </div>
                  </div>
                </div>
              </div>

              {/* Ações do Card */}
              <ScopedFeedback feedback={fb} scope={scopes.item(church.id)} className="px-4 pt-4" />
              <div className="p-4 border-t border-line flex items-center justify-between gap-2">
                <button
                  onClick={() => handleOpenEditModal(church)}
                  className="btn btn-secondary btn-sm"
                >
                  <Gear size={14} />
                  <span>Editar</span>
                </button>

                {isActive ? (
                  <span className="text-sm font-medium text-ink px-2 py-1">
                    Selecionada no Seletor
                  </span>
                ) : (
                  <button
                    onClick={() => handleSwitchChurch(church.id)}
                    disabled={switchingId === church.id}
                    className="btn btn-secondary btn-sm"
                  >
                    <ArrowsLeftRight size={14} />
                    <span>{switchingId === church.id ? 'Alternando...' : 'Alternar para esta'}</span>
                  </button>
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal de Criação / Edição de Congregação */}
      {showModal && (
        <div
          ref={churchDialogRef}
          role="dialog"
          aria-modal="true"
          aria-label={editingChurch ? 'Editar Congregação' : 'Nova Congregação'}
          className="scrim overflow-y-auto"
        >
          <div className="menu-panel max-w-xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-line pb-3">
              <div>
                <h2 className="section-title">
                  {editingChurch ? 'Editar Congregação' : 'Nova Congregação'}
                </h2>
                <p className="mt-0.5 meta-text">
                  Preencha os dados e a identidade visual da congregação.
                </p>
              </div>

              <button
                onClick={closeModal}
                aria-label="Fechar" className="text-ink-muted hover:text-ink p-1 min-h-touch min-w-touch flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="space-y-4">
              {/* Dados Básicos */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="sm:col-span-2">
                  <label className="field-label">
                    Nome da Congregação *
                  </label>
                  <input
                    type="text"
                    required
                    value={name}
                    onChange={handleNameChange}
                    placeholder="Ex: Igreja Esperança Viva - Setor Sul"
                    className="input"
                  />
                </div>

                <div>
                  <label className="field-label">
                    Slug Identificador (URL) *
                  </label>
                  <input
                    type="text"
                    required
                    value={slug}
                    onChange={(e) => {
                      setSlug(e.target.value.toLowerCase().replace(/[^a-z0-9-]/g, ''));
                      setIsSlugManuallyEdited(true);
                    }}
                    placeholder="ex: esperanca-viva-setor-sul"
                    className="input font-mono"
                  />
                </div>

                <div>
                  <label className="field-label">
                    Telefone de Contato
                  </label>
                  <input
                    type="text"
                    value={phone}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="+55 62 98888-7777"
                    className="input"
                  />
                </div>
              </div>

              {/* Endereço */}
              <div className="border-t border-line pt-3 space-y-3">
                <span className="field-label">
                  Endereço da Igreja
                </span>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div className="sm:col-span-2">
                    <label className="field-label">Logradouro (Rua / Av.)</label>
                    <input
                      type="text"
                      value={logradouro}
                      onChange={(e) => setLogradouro(e.target.value)}
                      placeholder="Av. Central"
                      className="input min-h-[44px] py-2"
                    />
                  </div>

                  <div>
                    <label className="field-label">Número</label>
                    <input
                      type="text"
                      value={numero}
                      onChange={(e) => setNumero(e.target.value)}
                      placeholder="123"
                      className="input min-h-[44px] py-2"
                    />
                  </div>

                  <div>
                    <label className="field-label">Complemento</label>
                    <input
                      type="text"
                      value={complemento}
                      onChange={(e) => setComplemento(e.target.value)}
                      placeholder="Sala 2, Bloco B"
                      className="input min-h-[44px] py-2"
                    />
                  </div>

                  <div>
                    <label className="field-label">Bairro</label>
                    <input
                      type="text"
                      value={bairro}
                      onChange={(e) => setBairro(e.target.value)}
                      placeholder="Centro"
                      className="input min-h-[44px] py-2"
                    />
                  </div>

                  <div>
                    <label className="field-label">CEP</label>
                    <input
                      type="text"
                      value={cep}
                      onChange={(e) => setCep(e.target.value)}
                      placeholder="74000-000"
                      className="input min-h-[44px] py-2"
                    />
                  </div>

                  <div className="sm:col-span-2">
                    <label className="field-label">Cidade</label>
                    <input
                      type="text"
                      value={cidade}
                      onChange={(e) => setCidade(e.target.value)}
                      placeholder="Goiânia"
                      className="input min-h-[44px] py-2"
                    />
                  </div>

                  <div>
                    <label className="field-label">Estado (UF)</label>
                    <select
                      value={uf}
                      onChange={(e) => setUf(e.target.value)}
                      className="input min-h-[44px] py-2"
                    >
                      {ESTADOS_BRASIL.map((st) => (
                        <option key={st} value={st}>
                          {st}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
              </div>

              {/* Identidade Visual */}
              <div className="border-t border-line pt-3 space-y-3">
                <span className="field-label">
                  Identidade Visual e Cores
                </span>

                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="field-label">Cor Primária</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={primaryColor}
                        onChange={(e) => setPrimaryColor(e.target.value)}
                        className="w-9 h-9 p-0.5 border border-line rounded-control cursor-pointer"
                      />
                      <input
                        type="text"
                        value={primaryColor}
                        onChange={(e) => setPrimaryColor(e.target.value)}
                        className="input min-h-[44px] py-2 font-mono"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="field-label">Cor Secundária</label>
                    <div className="flex items-center gap-2">
                      <input
                        type="color"
                        value={secondaryColor}
                        onChange={(e) => setSecondaryColor(e.target.value)}
                        className="w-9 h-9 p-0.5 border border-line rounded-control cursor-pointer"
                      />
                      <input
                        type="text"
                        value={secondaryColor}
                        onChange={(e) => setSecondaryColor(e.target.value)}
                        className="input min-h-[44px] py-2 font-mono"
                      />
                    </div>
                  </div>
                </div>

                {/* Prévia da Barra de Identidade Visual */}
                <div className="p-3 flex items-center justify-between panel-soft">
                  <span className="text-sm text-ink-muted font-medium">Prévia da Identidade Visual:</span>
                  <div
                    className="h-4 w-32 rounded-full"
                    style={{
                      background: `linear-gradient(90deg, ${primaryColor} 0%, ${secondaryColor} 100%)`,
                    }}
                  />
                </div>
              </div>

              {/* Equipe Pastoral Responsável (Visível apenas para ADMIN_MASTER) */}
              {isMaster && (
                <div className="border-t border-line pt-3 space-y-2">
                  <span className="field-label">
                    Equipe Pastoral Responsável
                  </span>
                  <p className="meta-text">
                    Selecione quais pastores terão permissão de gestão nesta congregação:
                  </p>

                  <div className="max-h-32 overflow-y-auto space-y-1.5 p-2 panel-soft">
                    {availablePastors.length > 0 ? (
                      availablePastors.map((pastor) => (
                        <label
                          key={pastor.id}
                          className="flex items-center gap-2 text-sm text-ink cursor-pointer hover:bg-surface-soft p-1 rounded-control min-h-[44px]"
                        >
                          <input
                            type="checkbox"
                            checked={selectedPastorIds.includes(pastor.id)}
                            onChange={() => handlePastorToggle(pastor.id)}
                            className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
                          />
                          <span className="font-medium">{pastor.name}</span>
                          <span className="meta-text">({pastor.email})</span>
                        </label>
                      ))
                    ) : (
                      <span className="italic meta-text">
                        Nenhum pastor ativo cadastrado no sistema.
                      </span>
                    )}
                  </div>
                </div>
              )}

              {!isMaster && (
                <div className="border-t border-line pt-3">
                  <p className="italic meta-text">
                    ℹ️ Como Pastor criador, esta nova congregação será automaticamente vinculada à sua gestão pastoral.
                  </p>
                </div>
              )}

              <ScopedFeedback feedback={fb} scope={MODAL_SCOPE} />

              {/* Botões do Rodapé */}
              <div className="border-t border-line pt-4 flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={closeModal}
                  disabled={loading}
                  className="btn btn-secondary btn-sm"
                >
                  Cancelar
                </button>

                <button
                  type="submit"
                  disabled={loading}
                  className="btn btn-primary btn-sm"
                >
                  {loading ? 'Salvando...' : editingChurch ? 'Salvar Alterações' : 'Criar Congregação'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
