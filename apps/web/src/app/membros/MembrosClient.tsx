'use client';

import React, { useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { ScopedFeedback, scopes, useClearFeedbackOnChange, useScopedFeedback } from '@/components/feedback';
import { ScrollTabs } from '@/components/ScrollTabs';
import { useDialogBehavior } from '@/components/useDialogBehavior';
import { useConfirm } from '@/components/Modal';
import { maskPhoneNumber, maskEmail } from '@revezo/domain';
import {
  DownloadSimple,
  UploadSimple,
  Plus,
  Crown,
  Cross,
  Church,
  PencilSimple,
  Trash,
  X,
  Check,
  ChartBar,
  CaretLeft,
  UserCircle,
  ArrowsClockwise,
  MagnifyingGlass,
} from '@/components/Icons';

export interface MemberListItem {
  id: string;
  name: string;
  email: string;
  globalRole: string;
  phonePrimary: string | null;
  whatsapp: string | null;
  photoUrl: string | null;
  status: 'ACTIVE' | 'PENDING' | 'REJECTED' | 'INACTIVE';
  isMinor: boolean;
  guardianName: string | null;
  guardianPhone: string | null;
  birthDate?: string | null;
  notes?: string | null;
  memberships: {
    id: string;
    departmentId: string;
    departmentName: string;
    role?: 'MANAGER' | 'MEMBER';
    functions: { id: string; name: string }[];
  }[];
}

export interface DepartmentOption {
  id: string;
  name: string;
  functions: { id: string; name: string }[];
}

interface MembrosClientProps {
  initialMembers: MemberListItem[];
  departments: DepartmentOption[];
  isAdmin: boolean;
  isPastor?: boolean;
  isElder?: boolean;
  canAssignElder?: boolean;
  /** can(user, 'member:import'): a API já nega; aqui só evita mostrar botão que daria 403. */
  canImport?: boolean;
  /** can(user, 'member:export'). */
  canExport?: boolean;
  currentChurchId?: string | null;
  currentChurchName?: string;
  managedDepartmentIds: string[];
}

export function MembrosClient({
  initialMembers,
  departments,
  isAdmin,
  isPastor = false,
  isElder = false,
  canAssignElder = false,
  canImport = false,
  canExport = false,
  currentChurchId = null,
  currentChurchName = '',
  managedDepartmentIds,
}: MembrosClientProps) {
  const router = useRouter();
  const { confirm, confirmDialog } = useConfirm();
  const [, startTransition] = useTransition();

  // Membros em estado reativo
  const [members, setMembers] = useState<MemberListItem[]>(initialMembers);

  // Sincroniza estado reativo quando initialMembers é atualizado pelo servidor
  React.useEffect(() => {
    setMembers(initialMembers);
  }, [initialMembers]);

  // Filtros e busca
  const [searchTerm, setSearchTerm] = useState('');
  const [selectedDeptFilter, setSelectedDeptFilter] = useState<string>('ALL');
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<'ALL' | 'ACTIVE' | 'PENDING' | 'INACTIVE'>('ALL');
  const [filterMinorsOnly, setFilterMinorsOnly] = useState(false);

  // Modais
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [showImportModal, setShowImportModal] = useState(false);
  const fb = useScopedFeedback();
  const EDIT_SCOPE = scopes.modal('editar-voluntario');
  const CREATE_SCOPE = scopes.modal('novo-voluntario');
  const IMPORT_SCOPE = scopes.modal('importar');
  const [loading, setLoading] = useState(false);

  // Estados do Modal de Edição de Voluntário
  const [editingMember, setEditingMember] = useState<MemberListItem | null>(null);
  const [editTab, setEditTab] = useState<'pessoal' | 'departamentos'>('pessoal');
  // Trocar de aba do modal de edição limpa o feedback do modal.
  useClearFeedbackOnChange(fb, editTab, [EDIT_SCOPE]);
  const [editName, setEditName] = useState('');
  const [editEmail, setEditEmail] = useState('');
  const [editPhone, setEditPhone] = useState('');
  const [editWhatsapp, setEditWhatsapp] = useState('');
  const [editStatus, setEditStatus] = useState<'ACTIVE' | 'PENDING' | 'INACTIVE' | 'REJECTED'>('ACTIVE');
  const [editGlobalRole, setEditGlobalRole] = useState<string>('USER');
  const [editIsMinor, setEditIsMinor] = useState(false);
  const [editGuardianName, setEditGuardianName] = useState('');
  const [editGuardianPhone, setEditGuardianPhone] = useState('');
  const [editBirthDate, setEditBirthDate] = useState('');
  const [editNotes, setEditNotes] = useState('');

  // Estados da Aba 2 (Adicionar Departamento ao Membro)
  const [addDeptId, setAddDeptId] = useState('');
  const [addDeptRole, setAddDeptRole] = useState<'MEMBER' | 'MANAGER'>('MEMBER');
  const [addDeptFunctionIds, setAddDeptFunctionIds] = useState<string[]>([]);

  // Estados do formulário de Novo Voluntário
  const [createName, setCreateName] = useState('');
  const [createEmail, setCreateEmail] = useState('');
  const [createPhone, setCreatePhone] = useState('');
  const [createWhatsapp, setCreateWhatsapp] = useState('');
  const [createDeptId, setCreateDeptId] = useState('');
  const [createFunctionIds, setCreateFunctionIds] = useState<string[]>([]);
  const [createStatus, setCreateStatus] = useState<'ACTIVE' | 'PENDING'>('ACTIVE');
  const [createIsMinor, setCreateIsMinor] = useState(false);
  const [createGuardianName, setCreateGuardianName] = useState('');
  const [createGuardianPhone, setCreateGuardianPhone] = useState('');

  // Estados da Importação de Planilha
  const [importFile, setImportFile] = useState<File | null>(null);
  const [importPreview, setImportPreview] = useState<{
    totalRows: number;
    validRows: any[];
    invalidRows: { index: number; data: any; errors: string[] }[];
    validCount: number;
    invalidCount: number;
    duplicateCount: number;
    newCount: number;
  } | null>(null);
  const [importDefaultStatus, setImportDefaultStatus] = useState<'ACTIVE' | 'PENDING'>('ACTIVE');
  const [importUpdateExisting, setImportUpdateExisting] = useState(false);
  const [importSuccessResult, setImportSuccessResult] = useState<{
    created: number;
    updated: number;
    skipped: number;
    errors: string[];
  } | null>(null);

  // Departamentos disponíveis para o usuário adicionar membros
  const assignableDepartments = isAdmin
    ? departments
    : departments.filter((d) => managedDepartmentIds.includes(d.id));

  // Funções do departamento atualmente selecionado no modal de criação
  const currentDeptFunctions =
    departments.find((d) => d.id === createDeptId)?.functions || [];

  // Funções disponíveis para novo departamento no modal de edição
  const addDeptAvailableFunctions =
    departments.find((d) => d.id === addDeptId)?.functions || [];

  // Departamentos que o voluntário ainda não participa
  const availableDepartmentsToAdd = assignableDepartments.filter(
    (d) => !editingMember?.memberships.some((m) => m.departmentId === d.id)
  );

  // Permissão para editar um membro (Admin, Pastor, Ancião ou Gestor de departamento do membro)
  const canEditMember = (member: MemberListItem) => {
    if (isAdmin || isPastor || isElder) return true;
    return member.memberships.some((m) => managedDepartmentIds.includes(m.departmentId));
  };

  // Filtragem local de membros
  const filteredMembers = members.filter((member) => {
    const matchesSearch =
      member.name.toLowerCase().includes(searchTerm.toLowerCase()) ||
      member.email.toLowerCase().includes(searchTerm.toLowerCase()) ||
      member.memberships.some(
        (m) =>
          m.departmentName.toLowerCase().includes(searchTerm.toLowerCase()) ||
          m.functions.some((f) => f.name.toLowerCase().includes(searchTerm.toLowerCase()))
      );

    const matchesDept =
      selectedDeptFilter === 'ALL' ||
      member.memberships.some((m) => m.departmentId === selectedDeptFilter);

    const matchesStatus =
      selectedStatusFilter === 'ALL' || member.status === selectedStatusFilter;

    const matchesMinor = !filterMinorsOnly || member.isMinor;

    return matchesSearch && matchesDept && matchesStatus && matchesMinor;
  });

  // Abrir modal de edição de voluntário
  const handleOpenEdit = (member: MemberListItem) => {
    fb.clearModal('editar-voluntario');
    setEditingMember(member);
    setEditTab('pessoal');
    setEditName(member.name);
    setEditEmail(member.email);
    setEditPhone(member.phonePrimary || '');
    setEditWhatsapp(member.whatsapp || '');
    setEditStatus(member.status);
    setEditGlobalRole(member.globalRole);
    setEditIsMinor(member.isMinor);
    setEditGuardianName(member.guardianName || '');
    setEditGuardianPhone(member.guardianPhone || '');
    setEditBirthDate(member.birthDate || '');
    setEditNotes(member.notes || '');
    setAddDeptId('');
    setAddDeptRole('MEMBER');
    setAddDeptFunctionIds([]);
  };

  const createDialogRef = useDialogBehavior(showCreateModal, () => closeCreateModal());
  const importDialogRef = useDialogBehavior(showImportModal, () => closeImportModal());
  const editDialogRef = useDialogBehavior(editingMember !== null, () => closeEditModal());

  const closeEditModal = () => {
    fb.clearModal('editar-voluntario');
    setEditingMember(null);
  };

  // Salvar edições do voluntário (dados cadastrais e cargo)
  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;

    setLoading(true);
    fb.clear(EDIT_SCOPE);

    // Hierarquia: Apenas Admin e Pastor podem atribuir cargos globais (Pastor pode nomear Pastor, Ancião, Voluntário)
    const canManageRole = isAdmin || isPastor;

    try {
      const res = await fetch('/api/membros', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          userId: editingMember.id,
          name: editName,
          email: editEmail,
          phonePrimary: editPhone || null,
          whatsapp: editWhatsapp || null,
          status: editStatus,
          globalRole: canManageRole ? editGlobalRole : undefined,
          isMinor: editIsMinor,
          guardianName: editIsMinor ? editGuardianName : null,
          guardianPhone: editIsMinor ? editGuardianPhone : null,
          birthDate: editBirthDate || null,
          notes: editNotes || null,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(EDIT_SCOPE, data.error || 'Erro ao atualizar dados do voluntário.');
        return;
      }

      let feedback = `Dados de "${editName}" atualizados com sucesso.`;
      if (data.reprocessedAssignmentsCount > 0) {
        feedback += ` ${data.reprocessedAssignmentsCount} escala(s) futura(s) reprocessada(s).`;
      }

      fb.success(scopes.page, feedback);

      const updatedMember: MemberListItem = {
        ...editingMember,
        name: editName,
        email: editEmail,
        phonePrimary: editPhone || null,
        whatsapp: editWhatsapp || null,
        status: editStatus,
        globalRole: canManageRole ? editGlobalRole : editingMember.globalRole,
        isMinor: editIsMinor,
        guardianName: editIsMinor ? editGuardianName : null,
        guardianPhone: editIsMinor ? editGuardianPhone : null,
        birthDate: editBirthDate || null,
        notes: editNotes || null,
      };

      setMembers((prev) => prev.map((m) => (m.id === updatedMember.id ? updatedMember : m)));
      closeEditModal();

      startTransition(() => {
        router.refresh();
      });
    } catch {
      fb.error(EDIT_SCOPE, 'Erro de comunicação ao salvar alterações.');
    } finally {
      setLoading(false);
    }
  };

  // Desvincular membro de um departamento e reprocessar escalas futuras com substituição automática
  const handleUnlinkDepartment = async (departmentId: string, departmentName: string) => {
    if (!editingMember) return;

    const confirmed = await confirm({
      title: 'Desvincular do departamento',
      description:
        `Tem certeza que deseja desvincular "${editingMember.name}" do departamento "${departmentName}"?\n\n` +
        `ATENÇÃO: Todas as escalas futuras deste voluntário no departamento serão reprocessadas automaticamente:\n` +
        `• O sistema tentará alocar o melhor substituto disponível;\n` +
        `• Caso não haja substituto qualificado, a vaga será aberta em aberto para outros voluntários.`,
      confirmLabel: 'Desvincular',
    });
    if (!confirmed) return;

    setLoading(true);
    fb.clear(EDIT_SCOPE);

    try {
      const res = await fetch('/api/departamentos/membros', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          departmentId,
          userId: editingMember.id,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(EDIT_SCOPE, data.error || 'Erro ao desvincular voluntário do departamento.');
        return;
      }

      let feedback = `Voluntário desvinculado do departamento "${departmentName}" com sucesso.`;
      if (data.reprocessedCount > 0) {
        feedback += ` ${data.reprocessedCount} escala(s) futura(s) reprocessada(s) (${data.substitutedCount} com substituição automática, ${data.openedSlotsCount} aberta(s) como vaga).`;
      }

      fb.success(EDIT_SCOPE, feedback);

      const updatedMemberships = editingMember.memberships.filter((m) => m.departmentId !== departmentId);
      const updatedMember: MemberListItem = { ...editingMember, memberships: updatedMemberships };

      setEditingMember(updatedMember);
      setMembers((prev) => prev.map((m) => (m.id === updatedMember.id ? updatedMember : m)));

      startTransition(() => {
        router.refresh();
      });
    } catch {
      fb.error(EDIT_SCOPE, 'Erro de comunicação ao desvincular do departamento.');
    } finally {
      setLoading(false);
    }
  };

  // Adicionar departamento e funções ao voluntário selecionado
  const handleAddDepartmentToMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember || !addDeptId) return;

    setLoading(true);
    fb.clear(EDIT_SCOPE);

    try {
      const res = await fetch('/api/departamentos/membros', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          departmentId: addDeptId,
          userId: editingMember.id,
          role: addDeptRole,
          functionIds: addDeptFunctionIds,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(EDIT_SCOPE, data.error || 'Erro ao vincular departamento.');
        return;
      }

      const deptObj = departments.find((d) => d.id === addDeptId);
      const addedFunctions = deptObj?.functions.filter((f) => addDeptFunctionIds.includes(f.id)) || [];

      const newMembership = {
        id: data.memberId || `mem-${Date.now()}`,
        departmentId: addDeptId,
        departmentName: deptObj?.name || 'Departamento',
        role: addDeptRole,
        functions: addedFunctions,
      };

      const updatedMemberships = [...editingMember.memberships, newMembership];
      const updatedMember: MemberListItem = { ...editingMember, memberships: updatedMemberships };

      setEditingMember(updatedMember);
      setMembers((prev) => prev.map((m) => (m.id === updatedMember.id ? updatedMember : m)));
      fb.success(EDIT_SCOPE, `Voluntário vinculado ao departamento "${deptObj?.name}" com sucesso.`);

      setAddDeptId('');
      setAddDeptRole('MEMBER');
      setAddDeptFunctionIds([]);

      startTransition(() => {
        router.refresh();
      });
    } catch {
      fb.error(EDIT_SCOPE, 'Erro de comunicação ao vincular ao departamento.');
    } finally {
      setLoading(false);
    }
  };

  // Handler para nomear Ancião responsável
  const handleAssignElder = async (userId: string, memberName: string) => {
    const itemScope = scopes.item(userId);
    fb.clear(itemScope);
    if (!currentChurchId) {
      fb.error(itemScope, 'Selecione uma congregação ativa primeiro.');
      return;
    }

    const confirmed = await confirm({
      title: 'Vincular ancião',
      description: `Deseja vincular "${memberName}" como Ancião responsável pela congregação ${currentChurchName || 'atual'}?`,
      confirmLabel: 'Vincular',
      variant: 'primary',
    });
    if (!confirmed) return;

    setLoading(true);

    try {
      const res = await fetch('/api/membros/vincular-anciao', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ userId, churchId: currentChurchId }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(itemScope, data.error || 'Erro ao vincular ancião.', {
          retry: () => void handleAssignElder(userId, memberName),
        });
        return;
      }

      fb.success(scopes.page, data.message || `${memberName} agora é Ancião desta congregação.`);
      startTransition(() => {
        router.refresh();
      });
    } catch {
      fb.error(itemScope, 'Erro de comunicação ao vincular ancião.', {
        retry: () => void handleAssignElder(userId, memberName),
      });
    } finally {
      setLoading(false);
    }
  };

  // Handler de Criação Manual de Membro
  const handleCreateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    fb.clear(CREATE_SCOPE);
    setLoading(true);

    try {
      const res = await fetch('/api/membros', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          name: createName,
          email: createEmail,
          phonePrimary: createPhone || null,
          whatsapp: createWhatsapp || null,
          departmentId: createDeptId || null,
          functionIds: createFunctionIds,
          churchId: currentChurchId || null,
          status: createStatus,
          isMinor: createIsMinor,
          guardianName: createIsMinor ? createGuardianName : null,
          guardianPhone: createIsMinor ? createGuardianPhone : null,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(CREATE_SCOPE, data.error || 'Erro ao cadastrar voluntário.');
        return;
      }

      closeCreateModal();
      fb.success(scopes.page, `Voluntário ${createName} cadastrado com sucesso.`);
      startTransition(() => {
        router.refresh();
      });
    } catch {
      fb.error(CREATE_SCOPE, 'Erro de conexão com o servidor.');
    } finally {
      setLoading(false);
    }
  };

  const closeCreateModal = () => {
    fb.clearModal('novo-voluntario');
    setShowCreateModal(false);
    resetCreateForm();
  };

  const resetCreateForm = () => {
    setCreateName('');
    setCreateEmail('');
    setCreatePhone('');
    setCreateWhatsapp('');
    setCreateDeptId('');
    setCreateFunctionIds([]);
    setCreateStatus('ACTIVE');
    setCreateIsMinor(false);
    setCreateGuardianName('');
    setCreateGuardianPhone('');
  };

  // Handler de Envio da Planilha para Prévia
  const handlePreviewImport = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importFile) return;

    fb.clear(IMPORT_SCOPE);
    setLoading(true);

    try {
      const formData = new FormData();
      formData.append('file', importFile);

      const res = await fetch('/api/membros/importar/preview', {
        method: 'POST',
        body: formData,
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(IMPORT_SCOPE, data.error || 'Erro ao processar planilha.');
        return;
      }

      setImportPreview(data);
    } catch {
      fb.error(IMPORT_SCOPE, 'Erro de conexão ao enviar planilha.');
    } finally {
      setLoading(false);
    }
  };

  // Handler de Confirmação da Importação
  const handleConfirmImport = async () => {
    if (!importPreview || importPreview.validRows.length === 0) return;

    fb.clear(IMPORT_SCOPE);
    setLoading(true);

    try {
      const res = await fetch('/api/membros/importar/confirmar', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          rows: importPreview.validRows,
          defaultStatus: importDefaultStatus,
          updateExisting: importUpdateExisting,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(IMPORT_SCOPE, data.error || 'Erro ao confirmar importação.');
        return;
      }

      setImportSuccessResult(data);
      fb.success(scopes.page, `Importação concluída: ${data.created} novo(s) voluntário(s), ${data.updated} atualizado(s).`);
      startTransition(() => {
        router.refresh();
      });
    } catch {
      fb.error(IMPORT_SCOPE, 'Erro de conexão ao concluir importação.');
    } finally {
      setLoading(false);
    }
  };

  const closeImportModal = () => {
    fb.clearModal('importar');
    setShowImportModal(false);
    setImportFile(null);
    setImportPreview(null);
    setImportSuccessResult(null);
  };

  return (
    <div className="space-y-6">
      <ScopedFeedback feedback={fb} scope={scopes.page} />
      {confirmDialog}

      {/* Cabeçalho */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="page-title">Equipe e Voluntários</h1>
            {currentChurchName && (
              <span className="badge-soft">
                {currentChurchName}
              </span>
            )}
          </div>
          <p className="mt-1 meta-text">
            Gestão de voluntários, equipes por departamento e importação/exportação.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 sm:gap-3">
          {canExport && (
            <a
              href="/api/membros/exportar"
              className="btn btn-secondary btn-sm justify-center"
            >
              <DownloadSimple size={16} className="mr-1.5" /> Exportar CSV
            </a>
          )}

          {canImport && (
            <button
              type="button"
              onClick={() => {
                fb.clearModal('importar');
                setShowImportModal(true);
                setImportSuccessResult(null);
                setImportPreview(null);
              }}
              className="btn btn-secondary btn-sm justify-center"
            >
              <UploadSimple size={16} className="mr-1.5" /> Importar Planilha
            </button>
          )}

          {(isAdmin || isPastor || isElder || managedDepartmentIds.length > 0) && (
            <button
              type="button"
              onClick={() => {
                fb.clearModal('novo-voluntario');
                setShowCreateModal(true);
              }}
              className="btn btn-primary btn-sm justify-center"
            >
              <Plus size={16} className="mr-1.5" /> Novo Voluntário
            </button>
          )}
        </div>
      </div>

      {/* Barra de Busca e Filtros */}
      <div className="space-y-3">
        <div className="flex flex-col lg:flex-row gap-3">
          <div className="relative flex-1">
            <MagnifyingGlass
              size={20}
              aria-hidden="true"
              className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-ink-muted"
            />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="Buscar por nome, e-mail, departamento ou função..."
              aria-label="Buscar voluntários"
              className="input rounded-full pl-12 pr-5"
            />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <select
              value={selectedDeptFilter}
              onChange={(e) => setSelectedDeptFilter(e.target.value)}
              aria-label="Filtrar por departamento"
              className="input w-auto rounded-full px-5"
            >
              <option value="ALL">Todos os Departamentos</option>
              {departments.map((dept) => (
                <option key={dept.id} value={dept.id}>
                  {dept.name}
                </option>
              ))}
            </select>

            <select
              value={selectedStatusFilter}
              onChange={(e) => setSelectedStatusFilter(e.target.value as any)}
              aria-label="Filtrar por situação"
              className="input w-auto rounded-full px-5"
            >
              <option value="ALL">Todos os Status</option>
              <option value="ACTIVE">Apenas Ativos</option>
              <option value="PENDING">Apenas Pendentes</option>
              <option value="INACTIVE">Apenas Inativos</option>
            </select>

            <label className="inline-flex min-h-[44px] items-center gap-2 text-sm text-ink-muted cursor-pointer px-2 select-none">
              <input
                type="checkbox"
                checked={filterMinorsOnly}
                onChange={(e) => setFilterMinorsOnly(e.target.checked)}
                className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
              />
              <span>Menores de 18 anos</span>
            </label>
          </div>
        </div>
      </div>

      {/* Lista de Voluntários */}
      <div className="card divide-y divide-line overflow-hidden">
        {filteredMembers.length === 0 ? (
          <div className="p-8 text-center meta-text">
            Nenhum voluntário encontrado com os filtros aplicados.
          </div>
        ) : (
          filteredMembers.map((member) => {
            const canViewContacts =
              isAdmin ||
              isPastor ||
              isElder ||
              member.memberships.some((m) => managedDepartmentIds.includes(m.departmentId));

            return (
              <div
                key={member.id}
                className="min-h-[56px] p-4 sm:px-6 flex flex-col sm:flex-row sm:flex-wrap sm:items-center justify-between gap-4 hover:bg-surface-soft transition-colors"
              >
                <div className="flex items-center gap-4">
                  <div className="w-12 h-12 rounded-full bg-surface-strong text-ink flex items-center justify-center font-medium text-base overflow-hidden shrink-0">
                    {member.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img
                        src={member.photoUrl}
                        alt={member.name}
                        className="w-full h-full object-cover"
                      />
                    ) : (
                      member.name.charAt(0)
                    )}
                  </div>
                  <div>
                    <div className="flex items-center space-x-2 flex-wrap">
                      <h3 className="font-medium text-ink text-base">{member.name}</h3>
                      {member.globalRole === 'ADMIN_MASTER' && (
                        <span className="badge-soft bg-danger-soft text-danger-ink inline-flex">
                          <Crown size={12} /> Admin Master
                        </span>
                      )}
                      {member.globalRole === 'PASTOR' && (
                        <span className="badge-soft inline-flex">
                          <Cross size={12} /> Pastor Master
                        </span>
                      )}
                      {member.globalRole === 'ELDER' && (
                        <span className="badge-soft inline-flex">
                          <Church size={12} /> Ancião
                        </span>
                      )}
                      {member.status === 'PENDING' && (
                        <span className="badge-soft bg-warning-soft text-warning-ink">
                          Pendente
                        </span>
                      )}
                      {member.status === 'INACTIVE' && (
                        <span className="badge-soft">
                          Inativo
                        </span>
                      )}
                      {member.isMinor && (
                        <span className="badge-soft">
                          Menor de 18 anos
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-1.5 mt-1.5">
                      {member.memberships.length === 0 ? (
                        <span className="italic meta-text">Sem departamento associado</span>
                      ) : (
                        member.memberships.map((m) => (
                          <span
                            key={m.id}
                            className="badge-soft inline-flex"
                          >
                            {m.role === 'MANAGER' && (
                              <span title="Gestor do Departamento">
                                <Crown size={12} className="text-warning-ink" />
                              </span>
                            )}
                            <span>{m.departmentName}</span>
                            {m.functions.length > 0 &&
                              ` (${m.functions.map((f) => f.name).join(', ')})`}
                          </span>
                        ))
                      )}
                    </div>

                    {member.isMinor && member.guardianName && canViewContacts && (
                      <p className="mt-1 meta-text">
                        Responsável: <span className="font-medium text-ink">{member.guardianName}</span>
                        {member.guardianPhone && ` (${member.guardianPhone})`}
                      </p>
                    )}
                  </div>
                </div>

                {/* Informações de contato (Proteção LGPD) e Ações */}
                <div className="sm:text-right space-y-1.5 shrink-0 meta-text">
                  {canViewContacts ? (
                    <>
                      <p className="font-medium text-ink">{member.phonePrimary || 'Sem telefone'}</p>
                      <p>{member.email}</p>
                      {member.whatsapp && member.whatsapp !== member.phonePrimary && (
                        <p className="text-sm">WhatsApp: {member.whatsapp}</p>
                      )}
                    </>
                  ) : (
                    <>
                      <p className="italic meta-text">Contatos protegidos (apenas gestores)</p>
                      <p>{maskEmail(member.email)} • {maskPhoneNumber(member.phonePrimary)}</p>
                    </>
                  )}

                  <div className="pt-2 flex flex-wrap items-center gap-2 sm:justify-end">
                    {canEditMember(member) && (
                      <button
                        type="button"
                        onClick={() => handleOpenEdit(member)}
                        className="btn btn-secondary btn-sm"
                        title="Editar dados cadastrais, cargos e departamentos"
                      >
                        <PencilSimple size={14} /> Editar
                      </button>
                    )}

                    {canAssignElder && member.globalRole === 'USER' && member.status === 'ACTIVE' && (
                      <button
                        type="button"
                        disabled={loading}
                        onClick={() => handleAssignElder(member.id, member.name)}
                        className="btn btn-secondary btn-sm"
                        title="Vincular voluntário como Ancião desta congregação"
                      >
                        <Church size={14} /> Tornar Ancião
                      </button>
                    )}
                  </div>
                </div>
                <ScopedFeedback feedback={fb} scope={scopes.item(member.id)} className="sm:basis-full" />
              </div>
            );
          })
        )}
      </div>

      {/* Modal: Novo Voluntário */}
      {showCreateModal && (
        <div
          role="dialog"
          aria-modal="true"
          ref={createDialogRef}
          aria-label="Novo Voluntário"
          className="scrim overflow-y-auto"
        >
          <div className="menu-panel max-w-lg w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between">
              <h2 className="section-title">Novo Voluntário</h2>
              <button
                type="button"
                onClick={closeCreateModal}
                aria-label="Fechar" className="text-ink-muted hover:text-ink text-sm font-semibold p-1 min-h-touch min-w-touch flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>

            <form onSubmit={handleCreateMember} className="space-y-4">
              <div>
                <label className="field-label">
                  Nome Completo *
                </label>
                <input
                  type="text"
                  required
                  value={createName}
                  onChange={(e) => setCreateName(e.target.value)}
                  placeholder="ex: João da Silva"
                  className="input"
                />
              </div>

              <div>
                <label className="field-label">
                  E-mail *
                </label>
                <input
                  type="email"
                  required
                  value={createEmail}
                  onChange={(e) => setCreateEmail(e.target.value)}
                  placeholder="joao@exemplo.com"
                  className="input"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="field-label">
                    Telefone Principal (+55...)
                  </label>
                  <input
                    type="text"
                    value={createPhone}
                    onChange={(e) => setCreatePhone(e.target.value)}
                    placeholder="+5511999998888"
                    className="input"
                  />
                </div>

                <div>
                  <label className="field-label">
                    WhatsApp (opcional)
                  </label>
                  <input
                    type="text"
                    value={createWhatsapp}
                    onChange={(e) => setCreateWhatsapp(e.target.value)}
                    placeholder="+5511999998888"
                    className="input"
                  />
                </div>
              </div>

              <div>
                <label className="field-label">
                  Departamento Inicial
                </label>
                <select
                  value={createDeptId}
                  onChange={(e) => {
                    setCreateDeptId(e.target.value);
                    setCreateFunctionIds([]);
                  }}
                  className="input"
                >
                  <option value="">Nenhum departamento (geral)</option>
                  {assignableDepartments.map((dept) => (
                    <option key={dept.id} value={dept.id}>
                      {dept.name}
                    </option>
                  ))}
                </select>
              </div>

              {createDeptId && currentDeptFunctions.length > 0 && (
                <div>
                  <label className="field-label">
                    Funções no Departamento
                  </label>
                  <div className="grid grid-cols-2 gap-2 p-3 max-h-36 overflow-y-auto panel-soft">
                    {currentDeptFunctions.map((func) => (
                      <label key={func.id} className="flex items-center text-sm text-ink cursor-pointer gap-2 min-h-[44px]">
                        <input
                          type="checkbox"
                          checked={createFunctionIds.includes(func.id)}
                          onChange={(e) => {
                            if (e.target.checked) {
                              setCreateFunctionIds([...createFunctionIds, func.id]);
                            } else {
                              setCreateFunctionIds(createFunctionIds.filter((id) => id !== func.id));
                            }
                          }}
                          className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
                        />
                        <span>{func.name}</span>
                      </label>
                    ))}
                  </div>
                </div>
              )}

              {/* Proteção LGPD: Voluntário Menor de Idade */}
              <div className="p-3.5 space-y-3 panel-soft">
                <label className="flex items-center space-x-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={createIsMinor}
                    onChange={(e) => setCreateIsMinor(e.target.checked)}
                    className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
                  />
                  <span className="text-sm font-semibold text-ink">
                    Voluntário menor de 18 anos
                  </span>
                </label>

                {createIsMinor && (
                  <div className="space-y-3 pt-2 border-t border-line text-sm">
                    <p className="text-ink-muted">
                      Em conformidade com a LGPD, o cadastro de voluntários menores de idade requer o registro dos dados de contato do responsável legal.
                    </p>

                    <div>
                      <label className="block font-semibold text-ink mb-1">
                        Nome do Responsável Legal *
                      </label>
                      <input
                        type="text"
                        required={createIsMinor}
                        value={createGuardianName}
                        onChange={(e) => setCreateGuardianName(e.target.value)}
                        placeholder="Nome do pai, mãe ou responsável legal"
                        className="input"
                      />
                    </div>

                    <div>
                      <label className="block font-semibold text-ink mb-1">
                        Telefone do Responsável Legal (+55...) *
                      </label>
                      <input
                        type="text"
                        required={createIsMinor}
                        value={createGuardianPhone}
                        onChange={(e) => setCreateGuardianPhone(e.target.value)}
                        placeholder="+5511999998888"
                        className="input"
                      />
                    </div>
                  </div>
                )}
              </div>

              <div>
                <label className="field-label">
                  Status Inicial
                </label>
                <div className="flex gap-4">
                  <label className="flex items-center text-sm text-ink cursor-pointer gap-2 min-h-[44px]">
                    <input
                      type="radio"
                      name="createStatus"
                      value="ACTIVE"
                      checked={createStatus === 'ACTIVE'}
                      onChange={() => setCreateStatus('ACTIVE')}
                      className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    />
                    <span>Ativo (Pronto para escalas)</span>
                  </label>
                  <label className="flex items-center text-sm text-ink cursor-pointer gap-2 min-h-[44px]">
                    <input
                      type="radio"
                      name="createStatus"
                      value="PENDING"
                      checked={createStatus === 'PENDING'}
                      onChange={() => setCreateStatus('PENDING')}
                      className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                    />
                    <span>Pendente de Aprovação</span>
                  </label>
                </div>
              </div>

              <ScopedFeedback feedback={fb} scope={CREATE_SCOPE} />

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-line">
                <button
                  type="button"
                  onClick={closeCreateModal}
                  className="btn btn-secondary btn-sm"
                >
                  Cancelar
                </button>
                <button
                  type="submit"
                  disabled={loading}
                  className="btn btn-primary btn-sm"
                >
                  {loading ? 'Salvando...' : 'Cadastrar Voluntário'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Modal: Importar Planilha */}
      {showImportModal && (
        <div
          role="dialog"
          aria-modal="true"
          ref={importDialogRef}
          aria-label="Importar Voluntários por Planilha"
          className="scrim overflow-y-auto"
        >
          <div className="menu-panel max-w-2xl w-full p-6 space-y-5 my-8">
            <div className="flex items-center justify-between">
              <h2 className="section-title">Importar Voluntários por Planilha</h2>
              <button
                type="button"
                onClick={closeImportModal}
                aria-label="Fechar" className="text-ink-muted hover:text-ink text-sm font-semibold p-1 min-h-touch min-w-touch flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>

            <ScopedFeedback feedback={fb} scope={IMPORT_SCOPE} />

            {/* Sucesso após conclusão */}
            {importSuccessResult ? (
              <div className="space-y-4 py-4 text-center">
                <div className="w-12 h-12 bg-success-soft text-success rounded-full flex items-center justify-center mx-auto">
                  <Check size={24} />
                </div>
                <h3 className="text-lg font-semibold text-ink">Importação finalizada</h3>
                <div className="space-y-1 meta-text">
                  <p><strong>{importSuccessResult.created}</strong> novo(s) voluntário(s) cadastrado(s).</p>
                  <p><strong>{importSuccessResult.updated}</strong> voluntário(s) atualizado(s).</p>
                  <p><strong>{importSuccessResult.skipped}</strong> registro(s) mantido(s) sem alterações.</p>
                  {importSuccessResult.errors.length > 0 && (
                    <p className="text-warning-ink">
                      {importSuccessResult.errors.length} erro(s) encontrados durante a gravação.
                    </p>
                  )}
                </div>

                <button
                  type="button"
                  onClick={closeImportModal}
                  className="btn btn-primary btn-sm"
                >
                  Fechar
                </button>
              </div>
            ) : !importPreview ? (
              /* Passo 1: Seleção de Arquivo */
              <form onSubmit={handlePreviewImport} className="space-y-4">
                <div className="border-2 border-dashed border-line hover:border-primary rounded-surface p-6 text-center transition-colors">
                  <input
                    type="file"
                    id="spreadsheetFile"
                    accept=".csv,.xlsx,.xls,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel"
                    onChange={(e) => setImportFile(e.target.files?.[0] || null)}
                    className="hidden"
                  />
                  <label htmlFor="spreadsheetFile" className="cursor-pointer block space-y-2">
                    <ChartBar size={36} className="text-ink-muted mx-auto mb-1" />
                    <span className="text-sm font-medium text-ink block">
                      {importFile ? importFile.name : 'Clique para selecionar ou arraste o arquivo CSV ou Excel'}
                    </span>
                    <span className="block meta-text">
                      Formatos aceitos: .csv ou .xlsx (máximo 5 MB e 1000 linhas)
                    </span>
                  </label>
                </div>

                <div className="p-4 text-sm text-ink-muted space-y-1.5 panel-soft">
                  <p className="font-semibold text-ink">Colunas aceitas na planilha:</p>
                  <p>• <strong>Nome</strong>: Nome completo do voluntário (obrigatório)</p>
                  <p>• <strong>E-mail</strong>: E-mail para contato e login (obrigatório)</p>
                  <p>• <strong>Telefone</strong> / <strong>WhatsApp</strong>: Formato internacional (+55...)</p>
                  <p>• <strong>Departamento</strong> / <strong>Função</strong>: Nome exato conforme cadastrado</p>
                  <p>• <strong>Menor</strong>: &quot;Sim&quot; ou &quot;Não&quot; (se sim, preencher <strong>Responsável</strong> e <strong>Telefone do Responsável</strong>)</p>
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-line">
                  <button
                    type="button"
                    onClick={closeImportModal}
                    className="btn btn-secondary btn-sm"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={!importFile || loading}
                    className="btn btn-primary btn-sm"
                  >
                    {loading ? 'Analisando arquivo...' : 'Analisar e Ver Prévia'}
                  </button>
                </div>
              </form>
            ) : (
              /* Passo 2: Prévia e Validação */
              <div className="space-y-4">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2 text-center">
                  <div className="p-3 panel-soft">
                    <span className="block meta-text">Total de Linhas</span>
                    <span className="text-lg font-semibold text-ink">{importPreview.totalRows}</span>
                  </div>
                  <div className="bg-success-soft p-3 rounded-surface border border-success/20">
                    <span className="text-sm text-success-ink block">Válidas</span>
                    <span className="text-lg font-semibold text-success-ink">
                      {importPreview.validCount}
                    </span>
                  </div>
                  <div className="bg-warning-soft p-3 rounded-surface border border-warning/30">
                    <span className="text-sm text-warning-ink block">Já Cadastrados</span>
                    <span className="text-lg font-semibold text-warning-ink">
                      {importPreview.duplicateCount}
                    </span>
                  </div>
                  <div className="bg-danger-soft p-3 rounded-surface border border-danger/20">
                    <span className="text-sm text-danger-ink block">Inválidas</span>
                    <span className="text-lg font-semibold text-danger-ink">
                      {importPreview.invalidCount}
                    </span>
                  </div>
                </div>

                {/* Avisos de linhas com erro */}
                {importPreview.invalidCount > 0 && (
                  <div className="bg-danger-soft border border-danger/20 p-3 rounded-control text-sm text-danger-ink max-h-28 overflow-y-auto space-y-1">
                    <p className="font-semibold">Linhas com erro que serão ignoradas:</p>
                    {importPreview.invalidRows.map((inv) => (
                      <p key={inv.index}>
                        • Linha {inv.index}: {inv.errors.join(', ')}
                      </p>
                    ))}
                  </div>
                )}

                {/* Opções de Importação */}
                <div className="p-3.5 space-y-2 text-sm panel-soft">
                  <div className="flex items-center justify-between flex-wrap gap-2">
                    <label className="font-semibold text-ink">Status dos novos voluntários:</label>
                    <div className="flex gap-3">
                      <label className="flex items-center space-x-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="importDefaultStatus"
                          value="ACTIVE"
                          checked={importDefaultStatus === 'ACTIVE'}
                          onChange={() => setImportDefaultStatus('ACTIVE')}
                          className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                        />
                        <span className="text-ink">Ativo</span>
                      </label>
                      <label className="flex items-center space-x-1.5 cursor-pointer">
                        <input
                          type="radio"
                          name="importDefaultStatus"
                          value="PENDING"
                          checked={importDefaultStatus === 'PENDING'}
                          onChange={() => setImportDefaultStatus('PENDING')}
                          className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                        />
                        <span className="text-ink">Pendente</span>
                      </label>
                    </div>
                  </div>

                  {importPreview.duplicateCount > 0 && (
                    <label className="flex items-center space-x-2 pt-2 border-t border-line cursor-pointer">
                      <input
                        type="checkbox"
                        checked={importUpdateExisting}
                        onChange={(e) => setImportUpdateExisting(e.target.checked)}
                        className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
                      />
                      <span className="text-ink">
                        Atualizar dados dos {importPreview.duplicateCount} voluntários já existentes (telefone, WhatsApp, etc.)
                      </span>
                    </label>
                  )}
                </div>

                {/* Tabela de Amostra das Linhas Válidas */}
                <div className="border border-line rounded-control overflow-hidden max-h-48 overflow-y-auto">
                  <table className="w-full text-sm text-left">
                    <thead className="bg-surface-soft border-b border-line text-ink-muted">
                      <tr>
                        <th className="p-2">Nome</th>
                        <th className="p-2">E-mail</th>
                        <th className="p-2">Depto / Função</th>
                        <th className="p-2 text-right">Situação</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-line">
                      {importPreview.validRows.slice(0, 10).map((row, idx) => (
                        <tr key={idx} className="hover:bg-surface-soft">
                          <td className="p-2 font-medium text-ink">
                            {row.name}
                            {row.isMinor && (
                              <span className="badge-soft">
                                Menor
                              </span>
                            )}
                          </td>
                          <td className="p-2 text-ink-muted">{row.email}</td>
                          <td className="p-2 text-ink-muted">
                            {row.departmentName || '-'}{' '}
                            {row.functionName ? `(${row.functionName})` : ''}
                          </td>
                          <td className="p-2 text-right">
                            {row.isExisting ? (
                              <span className="text-warning-ink font-medium">Existente</span>
                            ) : (
                              <span className="text-success-ink font-medium">Novo</span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                <div className="flex items-center justify-between pt-3 border-t border-line">
                  <button
                    type="button"
                    onClick={() => setImportPreview(null)}
                    className="btn btn-secondary btn-sm"
                  >
                    <CaretLeft size={14} className="mr-1" /> Trocar Arquivo
                  </button>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={closeImportModal}
                      className="btn btn-secondary btn-sm"
                    >
                      Cancelar
                    </button>
                    <button
                      type="button"
                      disabled={loading || importPreview.validCount === 0}
                      onClick={handleConfirmImport}
                      className="btn btn-primary btn-sm"
                    >
                      {loading
                        ? 'Gravando no banco...'
                        : `Confirmar e Gravar ${importPreview.validCount} Voluntário(s)`}
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* Modal: Editar Voluntário (Com Abas de Dados Pessoais e Cargos/Departamentos) */}
      {editingMember && (
        <div
          role="dialog"
          aria-modal="true"
          ref={editDialogRef}
          aria-label={`Editar voluntário ${editingMember.name}`}
          className="scrim overflow-y-auto"
        >
          <div className="menu-panel max-w-2xl w-full p-6 space-y-5 my-8">
            {/* Header */}
            <div className="flex items-center justify-between pb-3 border-b border-line">
              <div className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-full bg-surface-strong text-ink flex items-center justify-center font-semibold text-base overflow-hidden shrink-0">
                  {editingMember.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={editingMember.photoUrl} alt={editingMember.name} className="w-full h-full object-cover" />
                  ) : (
                    editingMember.name.charAt(0)
                  )}
                </div>
                <div>
                  <h2 className="text-lg sm:text-xl font-semibold text-ink flex items-center gap-2">
                    Editar: {editingMember.name}
                  </h2>
                  <p className="meta-text">Gestão cadastral, cargos eclesiásticos e vínculos departamentais</p>
                </div>
              </div>
              <button
                type="button"
                onClick={closeEditModal}
                aria-label="Fechar" className="text-ink-muted hover:text-ink text-sm font-semibold p-1 min-h-touch min-w-touch flex items-center justify-center"
              >
                <X size={18} />
              </button>
            </div>

            {/* Tabs */}
            <ScrollTabs ariaLabel="Seções do cadastro do voluntário">
              <button
                type="button"
                onClick={() => setEditTab('pessoal')}
                role="tab" id="aba-voluntario-pessoal" aria-selected={editTab === 'pessoal'} className="tab"
              >
                <UserCircle size={16} /> Dados Pessoais & Eclesiásticos
              </button>
              <button
                type="button"
                onClick={() => setEditTab('departamentos')}
                role="tab" id="aba-voluntario-departamentos" aria-selected={editTab === 'departamentos'} className="tab"
              >
                <Church size={16} />
                <span>Cargos e Departamentos Vinculados</span>
                <span className="badge-count bg-surface-strong text-ink">
                  {editingMember.memberships.length}
                </span>
              </button>
            </ScrollTabs>

            <ScopedFeedback feedback={fb} scope={EDIT_SCOPE} />

            {/* Tab 1: Dados Pessoais & Eclesiásticos */}
            {editTab === 'pessoal' && (
              <form onSubmit={handleSaveEdit} className="space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label className="field-label">
                      Nome Completo *
                    </label>
                    <input
                      type="text"
                      required
                      value={editName}
                      onChange={(e) => setEditName(e.target.value)}
                      className="input"
                    />
                  </div>

                  <div>
                    <label className="field-label">
                      E-mail *
                    </label>
                    <input
                      type="email"
                      required
                      value={editEmail}
                      onChange={(e) => setEditEmail(e.target.value)}
                      className="input"
                    />
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="field-label">
                      Telefone Principal
                    </label>
                    <input
                      type="text"
                      value={editPhone}
                      onChange={(e) => setEditPhone(e.target.value)}
                      placeholder="+5511999998888"
                      className="input"
                    />
                  </div>

                  <div>
                    <label className="field-label">
                      WhatsApp
                    </label>
                    <input
                      type="text"
                      value={editWhatsapp}
                      onChange={(e) => setEditWhatsapp(e.target.value)}
                      placeholder="+5511999998888"
                      className="input"
                    />
                  </div>

                  <div>
                    <label className="field-label">
                      Data de Nascimento
                    </label>
                    <input
                      type="date"
                      value={editBirthDate}
                      onChange={(e) => setEditBirthDate(e.target.value)}
                      className="input"
                    />
                  </div>
                </div>

                {/* Status do Membro */}
                <div>
                  <label className="field-label">
                    Status da Conta
                  </label>
                  <div className="flex flex-wrap gap-4 p-3 panel-soft">
                    <label className="flex items-center text-sm text-ink cursor-pointer gap-2 min-h-[44px]">
                      <input
                        type="radio"
                        name="editStatus"
                        value="ACTIVE"
                        checked={editStatus === 'ACTIVE'}
                        onChange={() => setEditStatus('ACTIVE')}
                        className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                      />
                      <span className="font-medium text-success-ink">Ativo</span>
                    </label>
                    <label className="flex items-center text-sm text-ink cursor-pointer gap-2 min-h-[44px]">
                      <input
                        type="radio"
                        name="editStatus"
                        value="PENDING"
                        checked={editStatus === 'PENDING'}
                        onChange={() => setEditStatus('PENDING')}
                        className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                      />
                      <span className="font-medium text-warning-ink">Pendente</span>
                    </label>
                    <label className="flex items-center text-sm text-ink cursor-pointer gap-2 min-h-[44px]">
                      <input
                        type="radio"
                        name="editStatus"
                        value="INACTIVE"
                        checked={editStatus === 'INACTIVE'}
                        onChange={() => setEditStatus('INACTIVE')}
                        className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink"
                      />
                      <span className="font-medium text-ink-muted">Inativo (Desativar sem excluir histórico)</span>
                    </label>
                  </div>
                </div>

                {/* Cargo Eclesiástico / Papel Global com Regras Hierárquicas */}
                <div>
                  <label className="field-label">
                    Cargo Eclesiástico / Nível de Acesso
                  </label>
                  {(isAdmin || isPastor) ? (
                    <div className="space-y-1.5">
                      <select
                        value={editGlobalRole}
                        onChange={(e) => setEditGlobalRole(e.target.value)}
                        className="input"
                      >
                        <option value="USER">Voluntário (Acesso padrão)</option>
                        <option value="ELDER">Ancião</option>
                        <option value="PASTOR">Pastor</option>
                        {isAdmin && <option value="ADMIN_MASTER">Administrador Master</option>}
                      </select>
                      <p className="meta-text">
                        {isAdmin
                          ? 'Como Administrador Master, você pode atribuir qualquer cargo no sistema.'
                          : 'Como Pastor, você pode definir qualquer cargo do seu nível para baixo (inclusive nomear outro Pastor, Ancião ou Voluntário).'}
                      </p>
                    </div>
                  ) : (
                    <div className="flex items-center justify-between p-3 text-sm panel-soft">
                      <div className="flex items-center gap-2">
                        <span className="font-semibold text-ink">Cargo Atual:</span>
                        <span className="font-medium text-ink inline-flex items-center gap-1.5">
                          {editGlobalRole === 'ADMIN_MASTER' && (
                            <>
                              <Crown size={14} className="text-danger-ink" /> Administrador Master
                            </>
                          )}
                          {editGlobalRole === 'PASTOR' && (
                            <>
                              <Cross size={14} className="text-ink-muted" /> Pastor
                            </>
                          )}
                          {editGlobalRole === 'ELDER' && (
                            <>
                              <Church size={14} className="text-ink-muted" /> Ancião
                            </>
                          )}
                          {editGlobalRole === 'USER' && (
                            <>
                              <UserCircle size={14} className="text-ink-muted" /> Voluntário
                            </>
                          )}
                        </span>
                      </div>
                      <span className="italic meta-text">
                        {isElder
                          ? 'Anciãos só podem atribuir cargos para níveis estritamente abaixo do seu (não podem nomear outros Anciãos).'
                          : 'Apenas Pastores ou Administradores podem alterar cargos globais.'}
                      </span>
                    </div>
                  )}
                </div>

                {/* Menor de Idade (LGPD) */}
                <div className="p-3.5 space-y-3 panel-soft">
                  <label className="flex items-center space-x-2 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={editIsMinor}
                      onChange={(e) => setEditIsMinor(e.target.checked)}
                      className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
                    />
                    <span className="text-sm font-semibold text-ink">
                      Voluntário menor de 18 anos
                    </span>
                  </label>

                  {editIsMinor && (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-2 border-t border-line text-sm">
                      <div>
                        <label className="block font-semibold text-ink mb-1">
                          Nome do Responsável Legal *
                        </label>
                        <input
                          type="text"
                          required={editIsMinor}
                          value={editGuardianName}
                          onChange={(e) => setEditGuardianName(e.target.value)}
                          placeholder="Nome do responsável"
                          className="input"
                        />
                      </div>
                      <div>
                        <label className="block font-semibold text-ink mb-1">
                          Telefone do Responsável (+55...) *
                        </label>
                        <input
                          type="text"
                          required={editIsMinor}
                          value={editGuardianPhone}
                          onChange={(e) => setEditGuardianPhone(e.target.value)}
                          placeholder="+5511999998888"
                          className="input"
                        />
                      </div>
                    </div>
                  )}
                </div>

                {/* Observações Internas */}
                <div>
                  <label className="field-label">
                    Observações Internas da Liderança
                  </label>
                  <textarea
                    rows={2}
                    value={editNotes}
                    onChange={(e) => setEditNotes(e.target.value)}
                    placeholder="Anotações sobre disponibilidade, restrições ou observações pastorais..."
                    className="input"
                  />
                </div>

                <div className="flex items-center justify-end gap-3 pt-3 border-t border-line">
                  <button
                    type="button"
                    onClick={closeEditModal}
                    className="btn btn-secondary btn-sm"
                  >
                    Cancelar
                  </button>
                  <button
                    type="submit"
                    disabled={loading}
                    className="btn btn-primary btn-sm"
                  >
                    {loading ? 'Salvando...' : 'Salvar Alterações'}
                  </button>
                </div>
              </form>
            )}

            {/* Tab 2: Cargos e Departamentos Vinculados */}
            {editTab === 'departamentos' && (
              <div className="space-y-5">
                <div className="p-3 text-sm text-ink space-y-1 panel-soft">
                  <p className="font-semibold text-ink flex items-center gap-1.5">
                    <ArrowsClockwise size={16} /> Reprocessamento Autônomo de Escalas
                  </p>
                  <p className="text-ink-muted">
                    Ao desvincular um membro de um departamento, o sistema localiza automaticamente todas as escalas futuras dele e busca o melhor voluntário substituto elegível. Caso não haja substituto, a vaga é aberta em aberto no departamento.
                  </p>
                </div>

                {/* Lista de Departamentos Atuais */}
                <div className="space-y-3">
                  <h3 className="text-sm font-semibold text-ink">
                    Departamentos Atuais ({editingMember.memberships.length})
                  </h3>

                  {editingMember.memberships.length === 0 ? (
                    <div className="p-4 text-center text-sm text-ink-muted panel-soft">
                      Este voluntário ainda não está vinculado a nenhum departamento.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {editingMember.memberships.map((membership) => {
                        const canManageThisDept =
                          isAdmin ||
                          isPastor ||
                          isElder ||
                          managedDepartmentIds.includes(membership.departmentId);

                        return (
                          <div
                            key={membership.id}
                            className="p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3 panel-soft"
                          >
                            <div className="space-y-1">
                              <div className="flex items-center gap-2">
                                <h4 className="font-semibold text-sm text-ink">{membership.departmentName}</h4>
                                {membership.role === 'MANAGER' ? (
                                  <span className="badge-soft bg-warning-soft text-warning-ink inline-flex">
                                    <Crown size={12} /> Gestor / Líder
                                  </span>
                                ) : (
                                  <span className="badge-soft inline-flex">
                                    <UserCircle size={12} /> Voluntário
                                  </span>
                                )}
                              </div>

                              <div className="flex flex-wrap gap-1 text-sm">
                                {membership.functions.length > 0 ? (
                                  membership.functions.map((f) => (
                                    <span
                                      key={f.id}
                                      className="badge-soft"
                                    >
                                      {f.name}
                                    </span>
                                  ))
                                ) : (
                                  <span className="italic meta-text">Nenhuma função específica vinculada</span>
                                )}
                              </div>
                            </div>

                            {canManageThisDept && membership.role === 'MANAGER' && !(isAdmin || isPastor || isElder) ? (
                              <span className="italic self-start sm:self-center meta-text">
                                Somente Ancião ou Pastor podem remover um gestor
                              </span>
                            ) : canManageThisDept ? (
                              <button
                                type="button"
                                disabled={loading}
                                onClick={() => handleUnlinkDepartment(membership.departmentId, membership.departmentName)}
                                className="btn btn-secondary btn-sm text-danger-ink border-danger self-start sm:self-center"
                                title="Desvincular e reprocessar escalas futuras automaticamente"
                              >
                                <Trash size={14} /> Desvincular
                              </button>
                            ) : (
                              <span className="italic self-start sm:self-center meta-text">
                                Apenas gestor deste departamento
                              </span>
                            )}
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* Adicionar a Novo Departamento */}
                {availableDepartmentsToAdd.length > 0 && (
                  <form onSubmit={handleAddDepartmentToMember} className="p-4 space-y-3 card">
                    <h3 className="text-sm font-semibold text-ink flex items-center gap-1">
                      <Plus size={14} /> Vincular a Outro Departamento
                    </h3>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      <div>
                        <label className="field-label">
                          Departamento
                        </label>
                        <select
                          value={addDeptId}
                          onChange={(e) => {
                            setAddDeptId(e.target.value);
                            setAddDeptFunctionIds([]);
                          }}
                          required
                          className="input"
                        >
                          <option value="">Selecione um departamento...</option>
                          {availableDepartmentsToAdd.map((dept) => (
                            <option key={dept.id} value={dept.id}>
                              {dept.name}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="field-label">
                          Papel no Departamento
                        </label>
                        <select
                          value={addDeptRole}
                          onChange={(e) => setAddDeptRole(e.target.value as 'MEMBER' | 'MANAGER')}
                          className="input"
                        >
                          <option value="MEMBER">Voluntário</option>
                          <option value="MANAGER">Gestor / Líder de Departamento</option>
                        </select>
                      </div>
                    </div>

                    {addDeptId && addDeptAvailableFunctions.length > 0 && (
                      <div>
                        <label className="field-label">
                          Funções no Departamento
                        </label>
                        <div className="grid grid-cols-2 gap-2 p-2.5 max-h-32 overflow-y-auto panel-soft">
                          {addDeptAvailableFunctions.map((func) => (
                            <label key={func.id} className="flex items-center text-sm text-ink cursor-pointer gap-2 min-h-[44px]">
                              <input
                                type="checkbox"
                                checked={addDeptFunctionIds.includes(func.id)}
                                onChange={(e) => {
                                  if (e.target.checked) {
                                    setAddDeptFunctionIds([...addDeptFunctionIds, func.id]);
                                  } else {
                                    setAddDeptFunctionIds(addDeptFunctionIds.filter((id) => id !== func.id));
                                  }
                                }}
                                className="h-5 w-5 accent-primary focus-visible:outline-solid focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink rounded-control"
                              />
                              <span>{func.name}</span>
                            </label>
                          ))}
                        </div>
                      </div>
                    )}

                    <div className="flex justify-end pt-2">
                      <button
                        type="submit"
                        disabled={loading || !addDeptId}
                        className="btn btn-primary btn-sm"
                      >
                        {loading ? 'Vinculando...' : '+ Vincular ao Departamento'}
                      </button>
                    </div>
                  </form>
                )}

                <div className="flex justify-end pt-3 border-t border-line">
                  <button
                    type="button"
                    onClick={closeEditModal}
                    className="btn btn-secondary btn-sm"
                  >
                    Fechar
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
