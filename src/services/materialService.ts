import { supabase, isSupabaseConfigured } from '../lib/supabase';
import { Material, MaterialTransaction } from '../types';

export interface CreateMaterialInput {
  project_id: string;
  room_id?: string;
  name: string;
  category?: string;
  unit?: string;
  quantity_required?: number;
  quantity_ordered?: number;
  quantity_received?: number;
  estimated_rate?: number;
  actual_rate?: number;
  supplier?: string;
  delivery_status?: 'Required' | 'Ordered' | 'Pending' | 'Partially Received' | 'Received';
  minimum_stock?: number;
  initial_quantity?: number;
  notes?: string;
}

export interface CreateMaterialTransactionInput {
  material_id: string;
  project_id: string;
  room_id?: string;
  transaction_type: 'in' | 'out';
  quantity: number;
  unit_price?: number;
  transaction_date?: string;
  notes?: string;
}

export interface MaterialStockSummary {
  material_id: string;
  total_in: number;
  total_out: number;
  available: number;
  is_low_stock: boolean;
  is_out_of_stock: boolean;
}

export const materialService = {
  /**
   * Fetch all materials for a given project
   */
  async getMaterials(projectId: string): Promise<Material[]> {
    if (!isSupabaseConfigured) return [];

    const { data, error } = await supabase
      .from('materials')
      .select('*')
      .eq('project_id', projectId)
      .order('created_at', { ascending: true });

    if (error) {
      console.warn('Failed to fetch materials:', error.message);
      return [];
    }

    return (data || []).map((m: any) => {
      const qtyReq = Number(m.quantity_required) || Number(m.quantity_ordered) || 0;
      const qtyOrd = Number(m.quantity_ordered) || 0;
      const qtyRec = Number(m.quantity_received) || 0;
      const estRate = Number(m.estimated_unit_price ?? m.estimated_rate) || 0;
      const actRate = m.actual_unit_price != null ? Number(m.actual_unit_price) : undefined;
      const effectiveRate = actRate ?? estRate;
      const effectiveQty = qtyRec > 0 ? qtyRec : (qtyOrd > 0 ? qtyOrd : qtyReq);
      const rawStatus = String(m.delivery_status || 'pending').toLowerCase();
      const mappedStatus: Material['delivery_status'] =
        rawStatus === 'received' ? 'Received'
        : rawStatus === 'partially_received' || rawStatus === 'partially received' ? 'Partially Received'
        : rawStatus === 'ordered' ? 'Ordered'
        : rawStatus === 'required' ? 'Required'
        : 'Pending';

      return {
        id: m.id,
        organization_id: m.organization_id,
        project_id: m.project_id,
        room_id: m.room_id || undefined,
        name: m.name,
        category: m.category || undefined,
        unit: m.unit || 'pcs',
        quantity_required: qtyReq,
        quantity_ordered: qtyOrd,
        quantity_received: qtyRec,
        estimated_rate: estRate,
        actual_rate: actRate,
        total_cost: Number((effectiveQty * effectiveRate).toFixed(2)),
        supplier: m.supplier || undefined,
        delivery_status: mappedStatus,
        approval_status: m.approval_status || undefined,
        minimum_stock: Number(m.minimum_stock) || 0,
        notes: m.notes || undefined,
        created_at: m.created_at,
        updated_at: m.updated_at
      };
    });
  },

  /**
   * Create a new material, optionally recording initial opening stock
   */
  async createMaterial(input: CreateMaterialInput): Promise<{ material: Material; initialTransaction?: MaterialTransaction }> {
    const { data: profile } = await supabase.from('profiles').select('organization_id').single();
    if (!profile?.organization_id) {
      throw new Error('No active organization found. Please sign in again.');
    }

    const dbDeliveryStatus = (input.delivery_status || 'Pending').toLowerCase().replace(/\s+/g, '_');

    const { data: newMat, error: matErr } = await supabase
      .from('materials')
      .insert({
        organization_id: profile.organization_id,
        project_id: input.project_id,
        room_id: input.room_id || null,
        name: input.name.trim(),
        category: input.category || null,
        unit: input.unit || 'pcs',
        quantity_required: Number(input.quantity_required ?? input.quantity_ordered ?? 0),
        quantity_ordered: Number(input.quantity_ordered ?? 0),
        quantity_received: Number(input.quantity_received ?? 0),
        estimated_unit_price: Number(input.estimated_rate ?? 0),
        actual_unit_price: input.actual_rate !== undefined ? Number(input.actual_rate) : null,
        supplier: input.supplier?.trim() || null,
        delivery_status: ['required', 'ordered', 'partially_received', 'received', 'pending'].includes(dbDeliveryStatus)
          ? dbDeliveryStatus
          : 'pending',
        minimum_stock: input.minimum_stock || 0,
        notes: input.notes || null
      })
      .select()
      .single();

    if (matErr || !newMat) {
      console.error('Failed to create material:', matErr);
      throw new Error(`Failed to create material: ${matErr?.message}`);
    }

    const estRate = Number(newMat.estimated_unit_price ?? input.estimated_rate ?? 0);
    const actRate = newMat.actual_unit_price != null ? Number(newMat.actual_unit_price) : input.actual_rate;
    const qtyReq = Number(newMat.quantity_required ?? input.quantity_required ?? newMat.quantity_ordered ?? 0);
    const qtyOrd = Number(newMat.quantity_ordered ?? input.quantity_ordered ?? 0);
    const qtyRec = Number(newMat.quantity_received ?? input.quantity_received ?? 0);

    const material: Material = {
      id: newMat.id,
      organization_id: newMat.organization_id,
      project_id: newMat.project_id,
      room_id: newMat.room_id || undefined,
      name: newMat.name,
      category: newMat.category || undefined,
      unit: newMat.unit,
      quantity_required: qtyReq,
      quantity_ordered: qtyOrd,
      quantity_received: qtyRec,
      estimated_rate: estRate,
      actual_rate: actRate,
      total_cost: Number(((qtyRec > 0 ? qtyRec : qtyOrd || qtyReq) * (actRate ?? estRate)).toFixed(2)),
      supplier: newMat.supplier || input.supplier,
      delivery_status: input.delivery_status || 'Pending',
      approval_status: newMat.approval_status || undefined,
      minimum_stock: Number(newMat.minimum_stock) || 0,
      notes: newMat.notes || undefined,
      created_at: newMat.created_at,
      updated_at: newMat.updated_at
    };

    let initialTransaction: MaterialTransaction | undefined;

    // If an initial opening stock is supplied (> 0), record it as the first IN transaction
    if (input.initial_quantity && input.initial_quantity > 0) {
      try {
        initialTransaction = await this.createTransaction({
          material_id: material.id,
          project_id: material.project_id,
          room_id: material.room_id,
          transaction_type: 'in',
          quantity: input.initial_quantity,
          unit_price: actRate ?? estRate,
          transaction_date: new Date().toISOString().split('T')[0],
          notes: 'Initial / Opening Stock'
        });
      } catch (txErr) {
        console.warn('Initial stock transaction creation failed:', txErr);
      }
    }

    return { material, initialTransaction };
  },

  /**
   * Update material details
   */
  async updateMaterial(id: string, updates: Partial<CreateMaterialInput>): Promise<Material> {
    const payload: Record<string, any> = {};
    if (updates.name !== undefined) payload.name = updates.name.trim();
    if (updates.category !== undefined) payload.category = updates.category || null;
    if (updates.unit !== undefined) payload.unit = updates.unit;
    if (updates.quantity_required !== undefined) payload.quantity_required = updates.quantity_required;
    if (updates.quantity_ordered !== undefined) payload.quantity_ordered = updates.quantity_ordered;
    if (updates.quantity_received !== undefined) payload.quantity_received = updates.quantity_received;
    if (updates.estimated_rate !== undefined) payload.estimated_unit_price = updates.estimated_rate;
    if (updates.actual_rate !== undefined) payload.actual_unit_price = updates.actual_rate;
    if (updates.supplier !== undefined) payload.supplier = updates.supplier?.trim() || null;
    if (updates.delivery_status !== undefined) {
      const dbStatus = updates.delivery_status.toLowerCase().replace(/\s+/g, '_');
      payload.delivery_status = ['required', 'ordered', 'partially_received', 'received', 'pending'].includes(dbStatus)
        ? dbStatus
        : 'pending';
    }
    if (updates.minimum_stock !== undefined) payload.minimum_stock = updates.minimum_stock;
    if (updates.notes !== undefined) payload.notes = updates.notes || null;
    if (updates.room_id !== undefined) payload.room_id = updates.room_id || null;

    const { data, error } = await supabase
      .from('materials')
      .update(payload)
      .eq('id', id)
      .select()
      .single();

    if (error || !data) {
      console.error('Failed to update material:', error);
      throw new Error(`Failed to update material: ${error?.message}`);
    }

    const estRate = Number(data.estimated_unit_price ?? 0);
    const actRate = data.actual_unit_price != null ? Number(data.actual_unit_price) : undefined;
    const qtyReq = Number(data.quantity_required ?? data.quantity_ordered ?? 0);
    const qtyOrd = Number(data.quantity_ordered ?? 0);
    const qtyRec = Number(data.quantity_received ?? 0);

    return {
      id: data.id,
      organization_id: data.organization_id,
      project_id: data.project_id,
      room_id: data.room_id || undefined,
      name: data.name,
      category: data.category || undefined,
      unit: data.unit,
      quantity_required: qtyReq,
      quantity_ordered: qtyOrd,
      quantity_received: qtyRec,
      estimated_rate: estRate,
      actual_rate: actRate,
      total_cost: Number(((qtyRec > 0 ? qtyRec : qtyOrd || qtyReq) * (actRate ?? estRate)).toFixed(2)),
      supplier: data.supplier || undefined,
      delivery_status: updates.delivery_status || 'Pending',
      approval_status: data.approval_status || undefined,
      minimum_stock: Number(data.minimum_stock) || 0,
      notes: data.notes || undefined,
      created_at: data.created_at,
      updated_at: data.updated_at
    };
  },

  /**
   * Delete material with safeguard against deleting if transactions exist
   */
  async deleteMaterial(id: string): Promise<void> {
    // Check for existing transactions
    const { count, error: countErr } = await supabase
      .from('material_transactions')
      .select('*', { count: 'exact', head: true })
      .eq('material_id', id);

    if (countErr) {
      console.error('Failed to check transactions:', countErr);
      throw new Error(`Unable to verify material transactions: ${countErr.message}`);
    }

    if (count && count > 0) {
      throw new Error('Cannot delete material with existing stock transaction history. Use Stock OUT to adjust balance.');
    }

    const { error } = await supabase
      .from('materials')
      .delete()
      .eq('id', id);

    if (error) {
      console.error('Failed to delete material:', error);
      throw new Error(`Failed to delete material: ${error.message}`);
    }
  },

  /**
   * Fetch all material transactions for a given project
   */
  async getMaterialTransactions(projectId: string): Promise<MaterialTransaction[]> {
    if (!isSupabaseConfigured) return [];

    const { data, error } = await supabase
      .from('material_transactions')
      .select('*')
      .eq('project_id', projectId)
      .order('transaction_date', { ascending: false })
      .order('created_at', { ascending: false });

    if (error) {
      console.warn('Failed to fetch material transactions:', error.message);
      return [];
    }

    return (data || []).map((t: any) => ({
      id: t.id,
      organization_id: t.organization_id,
      material_id: t.material_id,
      project_id: t.project_id,
      room_id: t.room_id || undefined,
      transaction_type: t.transaction_type as 'in' | 'out',
      quantity: Number(t.quantity),
      unit_price: t.unit_price != null ? Number(t.unit_price) : undefined,
      total_cost: t.total_cost != null ? Number(t.total_cost) : undefined,
      transaction_date: t.transaction_date,
      notes: t.notes || undefined,
      created_at: t.created_at
    }));
  },

  /**
   * Record a Stock IN or Stock OUT transaction atomically
   */
  async createTransaction(input: CreateMaterialTransactionInput): Promise<MaterialTransaction> {
    if (!input.quantity || input.quantity <= 0) {
      throw new Error('Transaction quantity must be greater than zero.');
    }

    const { data: profile } = await supabase.from('profiles').select('organization_id').single();
    if (!profile?.organization_id) {
      throw new Error('No active organization found.');
    }

    // Attempt PostgreSQL Atomic RPC first
    const { data: rpcResult, error: rpcError } = await supabase.rpc('record_material_transaction_atomic', {
      p_material_id: input.material_id,
      p_project_id: input.project_id,
      p_room_id: input.room_id || null,
      p_transaction_type: input.transaction_type,
      p_quantity: input.quantity,
      p_transaction_date: input.transaction_date || new Date().toISOString().split('T')[0],
      p_notes: input.notes || null,
      p_unit_price: input.unit_price !== undefined ? input.unit_price : null
    });

    if (!rpcError && rpcResult?.transaction_id) {
      return {
        id: rpcResult.transaction_id,
        organization_id: profile.organization_id,
        material_id: input.material_id,
        project_id: input.project_id,
        room_id: input.room_id || undefined,
        transaction_type: input.transaction_type,
        quantity: input.quantity,
        unit_price: rpcResult.unit_price != null ? Number(rpcResult.unit_price) : input.unit_price,
        total_cost: rpcResult.total_cost != null
          ? Number(rpcResult.total_cost)
          : (input.unit_price !== undefined ? Number((input.unit_price * input.quantity).toFixed(2)) : undefined),
        transaction_date: input.transaction_date || new Date().toISOString().split('T')[0],
        notes: input.notes || undefined,
        created_at: new Date().toISOString()
      };
    }

    // Fallback: If RPC is not available, execute client-verified database transaction
    if (rpcError && rpcError.message.includes('Only') && rpcError.message.includes('available')) {
      throw new Error(rpcError.message);
    }

    // Calculate current available stock
    const { data: existingTx, error: txFetchErr } = await supabase
      .from('material_transactions')
      .select('transaction_type, quantity')
      .eq('material_id', input.material_id);

    if (txFetchErr) {
      throw new Error(`Failed to calculate current stock: ${txFetchErr.message}`);
    }

    let totalIn = 0;
    let totalOut = 0;
    for (const tx of existingTx || []) {
      if (tx.transaction_type === 'in') totalIn += Number(tx.quantity);
      if (tx.transaction_type === 'out') totalOut += Number(tx.quantity);
    }
    const currentAvailable = totalIn - totalOut;

    if (input.transaction_type === 'out' && input.quantity > currentAvailable) {
      throw new Error(`Only ${currentAvailable} available. Cannot stock out ${input.quantity}.`);
    }

    const effectiveUnitPrice = input.unit_price !== undefined ? Number(input.unit_price) : undefined;
    const computedTotalCost = effectiveUnitPrice !== undefined
      ? Number((effectiveUnitPrice * input.quantity).toFixed(2))
      : undefined;

    const { data: inserted, error: insertErr } = await supabase
      .from('material_transactions')
      .insert({
        organization_id: profile.organization_id,
        material_id: input.material_id,
        project_id: input.project_id,
        room_id: input.room_id || null,
        transaction_type: input.transaction_type,
        quantity: input.quantity,
        unit_price: effectiveUnitPrice ?? null,
        total_cost: computedTotalCost ?? null,
        transaction_date: input.transaction_date || new Date().toISOString().split('T')[0],
        notes: input.notes || null
      })
      .select()
      .single();

    if (insertErr || !inserted) {
      throw new Error(`Failed to record stock transaction: ${insertErr?.message}`);
    }

    return {
      id: inserted.id,
      organization_id: inserted.organization_id,
      material_id: inserted.material_id,
      project_id: inserted.project_id,
      room_id: inserted.room_id || undefined,
      transaction_type: inserted.transaction_type as 'in' | 'out',
      quantity: Number(inserted.quantity),
      unit_price: inserted.unit_price != null ? Number(inserted.unit_price) : effectiveUnitPrice,
      total_cost: inserted.total_cost != null ? Number(inserted.total_cost) : computedTotalCost,
      transaction_date: inserted.transaction_date,
      notes: inserted.notes || undefined,
      created_at: inserted.created_at
    };
  },

  /**
   * Helper: Calculate available stock from a list of transactions
   */
  calculateStock(materialId: string, transactions: MaterialTransaction[], minimumStock = 0): MaterialStockSummary {
    const matTx = transactions.filter(t => t.material_id === materialId);
    let total_in = 0;
    let total_out = 0;

    for (const t of matTx) {
      if (t.transaction_type === 'in') total_in += t.quantity;
      if (t.transaction_type === 'out') total_out += t.quantity;
    }

    const available = total_in - total_out;
    const is_out_of_stock = available <= 0;
    const is_low_stock = !is_out_of_stock && minimumStock > 0 && available <= minimumStock;

    return {
      material_id: materialId,
      total_in,
      total_out,
      available,
      is_low_stock,
      is_out_of_stock
    };
  }
};
