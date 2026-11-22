// ==============================================================================
// APNI ESTATE INTERIORS - UNIFIED RECORD PAYMENT MODAL (CLIENT & VENDOR)
// Centered, compact, non-scrollable, two-way toggle for Client Receipts & Vendor Expenses
// ==============================================================================

import React, { useState, useEffect } from 'react';
import { Modal } from '../common/Modal';
import { useApp } from '../../context/AppContext';
import {
  IndianRupee,
  Calendar,
  CreditCard,
  CheckCircle2,
  AlertCircle,
  ArrowDownLeft,
  ArrowUpRight,
  Users,
  Tag,
  Receipt
} from 'lucide-react';
import { formatINR } from '../../utils/formatters';
import { ExpenseCategory } from '../../types';

interface RecordPaymentModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  defaultObligationId?: string;
  defaultType?: 'client' | 'vendor';
}

const PAYMENT_METHODS = [
  'Bank Transfer / NEFT / RTGS',
  'UPI / GPay / PhonePe',
  'Cheque',
  'Cash'
];

const VENDOR_EXPENSE_CATEGORIES: ExpenseCategory[] = [
  'Materials',
  'Labour',
  'Carpentry',
  'Painting',
  'Electrical',
  'Plumbing',
  'Civil Work',
  'Furniture',
  'Lighting',
  'Decor',
  'Transport',
  'Miscellaneous',
  'Other'
];

export const RecordPaymentModal: React.FC<RecordPaymentModalProps> = ({
  isOpen,
  onClose,
  projectId,
  defaultObligationId,
  defaultType = 'client'
}) => {
  const {
    clientPayments,
    addPaymentTransaction,
    addClientPayment,
    addExpense,
    vendors,
    projects
  } = useApp();

  const currentProject = projects.find(p => p.id === projectId);
  const projectPayments = clientPayments.filter(
    p => p.project_id === projectId || (p as any).projectId === projectId
  );

  // Mode: 'client' (Money In) vs 'vendor' (Money Out)
  const [paymentType, setPaymentType] = useState<'client' | 'vendor'>(defaultType);

  // Common Fields
  const [amount, setAmount] = useState<string>('');
  const [paymentDate, setPaymentDate] = useState<string>(
    new Date().toISOString().split('T')[0]
  );
  const [paymentMethod, setPaymentMethod] = useState<string>('Bank Transfer / NEFT / RTGS');
  const [referenceNumber, setReferenceNumber] = useState<string>('');

  // Client Specific Fields
  const [obligationId, setObligationId] = useState<string>('');
  const [customStageTitle, setCustomStageTitle] = useState<string>('Advance Payment');

  // Vendor Specific Fields
  const [vendorName, setVendorName] = useState<string>('');
  const [expenseCategory, setExpenseCategory] = useState<ExpenseCategory>('Materials');
  const [expenseTitle, setExpenseTitle] = useState<string>('');

  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setPaymentType(defaultType);
      setPaymentDate(new Date().toISOString().split('T')[0]);
      setPaymentMethod('Bank Transfer / NEFT / RTGS');
      setReferenceNumber('');
      setError(null);

      // Initialize client obligation
      if (defaultObligationId && projectPayments.some(p => p.id === defaultObligationId)) {
        setObligationId(defaultObligationId);
        const sel = projectPayments.find(p => p.id === defaultObligationId);
        if (sel) {
          const balance = Math.max(0, Number(sel.amount || 0) - Number(sel.paid_amount || 0));
          setAmount(balance > 0 ? balance.toString() : '');
        }
      } else if (projectPayments.length > 0) {
        const pending = projectPayments.find(p => {
          const bal = Math.max(0, Number(p.amount || 0) - Number(p.paid_amount || 0));
          return bal > 0;
        }) || projectPayments[0];
        setObligationId(pending.id);
        const bal = Math.max(0, Number(pending.amount || 0) - Number(pending.paid_amount || 0));
        setAmount(bal > 0 ? bal.toString() : '');
      } else {
        setObligationId('__new__');
        setAmount('');
      }

      // Initialize vendor defaults
      if (vendors.length > 0) {
        setVendorName(vendors[0].name);
      } else {
        setVendorName('');
      }
      setExpenseCategory('Materials');
      setExpenseTitle('');
    }
  }, [isOpen, defaultObligationId, defaultType, projectId, projectPayments.length]);

  const selectedObligation = projectPayments.find(p => p.id === obligationId);
  const obligationAmount = selectedObligation ? Number(selectedObligation.amount || 0) : 0;
  const currentPaid = selectedObligation ? Number(selectedObligation.paid_amount || 0) : 0;
  const currentBalance = Math.max(0, obligationAmount - currentPaid);
  const numAmount = Number(amount) || 0;

  const handleObligationChange = (newId: string) => {
    setObligationId(newId);
    if (newId === '__new__') {
      setAmount('');
    } else {
      const found = projectPayments.find(p => p.id === newId);
      if (found) {
        const bal = Math.max(0, Number(found.amount || 0) - Number(found.paid_amount || 0));
        setAmount(bal > 0 ? bal.toString() : '');
      }
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (numAmount <= 0) {
      setError('Please enter a valid amount greater than ₹0.');
      return;
    }

    if (!paymentDate) {
      setError('Please select a payment date.');
      return;
    }

    setLoading(true);
    try {
      if (paymentType === 'client') {
        // CLIENT RECEIPT / MONEY IN
        let targetObligationId = obligationId;
        let targetTitle = selectedObligation?.title || customStageTitle;

        if (obligationId === '__new__' || projectPayments.length === 0) {
          const created = await addClientPayment({
            project_id: projectId,
            client_id: (currentProject as any)?.client_id || (currentProject as any)?.clientId,
            title: customStageTitle.trim() || 'Advance Payment',
            amount: numAmount,
            due_date: paymentDate,
            paid_amount: numAmount,
            paid_date: paymentDate,
            status: 'Paid',
            payment_method: paymentMethod,
            payment_reference: referenceNumber.trim() || undefined
          });
          targetObligationId = created.id;
          targetTitle = created.title;
        }

        await addPaymentTransaction({
          project_id: projectId,
          obligation_id: targetObligationId,
          obligation_title: targetTitle,
          amount: numAmount,
          payment_date: paymentDate,
          payment_method: paymentMethod,
          reference_number: referenceNumber.trim() || undefined
        });
      } else {
        // VENDOR EXPENSE / MONEY OUT
        const finalVendor = vendorName.trim() || 'Site Supplier';
        const finalTitle = expenseTitle.trim() || `${finalVendor} Payment`;

        await addExpense({
          projectId: projectId,
          projectName: currentProject?.name || 'Project',
          title: finalTitle,
          category: expenseCategory,
          vendor: finalVendor,
          date: paymentDate,
          amount: numAmount,
          paymentStatus: 'Paid',
          paidAmount: numAmount,
          notes: referenceNumber.trim() ? `Mode: ${paymentMethod} | Ref: ${referenceNumber.trim()}` : `Mode: ${paymentMethod}`
        });
      }

      onClose();
    } catch (err: any) {
      setError(err?.message || 'Failed to record payment transaction.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title="Record Payment"
      subtitle={currentProject ? `Project: ${currentProject.name}` : undefined}
      maxWidth="md"
    >
      <form onSubmit={handleSubmit} className="space-y-3.5">
        {error && (
          <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-rose-700 text-xs flex items-center gap-2">
            <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
            <span>{error}</span>
          </div>
        )}

        {/* ── 1. SEGMENTED TOGGLE (CLIENT VS VENDOR) ── */}
        <div className="grid grid-cols-2 gap-2 p-1 bg-slate-100 rounded-xl">
          <button
            type="button"
            onClick={() => setPaymentType('client')}
            className={`py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              paymentType === 'client'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowDownLeft className="w-4 h-4" />
            <span>From Client (Money In)</span>
          </button>

          <button
            type="button"
            onClick={() => setPaymentType('vendor')}
            className={`py-2 px-3 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5 cursor-pointer ${
              paymentType === 'vendor'
                ? 'bg-amber-600 text-white shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <ArrowUpRight className="w-4 h-4" />
            <span>To Vendor (Money Out)</span>
          </button>
        </div>

        {/* ── 2. CONDITIONAL CONTEXT FIELDS ── */}
        {paymentType === 'client' ? (
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Payment Stage / Milestone
            </label>
            <select
              value={obligationId}
              onChange={(e) => handleObligationChange(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:outline-none focus:ring-2 focus:ring-emerald-500"
            >
              {projectPayments.map((p) => {
                const bal = Math.max(0, Number(p.amount || 0) - Number(p.paid_amount || 0));
                const statusLabel =
                  bal <= 0
                    ? 'Fully Paid'
                    : p.paid_amount > 0
                    ? `Due: ${formatINR(bal)}`
                    : `Due: ${formatINR(bal)}`;
                return (
                  <option key={p.id} value={p.id}>
                    {p.title} • {formatINR(p.amount)} ({statusLabel})
                  </option>
                );
              })}
              <option value="__new__">Advance / Ad-hoc Payment</option>
            </select>

            {obligationId === '__new__' && (
              <input
                type="text"
                value={customStageTitle}
                onChange={(e) => setCustomStageTitle(e.target.value)}
                placeholder="Description (e.g. Booking Advance, Token)"
                className="w-full mt-2 px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium focus:ring-2 focus:ring-emerald-500 focus:outline-none"
              />
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Vendor / Payee Name <span className="text-rose-500">*</span>
              </label>
              <input
                type="text"
                list="vendor-suggestions"
                value={vendorName}
                onChange={(e) => setVendorName(e.target.value)}
                placeholder="e.g. Century Ply, Sharma Contractor"
                className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
                required
              />
              <datalist id="vendor-suggestions">
                {vendors.map(v => (
                  <option key={v.id} value={v.name} />
                ))}
              </datalist>
            </div>

            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1">
                Category
              </label>
              <select
                value={expenseCategory}
                onChange={(e) => setExpenseCategory(e.target.value as ExpenseCategory)}
                className="w-full px-3 py-2 rounded-xl border border-slate-200 bg-white text-xs font-semibold text-slate-900 focus:ring-2 focus:ring-amber-500 focus:outline-none"
              >
                {VENDOR_EXPENSE_CATEGORIES.map(cat => (
                  <option key={cat} value={cat}>{cat}</option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* ── 3. AMOUNT & PAYMENT DATE ── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <div className="flex items-center justify-between mb-1">
              <label className="block text-xs font-bold text-slate-700">
                Amount (₹) <span className="text-rose-500">*</span>
              </label>
              {paymentType === 'client' && selectedObligation && currentBalance > 0 && numAmount !== currentBalance && (
                <button
                  type="button"
                  onClick={() => setAmount(currentBalance.toString())}
                  className="text-[11px] font-bold text-emerald-600 hover:text-emerald-700 underline cursor-pointer"
                >
                  Pay Due ({formatINR(currentBalance)})
                </button>
              )}
            </div>
            <div className="relative">
              <span className="absolute left-3 top-2 text-slate-400 font-bold text-xs">₹</span>
              <input
                type="number"
                min="1"
                step="any"
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                placeholder="50000"
                className="w-full pl-7 pr-3 py-2 rounded-xl border border-slate-200 text-sm font-extrabold text-slate-900 focus:ring-2 focus:ring-brand-500 focus:outline-none"
                required
                autoFocus
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Payment Date <span className="text-rose-500">*</span>
            </label>
            <input
              type="date"
              value={paymentDate}
              onChange={(e) => setPaymentDate(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-900 focus:ring-2 focus:ring-brand-500 focus:outline-none"
              required
            />
          </div>
        </div>

        {/* ── 4. PAYMENT METHOD & REFERENCE NUMBER ── */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              Payment Method
            </label>
            <select
              value={paymentMethod}
              onChange={(e) => setPaymentMethod(e.target.value)}
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-900 bg-white focus:ring-2 focus:ring-brand-500 focus:outline-none"
            >
              {PAYMENT_METHODS.map((m) => (
                <option key={m} value={m}>{m}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1">
              {paymentType === 'client' ? 'UTR / Ref / Cheque No.' : 'Bill No. / UTR Ref'}
            </label>
            <input
              type="text"
              value={referenceNumber}
              onChange={(e) => setReferenceNumber(e.target.value)}
              placeholder="Optional reference"
              className="w-full px-3 py-2 rounded-xl border border-slate-200 text-xs font-medium text-slate-900 focus:ring-2 focus:ring-brand-500 focus:outline-none"
            />
          </div>
        </div>

        {/* ── 5. ACTION BUTTONS (NO "+" TEXT) ── */}
        <div className="pt-2 flex items-center justify-end gap-2 border-t border-slate-100">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 rounded-xl border border-slate-200 text-slate-600 hover:bg-slate-50 text-xs font-bold transition-all cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className={`px-5 py-2 rounded-xl text-white text-xs font-bold shadow-sm transition-all flex items-center gap-1.5 cursor-pointer disabled:opacity-50 ${
              paymentType === 'client'
                ? 'bg-emerald-600 hover:bg-emerald-700'
                : 'bg-amber-600 hover:bg-amber-700'
            }`}
          >
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {loading
                ? 'Saving...'
                : paymentType === 'client'
                ? 'Record Client Receipt'
                : 'Record Vendor Payment'}
            </span>
          </button>
        </div>
      </form>
    </Modal>
  );
};
