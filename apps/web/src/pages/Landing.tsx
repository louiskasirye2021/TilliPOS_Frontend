import { useState } from 'react';
import { Link } from 'react-router-dom';
import { Logo } from '../components/Icon';
import '../styles/landing.css';

const HERO_TABLES = [
  { name: '5 Brown', total: '96,000', meta: '1 h 20 · Sarah', dot: '#7A4A2A' },
  { name: '5 Yellow', total: '58,500', meta: '2 h 10 · Sarah', dot: '#E8B200' },
  { name: '2 Brown', total: '121,000', meta: '1 h 45 · Joel', dot: '#7A4A2A' },
  { name: '8 Yellow', total: '24,000', meta: '18 min · Sarah', dot: '#E8B200' },
];
const SHOTS = [
  { src: '/img/order-tablet.jpg', alt: 'A waiter taking an order on a tablet at a rooftop table', label: 'Orders at the table', pos: '50% 30%' },
  { src: '/img/momo-paid.jpg', alt: 'A customer showing a successful mobile payment at the bar', label: 'Mobile Money, confirmed', pos: '45% 50%' },
  { src: '/img/receipt.jpg', alt: 'A printed receipt handed across the bar counter', label: 'Receipts that print', pos: '50% 50%' },
  { src: '/img/closing-count.jpg', alt: 'A manager counting cash at the bar after closing', label: 'End of Day, counted', pos: '62% 40%' },
];
const FEATURES = [
  ['Orders in two taps', 'Type "3 nile" and it is on the bill. Favourites, categories and the waiter on every round.'],
  ['Tables named your way', 'Numbers, colours, areas, room numbers or no tables at all. Receipts follow your names.'],
  ['Works offline all night', 'Sales save on the till and sync when the internet is back. Nothing is lost.'],
  ['Mobile Money done right', 'MTN and Airtel, with the transaction ID required, and split payments when friends share a bill.'],
  ['EFRIS built in', 'Fiscal receipts with the URA number and QR code, sent automatically for VAT-registered businesses.'],
  ['End of Day that balances', 'Count the cash once. Tilli shows what should be there, what is, and who collected what.'],
];
const PLANS = [
  { name: 'Starter', monthly: 60000, blurb: 'One branch, 2 tills and 8 staff. Orders, tables, payments, stock and End of Day.' },
  { name: 'Business', monthly: 120000, blurb: '5 tills and 25 staff. Adds the kitchen screen, Excel and PDF reports and priority support.', popular: true },
  { name: 'Pro', monthly: 250000, blurb: 'Unlimited tills and staff, EFRIS included, and every new module as it launches.' },
];
const FAQ = [
  ['Do I need special hardware?', 'No. Tilli runs in the browser on Android tablets, phones and computers, and prints to 58 or 80 mm receipt printers.'],
  ['What happens if I stop paying?', 'After a 7-day grace period your account becomes read-only. You can still see and export everything. We never delete your data for a missed payment.'],
  ['Is my data safe?', 'Each business is walled off from every other one, and your data is kept on servers in Uganda.'],
  ['Can I move from another system?', 'Yes. Import your menu from Excel or CSV during setup, or start from a ready-made bar or restaurant menu.'],
];
const TIMELINE: [string, string, string][] = [['21:58 · Connection lost', 'Offline', '#F5A524'], ['22:00–01:40 · 63 sales', 'Saved on till', '#FFB27D'], ['01:42 · Back online', 'All synced', '#4ADE80']];

export function Landing() {
  const [yearly, setYearly] = useState(false);
  const [menu, setMenu] = useState(false);
  const fmt = (n: number) => n.toLocaleString('en-US');

  return (
    <div className="lp" style={{ letterSpacing: '-0.006em' }}>
      <header className="pad" style={{ position: 'sticky', top: 0, zIndex: 5, paddingTop: 16 }}>
        <div className="glass wrap" style={{ borderRadius: 20, padding: '10px 10px 10px 18px', display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 12 }}>
          <a href="#top" aria-label="Tilli home" style={{ display: 'inline-flex' }}><Logo height={30} /></a>
          <nav aria-label="Main" className="md-hide" style={{ display: 'flex', gap: 28, fontSize: 14, fontWeight: 600 }}>
            <a href="#features">Features</a><a href="#offline">Offline</a><a href="#pricing">Pricing</a><a href="#faq">Questions</a>
          </nav>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <Link to="/signin" className="sm-hide" style={{ height: 42, display: 'inline-flex', alignItems: 'center', padding: '0 16px', borderRadius: 12, fontSize: 14, fontWeight: 600 }}>Sign in</Link>
            <Link to="/register" style={{ height: 42, display: 'inline-flex', alignItems: 'center', padding: '0 18px', borderRadius: 12, background: '#16141F', color: '#fff', fontSize: 14, fontWeight: 700 }}>Start free</Link>
            <button aria-label="Menu" aria-expanded={menu} onClick={() => setMenu((m) => !m)} className="grid min-[981px]:hidden" style={{ width: 42, height: 42, borderRadius: 12, border: '1px solid rgba(22,20,31,.1)', background: 'rgba(255,255,255,.6)', placeItems: 'center' }}>
              <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#16141f" strokeWidth="2" strokeLinecap="round"><path d={menu ? 'M18 6 6 18M6 6l12 12' : 'M4 7h16M4 12h16M4 17h16'} /></svg>
            </button>
          </div>
        </div>
        {menu && (
          <nav aria-label="Main" className="glass wrap animate-rise flex min-[981px]:hidden" style={{ marginTop: 8, borderRadius: 18, padding: 8, flexDirection: 'column' }}>
            {[['#features', 'Features'], ['#offline', 'Offline'], ['#pricing', 'Pricing'], ['#faq', 'Questions']].map(([h, t]) => <a key={h} href={h} onClick={() => setMenu(false)} style={{ padding: '12px 14px', fontSize: 16, fontWeight: 600 }}>{t}</a>)}
            <Link to="/signin" style={{ padding: '12px 14px', fontSize: 16, fontWeight: 600 }}>Sign in</Link>
          </nav>
        )}
      </header>

      <main id="top">
        <section className="pad" style={{ paddingTop: 72, paddingBottom: 40 }}>
          <div className="wrap stack" style={{ gap: 48, alignItems: 'center' }}>
            <div style={{ flex: '1 1 520px', minWidth: 0 }}>
              <span className="glass" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, height: 34, padding: '0 14px', borderRadius: 999, fontSize: 13, fontWeight: 600 }}><span style={{ width: 8, height: 8, borderRadius: '50%', background: '#FF6A00' }} />Built in Uganda for bars and restaurants</span>
              <h1 className="h1">The till that keeps selling when the internet doesn't.</h1>
              <p style={{ margin: '20px 0 0', maxWidth: 540, fontSize: 18, lineHeight: 1.55, color: '#55526A' }}>Fast orders, tables named your way, Mobile Money, EFRIS receipts and an End of Day that balances to the shilling. On the phones and tablets you already have.</p>
              <div className="stack" style={{ gap: 10, marginTop: 30 }}>
                <Link to="/register" style={{ height: 54, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 24px', borderRadius: 14, background: '#16141F', color: '#fff', fontSize: 16, fontWeight: 700, boxShadow: '0 10px 30px -12px rgba(22,20,31,.5)' }}>Start your 30-day free trial</Link>
                <a href="#pricing" className="glass" style={{ height: 54, display: 'inline-flex', alignItems: 'center', justifyContent: 'center', padding: '0 22px', borderRadius: 14, fontSize: 16, fontWeight: 700 }}>See pricing</a>
              </div>
              <p style={{ margin: '14px 0 0', fontSize: 13, color: '#6B6878', fontWeight: 500 }}>No card needed. Set up in about 10 minutes.</p>
            </div>

            <div className="hero-art" aria-hidden="true" style={{ flex: '1 1 520px', minWidth: 0, position: 'relative', height: 500 }}>
              <img src="/img/hero-rooftop.jpg" alt="" style={{ position: 'absolute', top: 0, right: 0, width: '88%', height: 440, objectFit: 'cover', borderRadius: 32, boxShadow: '0 24px 60px -18px rgba(22,20,31,.35)' }} />
              <div className="glass" style={{ position: 'absolute', left: 0, top: 150, width: 300, maxWidth: '78%', borderRadius: 26, padding: 14, background: 'rgba(255,255,255,.82)' }}>
                <div className="glass-dark" style={{ borderRadius: 16, padding: '12px 14px' }}>
                  <div style={{ fontSize: 12, color: '#C9C5D6', fontWeight: 600 }}>Open tables</div><div style={{ fontSize: 18, fontWeight: 700 }}>6 · UGX 412,500</div>
                </div>
                <div style={{ display: 'grid', gridTemplateColumns: 'repeat(2, minmax(0, 1fr))', gap: 8, marginTop: 10 }}>
                  {HERO_TABLES.map((t) => (
                    <div key={t.name} style={{ borderRadius: 14, padding: '10px 12px', background: 'rgba(255,255,255,.9)', border: '1px solid rgba(22,20,31,.07)' }}>
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13, fontWeight: 700 }}><span style={{ width: 10, height: 10, borderRadius: 3, background: t.dot }} />{t.name}</div>
                      <div className="num" style={{ fontSize: 15, fontWeight: 800, marginTop: 6 }}>{t.total}</div>
                      <div style={{ fontSize: 11, color: '#6B6878', fontWeight: 600, marginTop: 2 }}>{t.meta}</div>
                    </div>
                  ))}
                </div>
              </div>
              <div className="glass sm-hide" style={{ position: 'absolute', right: 24, bottom: 0, width: 210, borderRadius: 24, padding: 14, background: 'rgba(255,255,255,.92)' }}>
                <div style={{ fontSize: 12, fontWeight: 600, color: '#6B6878' }}>Table 5 Brown · Sarah</div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginTop: 10, fontWeight: 600 }}><span>4 × Nile Special</span><span>24,000</span></div>
                <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginTop: 4, fontWeight: 600 }}><span>1 × Rolex</span><span>5,000</span></div>
                <div style={{ height: 44, borderRadius: 12, background: '#FF6A00', color: '#16141F', fontWeight: 800, fontSize: 14, display: 'grid', placeItems: 'center', marginTop: 12 }}>Pay UGX 29,000</div>
              </div>
              <div className="glass" style={{ position: 'absolute', left: 24, top: 72, borderRadius: 16, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 10, background: 'rgba(255,255,255,.92)' }}>
                <span style={{ width: 10, height: 10, borderRadius: '50%', background: '#F5A524' }} /><span style={{ fontSize: 13, fontWeight: 700 }}>Offline · 14 sales saved</span>
              </div>
              <div className="glass" style={{ position: 'absolute', right: 36, top: 24, borderRadius: 16, padding: '10px 14px', display: 'flex', alignItems: 'center', gap: 8, background: 'rgba(255,255,255,.92)' }}>
                <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="#15803D" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round"><path d="M20 6 9 17l-5-5" /></svg>
                <span style={{ fontSize: 13, fontWeight: 700 }}>EFRIS receipt fiscalised</span>
              </div>
            </div>
          </div>
        </section>

        <section aria-label="Tilli at work" className="pad" style={{ paddingTop: 24, paddingBottom: 8 }}>
          <div className="wrap" style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(240px, 1fr))', gap: 14 }}>
            {SHOTS.map((p) => (
              <figure key={p.src} className="lift" style={{ margin: 0, position: 'relative', height: 300, borderRadius: 26, overflow: 'hidden', boxShadow: '0 0 0 1px rgba(22,20,31,.07), 0 10px 30px -12px rgba(22,20,31,.25)' }}>
                <img src={p.src} alt={p.alt} loading="lazy" style={{ width: '100%', height: '100%', objectFit: 'cover', objectPosition: p.pos }} />
                <figcaption className="glass" style={{ position: 'absolute', left: 12, bottom: 12, borderRadius: 14, padding: '8px 12px', fontSize: 13, fontWeight: 700, background: 'rgba(255,255,255,.86)' }}>{p.label}</figcaption>
              </figure>
            ))}
          </div>
        </section>

        <section id="features" className="pad" style={{ paddingTop: 56, paddingBottom: 56, scrollMarginTop: 90 }}>
          <div className="wrap">
            <h2 className="h2" style={{ maxWidth: 640 }}>Everything a busy night needs. Nothing it doesn't.</h2>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(260px, 1fr))', gap: 14, marginTop: 32 }}>
              {FEATURES.map(([title, body], i) => (
                <article key={title} className="glass lift" style={{ borderRadius: 22, padding: 22 }}>
                  <div style={{ width: 40, height: 40, borderRadius: 12, background: '#FFF1E8', color: '#D9480F', display: 'grid', placeItems: 'center', fontWeight: 800, fontSize: 15 }}>{String(i + 1).padStart(2, '0')}</div>
                  <h3 style={{ margin: '16px 0 0', fontSize: 18, fontWeight: 700, letterSpacing: '-0.3px' }}>{title}</h3>
                  <p style={{ margin: '8px 0 0', fontSize: 15, lineHeight: 1.55, color: '#55526A' }}>{body}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        <section id="offline" className="pad" style={{ paddingTop: 24, paddingBottom: 56, scrollMarginTop: 90 }}>
          <div className="glass-dark bg-night wrap stack" style={{ borderRadius: 32, padding: '56px 48px', gap: 40, alignItems: 'center', boxSizing: 'border-box' }}>
            <div style={{ flex: '1 1 480px', minWidth: 0 }}>
              <div style={{ fontSize: 13, fontWeight: 700, color: '#FFB27D', letterSpacing: '0.4px' }}>WORKS OFFLINE ALL NIGHT</div>
              <h2 className="h2" style={{ marginTop: 10, lineHeight: 1.1 }}>Internet off at 10 pm? Keep pouring.</h2>
              <p style={{ margin: '14px 0 0', fontSize: 17, lineHeight: 1.6, color: '#D8D5E2' }}>Every order and payment is saved on the till first. When the connection comes back, Tilli syncs on its own and sends your EFRIS receipts within URA's 24 hours.</p>
            </div>
            <div style={{ flex: '1 1 380px', minWidth: 0, display: 'flex', flexDirection: 'column', gap: 10 }}>
              {TIMELINE.map(([l, r, c]) => (
                <div key={l} style={{ borderRadius: 16, background: 'rgba(255,255,255,.06)', border: '1px solid rgba(255,255,255,.1)', padding: '14px 16px', display: 'flex', justifyContent: 'space-between', gap: 12, fontSize: 15, fontWeight: 600 }}><span>{l}</span><span style={{ color: c }}>{r}</span></div>
              ))}
            </div>
          </div>
        </section>

        <section id="pricing" className="pad" style={{ paddingTop: 40, paddingBottom: 56, scrollMarginTop: 90 }}>
          <div className="wrap">
            <div className="stack" style={{ justifyContent: 'space-between', alignItems: 'flex-end', gap: 16 }}>
              <div><h2 className="h2">Simple monthly pricing</h2><p style={{ margin: '8px 0 0', fontSize: 16, color: '#55526A' }}>30 days free on any plan. Pay with MTN MoMo or Airtel Money.</p></div>
              <div role="group" aria-label="Billing" className="glass" style={{ display: 'inline-flex', padding: 4, borderRadius: 14, alignSelf: 'flex-start' }}>
                {[['Monthly', false], ['Yearly · 2 months free', true]].map(([t, y]) => (
                  <button key={String(t)} aria-pressed={yearly === y} onClick={() => setYearly(y as boolean)} style={{ height: 38, padding: '0 16px', borderRadius: 10, border: 'none', background: yearly === y ? '#16141F' : 'transparent', color: yearly === y ? '#fff' : '#16141F', fontSize: 14, fontWeight: yearly === y ? 700 : 600 }}>{t}</button>
                ))}
              </div>
            </div>
            <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(280px, 1fr))', gap: 14, marginTop: 28, alignItems: 'stretch' }}>
              {PLANS.map((p) => (
                <article key={p.name} className={p.popular ? 'glass-dark' : 'glass'} style={{ borderRadius: 26, padding: 26, display: 'flex', flexDirection: 'column' }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}><h3 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>{p.name}</h3>
                    {p.popular && <span style={{ fontSize: 12, fontWeight: 800, background: '#FF6A00', color: '#16141F', padding: '5px 10px', borderRadius: 999 }}>Recommended</span>}</div>
                  <div style={{ marginTop: 14, fontSize: 14, fontWeight: 600, opacity: 0.75 }}>UGX</div>
                  <div className="num" style={{ fontSize: 44, fontWeight: 800, letterSpacing: '-1.5px', lineHeight: 1 }}>{fmt(yearly ? p.monthly * 10 : p.monthly)}<span style={{ fontSize: 15, fontWeight: 600, letterSpacing: 0, opacity: 0.7 }}> / {yearly ? 'year' : 'month'}</span></div>
                  <p style={{ margin: '12px 0 20px', fontSize: 14, lineHeight: 1.55, opacity: 0.8 }}>{p.blurb}</p>
                  <Link to="/register" style={{ marginTop: 'auto', height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center', borderRadius: 14, fontSize: 15, fontWeight: 700, background: p.popular ? '#FF6A00' : '#16141F', color: p.popular ? '#16141F' : '#fff' }}>Start free</Link>
                </article>
              ))}
            </div>
            <p style={{ margin: '14px 0 0', fontSize: 13, color: '#6B6878' }}>EFRIS is included in Pro and UGX 120,000 a month on other plans. Prices exclude VAT.</p>
          </div>
        </section>

        <section id="faq" className="pad" style={{ paddingTop: 24, paddingBottom: 56, scrollMarginTop: 90 }}>
          <div style={{ maxWidth: 860, margin: '0 auto' }}>
            <h2 className="h2" style={{ marginBottom: 20 }}>Questions</h2>
            <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
              {FAQ.map(([q, a]) => (
                <details key={q} className="glass" style={{ borderRadius: 18, padding: '18px 20px' }}>
                  <summary style={{ fontSize: 16, fontWeight: 700, cursor: 'pointer' }}>{q}</summary>
                  <p style={{ margin: '10px 0 0', fontSize: 15, lineHeight: 1.6, color: '#55526A' }}>{a}</p>
                </details>
              ))}
            </div>
          </div>
        </section>
      </main>

      <footer className="pad" style={{ paddingTop: 24, paddingBottom: 40 }}>
        <div className="glass-dark wrap stack" style={{ borderRadius: 28, padding: '36px 40px', justifyContent: 'space-between', alignItems: 'center', gap: 24, boxSizing: 'border-box' }}>
          <div><Logo dark height={34} /><p style={{ margin: '12px 0 0', fontSize: 14, color: '#C9C5D6' }}>A Kemlok Technologies product · Kampala</p></div>
          <div style={{ display: 'flex', gap: 22, flexWrap: 'wrap', fontSize: 14, fontWeight: 600 }}>
            <a href="#top" style={{ color: '#fff' }}>Terms</a><a href="#top" style={{ color: '#fff' }}>Privacy</a><a href="#top" style={{ color: '#fff' }}>Support on WhatsApp</a>
            <Link to="/signin" style={{ color: '#fff' }}>Sign in</Link>
          </div>
        </div>
      </footer>
    </div>
  );
}
