// ==============================================================================
// APNI ESTATE INTERIORS - MATERIAL MODAL (ADD / EDIT MATERIAL)
// ==============================================================================

import React, { useState, useEffect } from 'react';
import { Modal } from '../common/Modal';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';
import { Material, Room } from '../../types';
import { Package, Layers, FileText, AlertTriangle, Hash, IndianRupee, Building2 } from 'lucide-react';
import { formatINR } from '../../utils/formatters';

interface MaterialModalProps {
  isOpen: boolean;
  onClose: () => void;
  projectId: string;
  rooms?: Room[];
  materialToEdit?: Material | null;
}

const COMMON_CATEGORIES = [
  'Plywood & Boards',
  'Laminates & Veneer',
  'Paints & Primers',
  'Electrical & Wire',
  'Hardware & Fittings',
  'Tiles & Stone',
  'Sanitary & Plumbing',
  'Glass & Mirrors',
  'Adhesives & Chemicals',
  'Fabric & Upholstery',
  'Civil Materials',
  'Other'
];

const COMMON_UNITS = [
  'Sheets',
  'Pcs',
  'Litres',
  'Sq Ft',
  'Running Ft',
  'Bags',
  'Boxes',
  'Rolls',
  'Kg',
  'Meters'
];

export const MaterialModal: React.FC<MaterialModalProps> = ({
  isOpen,
  onClose,
  projectId,
  rooms = [],
  materialToEdit
}) => {
  const { addMaterial, updateMaterial, vendors } = useApp();
  const { profile, currentUser } = useAuth();
  const isEdit = Boolean(materialToEdit);
  const role = profile?.role || currentUser?.role || 'owner';
  const canEditPricing = ['owner', 'admin', 'designer'].includes(role);

  const [name, setName] = useState('');
  const [category, setCategory] = useState('Plywood & Boards');
  const [unit, setUnit] = useState('Sheets');
  const [roomId, setRoomId] = useState('');
  const [quantityRequired, setQuantityRequired] = useState('');
  const [quantityOrdered, setQuantityOrdered] = useState('');
  const [estimatedRate, setEstimatedRate] = useState('');
  const [actualRate, setActualRate] = useState('');
  const [supplier, setSupplier] = useState('');
  const [deliveryStatus, setDeliveryStatus] = useState<'Required' | 'Ordered' | 'Pending' | 'Partially Received' | 'Received'>('Pending');
  const [minimumStock, setMinimumStock] = useState('');
  const [initialQuantity, setInitialQuantity] = useState('');
  const [notes, setNotes] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  useEffect(() => {
    if (materialToEdit) {
      setName(materialToEdit.name || '');
      setCategory(materialToEdit.category || 'Plywood & Boards');
      setUnit(materialToEdit.unit || 'Sheets');
      setRoomId(materialToEdit.room_id || '');
      setQuantityRequired(materialToEdit.quantity_required ? String(materialToEdit.quantity_required) : '');
      setQuantityOrdered(materialToEdit.quantity_ordered ? String(materialToEdit.quantity_ordered) : '');
      setEstimatedRate(materialToEdit.estimated_rate ? String(materialToEdit.estimated_rate) : '');
      setActualRate(materialToEdit.actual_rate != null ? String(materialToEdit.actual_rate) : '');
      setSupplier(materialToEdit.supplier || '');
      setDeliveryStatus(materialToEdit.delivery_status || 'Pending');
      setMinimumStock(materialToEdit.minimum_stock ? String(materialToEdit.minimum_stock) : '');
      setInitialQuantity('');
      setNotes(materialToEdit.notes || '');
    } else {
      setName('');
      setCategory('Plywood & Boards');
      setUnit('Sheets');
      setRoomId('');
      setQuantityRequired('');
      setQuantityOrdered('');
      setEstimatedRate('');
      setActualRate('');
      setSupplier('');
      setDeliveryStatus('Required');
      setMinimumStock('');
      setInitialQuantity('0');
      setNotes('');
    }
    setErrorMessage(null);
  }, [materialToEdit, isOpen]);

  const numReq = Math.max(0, Number(quantityRequired) || 0);
  const numOrd = Math.max(0, Number(quantityOrdered) || 0);
  const numEstRate = Math.max(0, Number(estimatedRate) || 0);
  const hasActualRate = actualRate.trim() !== '' && Number(actualRate) >= 0;
  const numActRate = hasActualRate ? Number(actualRate) : undefined;
  const basisQty = numOrd > 0 ? numOrd : numReq;
  const totalEstimatedCost = basisQty * numEstRate;
  const totalActualCost = numActRate !== undefined ? basisQty * numActRate : undefined;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMessage(null);

    if (!name.trim()) {
      setErrorMessage('Material name is required.');
      return;
    }
    if (numEstRate < 0 || (numActRate !== undefined && numActRate < 0)) {
      setErrorMessage('Material unit prices cannot be negative.');
      return;
    }

    setLoading(true);
    try {
      if (isEdit && materialToEdit) {
        await updateMaterial(materialToEdit.id, {
          name: name.trim(),
          category,
          unit,
          room_id: roomId || undefined,
          quantity_required: numReq,
          quantity_ordered: numOrd,
          ...(canEditPricing ? { estimated_rate: numEstRate, actual_rate: numActRate } : {}),
          supplier: supplier.trim() || undefined,
          delivery_status: deliveryStatus,
          minimum_stock: Number(minimumStock) || 0,
          notes: notes.trim() || undefined
        });
      } else {
        await addMaterial({
          project_id: projectId,
          room_id: roomId || undefined,
          name: name.trim(),
          category,
          unit,
          quantity_required: numReq,
          quantity_ordered: numOrd,
          estimated_rate: canEditPricing ? numEstRate : 0,
          actual_rate: canEditPricing ? numActRate : undefined,
          supplier: supplier.trim() || undefined,
          delivery_status: deliveryStatus,
          minimum_stock: Number(minimumStock) || 0,
          initial_quantity: Number(initialQuantity) || 0,
          notes: notes.trim() || undefined
        });
      }
      onClose();
    } catch (err: any) {
      setErrorMessage(err.message || 'Failed to save material.');
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      title={isEdit ? 'Edit Material & Pricing' : 'Add Material & Pricing'}
      maxWidth="lg"
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMessage && (
          <div className="p-3 bg-rose-50 border border-rose-200 rounded-xl text-rose-700 text-xs font-medium flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
            Material Name <span className="text-rose-500">*</span>
          </label>
          <div className="relative">
            <Package className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="e.g. Commercial Plywood 18mm, Asian Paints Royal"
              required
              className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#111827] placeholder-slate-400 focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Category
            </label>
            <select
              value={category}
              onChange={(e) => setCategory(e.target.value)}
              className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl px-3 py-2.5 text-sm text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
            >
              {COMMON_CATEGORIES.map(cat => (
                <option key={cat} value={cat}>{cat}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Unit
            </label>
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value)}
              className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl px-3 py-2.5 text-sm text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
            >
              {COMMON_UNITS.map(u => (
                <option key={u} value={u}>{u}</option>
              ))}
            </select>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Status
            </label>
            <select
              value={deliveryStatus}
              onChange={(e) => setDeliveryStatus(e.target.value as any)}
              className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl px-3 py-2.5 text-sm text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
            >
              <option value="Required">Required</option>
              <option value="Ordered">Ordered</option>
              <option value="Pending">Pending</option>
              <option value="Partially Received">Partially Received</option>
              <option value="Received">Received</option>
            </select>
          </div>
        </div>

        {/* Quantities & Configurable Pricing */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Qty Required
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={quantityRequired}
              onChange={(e) => setQuantityRequired(e.target.value)}
              placeholder="0"
              className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl px-3 py-2.5 text-sm font-semibold text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Qty Ordered
            </label>
            <input
              type="number"
              min="0"
              step="any"
              value={quantityOrdered}
              onChange={(e) => setQuantityOrdered(e.target.value)}
              placeholder="0"
              className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl px-3 py-2.5 text-sm font-semibold text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
            />
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Est. Price (₹/{unit})
            </label>
            <div className="relative">
              <IndianRupee className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="number"
                min="0"
                step="any"
                disabled={!canEditPricing}
                value={estimatedRate}
                onChange={(e) => setEstimatedRate(e.target.value)}
                placeholder="0"
                className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl pl-8 pr-2.5 py-2.5 text-sm font-semibold text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8] disabled:opacity-60"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Actual Price (₹/{unit})
            </label>
            <div className="relative">
              <IndianRupee className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="number"
                min="0"
                step="any"
                disabled={!canEditPricing}
                value={actualRate}
                onChange={(e) => setActualRate(e.target.value)}
                placeholder="Optional"
                className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl pl-8 pr-2.5 py-2.5 text-sm font-semibold text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8] disabled:opacity-60"
              />
            </div>
          </div>
        </div>

        {/* Auto-calculated Total Cost Bar */}
        {(totalEstimatedCost > 0 || (totalActualCost !== undefined && totalActualCost > 0)) && (
          <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-xl flex flex-wrap items-center justify-between gap-3 text-xs">
            <div>
              <span className="text-slate-600 font-medium">Estimated Material Cost ({basisQty} {unit}): </span>
              <span className="font-bold text-[#111827] tabular-nums">{formatINR(totalEstimatedCost)}</span>
            </div>
            {totalActualCost !== undefined && (
              <div>
                <span className="text-slate-600 font-medium">Actual Material Cost: </span>
                <span className="font-bold text-[#1D4ED8] tabular-nums">{formatINR(totalActualCost)}</span>
              </div>
            )}
          </div>
        )}

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Supplier / Vendor (Optional)
            </label>
            <div className="relative">
              <Building2 className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                list="material-vendors-list"
                value={supplier}
                onChange={(e) => setSupplier(e.target.value)}
                placeholder="e.g. Bharat Timber & Ply"
                className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
              />
              <datalist id="material-vendors-list">
                {vendors.map((v) => (
                  <option key={v.id} value={v.name} />
                ))}
              </datalist>
            </div>
          </div>

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Assigned Room (Optional)
            </label>
            <div className="relative">
              <Layers className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <select
                value={roomId}
                onChange={(e) => setRoomId(e.target.value)}
                className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
              >
                <option value="">General Site / Unassigned</option>
                {rooms.map(r => (
                  <option key={r.id} value={r.id}>{r.name}</option>
                ))}
              </select>
            </div>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {!isEdit && (
            <div>
              <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
                Opening Stock ({unit})
              </label>
              <div className="relative">
                <Hash className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="number"
                  min="0"
                  step="any"
                  value={initialQuantity}
                  onChange={(e) => setInitialQuantity(e.target.value)}
                  placeholder="0"
                  className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
              Low Stock Alert Level ({unit})
            </label>
            <div className="relative">
              <AlertTriangle className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="number"
                min="0"
                step="any"
                value={minimumStock}
                onChange={(e) => setMinimumStock(e.target.value)}
                placeholder="e.g. 5"
                className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl pl-10 pr-4 py-2.5 text-sm text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8]"
              />
            </div>
          </div>
        </div>

        <div>
          <label className="block text-xs font-bold text-slate-700 mb-1.5 uppercase tracking-wider">
            Notes / Brand / Specifications
          </label>
          <div className="relative">
            <FileText className="w-4 h-4 text-slate-400 absolute left-3.5 top-3" />
            <textarea
              rows={2}
              value={notes}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="e.g. Century Club Prime 710 BWP, Shade code #8241"
              className="w-full bg-slate-50 border border-[#E5E7EB] rounded-xl pl-10 pr-4 py-2 text-sm text-[#111827] focus:bg-white focus:outline-none focus:border-[#1D4ED8] resize-none"
            />
          </div>
        </div>

        <div className="flex items-center justify-end gap-3 pt-4 border-t border-[#E5E7EB]">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-2 text-sm font-semibold text-slate-600 hover:text-slate-900 transition-colors cursor-pointer"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={loading}
            className="px-5 py-2.5 bg-[#1D4ED8] hover:bg-[#1E40AF] text-white font-semibold text-sm rounded-xl shadow-sm transition-all disabled:opacity-50 cursor-pointer"
          >
            {loading ? 'Saving...' : isEdit ? 'Update Material' : 'Add Material'}
          </button>
        </div>
      </form>
    </Modal>
  );
};
