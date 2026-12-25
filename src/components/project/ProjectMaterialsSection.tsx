// ==============================================================================
// APNI ESTATE INTERIORS - PROJECT MATERIAL MANAGEMENT & INVENTORY SECTION
// Complete Inventory: Procured (IN), Consumed (OUT), Available (Balance) & Importer
// ==============================================================================

import React, { useEffect, useState } from 'react';
import {
  Package,
  UploadCloud,
  Search,
  CheckCircle2,
  AlertTriangle,
  History,
  Edit2,
  Trash2,
  ArrowDownLeft,
  ArrowUpRight,
  IndianRupee
} from 'lucide-react';
import { Material, MaterialTransaction, MaterialWastage, Room } from '../../types';
import { formatINR } from '../../utils/formatters';
import { EmptyState } from '../common/EmptyState';
import { materialService } from '../../services/materialService';
import { wastageService } from '../../services/wastageService';
import { useApp } from '../../context/AppContext';
import { useAuth } from '../../context/AuthContext';

const WASTAGE_STORAGE_KEY = 'apni_estate_demo_material_wastage';

function loadDemoWastageRows(projectId: string): MaterialWastage[] {
  try {
    const raw = localStorage.getItem(WASTAGE_STORAGE_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed.filter((r: MaterialWastage) => r.project_id === projectId) : [];
  } catch {
    return [];
  }
}

interface ProjectMaterialsSectionProps {
  projectId: string;
  materials: Material[];
  materialTransactions: MaterialTransaction[];
  rooms: Room[];
  onOpenAddMaterial: () => void;
  onOpenImportMaterials: () => void;
  onOpenReceiveStock: (material: Material) => void;
  onOpenLogConsumption?: (material: Material) => void;
  onOpenStockHistory: (material: Material) => void;
  onEditMaterial: (material: Material) => void;
  onDeleteMaterial: (material: Material) => void;
}

const COMMON_CATEGORIES = [
  'All',
  'Plywood & Boards',
  'Laminates & Veneer',
  'Hardware & Fittings',
  'Paints & Primers',
  'Electrical & Wire',
  'Tiles & Stone',
  'Sanitary & Plumbing',
  'Glass & Mirrors',
  'Civil Materials',
  'Other'
];

export const ProjectMaterialsSection: React.FC<ProjectMaterialsSectionProps> = ({
  projectId,
  materials,
  materialTransactions,
  onOpenAddMaterial,
  onOpenImportMaterials,
  onOpenReceiveStock,
  onOpenLogConsumption,
  onOpenStockHistory,
  onEditMaterial,
  onDeleteMaterial
}) => {
  const { recordMaterialWastage } = useApp();
  const { isDemoMode, profile, currentUser } = useAuth();
  const [subTab, setSubTab] = useState<'inventory' | 'wastage'>('inventory');
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState('All');

  // Wastage tracking state (folded from Site Controls)
  const [wastageLogs, setWastageLogs] = useState<MaterialWastage[]>([]);
  const [wastageMaterialId, setWastageMaterialId] = useState('');
  const [wastageQty, setWastageQty] = useState('');
  const [wastageDate, setWastageDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [wastageReason, setWastageReason] = useState('');
  const [wastageWorking, setWastageWorking] = useState(false);
  const [wastageError, setWastageError] = useState('');
  const [wastageNotice, setWastageNotice] = useState('');

  const role = profile?.role || currentUser?.role || 'owner';
  const canRecordWastage = ['owner', 'admin', 'supervisor'].includes(role);

  useEffect(() => {
    let active = true;
    if (isDemoMode) {
      setWastageLogs(loadDemoWastageRows(projectId));
      return () => { active = false; };
    }
    wastageService.getWastage(projectId)
      .then((rows) => { if (active) setWastageLogs(rows); })
      .catch(() => { if (active) setWastageLogs([]); });
    return () => { active = false; };
  }, [projectId, isDemoMode]);

  const selectedWastageMat = materials.find((m) => m.id === wastageMaterialId) || materials[0];
  const selectedWastageStock = selectedWastageMat
    ? materialService.calculateStock(selectedWastageMat.id, materialTransactions, selectedWastageMat.minimum_stock).available
    : 0;

  const handleRecordWastage = async (e: React.FormEvent) => {
    e.preventDefault();
    setWastageError('');
    setWastageNotice('');
    if (!selectedWastageMat) {
      setWastageError('Select a material to record wastage.');
      return;
    }
    const qty = Number(wastageQty);
    if (!Number.isFinite(qty) || qty <= 0 || qty > selectedWastageStock) {
      setWastageError(`Enter a valid quantity up to ${selectedWastageStock} ${selectedWastageMat.unit}.`);
      return;
    }
    if (!wastageReason.trim()) {
      setWastageError('Please specify a reason for material wastage.');
      return;
    }
    setWastageWorking(true);
    try {
      const created = await recordMaterialWastage({
        materialId: selectedWastageMat.id,
        quantity: qty,
        reason: wastageReason.trim(),
        wastageDate
      });
      const hydrated: MaterialWastage = {
        ...created,
        material_name: selectedWastageMat.name,
        material_unit: selectedWastageMat.unit
      };
      if (isDemoMode) {
        try {
          const raw = localStorage.getItem(WASTAGE_STORAGE_KEY);
          const all: MaterialWastage[] = raw ? JSON.parse(raw) : [];
          localStorage.setItem(WASTAGE_STORAGE_KEY, JSON.stringify([hydrated, ...all.filter((x) => x.id !== hydrated.id)]));
        } catch {
          // ignore localStorage write errors
        }
      }
      setWastageLogs((prev) => [hydrated, ...prev]);
      setWastageQty('');
      setWastageReason('');
      setWastageNotice('Wastage recorded and deducted from on-hand stock.');
    } catch (err: any) {
      setWastageError(err?.message || 'Failed to record material wastage.');
    } finally {
      setWastageWorking(false);
    }
  };

  // Inventory & Cost Totals across project materials and transactions
  let totalProcuredUnits = 0;
  let totalConsumedUnits = 0;
  let lowStockCount = 0;

  materials.forEach(m => {
    const stock = materialService.calculateStock(m.id, materialTransactions, m.minimum_stock);
    const inQty = stock.total_in > 0 ? stock.total_in : Number(m.quantity_received || 0);
    totalProcuredUnits += inQty;
    totalConsumedUnits += stock.total_out;
    if (stock.is_low_stock || (stock.available === 0 && inQty > 0)) {
      lowStockCount++;
    }
  });

  const totalAvailableUnits = Math.max(0, totalProcuredUnits - totalConsumedUnits);

  const filteredMaterials = materials.filter(m => {
    if (selectedCategory !== 'All' && m.category !== selectedCategory) return false;
    if (searchQuery) {
      const q = searchQuery.toLowerCase();
      return (
        m.name.toLowerCase().includes(q) ||
        (m.category && m.category.toLowerCase().includes(q)) ||
        (m.supplier && m.supplier.toLowerCase().includes(q)) ||
        (m.notes && m.notes.toLowerCase().includes(q)) ||
        (m.unit && m.unit.toLowerCase().includes(q))
      );
    }
    return true;
  });

  const totalEstimatedCost = materials.reduce((sum, m) => {
    const qty = Number(m.quantity_required ?? m.quantity_ordered ?? 0);
    const rate = Number(m.estimated_rate ?? 0);
    return sum + (qty * rate);
  }, 0);

  const totalActualCost = materials.reduce((sum, m) => {
    const stock = materialService.calculateStock(m.id, materialTransactions, m.minimum_stock);
    const txInCost = materialTransactions
      .filter((t) => t.material_id === m.id && t.transaction_type === 'in' && t.total_cost != null)
      .reduce((s, t) => s + Number(t.total_cost || 0), 0);
    if (txInCost > 0) return sum + txInCost;
    const basisQty = Number(m.quantity_received || stock.total_in || m.quantity_ordered || 0);
    const rate = Number(m.actual_rate ?? m.estimated_rate ?? 0);
    return sum + (basisQty * rate);
  }, 0);

  return (
    <div className="space-y-6">
      {/* ── 1. MATERIAL COST & INVENTORY KPI CARDS ── */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
              Est. Material Budget
            </span>
            <span className="w-6 h-6 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
              <IndianRupee className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-slate-900 mt-2 tabular-nums">
            {formatINR(totalEstimatedCost)}
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">{materials.length} tracked materials</span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-emerald-700">
              Actual Material Cost
            </span>
            <span className="w-6 h-6 rounded-lg bg-emerald-50 text-emerald-700 flex items-center justify-center">
              <ArrowDownLeft className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-emerald-700 mt-2 tabular-nums">
            {formatINR(totalActualCost)}
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">
            {totalProcuredUnits.toLocaleString()} units received IN
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-blue-700">
              Available Stock (Left)
            </span>
            <span className="w-6 h-6 rounded-lg bg-blue-50 text-blue-700 flex items-center justify-center">
              <Package className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-blue-600 mt-2 tabular-nums">
            {totalAvailableUnits.toLocaleString()} <span className="text-xs font-semibold text-slate-400">units</span>
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">
            {totalConsumedUnits.toLocaleString()} consumed on site
          </span>
        </div>

        <div className="bg-white rounded-2xl border border-slate-200/90 p-4 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-bold uppercase tracking-wider text-rose-700">
              Low Stock &amp; Wastage
            </span>
            <span className="w-6 h-6 rounded-lg bg-rose-50 text-rose-700 flex items-center justify-center">
              <AlertTriangle className="w-3.5 h-3.5" />
            </span>
          </div>
          <div className="text-xl font-extrabold font-display text-rose-600 mt-2 tabular-nums">
            {lowStockCount} <span className="text-xs font-semibold text-slate-400">alerts</span>
          </div>
          <span className="text-[11px] text-slate-400 block mt-1">
            {wastageLogs.length} wastage {wastageLogs.length === 1 ? 'entry' : 'entries'}
          </span>
        </div>
      </div>

      {/* ── 2. SUB-TABS & ACTIONS HEADER ── */}
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-3 bg-white p-3.5 rounded-2xl border border-slate-200/90 shadow-xs">
        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex bg-slate-100 p-0.5 rounded-xl border border-slate-200">
            <button
              type="button"
              onClick={() => setSubTab('inventory')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                subTab === 'inventory' ? 'bg-white text-[#1D4ED8] shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Inventory &amp; Pricing ({materials.length})
            </button>
            <button
              type="button"
              onClick={() => setSubTab('wastage')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition-colors cursor-pointer ${
                subTab === 'wastage' ? 'bg-white text-amber-700 shadow-xs' : 'text-slate-600 hover:text-slate-900'
              }`}
            >
              Wastage Log ({wastageLogs.length})
            </button>
          </div>

          {subTab === 'inventory' && (
            <>
              <div className="relative flex-1 sm:w-52">
                <Search className="w-3.5 h-3.5 absolute left-3 top-2.5 text-slate-400" />
                <input
                  type="text"
                  placeholder="Search material or supplier..."
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="w-full pl-8 pr-3 py-1.5 rounded-xl border border-slate-200 text-xs font-medium text-slate-900 focus:ring-2 focus:ring-brand-500 focus:outline-none bg-slate-50/60"
                />
              </div>

              <select
                value={selectedCategory}
                onChange={(e) => setSelectedCategory(e.target.value)}
                className="px-3 py-1.5 rounded-xl border border-slate-200 text-xs font-semibold text-slate-700 bg-slate-50/60 focus:ring-2 focus:ring-brand-500"
              >
                {COMMON_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{c === 'All' ? 'All Categories' : c}</option>
                ))}
              </select>
            </>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenImportMaterials}
            className="px-3.5 py-2 rounded-xl bg-gradient-to-r from-brand-600 to-indigo-600 hover:from-brand-500 hover:to-indigo-500 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
            title="Import material lists directly from Excel spreadsheets or PDF estimate quotation documents"
          >
            <UploadCloud className="w-4 h-4 text-brand-200" />
            <span>Import PDF / Excel</span>
          </button>

          <button
            type="button"
            onClick={onOpenAddMaterial}
            className="px-3.5 py-2 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-xs font-bold shadow-xs transition-all flex items-center gap-1.5 cursor-pointer"
          >
            <Package className="w-4 h-4 text-emerald-400" />
            <span>Add Material</span>
          </button>
        </div>
      </div>

      {/* ── 3. SUB-TAB VIEW ── */}
      {subTab === 'wastage' ? (
        <div className="grid gap-5 xl:grid-cols-[minmax(280px,0.85fr)_minmax(0,1.4fr)]">
          <section className="h-fit rounded-2xl border border-slate-200 bg-white p-4 shadow-xs sm:p-5 space-y-3">
            <div className="flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-600" />
              <h3 className="text-sm font-bold text-slate-900">Record Material Wastage</h3>
            </div>
            {(wastageError || wastageNotice) && (
              <p className={`rounded-xl border px-3 py-2 text-xs font-medium ${
                wastageError ? 'border-rose-200 bg-rose-50 text-rose-700' : 'border-emerald-200 bg-emerald-50 text-emerald-700'
              }`}>
                {wastageError || wastageNotice}
              </p>
            )}
            <form onSubmit={handleRecordWastage} className="space-y-3">
              <label className="block text-xs font-bold text-slate-700">
                Material
                <select
                  required
                  value={selectedWastageMat?.id || ''}
                  onChange={(e) => setWastageMaterialId(e.target.value)}
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-semibold"
                >
                  {materials.length === 0 && <option value="">No project materials available</option>}
                  {materials.map((m) => {
                    const avail = materialService.calculateStock(m.id, materialTransactions, m.minimum_stock).available;
                    return (
                      <option key={m.id} value={m.id}>
                        {m.name} ({avail} {m.unit} on hand)
                      </option>
                    );
                  })}
                </select>
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="text-xs font-bold text-slate-700">
                  Quantity ({selectedWastageMat?.unit || 'units'})
                  <input
                    type="number"
                    required
                    min="0.01"
                    step="any"
                    max={selectedWastageStock}
                    value={wastageQty}
                    onChange={(e) => setWastageQty(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  />
                </label>
                <label className="text-xs font-bold text-slate-700">
                  Date
                  <input
                    type="date"
                    required
                    value={wastageDate}
                    onChange={(e) => setWastageDate(e.target.value)}
                    className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs"
                  />
                </label>
              </div>

              <label className="block text-xs font-bold text-slate-700">
                Reason / Site Note
                <textarea
                  rows={2}
                  required
                  value={wastageReason}
                  onChange={(e) => setWastageReason(e.target.value)}
                  placeholder="e.g. Tile breakage during cutting"
                  className="mt-1 w-full rounded-xl border border-slate-200 bg-slate-50 px-3 py-2 text-xs font-normal"
                />
              </label>

              <button
                type="submit"
                disabled={wastageWorking || !selectedWastageMat || !canRecordWastage}
                className="w-full py-2.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition-colors disabled:opacity-50 cursor-pointer"
              >
                {wastageWorking ? 'Recording...' : 'Record Wastage & Deduct Stock'}
              </button>
              {!canRecordWastage && (
                <p className="text-[11px] text-amber-700">Only owners, admins, or supervisors can record wastage.</p>
              )}
            </form>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white shadow-xs overflow-hidden">
            <div className="px-4 py-3 border-b border-slate-100 flex items-center justify-between">
              <h3 className="text-sm font-bold text-slate-900">Wastage &amp; Damage History</h3>
              <span className="text-xs text-slate-500">{wastageLogs.length} records</span>
            </div>
            {wastageLogs.length === 0 ? (
              <p className="p-6 text-xs text-slate-500 text-center">No wastage logs recorded for this project yet.</p>
            ) : (
              <ul className="divide-y divide-slate-100">
                {wastageLogs.map((item) => (
                  <li key={item.id} className="p-4 flex items-start justify-between gap-3">
                    <div>
                      <div className="text-xs font-bold text-slate-900">
                        {item.material_name} — {item.quantity} {item.material_unit}
                      </div>
                      <p className="text-xs text-slate-600 mt-0.5">{item.reason}</p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        {item.wastage_date}{item.recorded_by_name ? ` • Logged by ${item.recorded_by_name}` : ''}
                      </p>
                    </div>
                    <span className="px-2 py-0.5 rounded-full bg-amber-50 text-amber-800 text-[10px] font-bold">
                      Deducted
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </section>
        </div>
      ) : filteredMaterials.length === 0 ? (
        <EmptyState
          icon={Package}
          title="No materials logged for this project"
          description="Upload an Excel quotation or PDF estimate to auto-extract items, or add items manually."
          actionLabel="Import PDF / Excel"
          onAction={onOpenImportMaterials}
        />
      ) : (
        <div className="bg-white rounded-2xl border border-slate-200/90 shadow-card overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50/80 border-b border-slate-200/90 text-[10px] font-black uppercase tracking-wider text-slate-500">
                  <th className="py-3 px-4">Material &amp; Supplier</th>
                  <th className="py-3 px-4 text-right">Req / Ord</th>
                  <th className="py-3 px-4 text-right">Received (IN)</th>
                  <th className="py-3 px-4 text-right">On Hand</th>
                  <th className="py-3 px-4 text-center">Status</th>
                  <th className="py-3 px-4 text-right">Est. / Actual Rate</th>
                  <th className="py-3 px-4 text-right">Total Cost</th>
                  <th className="py-3 px-4 text-right">Inventory Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filteredMaterials.map((mat) => {
                  const required = Number(mat.quantity_required ?? mat.quantity_ordered ?? 0);
                  const ordered = Number(mat.quantity_ordered || 0);
                  const estRate = Number(mat.estimated_rate || 0);
                  const actRate = mat.actual_rate != null ? Number(mat.actual_rate) : undefined;
                  const effectiveRate = actRate ?? estRate;

                  const stockSummary = materialService.calculateStock(mat.id, materialTransactions, mat.minimum_stock);
                  const receivedIn = stockSummary.total_in > 0 ? stockSummary.total_in : Number(mat.quantity_received || 0);
                  const consumedOut = stockSummary.total_out;
                  const availableStock = Math.max(0, receivedIn - consumedOut);
                  const basisQty = receivedIn > 0 ? receivedIn : (ordered > 0 ? ordered : required);
                  const lineTotalCost = basisQty * effectiveRate;

                  const isLow = availableStock <= (Number(mat.minimum_stock) || 0) && receivedIn > 0;
                  const isOutOfStock = receivedIn > 0 && availableStock === 0;

                  return (
                    <tr key={mat.id} className="hover:bg-slate-50/70 transition-colors">
                      <td className="py-3.5 px-4">
                        <span className="font-bold text-slate-900 block text-xs sm:text-sm">
                          {mat.name}
                        </span>
                        <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                          <span className="text-[10px] px-2 py-0.2 rounded bg-slate-100 text-slate-600 font-semibold">
                            {mat.category || 'General'}
                          </span>
                          {mat.supplier && (
                            <span className="text-[10px] px-2 py-0.2 rounded bg-blue-50 text-[#1D4ED8] font-semibold">
                              {mat.supplier}
                            </span>
                          )}
                          {mat.notes && (
                            <span className="text-[11px] text-slate-400 truncate max-w-xs">
                              {mat.notes}
                            </span>
                          )}
                        </div>
                      </td>

                      <td className="py-3.5 px-4 text-right font-bold text-slate-800 tabular-nums">
                        <div>{required} <span className="text-[10px] text-slate-400 font-normal">{mat.unit || 'Nos'}</span></div>
                        {ordered > 0 && ordered !== required && (
                          <div className="text-[10px] text-slate-500 font-medium">Ord: {ordered}</div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right font-bold text-emerald-600 tabular-nums">
                        {receivedIn}
                      </td>

                      <td className="py-3.5 px-4 text-right font-extrabold text-blue-700 tabular-nums">
                        <div>{availableStock}</div>
                        {consumedOut > 0 && (
                          <div className="text-[10px] text-amber-600 font-semibold">Used: {consumedOut}</div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-center">
                        {isOutOfStock ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-rose-100 text-rose-800">
                            <span>Exhausted</span>
                          </span>
                        ) : isLow ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-amber-100 text-amber-900">
                            <AlertTriangle className="w-3 h-3 text-amber-600" />
                            <span>Low Stock</span>
                          </span>
                        ) : availableStock > 0 ? (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-black bg-emerald-100 text-emerald-800">
                            <CheckCircle2 className="w-3 h-3 text-emerald-600" />
                            <span>{mat.delivery_status || 'In Stock'}</span>
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[10px] font-bold bg-slate-100 text-slate-700">
                            <span>{mat.delivery_status || (ordered > 0 ? 'Ordered' : 'Required')}</span>
                          </span>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right tabular-nums">
                        <div className="font-bold text-slate-800">
                          {estRate > 0 ? formatINR(estRate) : '—'}
                          <span className="text-[10px] font-normal text-slate-400">/{mat.unit || 'u'}</span>
                        </div>
                        {actRate !== undefined && (
                          <div className="text-[10px] font-bold text-emerald-700">
                            Act: {formatINR(actRate)}
                          </div>
                        )}
                      </td>

                      <td className="py-3.5 px-4 text-right font-extrabold text-slate-900 tabular-nums">
                        {lineTotalCost > 0 ? formatINR(lineTotalCost) : '—'}
                      </td>

                      <td className="py-3.5 px-4 text-right">
                        <div className="flex items-center justify-end gap-1.5">
                          <button
                            type="button"
                            onClick={() => onOpenReceiveStock(mat)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-100 text-emerald-700 font-bold text-[11px] border border-emerald-200 transition-colors cursor-pointer"
                            title="Record incoming stock delivery (Stock IN)"
                          >
                            Stock IN
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenLogConsumption ? onOpenLogConsumption(mat) : onOpenReceiveStock(mat)}
                            className="px-2.5 py-1 rounded-lg bg-amber-50 hover:bg-amber-100 text-amber-700 font-bold text-[11px] border border-amber-200 transition-colors cursor-pointer"
                            title="Log material usage on site (Stock OUT)"
                          >
                            Log Usage
                          </button>
                          <button
                            type="button"
                            onClick={() => onOpenStockHistory(mat)}
                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                            title="Audit Stock Movement History"
                          >
                            <History className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onEditMaterial(mat)}
                            className="p-1.5 text-slate-400 hover:text-slate-700 hover:bg-slate-100 rounded-lg cursor-pointer"
                            title="Edit Material"
                          >
                            <Edit2 className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteMaterial(mat)}
                            className="p-1.5 text-slate-400 hover:text-rose-600 hover:bg-rose-50 rounded-lg cursor-pointer"
                            title="Delete Material"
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
  );
};
