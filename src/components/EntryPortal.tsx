import React, { useEffect, useState } from 'react';
import { BookOpen, Store, UserRound, LogOut, Trash2, RefreshCw } from 'lucide-react';
import { AuthUser, CustomerUser, fetchCustomerPortal, loginCustomer, loginShopkeeper, registerCustomer, registerShopkeeper, removeCustomerShop } from '../services/auth.ts';
import { formatINR } from '../utils/calculations.ts';

type Role = 'shopkeeper' | 'customer';

export function EntryPortal({ onLogin }: { onLogin: (user: AuthUser) => void }) {
  const [role, setRole] = useState<Role>('shopkeeper');
  const [registering, setRegistering] = useState(false);
  const [ownerName, setOwnerName] = useState('');
  const [shopName, setShopName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault(); setError(''); setBusy(true);
    try {
      const user = role === 'shopkeeper'
        ? registering
          ? await registerShopkeeper({ ownerName, shopName, email, password })
          : await loginShopkeeper({ email, password })
        : registering
          ? await registerCustomer({ name: customerName, phone, pin })
          : await loginCustomer({ phone, pin });
      onLogin(user);
    } catch (err) { setError(err instanceof Error ? err.message : 'Unable to continue. Please try again.'); }
    finally { setBusy(false); }
  };

  const switchRole = (next: Role) => { setRole(next); setRegistering(false); setError(''); };
  return <div className="min-h-screen section-canvas flex items-center justify-center p-4">
    <div className="w-full max-w-4xl grid md:grid-cols-2 bg-white/95 backdrop-blur border border-emerald-100 shadow-xl rounded-3xl overflow-hidden">
      <div className="p-8 md:p-10 bg-gradient-to-br from-emerald-800 to-emerald-950 text-white flex flex-col justify-between min-h-[390px]">
        <div><div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center"><BookOpen size={25}/></div><h1 className="text-3xl font-bold mt-6">HisabFlow</h1><p className="text-emerald-100 mt-2">Every Word Counts. Every Word Recorded.</p></div>
        <div className="mt-10"><p className="text-sm text-emerald-100 leading-6">A simple digital khata for local businesses. Record sales, track payments and check balances in one place.</p><div className="mt-6 text-xs text-emerald-200">Separate shopkeeper and customer accounts · Demo authentication</div></div>
      </div>
      <div className="p-7 sm:p-10">
        <div className="flex gap-2 p-1 rounded-xl bg-stone-100 mb-7">
          <button type="button" onClick={()=>switchRole('shopkeeper')} className={`flex-1 py-2.5 rounded-lg text-sm font-semibold ${role==='shopkeeper'?'bg-white shadow text-emerald-800':'text-slate-500'}`}><Store className="inline mr-2" size={16}/>Shopkeeper</button>
          <button type="button" onClick={()=>switchRole('customer')} className={`flex-1 py-2.5 rounded-lg text-sm font-semibold ${role==='customer'?'bg-white shadow text-emerald-800':'text-slate-500'}`}><UserRound className="inline mr-2" size={16}/>Customer</button>
        </div>
        <form onSubmit={submit} className="space-y-4">
          <div><h2 className="text-xl font-bold text-slate-900">{role==='shopkeeper'?(registering?'Create your shop account':'Shopkeeper login'):(registering?'Create customer account':'Customer login')}</h2><p className="text-sm text-slate-500 mt-1">{role==='shopkeeper'?'Each registered shop has its own private ledger.':'Use your mobile number and personal PIN to access linked shop khatas.'}</p></div>
          {role==='shopkeeper' ? <>
            {registering && <>
              <label className="block text-xs font-semibold text-slate-600">Your name<input required value={ownerName} onChange={e=>setOwnerName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="Shop owner name"/></label>
              <label className="block text-xs font-semibold text-slate-600">Shop name<input required value={shopName} onChange={e=>setShopName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="My Local Store"/></label>
            </>}
            <label className="block text-xs font-semibold text-slate-600">Email / Login ID<input required type="email" value={email} onChange={e=>setEmail(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="you@example.com" autoComplete="username"/></label>
            <label className="block text-xs font-semibold text-slate-600">PIN / Password<input required minLength={4} type="password" value={password} onChange={e=>setPassword(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="At least 4 characters" autoComplete={registering?'new-password':'current-password'}/></label>
          </> : <>
            {registering && <label className="block text-xs font-semibold text-slate-600">Full name<input required value={customerName} onChange={e=>setCustomerName(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="Your name"/></label>}
            <label className="block text-xs font-semibold text-slate-600">Mobile number<input required value={phone} onChange={e=>setPhone(e.target.value.replace(/\D/g,'').slice(0,10))} inputMode="numeric" maxLength={10} className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="10-digit mobile number" autoComplete="tel"/></label>
            <label className="block text-xs font-semibold text-slate-600">PIN<input required minLength={4} type="password" value={pin} onChange={e=>setPin(e.target.value)} className="mt-1 w-full rounded-xl border border-slate-200 p-3 text-sm" placeholder="At least 4 digits" autoComplete={registering?'new-password':'current-password'}/></label>
          </>}
          {error && <p role="alert" className="text-xs text-rose-700 bg-rose-50 border border-rose-100 p-3 rounded-lg">{error}</p>}
          <button disabled={busy} className="w-full bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl py-3 font-semibold">{busy?'Please wait...':registering?'Create account':'Login'}</button>
          <button type="button" onClick={()=>{setRegistering(!registering);setError('');}} className="w-full text-sm text-emerald-800 font-semibold">{registering?'Already registered? Login':"New here? Create an account"}</button>
        </form>
        <p className="text-[11px] leading-5 text-slate-400 mt-5">Prototype PIN authentication; no SMS OTP is sent. Use a test mobile number and do not enter a banking password.</p>
      </div>
    </div>
  </div>;
}

type PortalShop = { shopId: string; shopName: string; customer: { id: string; name: string; balance: number }; transactions: Array<{ id: string; type: string; totalAmount: number; amountPaid: number; creditAdded: number; createdAt: string; productName?: string; customerName: string }> };
export function CustomerPortal({ user, onLogout }: { user: CustomerUser; onLogout: () => void }) {
  const [shops, setShops] = useState<PortalShop[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const load = async () => {
    setLoading(true); setError('');
    try { const result = await fetchCustomerPortal(); setShops(result.shops as PortalShop[]); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not load your linked shops.'); }
    finally { setLoading(false); }
  };
  useEffect(()=>{ void load(); },[]);
  const remove = async (shop: PortalShop) => {
    if (!window.confirm(`Remove ${shop.shopName} from your customer portal? This will not delete the shop or its ledger.`)) return;
    try { await removeCustomerShop(shop.shopId); setShops(current=>current.filter(s=>s.shopId!==shop.shopId)); }
    catch (err) { setError(err instanceof Error ? err.message : 'Could not remove shop.'); }
  };
  return <div className="min-h-screen section-canvas p-4 sm:p-8"><div className="max-w-4xl mx-auto">
    <header className="flex justify-between items-center bg-white/90 rounded-2xl border border-emerald-100 p-4"><div><div className="text-xl font-bold text-emerald-900">HisabFlow</div><div className="text-xs text-slate-500">Customer portal · {user.phone}</div></div><button onClick={()=>onLogout()} className="text-sm font-semibold text-slate-600 flex items-center gap-2"><LogOut size={16}/>Logout</button></header>
    <div className="mt-6"><p className="text-sm text-slate-500">Welcome back,</p><h1 className="text-2xl font-bold text-slate-900">{user.name}</h1><p className="text-sm text-slate-500 mt-1">Your khata accounts across linked shops</p></div>
    {error && <p role="alert" className="mt-4 bg-rose-50 text-rose-700 rounded-xl p-3 text-sm">{error}</p>}
    {loading ? <div className="mt-6 bg-white rounded-2xl p-8 text-center text-slate-500"><RefreshCw className="inline mr-2" size={16}/>Loading your khatas...</div> : shops.length===0 ? <div className="mt-6 bg-white rounded-2xl p-8 text-center"><Store className="mx-auto text-emerald-700" size={30}/><h2 className="text-xl font-bold mt-3">No linked shops yet</h2><p className="text-sm text-slate-500 mt-2">Ask a shopkeeper to add your registered mobile number to your khata.</p><button onClick={()=>void load()} className="mt-4 text-emerald-700 font-semibold text-sm">Refresh</button></div> : <div className="mt-5 grid gap-4">{shops.map(shop=><section key={shop.shopId} className="bg-white rounded-2xl border border-emerald-100 p-5">
      <div className="flex items-start justify-between gap-3"><div><h2 className="font-bold text-lg text-emerald-900">{shop.shopName}</h2><p className="text-xs text-slate-500">Khata for {shop.customer.name}</p></div><button onClick={()=>void remove(shop)} title="Remove this shop from my portal" className="text-xs text-rose-600 hover:text-rose-800 flex items-center gap-1"><Trash2 size={14}/>Remove shop</button></div>
      <div className="mt-4 grid sm:grid-cols-2 gap-3"><div className="rounded-xl bg-emerald-50 p-4"><div className="text-xs text-slate-500">Pending balance</div><div className="text-2xl font-bold text-emerald-900 mt-1">{formatINR(shop.customer.balance)}</div></div><div className="rounded-xl bg-stone-50 p-4"><div className="text-xs text-slate-500">Transactions</div><div className="text-2xl font-bold mt-1">{shop.transactions.length}</div></div></div>
      <h3 className="font-semibold text-sm mt-5">Khata history</h3>{shop.transactions.length===0?<p className="text-sm text-slate-500 mt-2">No transactions recorded.</p>:<div className="mt-2 divide-y divide-slate-100">{shop.transactions.slice(0,20).map(t=><div key={t.id} className="py-2 flex justify-between gap-3 text-sm"><div><div className="font-medium">{t.type==='payment'?'Payment received':t.productName||'Sale'}</div><div className="text-xs text-slate-400">{new Date(t.createdAt).toLocaleString()}</div></div><div className="text-right font-semibold">{formatINR(t.type==='payment'?t.amountPaid:t.totalAmount)}<div className="text-[11px] text-slate-400 font-normal">{t.type==='payment'?'Paid':'Bill'}</div></div></div>)}</div>}
    </section>)}</div>}
  </div></div>;
}
