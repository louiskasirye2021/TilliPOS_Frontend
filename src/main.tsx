import { StrictMode, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes, useLocation } from 'react-router-dom';
// Inter is bundled with the app (not loaded from Google) so tills look right offline.
import '@fontsource-variable/inter';
import './styles/spatial.css';
import { MeProvider, useMe } from './lib/me';
import { store } from './lib/api';
import { NAV } from './lib/nav';
import { AppShell } from './components/AppShell';
import { ChooseBusiness, Register, Reset, SignIn, Verify } from './pages/Auth';
import { Till } from './pages/Till';
import { Billing, ComingSoon, Dashboard, NotAllowed } from './pages/AppPages';
import { Admin } from './pages/Admin';
import { StaffPage } from './pages/Staff';
import { Deposits } from './pages/Deposits';
import { Expenses } from './pages/Expenses';
import { MissedSales } from './pages/MissedSales';
import { MyDay } from './pages/MyDay';
import { Pos, WaitingList } from './pages/Pos';
import { Inventory } from './pages/Inventory';
import { EndDay } from './pages/EndDay';
import { Landing } from './pages/Landing';
import { Setup } from './pages/Setup';
import { Kitchen } from './pages/Kitchen';
import { Sales } from './pages/Sales';
import { Credit } from './pages/Credit';
import { Reports } from './pages/Reports';
import { ToastProvider } from './components/ui';
import { ApprovalProvider } from './components/Approval';

function Loading() {
  return <div className="ambient" style={{ display: 'grid', placeItems: 'center' }}><div className="skeleton" style={{ width: 220, height: 14 }} /></div>;
}

function RequireMe({ children }: { children: ReactNode }) {
  const { me, loading } = useMe();
  const loc = useLocation();
  if (loading) return <Loading />;
  // On a registered till, signed-out people go back to the PIN screen.
  if (!me) return <Navigate to={store.device ? '/till' : '/signin'} replace state={{ from: loc.pathname }} />;
  return <>{children}</>;
}

/** Only roles with the page's permission may open it (same rule as the sidebar). */
function Gate({ path, children }: { path: string; children: ReactNode }) {
  const { me } = useMe();
  const item = NAV.flatMap((g) => g.items).find((i) => i.path === path);
  if (item?.perm && !me?.permissions.includes(item.perm)) return <NotAllowed />;
  return <>{children}</>;
}

function EndDayGate() {
  const { me } = useMe();
  return me?.permissions.includes('day.end') || me?.permissions.includes('reports.view') ? <EndDay /> : <NotAllowed />;
}

function Home() {
  const { me, loading } = useMe();
  if (loading) return <Loading />;
  if (!me) return <Landing />;
  return <Navigate to={me.permissions.includes('reports.view') ? '/app' : '/app/myday'} replace />;
}

const BUILT: Record<string, ReactNode> = { '/app': <Dashboard />, '/app/myday': <MyDay />, '/app/pos': <Pos />, '/app/waiting': <WaitingList />, '/app/menu': <Inventory />, '/app/staff': <StaffPage />, '/app/admin': <Admin />, '/app/billing': <Billing />, '/app/kitchen': <Kitchen />, '/app/sales': <Sales />, '/app/credit': <Credit />, '/app/reports': <Reports />, '/app/deposits': <Deposits />, '/app/expenses': <Expenses />, '/app/missed-sales': <MissedSales /> };

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <BrowserRouter>
      <ToastProvider>
      <MeProvider>
      <ApprovalProvider>
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/signin" element={<SignIn />} />
          <Route path="/register" element={<Register />} />
          <Route path="/verify" element={<Verify />} />
          <Route path="/reset" element={<Reset />} />
          <Route path="/choose-business" element={<ChooseBusiness />} />
          <Route path="/till" element={<Till />} />
          <Route path="/setup" element={<RequireMe><Setup /></RequireMe>} />
          <Route path="/app" element={<RequireMe><AppShell /></RequireMe>}>
            {NAV.flatMap((g) => g.items).map((it) => (
              <Route key={it.key} index={it.path === '/app'} path={it.path === '/app' ? undefined : it.path.replace('/app/', '')}
                element={<Gate path={it.path}>{BUILT[it.path] ?? <ComingSoon />}</Gate>} />
            ))}
            <Route path="end-day" element={<EndDayGate />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </ApprovalProvider>
      </MeProvider>
      </ToastProvider>
    </BrowserRouter>
  </StrictMode>,
);

// Keep the app on the device so tills open offline (production builds only).
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}
