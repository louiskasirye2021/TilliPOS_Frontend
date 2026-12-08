import { useCallback, useEffect, useRef, useState } from 'react';
import { Bell, BellOff, CheckCircle2, Flame, HandPlatter, Undo2 } from 'lucide-react';
import { api } from '../lib/api';
import { ago } from '../lib/dates';
import { PageHero } from '../components/AppShell';
import { Pill, Tabs, useToast } from '../components/ui';

type Station = 'kitchen' | 'grill' | 'bar';
type Status = 'new' | 'preparing' | 'ready' | 'served';
interface Ticket { id: string; orderId: string; receiptNo: string; table: string | null; waiter: string; at: string; status: Status; lines: { id: string; name: string; quantity: number; note: string | null; status: Status }[] }

const COLS: { status: Status; title: string; action: string; next: Status; tone: 'orange' | 'blue' | 'green' }[] = [
  { status: 'new', title: 'New', action: 'Start cooking', next: 'preparing', tone: 'orange' },
  { status: 'preparing', title: 'Preparing', action: 'All ready', next: 'ready', tone: 'blue' },
  { status: 'ready', title: 'Ready', action: 'Served', next: 'served', tone: 'green' },
];

/** A short two-note chime when a new ticket arrives (Web Audio, no file needed). */
function chime() {
  try {
    const A = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ctx = new A();
    [880, 1320].forEach((f, i) => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.18 + 0.35);
      o.connect(g).connect(ctx.destination); o.start(ctx.currentTime + i * 0.18); o.stop(ctx.currentTime + i * 0.18 + 0.4);
    });
    setTimeout(() => void ctx.close(), 1200);
  } catch { /* no sound on this device */ }
}

export function Kitchen() {
  const [station, setStation] = useState<Station>(() => (localStorage.getItem('tilli.station') as Station) || 'kitchen');
  const [data, setData] = useState<{ counts: Record<Station, number>; tickets: Ticket[] } | null>(null);
  const [finished, setFinished] = useState(false);
  const [busy, setBusy] = useState<string | null>(null);
  const [, tick] = useState(0);
  const toast = useToast();
  const [sound, setSound] = useState(() => { try { return localStorage.getItem('tilli.kitchenSound') !== 'off'; } catch { return true; } });
  const seen = useRef<Set<string> | null>(null);
  const toggleSound = () => setSound((v) => { try { localStorage.setItem('tilli.kitchenSound', v ? 'off' : 'on'); } catch { /* fine */ } if (!v) chime(); return !v; });
  const load = useCallback(() => api<{ counts: Record<Station, number>; tickets: Ticket[] }>(`/kitchen?station=${station}&finished=${finished ? 1 : 0}`).then(setData).catch(() => {}), [station, finished]);
  useEffect(() => { void load(); const t = setInterval(load, 8000); const c = setInterval(() => tick((x) => x + 1), 30_000); return () => { clearInterval(t); clearInterval(c); }; }, [load]);

  const move = async (t: Ticket, next: Status) => {
    setBusy(t.id);
    try { await api('/kitchen/status', { body: { lineIds: t.lines.map((l) => l.id), status: next } }); if (next === 'ready') toast(`${t.table ?? t.receiptNo} is ready`); await load(); }
    catch (e) { toast((e as Error).message, 'err'); } finally { setBusy(null); }
  };

  const tickets = data?.tickets ?? [];
  // Chime when a ticket we haven't seen arrives in New.
  useEffect(() => {
    const ids = new Set(tickets.filter((t) => t.status === 'new').map((t) => t.id));
    if (seen.current && sound && [...ids].some((id) => !seen.current!.has(id))) chime();
    seen.current = ids;
  }, [tickets, sound]);
  const recentlyServed = tickets.filter((t) => t.status === 'served').slice(-8);
  const open = tickets.filter((t) => t.status !== 'served');
  const dishes = open.reduce((a, t) => a + t.lines.reduce((b, l) => b + l.quantity, 0), 0);
  const avg = open.length ? Math.round(open.reduce((a, t) => a + (Date.now() - new Date(t.at).getTime()) / 60000, 0) / open.length) : 0;
  const name = { kitchen: 'Kitchen', grill: 'Grill', bar: 'Bar' };

  return (<>
    <PageHero title="Kitchen" sub={`${open.length} ${open.length === 1 ? 'ticket' : 'tickets'} · ${dishes} ${dishes === 1 ? 'item' : 'items'}${open.length ? ` · average wait ${avg} min` : ''}`}>
      <button className="btn-ghost-dark inline-flex items-center gap-2" aria-pressed={sound} onClick={toggleSound}>{sound ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}{sound ? 'Sound on' : 'Sound off'}</button>
      <button className="btn-ghost-dark" aria-pressed={finished} onClick={() => setFinished((f) => !f)}>{finished ? 'Hide finished' : 'Show finished'}</button>
    </PageHero>
    <div style={{ display: 'flex', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
      <Tabs label="Station" value={station} onChange={(v) => { setStation(v); localStorage.setItem('tilli.station', v); }}
        items={(['kitchen', 'grill', 'bar'] as Station[]).map((s) => ({ value: s, label: `${name[s]} · ${data?.counts[s] ?? 0}` }))} />
      <span style={{ fontSize: 13, color: '#6b6878' }}>Oldest first · tickets arrive the moment a waiter saves an order</span>
    </div>
    <div className="grid grid-cols-1 md:grid-cols-3" style={{ gap: 12, alignItems: 'start' }}>
      {COLS.map((col) => {
        const list = tickets.filter((t) => t.status === col.status);
        return (
          <section key={col.status} aria-label={col.title} className="glass" style={{ borderRadius: 22, padding: 12, minHeight: 160 }}>
            <h3 style={{ margin: '4px 6px 10px', display: 'flex', justifyContent: 'space-between', fontSize: 15, fontWeight: 700 }}>{col.title}<Pill tone={col.tone}>{list.length}</Pill></h3>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {list.map((t, i) => {
                const mins = (Date.now() - new Date(t.at).getTime()) / 60000;
                return (
                  <article key={t.id} className="ticket rise" style={{ ['--i' as string]: i, borderRadius: 16, padding: 14, background: '#fff', border: `1px solid ${mins > 15 && col.status !== 'ready' ? 'rgba(220,38,38,.45)' : 'rgba(22,20,31,.08)'}`, boxShadow: '0 1px 2px rgba(22,20,31,.05)' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                      <strong style={{ fontSize: 16 }}>{t.table ? `Table ${t.table}` : t.receiptNo}</strong>
                      <span className="num" style={{ fontSize: 13, fontWeight: 600, color: mins > 15 && col.status !== 'ready' ? '#b91c1c' : '#6b6878' }}>{ago(t.at)}</span>
                    </div>
                    <div style={{ fontSize: 12, color: '#8a8799' }}>{t.waiter} · {t.receiptNo}</div>
                    <ul style={{ listStyle: 'none', margin: '10px 0', padding: 0, display: 'flex', flexDirection: 'column', gap: 6 }}>
                      {t.lines.map((l) => (
                        <li key={l.id} style={{ fontSize: 15 }}><strong className="num" style={{ marginRight: 6 }}>{l.quantity}×</strong>{l.name}
                          {l.note && <div style={{ fontSize: 13, fontWeight: 600, color: '#c2410c', marginLeft: 26 }}>{l.note}</div>}</li>
                      ))}
                    </ul>
                    <div className="flex gap-2">
                      {col.status === 'new' && <button type="button" disabled={busy === t.id} onClick={() => void move(t, 'preparing')} className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-orange-600 text-sm font-semibold text-white hover:bg-orange-700 disabled:opacity-50"><Flame className="h-4 w-4" />Start cooking</button>}
                      {col.status !== 'ready' && <button type="button" disabled={busy === t.id} onClick={() => void move(t, 'ready')} className={`flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl text-sm font-semibold disabled:opacity-50 ${col.status === 'preparing' ? 'bg-emerald-600 text-white hover:bg-emerald-700' : 'border border-black/10 bg-white text-stone-800 hover:bg-stone-50'}`}><CheckCircle2 className="h-4 w-4" />All ready</button>}
                      {col.status === 'ready' && (<>
                        <button type="button" aria-label="Back to preparing" title="Back to preparing" disabled={busy === t.id} onClick={() => void move(t, 'preparing')} className="flex h-11 w-11 items-center justify-center rounded-xl border border-black/10 bg-white text-stone-500 hover:bg-stone-50"><Undo2 className="h-4 w-4" /></button>
                        <button type="button" disabled={busy === t.id} onClick={() => void move(t, 'served')} className="flex h-11 flex-1 items-center justify-center gap-1.5 rounded-xl bg-stone-900 text-sm font-semibold text-white hover:bg-black disabled:opacity-50"><HandPlatter className="h-4 w-4" />Served</button>
                      </>)}
                    </div>
                  </article>
                );
              })}
              {!list.length && <p style={{ margin: '6px', fontSize: 13, color: '#8a8799' }}>{col.status === 'new' ? `No new ${name[station].toLowerCase()} orders.` : 'Nothing here.'}</p>}
            </div>
          </section>
        );
      })}
    </div>
    {!finished && recentlyServed.length > 0 && <p className="text-center text-xs text-stone-500">Served in the last 20 minutes: {recentlyServed.map((t) => (t.table ? `Table ${t.table}` : t.receiptNo)).join(', ')}</p>}
    {finished && tickets.some((t) => t.status === 'served') && (
      <section className="glass" style={{ borderRadius: 20, padding: 16 }}>
        <h3 style={{ margin: '0 0 8px', fontSize: 15 }}>Served</h3>
        <ul style={{ margin: 0, padding: 0, listStyle: 'none', fontSize: 14 }}>
          {tickets.filter((t) => t.status === 'served').reverse().map((t) => (
            <li key={t.id} style={{ display: 'flex', justifyContent: 'space-between', padding: '8px 0', borderTop: '1px solid rgba(22,20,31,.06)' }}>
              <span><strong>{t.table ? `Table ${t.table}` : t.receiptNo}</strong> · {t.lines.map((l) => `${l.quantity}× ${l.name}`).join(', ')}</span>
              <button onClick={() => void move(t, 'ready')} style={{ border: 'none', background: 'none', color: '#c2410c', fontWeight: 600, fontSize: 13 }}>Bring back</button>
            </li>
          ))}
        </ul>
      </section>
    )}
  </>);
}
