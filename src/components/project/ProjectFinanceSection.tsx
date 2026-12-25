// ==============================================================================
// APNI ESTATE INTERIORS - PROJECT FINANCE MANAGEMENT SECTION
// Complete lifecycle: Staged Obligations, Partial Payments, Transaction Ledger & Expenses
// ==============================================================================

import React, { useEffect, useState } from 'react';
import {
  IndianRupee,
  Plus,
  Calendar,
  CreditCard,
  Receipt,
  CheckCircle2,
  Clock,
  Trash2,
  Edit2,
  TrendingUp,
  Search,
  ClipboardCheck,
  ShieldCheck,
  ShoppingBag,
  ArrowDownLeft,
  ArrowUpRight
} from 'lucide-react';
import {
  Project,
  ClientPayment,
  PaymentTransaction,
  Expense,
  Room,
  ProjectProfitabilitySummary,
  ContractorBill,
  ContractorBillStatus
} from '../../types';
import { formatINR, formatDate } from '../../utils/formatters';
import { EmptyState } from '../common/EmptyState';
import { ProgressBar } from '../common/ProgressBar';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { contractorBillService } from '../../services/contractorBillService';
import { canUseFeature } from '../../lib/entitlements';
import { materialService } from '../../services/materialService';

const BILL_STORAGE_KEY = 'apni_estate_demo_contractor_bills';

function loadDemoBills(projectId: string): ContractorBill[] {
  try {
    const raw = localStorage.getItem(BILL_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((b: ContractorBill) => b.project_id === projectId) : [];
  } catch {
    return [];
  }
}

interface ProjectFinanceSectionProps {
  project: Project;
  profitability: ProjectProfitabilitySummary;
  projectPayments: ClientPayment[];
  projectPaymentTransactions: PaymentTransaction[];
  projectExpenses: Expense[];
  rooms: Room[];
  activeSubTab: 'obligations' | 'transactions' | 'expenses' | 'bills' | 'budget';
  onSubTabChange: (tab: 'obligations' | 'transactions' | 'expenses' | 'bills' | 'budget') => void;
  onOpenRecordPayment: (obligationId?: string) => void;
  onOpenAddMilestone: () => void;
  onEditPayment: (payment: ClientPayment) => void;
  onDeletePayment: (payment: ClientPayment) => void;
  onDeleteTransaction: (txId: string) => void;
  onOpenAddExpense: () => void;
  onEditExpense: (expense: Expense) => void;
  onDeleteExpense: (expense: Expense) => void;
}

export const ProjectFinanceSection: React.FC<ProjectFinanceSectionProps> = ({
  project,
  profitability,
  projectPayments,
  projectPaymentTransactions,
  projectExpenses,
  activeSubTab,
  onSubTabChange,
  onOpenRecordPayment,
  onOpenAddMilestone,
  onEditPayment,
  onDeletePayment,
  onDeleteTransaction,
  onOpenAddExpense,
  onEditExpense,
  onDeleteExpense
}) => {
  const { vendors, boqItems, purchases, materials, materialTransactions } = useApp();
  const { organization, profile, currentUser, isDemoMode } = useAuth();
  const [expenseSearch, setExpenseSearch] = useState('');
  const [expenseCategoryFilter, setExpenseCategoryFilter] = useState('All');

  // Contractor BOQ Bills & Historical Orders (consolidated from removed standalone pages)
  const [bills, setBills] = useState<ContractorBill[]>([]);
  const [billsLoading, setBillsLoading] = useState(!isDemoMode);
  const [billWorking, setBillWorking] = useState(false);
  const [billError, setBillError] = useState('');
  const [billNotice, setBillNotice] = useState('');
  const [billVendorId, setBillVendorId] = useState(vendors[0]?.id || '');
  const [billBoqId, setBillBoqId] = useState('');
  const [billInvoiceNo, setBillInvoiceNo] = useState('');
  const [billInvoiceDate, setBillInvoiceDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [billQty, setBillQty] = useState('1');
  const [billRate, setBillRate] = useState('');
  const [billReviewNotes, setBillReviewNotes] = useState<Record<string, string>>({});

  const role = profile?.role || currentUser?.role || 'owner';
  const isBillReviewer = ['owner', 'admin', 'supervisor'].includes(role);
  const canMarkBillPaid = ['owner', 'admin'].includes(role);
  const hasProControls = canUseFeature(organization, 'vendors', { isDemoMode });

  useEffect(() => {
    let active = true;
    if (isDemoMode) {
      setBills(loadDemoBills(project.id));
      setBillsLoading(false);
      return () => { active = false; };
    }
    if (!organization?.id || !hasProControls) {
      setBills([]);
      setBillsLoading(false);
      return () => { active = false; };
    }
    setBillsLoading(true);
    contractorBillService.getBills(organization.id)
      .then((rows) => {
        if (active) setBills(rows.filter((b) => b.project_id === project.id));
      })
      .catch(() => {
        if (active) setBills([]);
      })
      .finally(() => {
        if (active) setBillsLoading(false);
      });
    return () => { active = false; };
  }, [project.id, organization?.id, isDemoMode, hasProControls]);

  const approvedProjectBOQ = boqItems.filter((item) => item.project_id === project.id && Boolean(item.approved_at));
  const selectedBillBOQ = approvedProjectBOQ.find((item) => item.id === billBoqId);
  const billBaselineRate = selectedBillBOQ
    ? (selectedBillBOQ.material_rate !== undefined || selectedBillBOQ.labour_rate !== undefined
      ? (Number(selectedBillBOQ.material_rate) || 0) + (Number(selectedBillBOQ.labour_rate) || 0)
      : Number(selectedBillBOQ.rate) || 0)
    : 0;

  const projectPurchases = purchases.filter((p) => p.project_id === project.id || p.projectId === project.id);

  // Project Material Cost Integration
  const projectMaterials = materials.filter((m) => m.project_id === project.id);
  const totalMaterialEstCost = projectMaterials.reduce((sum, m) => {
    const qty = Number(m.quantity_required ?? m.quantity_ordered ?? 0);
    const rate = Number(m.estimated_rate ?? 0);
    return sum + qty * rate;
  }, 0);
  const totalMaterialActualCost = projectMaterials.reduce((sum, m) => {
    const stock = materialService.calculateStock(m.id, materialTransactions, m.minimum_stock);
    const txCost = materialTransactions
      .filter((t) => t.material_id === m.id && t.transaction_type === 'in' && t.total_cost != null)
      .reduce((s, t) => s + Number(t.total_cost || 0), 0);
    if (txCost > 0) return sum + txCost;
    const basisQty = Number(m.quantity_received || stock.total_in || m.quantity_ordered || 0);
    const rate = Number(m.actual_rate ?? m.estimated_rate ?? 0);
    return sum + basisQty * rate;
  }, 0);

  // Standardized Cash Flow Breakdown (Incoming, Outgoing, Net Cash Flow, plus Expected/Pending kept distinct)
  const totalContract = Number(profitability.contractValue || project.budget || 0);
  const incomingCash = Number(profitability.revenueReceived || 0);
  const expectedIncoming = Math.max(0, totalContract - incomingCash);

  const outgoingPaid = projectExpenses.reduce((sum, exp) => {
    if (!exp.paymentStatus || exp.paymentStatus === 'Paid') return sum + (Number(exp.amount) || 0);
    if (exp.paymentStatus === 'Partially Paid') return sum + (Number(exp.paidAmount) || 0);
    return sum;
  }, 0);

  const pendingOutgoing = projectExpenses.reduce((sum, exp) => {
    if (exp.paymentStatus === 'Pending') return sum + (Number(exp.amount) || 0);
    if (exp.paymentStatus === 'Partially Paid') {
      return sum + Math.max(0, (Number(exp.amount) || 0) - (Number(exp.paidAmount) || 0));
    }
    return sum;
  }, 0);

  const totalCommittedExpenditure = outgoingPaid + pendingOutgoing;
  const netCashFlow = incomingCash - outgoingPaid;

  const pendingObligationsCount = projectPayments.filter(p => {
    const bal = Math.max(0, Number(p.amount || 0) - Number(p.paid_amount || 0));
    return bal > 0;
  }).length;

  const handleCreateBill = async (e: React.FormEvent) => {
    e.preventDefault();
    setBillError('');
    setBillNotice('');
    if (!selectedBillBOQ) {
      setBillError('Select an approved BOQ line item.');
      return;
    }
    const vendor = vendors.find((v) => v.id === billVendorId);
    if (!vendor) {
      setBillError('Select a contractor or vendor.');
      return;
    }
    const qty = Number(billQty);
    const rate = Number(billRate);
    if (!billInvoiceNo.trim() || !Number.isFinite(qty) || qty <= 0 || !Number.isFinite(rate) || rate <= 0) {
      setBillError('Enter invoice number, positive quantity, and positive rate.');
      return;
    }
    setBillWorking(true);
    try {
      if (isDemoMode) {
        const created: ContractorBill = {
          id: `bill-${Date.now()}`,
          organization_id: organization?.id || 'demo-org',
          project_id: project.id,
          project_name: project.name,
          vendor_id: vendor.id,
          vendor_name: vendor.name,
          boq_item_id: selectedBillBOQ.id,
          boq_item_name: selectedBillBOQ.item_name,
          invoice_number: billInvoiceNo.trim(),
          invoice_date: billInvoiceDate,
          billed_quantity: qty,
          billed_rate: rate,
          amount: qty * rate,
          status: 'draft',
          created_at: new Date().toISOString(),
          events: []
        };
        const raw = localStorage.getItem(BILL_STORAGE_KEY);
        const all: ContractorBill[] = raw ? JSON.parse(raw) : [];
        localStorage.setItem(BILL_STORAGE_KEY, JSON.stringify([created, ...all]));
        setBills((prev) => [created, ...prev]);
      } else if (organization?.id && profile?.id) {
        const created = await contractorBillService.createBill({
          organizationId: organization.id,
          projectId: project.id,
          vendorId: vendor.id,
          boqItemId: selectedBillBOQ.id,
          invoiceNumber: billInvoiceNo.trim(),
          invoiceDate: billInvoiceDate,
          billedQuantity: qty,
          billedRate: rate,
          createdBy: profile.id
        });
        setBills((prev) => [created, ...prev]);
      }
      setBillInvoiceNo('');
      setBillNotice('Contractor bill draft saved.');
    } catch (err: any) {
      setBillError(err?.message || 'Could not create contractor bill.');
    } finally {
      setBillWorking(false);
    }
  };

  const handleBillTransition = async (bill: ContractorBill, action: 'submit' | 'approve' | 'reject' | 'mark_paid') => {
    setBillWorking(true);
    setBillError('');
    setBillNotice('');
    const comment = billReviewNotes[bill.id] || '';
    if (action === 'reject' && !comment.trim()) {
      setBillWorking(false);
      setBillError('Add a reason before rejecting a contractor bill.');
      return;
    }
    try {
      let updated: ContractorBill;
      if (isDemoMode) {
        const status: ContractorBillStatus =
          action === 'submit' ? 'submitted'
          : action === 'approve' ? 'approved'
          : action === 'reject' ? 'rejected'
          : 'paid';
        updated = {
          ...bill,
          status,
          decision_comment: action === 'reject' ? comment.trim() : bill.decision_comment,
          events: [
            ...bill.events,
            {
              id: `ev-${Date.now()}`,
              action,
              previous_status: bill.status,
              new_status: status,
              actor_name: profile?.full_name || 'Studio User',
              comment: comment.trim() || undefined,
              created_at: new Date().toISOString()
            }
          ]
        };
        const raw = localStorage.getItem(BILL_STORAGE_KEY);
        const all: ContractorBill[] = raw ? JSON.parse(raw) : [];
        localStorage.setItem(BILL_STORAGE_KEY, JSON.stringify(all.map((b) => (b.id === bill.id ? updated : b))));
      } else {
        updated = await contractorBillService.transition(bill, action, comment);
      }
      setBills((prev) => prev.map((b) => (b.id === bill.id ? updated : b)));
      setBillNotice(`Contractor bill marked as ${updated.status.replace('_', ' ')}.`);
    } catch (err: any) {
      setBillError(err?.message || 'Failed to update contractor bill.');
    } finally {
      setBillWorking(false);
    }
  };

  const filteredExpenses = projectExpenses.filter(exp => {
    if (expenseCategoryFilter !== 'All' && exp.category !== expenseCategoryFilter) return false;
    if (expenseSearch) {
      const q = expenseSearch.toLowerCase();
      return (
        exp.title.toLowerCase().includes(q) ||
        (exp.vendor && exp.vendor.toLowerCase().includes(q)) ||
        (exp.category && exp.category.toLowerCase().includes(q))
      );
    }
    return true;
  });

  return (
    <div className="space-y-6">
      {/* ── 1. PROJECT CASH FLOW & BUDGET KPI DASHBOARD ── */}
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">Contract Budget</span>
            <span className="w-6 h-6 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center font-bold text-xs">
              ₹
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-slate-900 mt-2 tabular-nums">
            {formatINR(totalContract)}
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">
            Expected Incoming: {formatINR(expectedIncoming)}
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">Incoming</span>
            <span className="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <ArrowDownLeft className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-emerald-600 mt-2 tabular-nums">
            {formatINR(incomingCash)}
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">
            {totalContract > 0 ? `${((incomingCash / totalContract) * 100).toFixed(0)}% received` : 'Money received'}
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">Outgoing</span>
            <span className="w-6 h-6 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center">
              <ArrowUpRight className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-rose-600 mt-2 tabular-nums">
            {formatINR(outgoingPaid)}
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">
            Pending bills: {formatINR(pendingOutgoing)}
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-600">Material Cost</span>
            <span className="w-6 h-6 rounded-lg bg-indigo-50 text-indigo-700 flex items-center justify-center">
              <Receipt className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-slate-900 mt-2 tabular-nums">
            {formatINR(totalMaterialActualCost)}
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">
            Est: {formatINR(totalMaterialEstCost)}
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs col-span-2 lg:col-span-1">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-brand-700">Net Cash Flow</span>
            <span className={`text-[10px] font-black px-1.5 py-0.5 rounded ${netCashFlow >= 0 ? 'bg-emerald-100 text-emerald-800' : 'bg-rose-100 text-rose-800'}`}>
              {netCashFlow >= 0 ? 'Surplus' : 'Deficit'}
            </span>
          </div>
          <div className={`text-xl font-extrabold font-display mt-2 tabular-nums ${netCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
            {formatINR(netCashFlow)}
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">Incoming minus Outgoing</span>
        </div>
      </div>

      {/* ── 2. SUB-VIEW SEGMENTED SWITCHER ── */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 pb-3">
        <div className="flex flex-wrap items-center gap-1.5 bg-slate-100/80 p-1 rounded-xl">
          <button
            type="button"
            onClick={() => onSubTabChange('obligations')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'obligations'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Calendar className="w-3.5 h-3.5 text-brand-600" />
            <span>Payment Stages</span>
            {pendingObligationsCount > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-black bg-amber-400 text-amber-950">
                {pendingObligationsCount}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onSubTabChange('transactions')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'transactions'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <CreditCard className="w-3.5 h-3.5 text-emerald-600" />
            <span>Transaction Ledger</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
              {projectPaymentTransactions.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSubTabChange('expenses')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'expenses'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <Receipt className="w-3.5 h-3.5 text-amber-600" />
            <span>Site Expenses</span>
            <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
              {projectExpenses.length}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onSubTabChange('bills')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'bills'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ClipboardCheck className="w-3.5 h-3.5 text-[#1D4ED8]" />
            <span>Contractor Bills &amp; Orders</span>
            {(bills.length + projectPurchases.length) > 0 && (
              <span className="px-1.5 py-0.2 rounded-full text-[10px] font-bold bg-slate-200 text-slate-700">
                {bills.length + projectPurchases.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => onSubTabChange('budget')}
            className={`px-3.5 py-1.5 rounded-lg text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeSubTab === 'budget'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <TrendingUp className="w-3.5 h-3.5 text-indigo-600" />
            <span>Budget Analysis</span>
          </button>
        </div>

        {/* Action button corresponding to sub-tab */}
        <div className="flex items-center gap-2">
          {activeSubTab === 'obligations' && (
            <>
              <button
                type="button"
                onClick={() => onOpenRecordPayment()}
                className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Record Payment</span>
              </button>
              <button
                type="button"
                onClick={onOpenAddMilestone}
                className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <Calendar className="w-3.5 h-3.5 text-brand-400" />
                <span>Add Payment Stage</span>
              </button>
            </>
          )}

          {activeSubTab === 'transactions' && (
            <button
              type="button"
              onClick={() => onOpenRecordPayment()}
              className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Record Payment</span>
            </button>
          )}

          {activeSubTab === 'expenses' && (
            <button
              type="button"
              onClick={onOpenAddExpense}
              className="px-3.5 py-2 rounded-xl bg-brand-600 hover:bg-brand-500 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Add Expense</span>
            </button>
          )}
        </div>
      </div>

      {/* ── 3. SUB-VIEW: STAGED PAYMENTS & MILESTONES ── */}
      {activeSubTab === 'obligations' && (
        <div className="space-y-4">
          {projectPayments.length === 0 ? (
            <EmptyState
              icon={Receipt}
              title="No payment stages or milestone obligations created yet"
              description="Break down the project contract into staged payments (e.g. 10% Advance, 40% Structure, 40% Woodwork, 10% Handover) to track partial receipts."
              actionLabel="Create Payment Stage"
              onAction={onOpenAddMilestone}
            />
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200/90 text-[10px] font-black uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Milestone / Stage</th>
                      <th className="py-3 px-4">Due Date</th>
                      <th className="py-3 px-4 text-right">Agreed Amount</th>
                      <th className="py-3 px-4 text-right">Paid to Date</th>
                      <th className="py-3 px-4 text-right">Balance Due</th>
                      <th className="py-3 px-4 text-center">Lifecycle Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {projectPayments.map((p) => {
                      const agreed = Number(p.amount || 0);
                      const paid = Number(p.paid_amount || 0);
                      const balance = Math.max(0, agreed - paid);
                      const isFullyPaid = paid >= agreed && agreed > 0;
                      const isPartial = paid > 0 && paid < agreed;

                      return (
                        <tr key={p.id} className="hover:bg-slate-50/70 transition-colors">
                          <td className="py-3.5 px-4">
                            <span className="font-bold text-slate-900 block text-xs sm:text-sm">
                              {p.title || (p as any).milestone_name}
                            </span>
                            {p.notes && (
                              <span className="text-[11px] text-slate-400 block truncate max-w-xs">
                                {p.notes}
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 font-semibold text-slate-600">
                            {formatDate(p.due_date)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-bold text-slate-900 tabular-nums">
                            {formatINR(agreed)}
                          </td>
                          <td className="py-3.5 px-4 text-right font-bold text-emerald-600 tabular-nums">
                            {formatINR(paid)}
                            {agreed > 0 && (
                              <span className="text-[10px] text-slate-400 block">
                                {((paid / agreed) * 100).toFixed(0)}%
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right font-bold text-amber-600 tabular-nums">
                            {formatINR(balance)}
                          </td>
                          <td className="py-3.5 px-4 text-center">
                            {isFullyPaid ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                                <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                                <span>Paid</span>
                              </span>
                            ) : isPartial ? (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-100 text-amber-900">
                                <Clock className="w-3 h-3 text-amber-600" />
                                <span>Partially Paid</span>
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                                <span>Unpaid</span>
                              </span>
                            )}
                          </td>
                          <td className="py-3.5 px-4 text-right">
                            <div className="flex items-center justify-end gap-1.5">
                              {balance > 0 && (
                                <button
                                  type="button"
                                  onClick={() => onOpenRecordPayment(p.id)}
                                  className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-[11px] border border-emerald-200 transition-colors cursor-pointer"
                                  title="Record partial or full payment"
                                >
                                  Record Payment
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() => onEditPayment(p)}
                                className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                                title="Edit Stage"
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => onDeletePayment(p)}
                                className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                                title="Delete Stage"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── 4. SUB-VIEW: TRANSACTION HISTORY LEDGER ── */}
      {activeSubTab === 'transactions' && (
        <div className="space-y-4">
          <div className="p-3.5 rounded-xl bg-blue-50/70 border border-blue-200 text-xs text-blue-900 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-blue-600 shrink-0" />
              <span>
                <strong>Audit Ledger:</strong> Every cleared transaction recorded here automatically adjusts the milestone obligation balance.
              </span>
            </div>
            <span className="font-bold text-xs text-blue-950">
              Total Recorded: {formatINR(projectPaymentTransactions.reduce((s, t) => s + (Number(t.amount) || 0), 0))}
            </span>
          </div>

          {projectPaymentTransactions.length === 0 ? (
            <EmptyState
              icon={CreditCard}
              title="No payment transactions logged in this project ledger"
              description="Click 'Record Payment' above to log bank transfers, UPI receipts, or cheques against project milestones."
              actionLabel="Record Payment"
              onAction={() => onOpenRecordPayment()}
            />
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200/90 text-[10px] font-black uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4">Stage / Obligation</th>
                      <th className="py-3 px-4 text-right">Amount Paid</th>
                      <th className="py-3 px-4">Method</th>
                      <th className="py-3 px-4">Reference / UTR</th>
                      <th className="py-3 px-4">Notes</th>
                      <th className="py-3 px-4 text-center">Action</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {projectPaymentTransactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3.5 px-4 font-semibold text-slate-800">
                          {formatDate(tx.payment_date)}
                        </td>
                        <td className="py-3.5 px-4 font-bold text-slate-900">
                          {tx.obligation_title || 'General Project Receipt'}
                        </td>
                        <td className="py-3.5 px-4 text-right font-extrabold text-emerald-600 tabular-nums">
                          {formatINR(tx.amount)}
                        </td>
                        <td className="py-3.5 px-4">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-semibold">
                            {tx.payment_method || 'Bank Transfer'}
                          </span>
                        </td>
                        <td className="py-3.5 px-4 font-mono text-[11px] text-slate-600">
                          {tx.reference_number || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-slate-500 text-[11px] max-w-xs truncate">
                          {tx.notes || '—'}
                        </td>
                        <td className="py-3.5 px-4 text-center">
                          <button
                            type="button"
                            onClick={() => {
                              if (confirm(`Remove transaction of ${formatINR(tx.amount)}? This will restore the outstanding balance.`)) {
                                onDeleteTransaction(tx.id);
                              }
                            }}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                            title="Delete transaction"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── 5. SUB-VIEW: SITE EXPENSES & BILLS ── */}
      {activeSubTab === 'expenses' && (
        <div className="space-y-4">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
            <div className="flex items-center gap-2">
              <div className="relative">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search expenses by title or vendor..."
                  value={expenseSearch}
                  onChange={(e) => setExpenseSearch(e.target.value)}
                  className="pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-brand-500 focus:outline-none w-64 bg-white"
                />
              </div>

              <select
                value={expenseCategoryFilter}
                onChange={(e) => setExpenseCategoryFilter(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold bg-white text-slate-700 focus:ring-2 focus:ring-brand-500"
              >
                <option value="All">All Categories</option>
                {['Civil', 'Carpentry', 'Electrical', 'Painting', 'Plumbing', 'Labour', 'Material', 'Other'].map(c => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </div>

            <div className="text-xs text-slate-500 font-semibold">
              Showing <strong className="text-slate-900">{filteredExpenses.length}</strong> expense records (Total: <strong className="text-slate-900">{formatINR(filteredExpenses.reduce((s, e) => s + (Number(e.amount) || 0), 0))}</strong>)
            </div>
          </div>

          {filteredExpenses.length === 0 ? (
            <EmptyState
              icon={IndianRupee}
              title="No expenses found"
              description="Record site expenses, vendor payments, and daily material purchases."
              actionLabel="Add Expense"
              onAction={onOpenAddExpense}
            />
          ) : (
            <div className="bg-white rounded-2xl border border-slate-200/90 shadow-card overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-left border-collapse text-xs">
                  <thead>
                    <tr className="bg-slate-50/80 border-b border-slate-200/90 text-[10px] font-black uppercase tracking-wider text-slate-500">
                      <th className="py-3 px-4">Expense Title</th>
                      <th className="py-3 px-4">Category</th>
                      <th className="py-3 px-4">Vendor</th>
                      <th className="py-3 px-4">Date</th>
                      <th className="py-3 px-4 text-right">Amount</th>
                      <th className="py-3 px-4 text-center">Status</th>
                      <th className="py-3 px-4 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredExpenses.map((exp) => (
                      <tr key={exp.id} className="hover:bg-slate-50/70 transition-colors">
                        <td className="py-3 px-4">
                          <span className="font-bold text-slate-900 block">{exp.title}</span>
                          {exp.notes && <span className="text-[10px] text-slate-400">{exp.notes}</span>}
                        </td>
                        <td className="py-3 px-4">
                          <span className="px-2 py-0.5 rounded bg-slate-100 text-slate-700 text-[11px] font-medium">
                            {exp.category}
                          </span>
                        </td>
                        <td className="py-3 px-4 font-medium text-slate-700">{exp.vendor || '—'}</td>
                        <td className="py-3 px-4 text-slate-500">{formatDate(exp.date)}</td>
                        <td className="py-3 px-4 text-right font-extrabold text-slate-900 tabular-nums">
                          {formatINR(exp.amount)}
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            exp.paymentStatus === 'Paid' ? 'bg-emerald-50 text-emerald-700' : 'bg-amber-50 text-amber-700'
                          }`}>
                            {exp.paymentStatus || 'Paid'}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => onEditExpense(exp)}
                              className="p-1 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                            >
                              <Edit2 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => onDeleteExpense(exp)}
                              className="p-1 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── 5.5 SUB-VIEW: CONTRACTOR BILLS & HISTORICAL PROCUREMENT ORDERS ── */}
      {activeSubTab === 'bills' && (
        <div className="space-y-6">
          {(billError || billNotice) && (
            <p className={`rounded-xl border px-4 py-3 text-xs font-semibold ${
              billError ? 'border-rose-200 bg-rose-50 text-rose-800' : 'border-emerald-200 bg-emerald-50 text-emerald-800'
            }`}>
              {billError || billNotice}
            </p>
          )}

          <div className="grid gap-5 xl:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.4fr)]">
            <section className="h-fit rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 space-y-3">
              <div className="flex items-center gap-2">
                <ClipboardCheck className="w-4 h-4 text-[#1D4ED8]" />
                <h3 className="text-sm font-bold text-slate-900">Record Contractor Bill</h3>
              </div>
              <form onSubmit={handleCreateBill} className="space-y-3">
                <label className="block text-xs font-bold text-slate-700">
                  Contractor / Vendor
                  <select
                    required
                    value={billVendorId}
                    onChange={(e) => setBillVendorId(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="">Select vendor</option>
                    {vendors.map((v) => (
                      <option key={v.id} value={v.id}>{v.name}</option>
                    ))}
                  </select>
                </label>

                <label className="block text-xs font-bold text-slate-700">
                  Approved BOQ Line Item
                  <select
                    required
                    value={billBoqId}
                    onChange={(e) => {
                      setBillBoqId(e.target.value);
                      const chosen = approvedProjectBOQ.find((b) => b.id === e.target.value);
                      if (chosen) {
                        const rate = chosen.material_rate !== undefined || chosen.labour_rate !== undefined
                          ? (Number(chosen.material_rate) || 0) + (Number(chosen.labour_rate) || 0)
                          : Number(chosen.rate) || 0;
                        setBillRate(String(rate));
                      }
                    }}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
                  >
                    <option value="">Select approved BOQ item</option>
                    {approvedProjectBOQ.map((item) => (
                      <option key={item.id} value={item.id}>
                        {item.item_name} ({item.quantity} {item.unit})
                      </option>
                    ))}
                  </select>
                  {selectedBillBOQ && (
                    <span className="mt-1 block text-[11px] text-slate-500 font-normal">
                      BOQ Baseline: {formatINR(billBaselineRate)}/{selectedBillBOQ.unit || 'u'} (Max +10% tolerance)
                    </span>
                  )}
                </label>

                <div className="grid grid-cols-2 gap-3">
                  <label className="text-xs font-bold text-slate-700">
                    Invoice #
                    <input
                      required
                      value={billInvoiceNo}
                      onChange={(e) => setBillInvoiceNo(e.target.value)}
                      placeholder="INV-204"
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="text-xs font-bold text-slate-700">
                    Invoice Date
                    <input
                      required
                      type="date"
                      value={billInvoiceDate}
                      onChange={(e) => setBillInvoiceDate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="text-xs font-bold text-slate-700">
                    Billed Qty
                    <input
                      required
                      type="number"
                      min="0.01"
                      step="any"
                      value={billQty}
                      onChange={(e) => setBillQty(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    />
                  </label>
                  <label className="text-xs font-bold text-slate-700">
                    Rate (₹)
                    <input
                      required
                      type="number"
                      min="0.01"
                      step="0.01"
                      value={billRate}
                      onChange={(e) => setBillRate(e.target.value)}
                      className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                    />
                  </label>
                </div>

                <div className="flex items-center justify-between rounded-xl bg-slate-50 px-3 py-2.5 text-xs border border-slate-200">
                  <span className="font-semibold text-slate-600">Total Bill Amount</span>
                  <strong className="text-slate-900">{formatINR((Number(billQty) || 0) * (Number(billRate) || 0))}</strong>
                </div>

                <button
                  type="submit"
                  disabled={billWorking || !approvedProjectBOQ.length || !vendors.length}
                  className="w-full py-2.5 rounded-xl bg-[#1D4ED8] hover:bg-[#1E40AF] text-white text-xs font-bold disabled:opacity-50 cursor-pointer"
                >
                  Save Contractor Bill Draft
                </button>
                {approvedProjectBOQ.length === 0 && (
                  <p className="text-[11px] text-amber-700">Approve project BOQ items under Plans → BOQ before submitting contractor bills.</p>
                )}
              </form>
            </section>

            <section className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <h3 className="text-sm font-bold text-slate-900">Contractor Invoice Register</h3>
                <span className="text-xs text-slate-500">{bills.length} bill{bills.length === 1 ? '' : 's'}</span>
              </div>
              {billsLoading ? (
                <p className="p-6 text-xs text-slate-500">Loading contractor bills...</p>
              ) : bills.length === 0 ? (
                <p className="p-6 text-xs text-slate-500">No contractor bills logged for this project yet.</p>
              ) : (
                <ul className="divide-y divide-slate-100">
                  {bills.map((bill) => (
                    <li key={bill.id} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <div className="text-xs font-bold text-slate-900">
                            {bill.invoice_number} · {formatINR(bill.amount)}
                          </div>
                          <div className="text-[11px] text-slate-500 mt-0.5">
                            {bill.vendor_name} · {bill.invoice_date} · {bill.billed_quantity} × {formatINR(bill.billed_rate)} ({bill.boq_item_name})
                          </div>
                        </div>
                        <span className={`px-2.5 py-0.5 rounded-full text-[10px] font-bold uppercase ${
                          bill.status === 'approved' || bill.status === 'paid'
                            ? 'bg-emerald-100 text-emerald-800'
                            : bill.status === 'rejected'
                            ? 'bg-rose-100 text-rose-800'
                            : bill.status === 'submitted'
                            ? 'bg-amber-100 text-amber-800'
                            : 'bg-slate-100 text-slate-700'
                        }`}>
                          {bill.status.replace('_', ' ')}
                        </span>
                      </div>
                      {bill.decision_comment && (
                        <p className="rounded-lg bg-rose-50 px-3 py-1.5 text-[11px] text-rose-800">{bill.decision_comment}</p>
                      )}
                      {bill.status === 'draft' && (
                        <button
                          type="button"
                          onClick={() => handleBillTransition(bill, 'submit')}
                          disabled={billWorking}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#1D4ED8] text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          <ShieldCheck className="w-3.5 h-3.5" />
                          Submit &amp; Validate
                        </button>
                      )}
                      {bill.status === 'submitted' && isBillReviewer && (
                        <div className="space-y-2">
                          <input
                            type="text"
                            value={billReviewNotes[bill.id] || ''}
                            onChange={(e) => setBillReviewNotes((prev) => ({ ...prev, [bill.id]: e.target.value }))}
                            placeholder="Review remark (required if rejecting)"
                            className="w-full rounded-lg border border-slate-200 px-3 py-1.5 text-xs"
                          />
                          <div className="flex gap-2">
                            <button
                              type="button"
                              onClick={() => handleBillTransition(bill, 'approve')}
                              disabled={billWorking}
                              className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              Approve
                            </button>
                            <button
                              type="button"
                              onClick={() => handleBillTransition(bill, 'reject')}
                              disabled={billWorking}
                              className="px-3 py-1.5 rounded-lg bg-rose-600 text-white text-xs font-bold cursor-pointer disabled:opacity-50"
                            >
                              Reject
                            </button>
                          </div>
                        </div>
                      )}
                      {bill.status === 'approved' && canMarkBillPaid && (
                        <button
                          type="button"
                          onClick={() => handleBillTransition(bill, 'mark_paid')}
                          disabled={billWorking}
                          className="px-3 py-1.5 rounded-lg border border-emerald-200 bg-emerald-50 text-emerald-800 text-xs font-bold cursor-pointer disabled:opacity-50"
                        >
                          Mark Paid
                        </button>
                      )}
                    </li>
                  ))}
                </ul>
              )}
            </section>
          </div>

          {/* Preserved Historical Procurement Orders Register for this Project */}
          {projectPurchases.length > 0 && (
            <div className="bg-white rounded-2xl border border-slate-200 shadow-xs overflow-hidden">
              <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ShoppingBag className="w-4 h-4 text-slate-600" />
                  <h3 className="text-sm font-bold text-slate-900">Historical Purchase Orders ({projectPurchases.length})</h3>
                </div>
                <span className="text-[11px] text-slate-500">Preserved project procurement ledger</span>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full text-left text-xs border-collapse">
                  <thead>
                    <tr className="bg-slate-50 border-b border-slate-200 text-[10px] font-black uppercase tracking-wider text-slate-500">
                      <th className="py-2.5 px-4">PO Number</th>
                      <th className="py-2.5 px-4">Vendor</th>
                      <th className="py-2.5 px-4">Order Date</th>
                      <th className="py-2.5 px-4 text-center">Delivery Status</th>
                      <th className="py-2.5 px-4 text-center">Payment Status</th>
                      <th className="py-2.5 px-4 text-right">Order Total</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {projectPurchases.map((po) => (
                      <tr key={po.id} className="hover:bg-slate-50/70">
                        <td className="py-3 px-4 font-mono font-bold text-slate-900">{po.po_number}</td>
                        <td className="py-3 px-4 font-medium text-slate-700">{po.vendorName || po.vendor?.name || '—'}</td>
                        <td className="py-3 px-4 text-slate-500">{formatDate(po.order_date)}</td>
                        <td className="py-3 px-4 text-center">
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                            {po.status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                            String(po.payment_status).toLowerCase() === 'paid'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-amber-100 text-amber-800'
                          }`}>
                            {po.payment_status}
                          </span>
                        </td>
                        <td className="py-3 px-4 text-right font-extrabold text-slate-900 tabular-nums">
                          {formatINR(po.total_amount)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>
      )}

      {/* ── 6. SUB-VIEW: BUDGET VS ACTUAL ANALYSIS ── */}
      {activeSubTab === 'budget' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            <div className="premium-card p-5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                Budget vs. Actual Expenditure
              </h4>
              <div className="space-y-3">
                <div>
                  <div className="flex justify-between text-xs mb-1">
                    <span className="font-semibold text-slate-700">Budget Utilization (Committed Spend)</span>
                    <span className="font-bold text-slate-900">
                      {totalContract > 0 ? `${((totalCommittedExpenditure / totalContract) * 100).toFixed(1)}%` : '0%'}
                    </span>
                  </div>
                  <ProgressBar
                    value={totalContract > 0 ? (totalCommittedExpenditure / totalContract) * 100 : 0}
                    height="md"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2 text-xs">
                  <div>
                    <span className="text-slate-400 block text-[10px] font-bold uppercase">Approved Budget</span>
                    <span className="font-bold text-slate-900">{formatINR(totalContract)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] font-bold uppercase">Outgoing (Paid)</span>
                    <span className="font-bold text-rose-600">{formatINR(outgoingPaid)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] font-bold uppercase">Est. Materials</span>
                    <span className="font-bold text-slate-800">{formatINR(totalMaterialEstCost)}</span>
                  </div>
                  <div>
                    <span className="text-slate-400 block text-[10px] font-bold uppercase">Actual Materials</span>
                    <span className="font-bold text-indigo-700">{formatINR(totalMaterialActualCost)}</span>
                  </div>
                </div>
              </div>
            </div>

            <div className="premium-card p-5">
              <h4 className="text-xs font-bold uppercase tracking-wider text-slate-500 mb-3">
                Cash Flow Summary
              </h4>
              <div className="space-y-2 text-xs">
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600 font-medium">Incoming (Money Received):</span>
                  <strong className="text-emerald-600 font-bold tabular-nums">{formatINR(incomingCash)}</strong>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-600 font-medium">Outgoing (Money Paid):</span>
                  <strong className="text-rose-600 font-bold tabular-nums">{formatINR(outgoingPaid)}</strong>
                </div>
                <div className="flex justify-between py-1.5 border-b border-slate-100">
                  <span className="text-slate-900 font-bold">Net Cash Flow (Incoming − Outgoing):</span>
                  <strong className={`font-black text-sm tabular-nums ${netCashFlow >= 0 ? 'text-emerald-700' : 'text-rose-600'}`}>
                    {formatINR(netCashFlow)}
                  </strong>
                </div>
                <div className="flex justify-between pt-1 text-[11px] text-slate-500">
                  <span>Expected Incoming: <strong>{formatINR(expectedIncoming)}</strong></span>
                  <span>Pending Outgoing: <strong>{formatINR(pendingOutgoing)}</strong></span>
                </div>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
