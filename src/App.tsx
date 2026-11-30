import { useEffect, useState } from 'react';
import {
  BarChart3,
  BookOpen,
  LayoutDashboard,
  Mic,
  Package,
  Receipt,
  RotateCcw,
  Users,
} from 'lucide-react';
import { StoreData } from './types/hisab.ts';
import { AuthUser, ShopkeeperUser, CustomerUser, getCurrentUser, logout } from './services/auth.ts';
import { EntryPortal, CustomerPortal } from './components/EntryPortal.tsx';
import { fetchCapabilities, fetchStore, resetDemoStore } from './services/api.ts';
import { DashboardView } from './components/DashboardView.tsx';
import { VoiceAssistantView } from './components/VoiceAssistantView.tsx';
import { CustomersView } from './components/CustomersView.tsx';
import { ProductsView } from './components/ProductsView.tsx';
import { TransactionsView } from './components/TransactionsView.tsx';
import { ExpensesView } from './components/ExpensesView.tsx';
import { ReportsView } from './components/ReportsView.tsx';

type SectionId =
  | 'dashboard'
  | 'assistant'
  | 'customers'
  | 'products'
  | 'transactions'
  | 'expenses'
  | 'reports';

const NAV_ITEMS: { id: SectionId; label: string; shortLabel: string; icon: typeof Mic }[] = [
  { id: 'dashboard', label: 'Dashboard', shortLabel: 'Home', icon: LayoutDashboard },
  { id: 'assistant', label: 'Voice Assistant', shortLabel: 'Voice', icon: Mic },
  { id: 'customers', label: 'Customers & Khata', shortLabel: 'Khata', icon: Users },
  { id: 'products', label: 'Products & Inventory', shortLabel: 'Stock', icon: Package },
  { id: 'transactions', label: 'Transactions', shortLabel: 'Ledger', icon: BookOpen },
  { id: 'expenses', label: 'Expenses', shortLabel: 'Exp', icon: Receipt },
  { id: 'reports', label: 'Reports', shortLabel: 'Rep', icon: BarChart3 },
];

export default function App() {
  const [authUser, setAuthUser] = useState<AuthUser | null>(null);
  const [authLoading, setAuthLoading] = useState(true);
  const [activeSection, setActiveSection] = useState<SectionId>('dashboard');
  const [store, setStore] = useState<StoreData | null>(null);
  const [backendAvailable, setBackendAvailable] = useState(true);
  const [geminiConfigured, setGeminiConfigured] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<string | null>(null);
  const [isResetting, setIsResetting] = useState(false);

  const loadShopkeeperStore = async () => {
    const result = await fetchStore();
    setStore(result.store);
    setBackendAvailable(result.backendAvailable);
  };

  useEffect(() => {
    let mounted = true;
    (async () => {
      const [user, caps] = await Promise.all([getCurrentUser(), fetchCapabilities()]);
      if (!mounted) return;
      setGeminiConfigured(caps.geminiConfigured);
      setAuthUser(user);
      if (user?.role === 'shopkeeper') {
        try { await loadShopkeeperStore(); }
        catch { setAuthUser(null); }
      }
      if (mounted) setAuthLoading(false);
    })();
    return () => { mounted = false; };
  }, []);

  const handleLogin = async (user: AuthUser) => {
    setAuthUser(user);
    if (user.role === 'shopkeeper') {
      const result = await fetchStore();
      setStore(result.store); setBackendAvailable(result.backendAvailable);
      setActiveSection('dashboard');
    }
  };
  const handleLogout = async () => {
    await logout();
    setAuthUser(null); setStore(null); setSelectedCustomerId(null); setActiveSection('dashboard');
  };
  const handleOpenCustomerKhata = (customerId: string) => {
    setSelectedCustomerId(customerId);
    setActiveSection('customers');
  };
  const handleResetDemo = async () => {
    setIsResetting(true);
    try { const next = await resetDemoStore(); setStore(next); setSelectedCustomerId(null); }
    finally { setIsResetting(false); }
  };

  if (authLoading) return <div className="min-h-screen flex items-center justify-center bg-stone-50 text-sm text-slate-500">Checking your HisabFlow account...</div>;
  if (!authUser) return <EntryPortal onLogin={(user) => { void handleLogin(user); }} />;
  if (authUser.role === 'customer') return <CustomerPortal user={authUser as CustomerUser} onLogout={() => { void handleLogout(); }} />;
  if (!store) return <div className="min-h-screen flex items-center justify-center bg-stone-50 text-sm text-slate-500">Loading your shop ledger...</div>;
  const shopkeeper = authUser as ShopkeeperUser;

  const activeNavItem = NAV_ITEMS.find((n) => n.id === activeSection) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen section-canvas text-slate-900 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200">
        <div className="px-5 py-5 border-b border-slate-200">
          <div className="text-xl font-bold tracking-tight text-slate-900 font-display">
            HisabFlow
          </div>
          <p className="mt-1 text-xs text-slate-500">Every Word Counts. Every Word Recorded.</p>
        </div>

        <nav className="flex-1 p-3 space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  if (item.id !== 'customers') setSelectedCustomerId(null);
                  setActiveSection(item.id);
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer whitespace-nowrap ${
                  active
                    ? 'bg-emerald-50 text-emerald-800 font-semibold'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon
                  className={`w-4 h-4 shrink-0 ${
                    active ? 'text-emerald-700' : 'text-slate-400'
                  }`}
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="p-4 border-t border-slate-200 space-y-2.5">
          <div className="text-xs text-slate-600 font-medium">{shopkeeper.shopName}</div>
          <div className="text-[11px] text-slate-500">
            {backendAvailable
              ? 'Server ledger synced · Persists on refresh'
              : 'Offline mode · Saved in localStorage'}
          </div>
          <button
            type="button"
            onClick={() => void handleResetDemo()}
            disabled={isResetting}
            className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 bg-slate-50 hover:bg-slate-100 text-xs font-medium text-slate-700 transition-colors cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{isResetting ? 'Resetting...' : 'Reset Sample Data'}</span>
          </button>
        </div>
      </aside>

      {/* Main Content Shell */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen pb-20 lg:pb-0">
        {/* Top Bar Contract (Clean 3-Zone Header) */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between gap-4 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            <span className="lg:hidden text-lg font-bold tracking-tight text-slate-900 font-display whitespace-nowrap shrink-0">
              HisabFlow
            </span>
            <span className="lg:hidden text-slate-300">/</span>
            <h1 className="text-sm sm:text-base font-semibold text-slate-900 truncate">
              {activeNavItem.label}
            </h1>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            {activeSection !== 'assistant' && (
              <button
                type="button"
                onClick={() => setActiveSection('assistant')}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap shrink-0"
              >
                <Mic className="w-3.5 h-3.5" />
                <span>Voice Assistant</span>
              </button>
            )}
            <button type="button" onClick={() => { void handleLogout(); }} className="text-xs font-semibold text-slate-500 hover:text-rose-700">Logout</button>
          </div>
        </header>

        {/* Viewport Body */}
        <main className="flex-1 px-4 sm:px-6 lg:px-8 py-6 max-w-7xl w-full mx-auto section-canvas">
          {!backendAvailable && (
            <div className="mb-5 bg-amber-50 border border-amber-200 rounded-xl px-4 py-3 text-xs text-amber-900">
              Backend API is unreachable; running in single-browser localStorage mode.
            </div>
          )}

          {activeSection === 'dashboard' && (
            <DashboardView
              store={store}
              onOpenVoiceAssistant={() => setActiveSection('assistant')}
              onOpenCustomerKhata={handleOpenCustomerKhata}
              onNavigateSection={(sec) => setActiveSection(sec)}
            />
          )}

          {activeSection === 'assistant' && (
            <VoiceAssistantView
              store={store}
              geminiConfigured={geminiConfigured}
              onStoreUpdate={setStore}
              onOpenCustomerKhata={handleOpenCustomerKhata}
            />
          )}

          {activeSection === 'customers' && (
            <CustomersView
              store={store}
              selectedCustomerId={selectedCustomerId}
              onSelectCustomer={setSelectedCustomerId}
              onStoreUpdate={setStore}
            />
          )}

          {activeSection === 'products' && (
            <ProductsView store={store} onStoreUpdate={setStore} />
          )}

          {activeSection === 'transactions' && (
            <TransactionsView
              store={store}
              onStoreUpdate={setStore}
              onOpenCustomerKhata={handleOpenCustomerKhata}
            />
          )}

          {activeSection === 'expenses' && (
            <ExpensesView store={store} onStoreUpdate={setStore} />
          )}

          {activeSection === 'reports' && (
            <ReportsView store={store} onOpenCustomerKhata={handleOpenCustomerKhata} />
          )}
        </main>
      </div>

      {/* Mobile Bottom Navigation (Compact <= 15% viewport height) */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden fixed bottom-0 inset-x-0 z-40 bg-white border-t border-slate-200 grid grid-cols-7 h-16"
      >
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active = activeSection === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => {
                if (item.id !== 'customers') setSelectedCustomerId(null);
                setActiveSection(item.id);
              }}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium cursor-pointer ${
                active ? 'text-emerald-700 font-semibold' : 'text-slate-500'
              }`}
            >
              <Icon className="w-4 h-4 shrink-0" />
              <span className="truncate max-w-full px-1">{item.shortLabel}</span>
            </button>
          );
        })}
      </nav>
    </div>
  );
}
