import { useEffect, useState, type ReactNode } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { findNav, navFor } from '../lib/nav';
import { can, initials, trialDaysLeft, useMe } from '../lib/me';
import { api, store } from '../lib/api';
import { Icon } from './Icon';

function Sidebar({ collapsed, onToggle, onNavigate }: { collapsed: boolean; onToggle: () => void; onNavigate?: () => void }) {
  const { me, signOut, reload } = useMe();
  const nav = useNavigate();
  const [day, setDay] = useState<{ openedAt: string } | null | undefined>(undefined);
  const loc = useLocation();
  useEffect(() => {
    if (!me || !(can(me, 'sell') || can(me, 'reports.view'))) return;
    const load = () => api<{ current: { day: { openedAt: string } } | null }>('/days/current').then((r) => setDay(r.current ? r.current.day : null)).catch(() => {});
    void load();
    const t = setInterval(load, 30_000);
    window.addEventListener('tilli:day', load);
    return () => { clearInterval(t); window.removeEventListener('tilli:day', load); };
  }, [me, loc.pathname]);
  if (!me) return null;
  const branch = me.branches.find((b) => b.id === me.branchId) ?? me.branches[0];
  const groups = navFor(me.permissions);
  const out = async () => {
    // Leave the app first, so the sign-in guard doesn't redirect elsewhere.
    if (me.kind === 'staff') { nav('/till', { replace: true }); store.clearStaff(); await reload(); return; }
    nav(store.device ? '/till' : '/signin', { replace: true }); await signOut();
  };

  return (
    <nav aria-label="Main" className="glass-dark" style={{ width: collapsed ? 76 : 264, flex: 'none', borderRadius: 26, display: 'flex', flexDirection: 'column', overflow: 'hidden', height: '100%', transition: 'width 220ms cubic-bezier(.22,1,.36,1)' }}>
      <div style={{ display: 'flex', alignItems: 'center', gap: 12, padding: '16px 16px 12px' }}>
        <div style={{ width: 40, height: 40, flex: 'none', borderRadius: 16, display: 'grid', placeItems: 'center', background: 'linear-gradient(135deg,#ff8a3d,#e2470c)', color: '#fff', fontSize: 17, fontWeight: 700, boxShadow: '0 8px 20px -6px rgba(242,100,25,.65), inset 0 1px 0 rgba(255,255,255,.35)' }}>
          {me.business.name.trim()[0]?.toUpperCase()}
        </div>
        {!collapsed && (
          <div style={{ minWidth: 0 }}>
            <p className="truncate" style={{ margin: 0, fontSize: 15, fontWeight: 600, lineHeight: 1.25, letterSpacing: '-0.015em', color: '#fff' }}>{me.business.name}</p>
            <p className="truncate" style={{ margin: 0, fontSize: 12, color: 'rgba(255,255,255,.5)' }}>{branch?.name ?? ''}</p>
          </div>
        )}
      </div>

      {can(me, 'sell') && (
        <div style={{ padding: '0 12px 8px' }}>
          <Link to="/app/pos" onClick={onNavigate} className="btn-orange" style={{ display: 'flex', height: 44, borderRadius: 16, color: '#fff' }} aria-label="New Order">
            <Icon name="plus" size={16} color="#fff" />{!collapsed && 'New Order'}
          </Link>
        </div>
      )}

      <div className="nav-scroll" style={{ flex: 1, minHeight: 0, overflowY: 'auto', overflowX: 'hidden', padding: '4px 10px 12px' }}>
        {groups.map((g, gi) => (
          <div key={g.label || 'top'} style={{ marginTop: gi === 0 ? 4 : 16 }}>
            {g.label && !collapsed && <p className="nav-group">{g.label}</p>}
            <ul style={{ listStyle: 'none', margin: 0, padding: 0, display: 'flex', flexDirection: 'column', gap: 2 }}>
              {g.items.map((it) => (
                <li key={it.key}>
                  <NavLink to={it.path} end onClick={onNavigate} title={collapsed ? it.text : undefined} className={({ isActive }) => `nav-a${isActive ? ' on' : ''}`}>
                    {({ isActive }) => (<>
                      <Icon name={it.key} size={18} color={isActive ? '#ff9a55' : 'rgba(255,255,255,.45)'} />
                      {!collapsed && <span className="truncate">{it.text}</span>}
                    </>)}
                  </NavLink>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>

      <div style={{ borderTop: '1px solid rgba(255,255,255,.07)', padding: 12, display: 'flex', flexDirection: 'column', gap: 8 }}>
        {!collapsed && day !== undefined && (can(me, 'day.end') || day) && (
          <div style={{ borderRadius: 16, background: 'rgba(255,255,255,.05)', padding: 12 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 12, color: 'rgba(255,255,255,.6)' }}>
              <span style={{ width: 8, height: 8, borderRadius: '50%', background: day ? '#34d399' : 'rgba(255,255,255,.3)', boxShadow: day ? '0 0 0 3px rgba(52,211,153,.25)' : 'none' }} />
              {day ? `Day open since ${new Date(day.openedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}` : 'No day open'}
            </div>
            {can(me, 'day.end') && (day
              ? <Link to="/app/end-day" onClick={onNavigate} style={{ marginTop: 8, display: 'flex', height: 36, alignItems: 'center', justifyContent: 'center', gap: 8, borderRadius: 12, background: 'rgba(239,68,68,.15)', color: '#fecaca', fontSize: 14, fontWeight: 500, textDecoration: 'none' }}><Icon name="power" size={16} color="#fecaca" />End Day</Link>
              : <Link to="/app/pos" onClick={onNavigate} style={{ marginTop: 8, display: 'flex', height: 36, alignItems: 'center', justifyContent: 'center', borderRadius: 12, background: 'rgba(52,211,153,.14)', color: '#bbf7d0', fontSize: 14, fontWeight: 500, textDecoration: 'none' }}>Open the day</Link>)}
          </div>
        )}
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, borderRadius: 16, padding: '4px 6px' }}>
          <div style={{ position: 'relative', width: 36, height: 36, flex: 'none', borderRadius: '50%', display: 'grid', placeItems: 'center', background: 'rgba(255,255,255,.1)', fontSize: 12, fontWeight: 600, color: '#fff' }}>
            {initials(me.user.name)}
          </div>
          {!collapsed && (
            <div style={{ minWidth: 0, flex: 1 }}>
              <p className="truncate" style={{ margin: 0, fontSize: 14, fontWeight: 500, lineHeight: 1.25, color: '#fff' }}>{me.user.name}</p>
              <p style={{ margin: 0, fontSize: 11, textTransform: 'uppercase', letterSpacing: '.05em', color: 'rgba(255,255,255,.4)' }}>{me.role}</p>
            </div>
          )}
          {!collapsed && (
            <button onClick={out} aria-label="Sign out" title="Sign out" style={{ width: 36, height: 36, flex: 'none', borderRadius: 12, border: 'none', background: 'transparent', display: 'grid', placeItems: 'center' }}>
              <Icon name="logout" size={16} color="rgba(255,255,255,.5)" />
            </button>
          )}
        </div>
        <button onClick={onToggle} className="hidden lg:flex" style={{ height: 32, alignItems: 'center', gap: 8, borderRadius: 12, border: 'none', background: 'transparent', padding: '0 12px', fontSize: 12, color: 'rgba(255,255,255,.4)' }}>
          <Icon name="shrink" size={16} color="rgba(255,255,255,.4)" />{!collapsed && 'Shrink menu'}
        </button>
      </div>
    </nav>
  );
}

function TopBar({ onMenu }: { onMenu: () => void }) {
  const { me } = useMe();
  const loc = useLocation();
  const found = findNav(loc.pathname);
  const days = trialDaysLeft(me);
  return (
    <header className="glass" style={{ height: 56, flex: 'none', borderRadius: 16, padding: '0 16px', display: 'flex', alignItems: 'center', gap: 12, boxSizing: 'border-box' }}>
      <button className="grid lg:hidden" onClick={onMenu} aria-label="Open menu" style={{ width: 40, height: 40, borderRadius: 12, border: 'none', background: 'transparent', placeItems: 'center', marginLeft: -6 }}>
        <Icon name="menu" size={20} color="#374151" />
      </button>
      <div style={{ minWidth: 0, flex: 1, display: 'flex', alignItems: 'baseline', gap: 8 }}>
        {found?.group && <><span className="hidden lg:inline" style={{ fontSize: 14, color: '#6b7280' }}>{found.group}</span><span className="hidden lg:inline" style={{ color: '#d1d5db' }}>/</span></>}
        <h1 className="truncate" style={{ margin: 0, fontSize: 16, fontWeight: 600, letterSpacing: '-0.015em', color: '#111827' }}>{found?.item.text ?? 'Tilli'}</h1>
      </div>
      {days !== null && can(me, 'billing.manage') && (
        <Link to="/app/billing" style={{ display: 'flex', height: 36, alignItems: 'center', gap: 8, borderRadius: 999, background: 'rgba(242,100,25,.1)', padding: '0 12px 0 10px', fontSize: 14, fontWeight: 500, color: '#c2410c', textDecoration: 'none', whiteSpace: 'nowrap' }}>
          <span style={{ width: 8, height: 8, borderRadius: '50%', background: '#f26419', boxShadow: '0 0 0 3px rgba(242,100,25,.2)' }} />
          Trial · {days} {days === 1 ? 'day' : 'days'} left
        </Link>
      )}
    </header>
  );
}

export function AppShell() {
  const [collapsed, setCollapsed] = useState(() => localStorage.getItem('tilli.navCollapsed') === '1');
  const [drawer, setDrawer] = useState(false);
  const loc = useLocation();
  useEffect(() => setDrawer(false), [loc.pathname]);
  const toggle = () => setCollapsed((c) => { localStorage.setItem('tilli.navCollapsed', c ? '0' : '1'); return !c; });

  return (
    <div className="ambient" style={{ height: '100dvh', minHeight: 0, boxSizing: 'border-box', display: 'flex', gap: 12, padding: 12 }}>
      <div className="hidden lg:block" style={{ height: '100%' }}><Sidebar collapsed={collapsed} onToggle={toggle} /></div>
      {drawer && (
        <div className="flex lg:hidden" role="dialog" aria-modal="true" aria-label="Menu" style={{ position: 'fixed', inset: 0, zIndex: 50 }}>
          <div onClick={() => setDrawer(false)} style={{ position: 'absolute', inset: 0, background: 'rgba(22,20,31,.35)', backdropFilter: 'blur(2px)' }} />
          <div className="animate-rise" style={{ position: 'relative', padding: 8, height: '100%', boxSizing: 'border-box' }}>
            <Sidebar collapsed={false} onToggle={() => {}} onNavigate={() => setDrawer(false)} />
          </div>
        </div>
      )}
      <div style={{ flex: 1, minWidth: 0, display: 'flex', flexDirection: 'column', gap: 12 }}>
        <TopBar onMenu={() => setDrawer(true)} />
        <main id="app-main" style={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
          <div key={loc.pathname} className="page-enter" style={{ display: 'flex', flexDirection: 'column', gap: 12, minHeight: '100%' }}><Outlet /></div>
        </main>
      </div>
    </div>
  );
}

export function PageHero({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <div className="page-hero" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
      <div style={{ minWidth: 0 }}><h2>{title}</h2>{sub && <p>{sub}</p>}</div>
      {children && <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>{children}</div>}
    </div>
  );
}

export function Card({ title, children, right }: { title?: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="glass" style={{ borderRadius: 20, padding: 20 }}>
      {(title || right) && (
        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 14 }}>
          {title && <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600, letterSpacing: '-0.015em' }}>{title}</h3>}
          {right}
        </div>
      )}
      {children}
    </section>
  );
}
