'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { ScopedFeedback, scopes, useScopedFeedback } from '@/components/feedback';
import { ConfirmDialog, Modal } from '@/components/Modal';

export interface DepartmentMemberInfo {
  id: string;
  userId: string;
  userName: string;
  userEmail: string;
  role: 'MANAGER' | 'MEMBER';
  functions: { id: string; name: string }[];
}

export interface DepartmentDetail {
  id: string;
  name: string;
  functions: { id: string; name: string }[];
  membersCount: number;
  members: DepartmentMemberInfo[];
}

export interface ActiveUserOption {
  id: string;
  name: string;
  email: string;
}

interface DepartamentosClientProps {
  departments: DepartmentDetail[];
  activeUsers: ActiveUserOption[];
  isAdmin: boolean;
  managedDepartmentIds: string[];
}

const DEPT_MODAL = 'novo-departamento';
const ADD_MODAL = 'adicionar-membro';
const EDIT_MODAL = 'editar-membro';

export function DepartamentosClient({
  departments,
  activeUsers,
  isAdmin,
  managedDepartmentIds,
}: DepartamentosClientProps) {
  const router = useRouter();
  const [showDeptModal, setShowDeptModal] = useState(false);
  const [newDeptName, setNewDeptName] = useState('');
  const [activeDeptIdForFunction, setActiveDeptIdForFunction] = useState<string | null>(null);
  const [newFunctionName, setNewFunctionName] = useState('');

  // Estados para modal de adicionar membro à equipe
  const [addMemberDeptId, setAddMemberDeptId] = useState<string | null>(null);
  const [selectedUserId, setSelectedUserId] = useState<string>('');
  const [selectedRole, setSelectedRole] = useState<'MANAGER' | 'MEMBER'>('MEMBER');
  const [selectedFunctionIds, setSelectedFunctionIds] = useState<string[]>([]);

  // Estados para modal de editar membro da equipe
  const [editingMember, setEditingMember] = useState<{
    departmentId: string;
    userId: string;
    userName: string;
    role: 'MANAGER' | 'MEMBER';
    functionIds: string[];
  } | null>(null);

  const fb = useScopedFeedback();
  const deptScope = (id: string) => scopes.item(`dept-${id}`);
  const functionScope = (id: string) => scopes.item(`funcao-${id}`);

  const closeDeptModal = () => {
    fb.clearModal(DEPT_MODAL);
    setShowDeptModal(false);
  };
  const closeAddMemberModal = () => {
    fb.clearModal(ADD_MODAL);
    setAddMemberDeptId(null);
  };
  const closeEditMemberModal = () => {
    fb.clearModal(EDIT_MODAL);
    setEditingMember(null);
  };
  const [loading, setLoading] = useState(false);

  const canManageDept = (deptId: string) => isAdmin || managedDepartmentIds.includes(deptId);

  // Criar Departamento
  const handleCreateDept = async (e: React.FormEvent) => {
    e.preventDefault();
    fb.clear(scopes.modal(DEPT_MODAL));
    setLoading(true);

    try {
      const res = await fetch('/api/departamentos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: newDeptName }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(scopes.modal(DEPT_MODAL), data.error || 'Erro ao criar departamento.');
        return;
      }

      closeDeptModal();
      fb.success(scopes.page, 'Departamento criado com sucesso.');
      setNewDeptName('');
      router.refresh();
    } catch {
      fb.error(scopes.modal(DEPT_MODAL), 'Erro de conexão.');
    } finally {
      setLoading(false);
    }
  };

  // Criar Função Interna
  const handleCreateFunction = async (departmentId: string) => {
    if (!newFunctionName.trim()) return;
    fb.clear(functionScope(departmentId));
    setLoading(true);

    try {
      const res = await fetch('/api/departamentos/funcoes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          departmentId,
          name: newFunctionName,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(functionScope(departmentId), data.error || 'Erro ao criar função.');
        return;
      }

      fb.clear(functionScope(departmentId));
      fb.success(deptScope(departmentId), 'Função criada com sucesso.');
      setActiveDeptIdForFunction(null);
      setNewFunctionName('');
      router.refresh();
    } catch {
      fb.error(functionScope(departmentId), 'Erro de conexão.');
    } finally {
      setLoading(false);
    }
  };

  // Adicionar Membro à Equipe do Departamento
  const handleAddMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!addMemberDeptId || !selectedUserId) return;
    fb.clear(scopes.modal(ADD_MODAL));
    setLoading(true);

    try {
      const res = await fetch('/api/departamentos/membros', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          departmentId: addMemberDeptId,
          userId: selectedUserId,
          role: selectedRole,
          functionIds: selectedFunctionIds,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(scopes.modal(ADD_MODAL), data.error || 'Erro ao adicionar voluntário à equipe.');
        return;
      }

      const addedDeptId = addMemberDeptId;
      closeAddMemberModal();
      fb.success(deptScope(addedDeptId), 'Voluntário vinculado ao departamento com sucesso.');
      setSelectedUserId('');
      setSelectedRole('MEMBER');
      setSelectedFunctionIds([]);
      router.refresh();
    } catch {
      fb.error(scopes.modal(ADD_MODAL), 'Erro de conexão ao salvar voluntário.');
    } finally {
      setLoading(false);
    }
  };

  // Salvar Edição de Membro
  const handleUpdateMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingMember) return;
    fb.clear(scopes.modal(EDIT_MODAL));
    setLoading(true);

    try {
      const res = await fetch('/api/departamentos/membros', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          departmentId: editingMember.departmentId,
          userId: editingMember.userId,
          role: editingMember.role,
          functionIds: editingMember.functionIds,
        }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        fb.error(scopes.modal(EDIT_MODAL), data.error || 'Erro ao atualizar dados do membro.');
        return;
      }

      const editedDeptId = editingMember.departmentId;
      closeEditMemberModal();
      fb.success(deptScope(editedDeptId), 'Funções e atribuições atualizadas com sucesso.');
      router.refresh();
    } catch {
      fb.error(scopes.modal(EDIT_MODAL), 'Erro de conexão ao atualizar membro.');
    } finally {
      setLoading(false);
    }
  };

  // Remover Membro do Departamento
  const [pendingRemoveMember, setPendingRemoveMember] = useState<{
    departmentId: string;
    userId: string;
    userName: string;
  } | null>(null);

  const handleRemoveMember = async (departmentId: string, userId: string) => {
    fb.clear(deptScope(departmentId));
    setLoading(true);

    try {
      const res = await fetch('/api/departamentos/membros', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ departmentId, userId }),
      });

      const data = await res.json();
      if (!res.ok || !data.success) {
        // O diálogo de confirmação fecha e o erro aparece no cartão do departamento.
        setPendingRemoveMember(null);
        fb.error(deptScope(departmentId), data.error || 'Erro ao desvincular voluntário.', {
          retry: () => void handleRemoveMember(departmentId, userId),
        });
        return;
      }

      fb.success(deptScope(departmentId), 'Voluntário desvinculado com sucesso.');
      setPendingRemoveMember(null);
      router.refresh();
    } catch {
      setPendingRemoveMember(null);
      fb.error(deptScope(departmentId), 'Erro de conexão ao desvincular membro.', {
        retry: () => void handleRemoveMember(departmentId, userId),
      });
    } finally {
      setLoading(false);
    }
  };

  const activeDeptForAdd = departments.find((d) => d.id === addMemberDeptId);
  const activeDeptForEdit = editingMember
    ? departments.find((d) => d.id === editingMember.departmentId)
    : null;

  return (
    <div className="space-y-6">
      <ScopedFeedback feedback={fb} scope={scopes.page} />

      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="page-title">Departamentos e Equipes</h1>
          <p className="meta-text mt-1">
            Organize os ministérios da igreja, suas funções especializadas e os voluntários de cada equipe.
          </p>
        </div>

        {isAdmin && (
          <button type="button" onClick={() => {
              fb.clearModal(DEPT_MODAL);
              setShowDeptModal(true);
            }} className="btn btn-primary">
            + Novo Departamento
          </button>
        )}
      </div>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        {departments.map((dept) => {
          const userCanManage = canManageDept(dept.id);

          return (
            <div key={dept.id} className="card flex flex-col justify-between space-y-4 p-6">
              <div className="space-y-4">
                {/* Cabeçalho do departamento */}
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <h2 className="section-title">{dept.name}</h2>
                    <span className="meta-text">
                      {dept.members.length} voluntário(s) na equipe
                    </span>
                  </div>

                  {userCanManage && (
                    <button
                      type="button"
                      onClick={() => {
                        setActiveDeptIdForFunction(
                          activeDeptIdForFunction === dept.id ? null : dept.id
                        );
                        setNewFunctionName('');
                      }}
                      className="btn btn-ghost btn-sm shrink-0 underline"
                    >
                      + Nova Função
                    </button>
                  )}
                </div>

                <ScopedFeedback feedback={fb} scope={deptScope(dept.id)} />

                {/* Formulário inline para nova função */}
                {activeDeptIdForFunction === dept.id && (
                  <div className="panel-soft flex items-center gap-2 p-3">
                    <input
                      type="text"
                      aria-label="Nome da nova função"
                      placeholder="Nome da função (ex: Teclado)"
                      value={newFunctionName}
                      onChange={(e) => setNewFunctionName(e.target.value)}
                      className="input flex-1"
                    />
                    <button
                      type="button"
                      disabled={loading}
                      onClick={() => handleCreateFunction(dept.id)}
                      className="btn btn-primary btn-sm"
                    >
                      Salvar
                    </button>
                  </div>
                )}
                {activeDeptIdForFunction === dept.id && (
                  <ScopedFeedback feedback={fb} scope={functionScope(dept.id)} />
                )}

                {/* Funções do departamento */}
                <div>
                  <span className="field-label">Funções Internas</span>
                  {dept.functions.length === 0 ? (
                    <p className="meta-text">Nenhuma função cadastrada.</p>
                  ) : (
                    <div className="flex flex-wrap gap-2">
                      {dept.functions.map((f) => (
                        <span key={f.id} className="badge-soft">
                          {f.name}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                {/* Equipe / voluntários vinculados */}
                <div className="border-t border-line-soft pt-4">
                  <div className="mb-2 flex items-center justify-between gap-3">
                    <span className="field-label mb-0">Equipe do Departamento</span>
                    {userCanManage && (
                      <button
                        type="button"
                        onClick={() => {
                          setAddMemberDeptId(dept.id);
                          setSelectedUserId('');
                          setSelectedRole('MEMBER');
                          setSelectedFunctionIds([]);
                        }}
                        className="btn btn-ghost btn-sm underline"
                      >
                        + Vincular Voluntário
                      </button>
                    )}
                  </div>

                  {dept.members.length === 0 ? (
                    <p className="meta-text">Nenhum voluntário vinculado a este departamento.</p>
                  ) : (
                    <div className="divide-y divide-line-soft">
                      {dept.members.map((member) => (
                        <div
                          key={member.id}
                          className="flex items-center justify-between gap-2 py-3 first:pt-0 last:pb-0"
                        >
                          <div>
                            <div className="flex items-center gap-2">
                              <span className="text-sm font-medium text-ink">{member.userName}</span>
                              {member.role === 'MANAGER' && (
                                <span className="badge-soft">GESTOR</span>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap gap-x-2">
                              {member.functions.length > 0 ? (
                                member.functions.map((f) => (
                                  <span key={f.id} className="meta-text">
                                    • {f.name}
                                  </span>
                                ))
                              ) : (
                                <span className="meta-text">Sem função definida</span>
                              )}
                            </div>
                          </div>

                          {userCanManage && (
                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() =>
                                  setEditingMember({
                                    departmentId: dept.id,
                                    userId: member.userId,
                                    userName: member.userName,
                                    role: member.role,
                                    functionIds: member.functions.map((f) => f.id),
                                  })
                                }
                                className="btn btn-ghost btn-sm underline"
                              >
                                Editar
                              </button>
                              <button
                                type="button"
                                onClick={() =>
                                  setPendingRemoveMember({
                                    departmentId: dept.id,
                                    userId: member.userId,
                                    userName: member.userName,
                                  })
                                }
                                disabled={member.role === 'MANAGER' && !isAdmin}
                                className="btn btn-ghost btn-sm text-ink-muted disabled:cursor-not-allowed disabled:opacity-50"
                                title={
                                  member.role === 'MANAGER' && !isAdmin
                                    ? 'Somente Ancião ou Pastor podem remover um gestor'
                                    : 'Desvincular do departamento'
                                }
                              >
                                Remover
                              </button>
                            </div>
                          )}
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          );
        })}
      </div>

      {/* Modal Novo Departamento */}
      <Modal
        isOpen={showDeptModal}
        onClose={closeDeptModal}
        title="Novo Departamento"
        maxWidthClass="max-w-sm"
      >
        <form onSubmit={handleCreateDept} className="space-y-4">
          <div>
            <label htmlFor="novo-departamento-nome" className="field-label">
              Nome do Departamento *
            </label>
            <input
              id="novo-departamento-nome"
              type="text"
              required
              placeholder="Ex: Comunicação e Mídia"
              value={newDeptName}
              onChange={(e) => setNewDeptName(e.target.value)}
              className="input"
            />
          </div>

          <ScopedFeedback feedback={fb} scope={scopes.modal(DEPT_MODAL)} />

          <div className="flex items-center justify-end gap-2 pt-2">
            <button type="button" onClick={closeDeptModal} className="btn btn-secondary btn-sm">
              Cancelar
            </button>
            <button type="submit" disabled={loading} className="btn btn-primary btn-sm">
              {loading ? 'Criando...' : 'Criar Departamento'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Modal Adicionar Voluntário à Equipe */}
      <Modal
        isOpen={Boolean(addMemberDeptId && activeDeptForAdd)}
        onClose={closeAddMemberModal}
        title={`Adicionar à Equipe: ${activeDeptForAdd?.name ?? ''}`}
        maxWidthClass="max-w-md"
      >
        {activeDeptForAdd && (
          <form onSubmit={handleAddMember} className="space-y-4">
            <div>
              <label htmlFor="vincular-voluntario" className="field-label">
                Selecione o Voluntário Ativo *
              </label>
              <select
                id="vincular-voluntario"
                required
                value={selectedUserId}
                onChange={(e) => setSelectedUserId(e.target.value)}
                className="input"
              >
                <option value="">Selecione um voluntário...</option>
                {activeUsers
                  .filter((u) => !activeDeptForAdd.members.some((m) => m.userId === u.id))
                  .map((u) => (
                    <option key={u.id} value={u.id}>
                      {u.name} ({u.email})
                    </option>
                  ))}
              </select>
            </div>

            {isAdmin && (
              <div>
                <label htmlFor="vincular-papel" className="field-label">
                  Papel no Departamento
                </label>
                <select
                  id="vincular-papel"
                  value={selectedRole}
                  onChange={(e) => setSelectedRole(e.target.value as 'MANAGER' | 'MEMBER')}
                  className="input"
                >
                  <option value="MEMBER">Voluntário / Membro</option>
                  <option value="MANAGER">Gestor do Departamento</option>
                </select>
              </div>
            )}

            {activeDeptForAdd.functions.length > 0 && (
              <div>
                <span className="field-label">Funções que desempenha</span>
                <div className="flex flex-wrap gap-2 pt-1">
                  {activeDeptForAdd.functions.map((f) => {
                    const isSelected = selectedFunctionIds.includes(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setSelectedFunctionIds((prev) =>
                            prev.includes(f.id)
                              ? prev.filter((id) => id !== f.id)
                              : [...prev, f.id]
                          );
                        }}
                        className={`btn btn-sm btn-pill ${isSelected ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        {f.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <ScopedFeedback feedback={fb} scope={scopes.modal(ADD_MODAL)} />

            <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
              <button type="button" onClick={closeAddMemberModal} className="btn btn-secondary btn-sm">
                Cancelar
              </button>
              <button
                type="submit"
                disabled={loading || !selectedUserId}
                className="btn btn-primary btn-sm"
              >
                {loading ? 'Adicionando...' : 'Adicionar Voluntário'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      {/* Modal Editar Membro da Equipe */}
      <Modal
        isOpen={Boolean(editingMember && activeDeptForEdit)}
        onClose={closeEditMemberModal}
        title={`Editar: ${editingMember?.userName ?? ''}`}
        subtitle={activeDeptForEdit ? `Departamento: ${activeDeptForEdit.name}` : undefined}
        maxWidthClass="max-w-md"
      >
        {editingMember && activeDeptForEdit && (
          <form onSubmit={handleUpdateMember} className="space-y-4">
            {isAdmin && (
              <div>
                <label htmlFor="editar-papel" className="field-label">
                  Papel no Departamento
                </label>
                <select
                  id="editar-papel"
                  value={editingMember.role}
                  onChange={(e) =>
                    setEditingMember((prev) =>
                      prev
                        ? { ...prev, role: e.target.value as 'MANAGER' | 'MEMBER' }
                        : null
                    )
                  }
                  className="input"
                >
                  <option value="MEMBER">Voluntário / Membro</option>
                  <option value="MANAGER">Gestor do Departamento</option>
                </select>
              </div>
            )}

            {activeDeptForEdit.functions.length > 0 && (
              <div>
                <span className="field-label">Funções Internas</span>
                <div className="flex flex-wrap gap-2 pt-1">
                  {activeDeptForEdit.functions.map((f) => {
                    const isSelected = editingMember.functionIds.includes(f.id);
                    return (
                      <button
                        key={f.id}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => {
                          setEditingMember((prev) => {
                            if (!prev) return null;
                            const funcs = prev.functionIds.includes(f.id)
                              ? prev.functionIds.filter((id) => id !== f.id)
                              : [...prev.functionIds, f.id];
                            return { ...prev, functionIds: funcs };
                          });
                        }}
                        className={`btn btn-sm btn-pill ${isSelected ? 'btn-primary' : 'btn-secondary'}`}
                      >
                        {f.name}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            <ScopedFeedback feedback={fb} scope={scopes.modal(EDIT_MODAL)} />

            <div className="flex items-center justify-end gap-2 border-t border-line pt-4">
              <button type="button" onClick={closeEditMemberModal} className="btn btn-secondary btn-sm">
                Cancelar
              </button>
              <button type="submit" disabled={loading} className="btn btn-primary btn-sm">
                {loading ? 'Salvando...' : 'Salvar Alterações'}
              </button>
            </div>
          </form>
        )}
      </Modal>

      <ConfirmDialog
        isOpen={Boolean(pendingRemoveMember)}
        onClose={() => setPendingRemoveMember(null)}
        onConfirm={() => {
          if (pendingRemoveMember) {
            handleRemoveMember(pendingRemoveMember.departmentId, pendingRemoveMember.userId);
          }
        }}
        title="Desvincular voluntário"
        description={
          pendingRemoveMember
            ? `Deseja realmente desvincular ${pendingRemoveMember.userName} deste departamento?`
            : ''
        }
        confirmLabel="Sim, desvincular"
        loading={loading}
      />
    </div>
  );
}
