// ==============================================================================
// APNI ESTATE INTERIORS - CENTRALIZED CORE OPERATIONS APPROVAL WORKFLOW
// Governance for Material Requests, Expenses, Purchase Requests, Quotations & Payments
// ==============================================================================

import React, { useState, useEffect, useMemo } from 'react';
import { useApp } from '../context/AppContext';
import { useAuth } from '../context/AuthContext';
import { ApprovalRequest, ApprovalEntityType, CustomRole, Quotation } from '../types';
import { approvalService } from '../services/approvalService';
import { quotationService } from '../services/quotationService';
import { roleService } from '../services/roleService';
import { hasPermission } from '../lib/permissions';
import { INITIAL_APPROVAL_REQUESTS, INITIAL_CUSTOM_ROLES } from '../data/mockData';
import { formatINR } from '../utils/formatters';
import { 
  ShieldCheck, 
  CheckCircle2, 
  XCircle, 
  Clock, 
  Search, 
  Plus, 
  ShoppingBag, 
  Receipt, 
  Package,
  FileCheck2,
  CreditCard,
  User, 
  Calendar,
  Check,
  X,
  FolderKanban
} from 'lucide-react';
import { Modal } from '../components/common/Modal';

const DEMO_APPROVALS_STORAGE_KEY = 'apni_estate_demo_approvals';
const LOCAL_QUOTES_KEY = 'apni_estate_quotations';

const ENTITY_META: Record<ApprovalEntityType, { label: string; badgeClass: string; iconClass: string }> = {
  material_request: {
    label: 'Material Request',
    badgeClass: 'bg-indigo-50 text-indigo-700 border-indigo-200',
    iconClass: 'bg-indigo-50 text-indigo-600 border border-indigo-200'
  },
  expense: {
    label: 'Expense Claim',
    badgeClass: 'bg-amber-50 text-amber-800 border-amber-200',
    iconClass: 'bg-amber-50 text-amber-600 border border-amber-200'
  },
  purchase_request: {
    label: 'Purchase Request',
    badgeClass: 'bg-blue-50 text-[#1D4ED8] border-blue-200',
    iconClass: 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
  },
  purchase_order: {
    label: 'Purchase Request',
    badgeClass: 'bg-blue-50 text-[#1D4ED8] border-blue-200',
    iconClass: 'bg-blue-50 text-[#1D4ED8] border border-blue-200'
  },
  quotation: {
    label: 'Quotation',
    badgeClass: 'bg-purple-50 text-purple-700 border-purple-200',
    iconClass: 'bg-purple-50 text-purple-600 border border-purple-200'
  },
  payment_request: {
    label: 'Payment Request',
    badgeClass: 'bg-emerald-50 text-emerald-700 border-emerald-200',
    iconClass: 'bg-emerald-50 text-emerald-600 border border-emerald-200'
  },
  other: {
    label: 'General Request',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
    iconClass: 'bg-slate-50 text-slate-600 border border-slate-200'
  }
};

function EntityIcon({ type }: { type: ApprovalEntityType }) {
  switch (type) {
    case 'material_request':
      return <Package className="w-5 h-5" />;
    case 'purchase_request':
    case 'purchase_order':
      return <ShoppingBag className="w-5 h-5" />;
    case 'quotation':
      return <FileCheck2 className="w-5 h-5" />;
    case 'payment_request':
      return <CreditCard className="w-5 h-5" />;
    default:
      return <Receipt className="w-5 h-5" />;
  }
}

export const ApprovalsPage: React.FC = () => {
  const {
    projects,
    materials,
    purchases,
    expenses,
    clientPayments,
    teamMembers,
    updateMaterial,
    updateExpense,
    addNotification
  } = useApp();
  const { user, profile, organization, isDemoMode } = useAuth();

  const [rawRequests, setRawRequests] = useState<ApprovalRequest[]>(() => {
    if (!isDemoMode) return [];
    try {
      const saved = localStorage.getItem(DEMO_APPROVALS_STORAGE_KEY);
      return saved ? JSON.parse(saved) : INITIAL_APPROVAL_REQUESTS;
    } catch {
      return INITIAL_APPROVAL_REQUESTS;
    }
  });
  const [quotations, setQuotations] = useState<Quotation[]>([]);
  const [customRoles, setCustomRoles] = useState<CustomRole[]>(() => (isDemoMode ? INITIAL_CUSTOM_ROLES : []));
  const [loading, setLoading] = useState<boolean>(!isDemoMode);
  const [activeTab, setActiveTab] = useState<'pending' | 'approved' | 'rejected' | 'all'>('pending');
  const [entityFilter, setEntityFilter] = useState<'all' | ApprovalEntityType>('all');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Action decision modal
  const [decisionModalOpen, setDecisionModalOpen] = useState<boolean>(false);
  const [selectedRequest, setSelectedRequest] = useState<ApprovalRequest | null>(null);
  const [decisionType, setDecisionType] = useState<'approved' | 'rejected'>('approved');
  const [reviewNotes, setReviewNotes] = useState<string>('');
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [actionError, setActionError] = useState<string>('');

  // New Request Modal
  const [isNewModalOpen, setIsNewModalOpen] = useState<boolean>(false);
  const [newEntityType, setNewEntityType] = useState<ApprovalEntityType>('material_request');
  const [newEntityId, setNewEntityId] = useState<string>('');
  const [newProjectId, setNewProjectId] = useState<string>('');
  const [newTitle, setNewTitle] = useState<string>('');
  const [newDescription, setNewDescription] = useState<string>('');
  const [newAmount, setNewAmount] = useState<string>('');
  const [newAssignedTo, setNewAssignedTo] = useState<string>('');
  const [newError, setNewError] = useState<string>('');
  const [isCreating, setIsCreating] = useState<boolean>(false);

  // RBAC Permission evaluation
  const canRequest = useMemo(() => {
    if (isDemoMode) return true;
    return hasPermission(profile, 'approvals.request', customRoles);
  }, [profile, customRoles, isDemoMode]);

  const canReviewRequest = (req?: ApprovalRequest | null) => {
    if (isDemoMode) return true;
    if (!profile) return false;
    if (hasPermission(profile, 'approvals.review', customRoles)) return true;
    return Boolean(req?.assigned_to && req.assigned_to === profile.id);
  };

  // Load approvals, quotations & custom roles
  useEffect(() => {
    if (isDemoMode) {
      try {
        const storedQuotes = localStorage.getItem(LOCAL_QUOTES_KEY);
        setQuotations(storedQuotes ? JSON.parse(storedQuotes) : []);
      } catch {
        setQuotations([]);
      }
      setLoading(false);
      return;
    }

    async function load() {
      try {
        setLoading(true);
        if (organization?.id) {
          const [reqData, quoteData, roleData] = await Promise.all([
            approvalService.getApprovalRequests(organization.id),
            quotationService.getQuotations(organization.id).catch(() => []),
            roleService.getCustomRoles(organization.id).catch(() => [])
          ]);
          setRawRequests(reqData);
          setQuotations(quoteData);
          setCustomRoles(roleData);
        }
      } catch (err: any) {
        console.error('[ApprovalsPage] Failed to fetch approvals:', err);
      } finally {
        setLoading(false);
      }
    }

    load();
  }, [organization?.id, isDemoMode]);

  useEffect(() => {
    if (isDemoMode) {
      try {
        localStorage.setItem(DEMO_APPROVALS_STORAGE_KEY, JSON.stringify(rawRequests));
      } catch {
        // ignore storage errors
      }
    }
  }, [rawRequests, isDemoMode]);

  // Tab counts
  const counts = useMemo(() => {
    return {
      pending: rawRequests.filter(r => r.status === 'pending').length,
      approved: rawRequests.filter(r => r.status === 'approved').length,
      rejected: rawRequests.filter(r => r.status === 'rejected').length,
      all: rawRequests.length
    };
  }, [rawRequests]);

  // Filtered requests
  const filteredRequests = useMemo(() => {
    return rawRequests.filter(req => {
      const matchesTab = 
        activeTab === 'all' ? true :
        req.status === activeTab;

      const matchesEntity =
        entityFilter === 'all'
          ? true
          : entityFilter === 'purchase_request'
          ? req.entity_type === 'purchase_request' || req.entity_type === 'purchase_order'
          : req.entity_type === entityFilter;

      const q = searchQuery.toLowerCase();
      const matchesSearch = 
        req.title.toLowerCase().includes(q) ||
        (req.description && req.description.toLowerCase().includes(q)) ||
        (req.projectName && req.projectName.toLowerCase().includes(q)) ||
        (req.requesterName && req.requesterName.toLowerCase().includes(q)) ||
        (req.review_notes && req.review_notes.toLowerCase().includes(q));

      return matchesTab && matchesEntity && matchesSearch;
    });
  }, [rawRequests, activeTab, entityFilter, searchQuery]);

  // Open Review Decision Modal
  const openDecisionModal = (req: ApprovalRequest, type: 'approved' | 'rejected') => {
    setSelectedRequest(req);
    setDecisionType(type);
    setReviewNotes('');
    setActionError('');
    setDecisionModalOpen(true);
  };

  // Sync operational metadata safely on decision (never generating duplicate financial transactions)
  const syncOperationalRecordStatus = async (req: ApprovalRequest, decision: 'approved' | 'rejected') => {
    try {
      if (req.entity_type === 'expense' || req.entity_type === 'payment_request') {
        const matchedExpense = expenses.find((e) => e.id === req.entity_id);
        if (matchedExpense) {
          await updateExpense(matchedExpense.id, { approval_status: decision });
        }
      } else if (req.entity_type === 'material_request') {
        const matchedMaterial = materials.find((m) => m.id === req.entity_id);
        if (matchedMaterial) {
          await updateMaterial(matchedMaterial.id, {});
        }
      }
    } catch (syncErr) {
      console.warn('[ApprovalsPage] Local status sync warning:', syncErr);
    }
  };

  // Submit Decision
  const handleDecisionSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!selectedRequest) return;
    if (!canReviewRequest(selectedRequest)) {
      setActionError('Unauthorized: You do not have approval review permission for this item.');
      return;
    }
    if (decisionType === 'rejected' && !reviewNotes.trim()) {
      setActionError('A rejection remark is required.');
      return;
    }

    setIsProcessing(true);
    setActionError('');

    try {
      const reviewedAtIso = new Date().toISOString();
      const reviewerDisplay = profile?.full_name || 'Studio Approver';

      if (!isDemoMode) {
        await approvalService.reviewApprovalRequest(selectedRequest.id, decisionType, reviewNotes, profile?.id || user?.id);
      } else {
        await syncOperationalRecordStatus(selectedRequest, decisionType);
      }

      setRawRequests(prev => prev.map(r => r.id === selectedRequest.id ? {
        ...r,
        status: decisionType,
        reviewed_at: reviewedAtIso,
        reviewed_by: profile?.id || user?.id || 'demo-reviewer',
        reviewerName: reviewerDisplay,
        review_notes: reviewNotes.trim() || undefined
      } : r));

      addNotification({
        title: `Approval ${decisionType === 'approved' ? 'Approved' : 'Rejected'}`,
        description: `${selectedRequest.title} • Reviewed by ${reviewerDisplay}`,
        type: decisionType === 'approved' ? 'update' : 'alert',
        projectId: selectedRequest.project_id
      });

      setDecisionModalOpen(false);
    } catch (err: any) {
      setActionError(err.message || 'Failed to process approval decision.');
    } finally {
      setIsProcessing(false);
    }
  };

  // Open New Request Modal
  const openNewRequestModal = () => {
    setNewEntityType('material_request');
    setNewEntityId('');
    setNewProjectId('');
    setNewTitle('');
    setNewDescription('');
    setNewAmount('');
    setNewAssignedTo('');
    setNewError('');
    setIsNewModalOpen(true);
  };

  // Auto-populate when selecting entity
  const handleEntitySelect = (id: string) => {
    setNewEntityId(id);
    if (newEntityType === 'material_request') {
      const mat = materials.find(m => m.id === id);
      if (mat) {
        const qty = Number(mat.quantity_required ?? mat.quantity_ordered ?? 1);
        const rate = Number(mat.actual_rate ?? mat.estimated_rate ?? 0);
        setNewProjectId(mat.project_id || '');
        setNewTitle(`Material Request: ${mat.name} (${qty} ${mat.unit})`);
        setNewAmount(rate > 0 ? String(Math.round(qty * rate)) : '');
      }
    } else if (newEntityType === 'purchase_request' || newEntityType === 'purchase_order') {
      const po = purchases.find(p => p.id === id);
      if (po) {
        setNewProjectId(po.project_id || '');
        setNewTitle(`Purchase Request ${po.po_number}: ${po.vendorName || 'Vendor'}`);
        setNewAmount(String(po.total_amount || ''));
      }
    } else if (newEntityType === 'quotation') {
      const q = quotations.find(qt => qt.id === id);
      if (q) {
        setNewProjectId(q.project_id || '');
        setNewTitle(`Quotation Review: ${q.quote_number} (${q.project_snapshot?.name || 'Client Quote'})`);
        setNewAmount(String(q.total || ''));
      }
    } else if (newEntityType === 'payment_request') {
      const exp = expenses.find(e => e.id === id);
      if (exp) {
        setNewProjectId(exp.projectId || '');
        setNewTitle(`Payment Authorization: ${exp.title} (${exp.vendor || 'Vendor'})`);
        setNewAmount(String(exp.amount || ''));
      } else {
        const cp = clientPayments.find(c => c.id === id);
        if (cp) {
          setNewProjectId(cp.project_id || '');
          setNewTitle(`Payment Milestone: ${cp.title}`);
          setNewAmount(String(cp.amount || ''));
        }
      }
    } else {
      const exp = expenses.find(e => e.id === id);
      if (exp) {
        setNewProjectId(exp.projectId || '');
        setNewTitle(`Expense Claim: ${exp.title} (${exp.category})`);
        setNewAmount(String(exp.amount || ''));
      }
    }
  };

  // Create Request Submit
  const handleNewRequestSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canRequest) {
      setNewError('You do not have permission to submit approval requests.');
      return;
    }
    if (!newTitle.trim()) {
      setNewError('Subject / title is required.');
      return;
    }
    if (!newEntityId) {
      setNewError('Please select a valid referencing item.');
      return;
    }

    setIsCreating(true);
    setNewError('');

    try {
      const amountNum = newAmount ? parseFloat(newAmount) : undefined;
      const requesterId = profile?.id || user?.id || 'demo-requester';
      const requesterDisplay = profile?.full_name || 'Team Member';
      const assigneeMember = teamMembers.find(m => m.id === newAssignedTo);
      const projRef = projects.find(p => p.id === newProjectId);

      if (isDemoMode) {
        const newReq: ApprovalRequest = {
          id: `appr-${Date.now()}`,
          organization_id: 'demo-org',
          project_id: newProjectId || undefined,
          projectName: projRef?.name,
          entity_type: newEntityType,
          entity_id: newEntityId,
          requested_by: requesterId,
          requesterName: requesterDisplay,
          assigned_to: newAssignedTo || undefined,
          assigneeName: assigneeMember?.full_name,
          status: 'pending',
          title: newTitle.trim(),
          description: newDescription.trim() || undefined,
          amount: amountNum,
          requested_at: new Date().toISOString()
        };
        setRawRequests(prev => [newReq, ...prev]);
      } else {
        if (!organization?.id) throw new Error('No active organization.');
        const created = await approvalService.createApprovalRequest(organization.id, {
          project_id: newProjectId || undefined,
          entity_type: newEntityType,
          entity_id: newEntityId,
          requested_by: requesterId,
          assigned_to: newAssignedTo || undefined,
          title: newTitle.trim(),
          description: newDescription.trim() || undefined,
          amount: amountNum
        });
        setRawRequests(prev => [created, ...prev]);
      }

      addNotification({
        title: `Approval Submitted: ${ENTITY_META[newEntityType]?.label || 'Request'}`,
        description: `${newTitle.trim()}${amountNum ? ` (${formatINR(amountNum)})` : ''} • By ${requesterDisplay}`,
        type: 'alert',
        projectId: newProjectId || undefined
      });
      setIsNewModalOpen(false);
    } catch (err: any) {
      setNewError(err.message || 'Failed to submit approval request.');
    } finally {
      setIsCreating(false);
    }
  };

  return (
    <div className="space-y-6 pb-12">
      {/* Architectural Header */}
      <div className="bg-white border border-[#E5E7EB] rounded-2xl p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="text-xl sm:text-2xl font-bold text-[#111827] tracking-tight">
            Approvals
          </h1>
          <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-600">
            {counts.all} requests
          </span>
        </div>

        <button
          onClick={openNewRequestModal}
          className="inline-flex items-center justify-center gap-2 px-3.5 py-2 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-semibold transition-colors cursor-pointer self-start sm:self-auto"
        >
          <Plus className="w-4 h-4" />
          <span>New Request</span>
        </button>
      </div>

      {/* Tabs & Filters */}
      <div className="flex flex-col md:flex-row items-stretch md:items-center justify-between gap-4">
        {/* Status Tabs */}
        <div className="flex items-center p-1 bg-slate-100 rounded-2xl overflow-x-auto">
          {[
            { key: 'pending', label: 'Pending', count: counts.pending, color: 'text-amber-600' },
            { key: 'approved', label: 'Approved', count: counts.approved, color: 'text-emerald-600' },
            { key: 'rejected', label: 'Rejected', count: counts.rejected, color: 'text-rose-600' },
            { key: 'all', label: 'All Requests', count: counts.all, color: 'text-slate-600' }
          ].map(tab => (
            <button
              key={tab.key}
              onClick={() => setActiveTab(tab.key as any)}
              className={`flex items-center gap-2 px-4 py-2 rounded-xl text-xs font-bold transition-all whitespace-nowrap cursor-pointer ${
                activeTab === tab.key
                  ? 'bg-white text-slate-900 shadow-xs'
                  : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <span>{tab.label}</span>
              <span className={`px-1.5 py-0.2 rounded-full text-[10px] font-extrabold bg-slate-100 ${tab.color}`}>
                {tab.count}
              </span>
            </button>
          ))}
        </div>

        {/* Entity Filter & Search */}
        <div className="flex items-center gap-2.5">
          <select
            value={entityFilter}
            onChange={e => setEntityFilter(e.target.value as any)}
            className="px-3 py-2 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-700 focus:outline-none"
          >
            <option value="all">All Categories</option>
            <option value="material_request">Material Requests</option>
            <option value="expense">Expenses</option>
            <option value="purchase_request">Purchase Requests</option>
            <option value="quotation">Quotations</option>
            <option value="payment_request">Payment Requests</option>
          </select>

          <div className="relative flex-1 sm:w-64">
            <Search className="w-4 h-4 absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" />
            <input
              type="text"
              placeholder="Search approvals..."
              value={searchQuery}
              onChange={e => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-4 py-2 bg-white border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 placeholder-slate-400 focus:outline-none"
            />
          </div>
        </div>
      </div>

      {/* Requests List */}
      {loading ? (
        <div className="py-16 text-center text-slate-400 text-xs font-semibold">
          Loading approval requests...
        </div>
      ) : filteredRequests.length === 0 ? (
        <div className="premium-card p-12 text-center">
          <ShieldCheck className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-bold text-slate-800 mb-1">No Approval Requests</h3>
          <p className="text-xs text-slate-500 max-w-sm mx-auto mb-4">
            {searchQuery ? 'No requests match your current search query.' : 'There are no approval requests in this category.'}
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredRequests.map(req => {
            const isPending = req.status === 'pending';
            const isApproved = req.status === 'approved';
            const meta = ENTITY_META[req.entity_type] || ENTITY_META.other;
            const userCanDecide = canReviewRequest(req);

            return (
              <div 
                key={req.id} 
                className="premium-card p-4 sm:p-5 transition-all hover:shadow-md flex flex-col md:flex-row md:items-center justify-between gap-4"
              >
                {/* Left: Info */}
                <div className="flex items-start gap-3.5 min-w-0 flex-1">
                  <div className={`p-2.5 rounded-xl shrink-0 mt-0.5 ${meta.iconClass}`}>
                    <EntityIcon type={req.entity_type} />
                  </div>

                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap mb-1">
                      <span className={`text-[10px] font-extrabold uppercase px-2 py-0.5 rounded border ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      {req.projectName && (
                        <span className="text-[10px] font-bold px-2 py-0.5 rounded bg-slate-100 text-slate-600 inline-flex items-center gap-1">
                          <FolderKanban className="w-3 h-3" />
                          <span>{req.projectName}</span>
                        </span>
                      )}
                      <h3 className="text-sm sm:text-base font-bold text-slate-900 tracking-tight truncate">
                        {req.title}
                      </h3>
                    </div>

                    {req.description && (
                      <p className="text-xs text-slate-600 line-clamp-2 mb-2 leading-relaxed">
                        {req.description}
                      </p>
                    )}

                    <div className="flex items-center gap-4 text-[11px] text-slate-500 flex-wrap">
                      <div className="flex items-center gap-1">
                        <User className="w-3.5 h-3.5 text-slate-400" />
                        <span>Requested by: <strong className="text-slate-700">{req.requesterName || 'Staff'}</strong></span>
                      </div>

                      <div className="flex items-center gap-1">
                        <Calendar className="w-3.5 h-3.5 text-slate-400" />
                        <span>{new Date(req.requested_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })}</span>
                      </div>

                      {req.reviewed_at && (
                        <div className="flex items-center gap-1">
                          <CheckCircle2 className="w-3.5 h-3.5 text-slate-400" />
                          <span>Reviewed by: <strong className="text-slate-700">{req.reviewerName || 'Approver'}</strong> ({new Date(req.reviewed_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' })})</span>
                        </div>
                      )}
                    </div>

                    {req.review_notes && (
                      <div className="mt-2 text-xs bg-slate-50 p-2 rounded-lg border border-slate-100 text-slate-600 italic">
                        "{req.review_notes}"
                      </div>
                    )}
                  </div>
                </div>

                {/* Right: Amount, Status Badge & Actions */}
                <div className="flex items-center justify-between md:justify-end gap-4 shrink-0 pt-2 md:pt-0 border-t md:border-t-0 border-slate-100">
                  {req.amount !== undefined && (
                    <div className="text-right">
                      <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400 block">
                        Amount
                      </span>
                      <span className="text-base font-extrabold text-slate-900">
                        {formatINR(req.amount)}
                      </span>
                    </div>
                  )}

                  <div className="flex items-center gap-2">
                    <span className={`px-2.5 py-1 rounded-full text-xs font-extrabold uppercase tracking-wider flex items-center gap-1.5 border ${
                      isPending ? 'bg-amber-50 text-amber-700 border-amber-200' :
                      isApproved ? 'bg-emerald-50 text-emerald-700 border-emerald-200' :
                      'bg-rose-50 text-rose-700 border-rose-200'
                    }`}>
                      {isPending && <Clock className="w-3.5 h-3.5" />}
                      {isApproved && <CheckCircle2 className="w-3.5 h-3.5" />}
                      {!isPending && !isApproved && <XCircle className="w-3.5 h-3.5" />}
                      <span>{req.status}</span>
                    </span>

                    {/* Decision CTA buttons if pending and user authorized */}
                    {isPending && userCanDecide && (
                      <div className="flex items-center gap-1.5 ml-1">
                        <button
                          type="button"
                          onClick={() => openDecisionModal(req, 'approved')}
                          title="Authorize and approve"
                          className="p-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shadow-xs transition-colors cursor-pointer"
                        >
                          <Check className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openDecisionModal(req, 'rejected')}
                          title="Reject request"
                          className="p-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white shadow-xs transition-colors cursor-pointer"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Decision Modal (Approve / Reject) */}
      <Modal
        isOpen={decisionModalOpen}
        onClose={() => setDecisionModalOpen(false)}
        title={decisionType === 'approved' ? 'Authorize Approval Request' : 'Reject Approval Request'}
        subtitle={selectedRequest?.title}
      >
        <form onSubmit={handleDecisionSubmit} className="space-y-4">
          {actionError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-700 flex items-center gap-2">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}

          <div className="p-3.5 bg-slate-50 rounded-2xl border border-slate-200/80 text-xs space-y-1">
            <div className="flex items-center justify-between text-slate-500">
              <span>Entity Type:</span>
              <span className="font-bold text-slate-800 uppercase">{selectedRequest?.entity_type}</span>
            </div>
            {selectedRequest?.amount !== undefined && (
              <div className="flex items-center justify-between text-slate-500">
                <span>Value:</span>
                <span className="font-extrabold text-slate-900">{formatINR(selectedRequest.amount)}</span>
              </div>
            )}
            <div className="flex items-center justify-between text-slate-500">
              <span>Requested By:</span>
              <span className="font-bold text-slate-800">{selectedRequest?.requesterName}</span>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
              Reviewer Audit Notes {decisionType === 'rejected' ? '*' : '(Optional)'}
            </label>
            <textarea
              rows={3}
              placeholder={
                decisionType === 'approved'
                  ? 'e.g. Authorized as per sanctioned BOQ schedule.'
                  : 'e.g. Disapproved due to missing vendor rate comparison.'
              }
              value={reviewNotes}
              onChange={e => setReviewNotes(e.target.value)}
              required={decisionType === 'rejected'}
              className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
            />
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setDecisionModalOpen(false)}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isProcessing}
              className={`px-5 py-2 text-white text-xs font-bold rounded-xl transition-all shadow-sm disabled:opacity-50 ${
                decisionType === 'approved' ? 'bg-emerald-600 hover:bg-emerald-500' : 'bg-rose-600 hover:bg-rose-500'
              }`}
            >
              {isProcessing ? 'Processing...' : decisionType === 'approved' ? 'Confirm Approval' : 'Confirm Rejection'}
            </button>
          </div>
        </form>
      </Modal>

      {/* New Approval Request Modal */}
      <Modal
        isOpen={isNewModalOpen}
        onClose={() => setIsNewModalOpen(false)}
        title="Submit New Approval Request"
        subtitle="Submit a vendor purchase order or project expenditure for executive approval."
      >
        <form onSubmit={handleNewRequestSubmit} className="space-y-4">
          {newError && (
            <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-xs font-bold text-rose-700 flex items-center gap-2">
              <XCircle className="w-4 h-4 shrink-0" />
              <span>{newError}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div>
              <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                Entity Category *
              </label>
              <select
                value={newEntityType}
                onChange={e => {
                  setNewEntityType(e.target.value as ApprovalEntityType);
                  setNewEntityId('');
                  setNewProjectId('');
                }}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
              >
                <option value="material_request">Material Request</option>
                <option value="expense">Expense Claim</option>
                <option value="purchase_request">Purchase Request</option>
                <option value="quotation">Quotation</option>
                <option value="payment_request">Payment Request</option>
              </select>
            </div>

            <div>
              <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                Referencing Item *
              </label>
              <select
                value={newEntityId}
                onChange={e => handleEntitySelect(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
              >
                <option value="">-- Choose record to approve --</option>
                {newEntityType === 'material_request' && materials.map(m => (
                  <option key={m.id} value={m.id}>
                    {m.name} ({m.quantity_required || m.quantity_ordered || 1} {m.unit})
                  </option>
                ))}
                {(newEntityType === 'purchase_request' || newEntityType === 'purchase_order') && purchases.map(po => (
                  <option key={po.id} value={po.id}>
                    {po.po_number} - {po.vendorName || 'Vendor'} ({formatINR(po.total_amount)})
                  </option>
                ))}
                {newEntityType === 'quotation' && quotations.map(q => (
                  <option key={q.id} value={q.id}>
                    {q.quote_number} ({formatINR(q.total)})
                  </option>
                ))}
                {(newEntityType === 'expense' || newEntityType === 'payment_request') && expenses.map(exp => (
                  <option key={exp.id} value={exp.id}>
                    {exp.title} - {exp.category} ({formatINR(exp.amount)})
                  </option>
                ))}
                {newEntityType === 'payment_request' && clientPayments.map(cp => (
                  <option key={cp.id} value={cp.id}>
                    Stage: {cp.title} ({formatINR(cp.amount)})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                Request Subject / Title *
              </label>
              <input
                type="text"
                placeholder="e.g. Special marble lot procurement authorization"
                value={newTitle}
                onChange={e => setNewTitle(e.target.value)}
                required
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                Amount (INR)
              </label>
              <input
                type="number"
                placeholder="0.00"
                value={newAmount}
                onChange={e => setNewAmount(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
              />
            </div>

            <div>
              <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                Assign Designated Reviewer
              </label>
              <select
                value={newAssignedTo}
                onChange={e => setNewAssignedTo(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
              >
                <option value="">-- Any Studio Owner / Admin --</option>
                {teamMembers.map(member => (
                  <option key={member.id} value={member.id}>
                    {member.full_name} ({member.role.toUpperCase()})
                  </option>
                ))}
              </select>
            </div>

            <div className="sm:col-span-2">
              <label className="block text-xs font-bold uppercase text-slate-600 mb-1">
                Justification / Scope Description
              </label>
              <textarea
                rows={3}
                placeholder="Provide context on why this financial commitment or purchase is required..."
                value={newDescription}
                onChange={e => setNewDescription(e.target.value)}
                className="w-full px-3.5 py-2.5 bg-slate-50 border border-slate-200 rounded-xl text-xs font-semibold text-slate-800 focus:bg-white focus:outline-none"
              />
            </div>
          </div>

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
            <button
              type="button"
              onClick={() => setIsNewModalOpen(false)}
              className="px-4 py-2 text-xs font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={isCreating}
              className="px-5 py-2 bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold rounded-xl transition-all shadow-sm disabled:opacity-50"
            >
              {isCreating ? 'Submitting...' : 'Submit for Approval'}
            </button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
