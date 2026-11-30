import React, { useMemo, useState } from 'react';
import { Edit2, Plus, Search, Trash2, X } from 'lucide-react';
import { Product, StoreData } from '../types/hisab.ts';
import { formatINR } from '../utils/calculations.ts';
import { createProduct, deleteProduct, updateProduct } from '../services/api.ts';

interface ProductsViewProps {
  store: StoreData;
  onStoreUpdate: (nextStore: StoreData) => void;
}

export const ProductsView: React.FC<ProductsViewProps> = ({ store, onStoreUpdate }) => {
  const [search, setSearch] = useState('');
  const [showModal, setShowModal] = useState(false);
  const [editing, setEditing] = useState<Product | null>(null);

  const [name, setName] = useState('');
  const [kannadaName, setKannadaName] = useState('');
  const [marathiName, setMarathiName] = useState('');
  const [category, setCategory] = useState('Grains & Staples');
  const [unit, setUnit] = useState('kg');
  const [sellingPrice, setSellingPrice] = useState('');
  const [costPrice, setCostPrice] = useState('');
  const [stock, setStock] = useState('');
  const [lowStockThreshold, setLowStockThreshold] = useState('5');
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return store.products.filter(
      (p) =>
        !q ||
        p.name.toLowerCase().includes(q) ||
        (p.kannadaName && p.kannadaName.toLowerCase().includes(q)) ||
        (p.marathiName && p.marathiName.toLowerCase().includes(q)) ||
        p.category.toLowerCase().includes(q)
    );
  }, [store.products, search]);

  const lowStockCount = useMemo(
    () => store.products.filter((p) => p.stock <= p.lowStockThreshold).length,
    [store.products]
  );

  const openAdd = () => {
    setEditing(null);
    setName('');
    setKannadaName('');
    setMarathiName('');
    setCategory('Grains & Staples');
    setUnit('kg');
    setSellingPrice('');
    setCostPrice('');
    setStock('10');
    setLowStockThreshold('5');
    setError(null);
    setShowModal(true);
  };

  const openEdit = (p: Product) => {
    setEditing(p);
    setName(p.name);
    setKannadaName(p.kannadaName || '');
    setMarathiName(p.marathiName || '');
    setCategory(p.category);
    setUnit(p.unit);
    setSellingPrice(String(p.sellingPrice));
    setCostPrice(typeof p.costPrice === 'number' ? String(p.costPrice) : '');
    setStock(String(p.stock));
    setLowStockThreshold(String(p.lowStockThreshold));
    setError(null);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const sp = Number(sellingPrice);
    const st = Number(stock);
    if (!name.trim() || !Number.isFinite(sp) || sp < 0) {
      setError('Enter a valid product name and selling price.');
      return;
    }
    setSaving(true);
    setError(null);
    try {
      const cp = costPrice.trim() !== '' ? Number(costPrice) : undefined;
      if (editing) {
        const res = await updateProduct(editing.id, {
          name: name.trim(),
          kannadaName: kannadaName.trim(),
          marathiName: marathiName.trim(),
          category: category.trim() || 'General',
          unit: unit.trim() || 'pcs',
          sellingPrice: sp,
          costPrice: cp !== undefined && Number.isFinite(cp) ? cp : '',
          stock: Number.isFinite(st) && st >= 0 ? st : 0,
          lowStockThreshold: Number(lowStockThreshold) || 5,
        });
        onStoreUpdate(res.store);
      } else {
        const res = await createProduct({
          name: name.trim(),
          kannadaName: kannadaName.trim() || undefined,
          marathiName: marathiName.trim() || undefined,
          category: category.trim() || 'General',
          unit: unit.trim() || 'pcs',
          sellingPrice: sp,
          costPrice: cp !== undefined && Number.isFinite(cp) ? cp : undefined,
          stock: Number.isFinite(st) && st >= 0 ? st : 0,
          lowStockThreshold: Number(lowStockThreshold) || 5,
        });
        onStoreUpdate(res.store);
      }
      setShowModal(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save product.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: Product) => {
    try {
      const res = await deleteProduct(p.id);
      onStoreUpdate(res.store);
    } catch {
      // Ignore error
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="text-xs font-medium text-slate-500">
          {store.products.length} products · Low stock items:{' '}
          <span className={lowStockCount > 0 ? 'text-amber-700 font-semibold' : 'text-slate-700'}>
            {lowStockCount}
          </span>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center justify-center gap-1.5 px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
        >
          <Plus className="w-4 h-4" />
          <span>Add Product</span>
        </button>
      </div>

      <div className="relative max-w-md">
        <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
        <input
          type="text"
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search product name, Kannada name, or category..."
          className="w-full pl-9 pr-3 py-2 rounded-lg border border-slate-300 bg-white text-sm focus:outline-none focus:border-emerald-700"
        />
      </div>

      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filtered.length === 0 ? (
          <div className="p-8 text-center text-sm text-slate-500">
            No products found. Add a product to track prices and stock.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="bg-slate-50 border-b border-slate-200 text-xs text-slate-500">
                <tr>
                  <th className="py-3 px-4 font-medium">Product</th>
                  <th className="py-3 px-4 font-medium">Category</th>
                  <th className="py-3 px-4 font-medium text-right">Selling Price</th>
                  <th className="py-3 px-4 font-medium text-right">Cost Price</th>
                  <th className="py-3 px-4 font-medium text-right">Available Stock</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((prod) => {
                  const isLow = prod.stock <= prod.lowStockThreshold;
                  return (
                    <tr key={prod.id} className="hover:bg-slate-50/70">
                      <td className="py-3 px-4">
                        <div className="font-semibold text-slate-900">{prod.name}</div>
                        {(prod.kannadaName || prod.marathiName) && (
                          <div className="text-xs text-slate-500">
                            {[prod.kannadaName, prod.marathiName].filter(Boolean).join(' · ')}
                          </div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600">{prod.category}</td>
                      <td className="py-3 px-4 text-right font-mono-num font-semibold text-slate-900">
                        {formatINR(prod.sellingPrice)}/{prod.unit}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num text-xs text-slate-500">
                        {typeof prod.costPrice === 'number'
                          ? `${formatINR(prod.costPrice)}/${prod.unit}`
                          : 'Not set'}
                      </td>
                      <td className="py-3 px-4 text-right font-mono-num">
                        <span className={isLow ? 'text-amber-700 font-semibold' : 'text-slate-900'}>
                          {prod.stock} {prod.unit}
                        </span>
                        {isLow && (
                          <div className="text-[11px] font-medium text-amber-700">Low stock</div>
                        )}
                      </td>
                      <td className="py-3 px-4 text-right">
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => openEdit(prod)}
                            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 hover:bg-slate-100 cursor-pointer"
                            aria-label={`Edit ${prod.name}`}
                          >
                            <Edit2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleDelete(prod)}
                            className="p-1.5 rounded-md text-slate-400 hover:text-red-700 hover:bg-red-50 cursor-pointer"
                            aria-label={`Delete ${prod.name}`}
                          >
                            <Trash2 className="w-4 h-4" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {showModal && (
        <div className="fixed inset-0 z-50 bg-slate-900/40 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl w-full max-w-md p-6">
            <div className="flex items-center justify-between pb-3 border-b border-slate-100">
              <h3 className="text-base font-semibold text-slate-900">
                {editing ? 'Edit Product' : 'Add Product'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="text-slate-400 hover:text-slate-700 cursor-pointer"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSave} className="mt-4 space-y-3.5">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Product Name *
                </label>
                <input
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="e.g. Basmati Rice"
                  className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                />
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Kannada Alias
                  </label>
                  <input
                    type="text"
                    value={kannadaName}
                    onChange={(e) => setKannadaName(e.target.value)}
                    placeholder="e.g. ಅಕ್ಕಿ (Akki)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Marathi Alias
                  </label>
                  <input
                    type="text"
                    value={marathiName}
                    onChange={(e) => setMarathiName(e.target.value)}
                    placeholder="e.g. तांदूळ (Tandul)"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Category</label>
                  <input
                    type="text"
                    value={category}
                    onChange={(e) => setCategory(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">Unit</label>
                  <select
                    value={unit}
                    onChange={(e) => setUnit(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm bg-white"
                  >
                    <option value="kg">kg</option>
                    <option value="L">L</option>
                    <option value="pkt">pkt</option>
                    <option value="pcs">pcs</option>
                    <option value="box">box</option>
                    <option value="bottle">bottle</option>
                  </select>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Selling Price (₹) *
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={sellingPrice}
                    onChange={(e) => setSellingPrice(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Cost Price (₹, optional)
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={costPrice}
                    onChange={(e) => setCostPrice(e.target.value)}
                    placeholder="Optional"
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono-num"
                  />
                </div>
              </div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Available Stock
                  </label>
                  <input
                    type="number"
                    min="0"
                    step="0.01"
                    value={stock}
                    onChange={(e) => setStock(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Low Stock Alert At
                  </label>
                  <input
                    type="number"
                    min="0"
                    value={lowStockThreshold}
                    onChange={(e) => setLowStockThreshold(e.target.value)}
                    className="w-full px-3 py-2 rounded-lg border border-slate-300 text-sm font-mono-num"
                  />
                </div>
              </div>

              {error && <p className="text-xs text-red-700">{error}</p>}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={saving}
                  className="px-4 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-sm font-semibold cursor-pointer disabled:opacity-50"
                >
                  {saving ? 'Saving...' : 'Save Product'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
