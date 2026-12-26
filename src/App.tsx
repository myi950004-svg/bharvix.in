import { useEffect, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  ArrowUp,
  ArrowUpRight,
  Check,
  Compass,
  Globe,
  Layers,
  LayoutGrid,
  Menu,
  Scale,
  Sparkles,
  Terminal,
  X,
} from 'lucide-react';
import {
  auth,
  logOut,
  signInWithGoogle,
  testFirestoreConnection,
} from './lib/firebase';
import { NexusScene } from './components/NexusScene';
import { AiSuite } from './components/AiSuite';
import { WorkspaceSection, type ManagedWebsite } from './components/WorkspaceSection';

const SERVICES = [
  {
    icon: <Sparkles className="w-5 h-5" />,
    label: '01 / DIGITAL',
    title: 'Digital Solutions',
    description: 'Digital assistance and smart solutions designed around modern online needs.',
  },
  {
    icon: <Terminal className="w-5 h-5" />,
    label: '02 / TECHNOLOGY',
    title: 'Technology',
    description: 'Exploring useful technology, AI tools, and interactive 3D experiences.',
  },
  {
    icon: <LayoutGrid className="w-5 h-5" />,
    label: '03 / WEB',
    title: 'Website Solutions',
    description: 'Modern website experiences for individuals, projects, and growing businesses.',
  },
  {
    icon: <Compass className="w-5 h-5" />,
    label: '04 / CONNECT',
    title: 'Online Connectivity',
    description: 'Connecting people with useful digital information and verified online resources.',
  },
];

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [scrollProgress, setScrollProgress] = useState(0);
  const [showBackTop, setShowBackTop] = useState(false);
  const [clockText, setClockText] = useState('Loading...');
  const [publicWebsites, setPublicWebsites] = useState<ManagedWebsite[]>([]);
  const [bookmarkRefreshKey, setBookmarkRefreshKey] = useState(0);

  const loadPublicWebsites = async () => {
    try {
      const res = await fetch('/api/websites');
      if (!res.ok) return;
      const data = await res.json();
      setPublicWebsites(Array.isArray(data.websites) ? data.websites : []);
    } catch {
      // Keep portal rendering cleanly
    }
  };

  useEffect(() => {
    testFirestoreConnection();
    loadPublicWebsites();
    const unsub = onAuthStateChanged(auth, (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const updateClock = () => {
      const now = new Date();
      setClockText(
        now.toLocaleString('en-IN', {
          weekday: 'long',
          day: '2-digit',
          month: 'long',
          year: 'numeric',
          hour: '2-digit',
          minute: '2-digit',
          second: '2-digit',
        }),
      );
    };
    updateClock();
    const timer = setInterval(updateClock, 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const onScroll = () => {
      const top = window.scrollY || document.documentElement.scrollTop;
      const height = document.documentElement.scrollHeight - window.innerHeight;
      setScrollProgress(height > 0 ? (top / height) * 100 : 0);
      setShowBackTop(top > 420);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();
    return () => window.removeEventListener('scroll', onScroll);
  }, []);

  const navItems = [
    { href: '#home', label: 'Home' },
    { href: '#about', label: 'About' },
    { href: '#nexus-3d', label: '3D Nexus' },
    { href: '#ai-suite', label: 'AI Studio' },
    { href: '#websites', label: 'Websites' },
    { href: '#workspace', label: 'Workspace' },
    { href: '#contact', label: 'Contact' },
  ];

  return (
    <div className="min-h-screen bg-white text-[#182b45]">
      {/* Scroll progress indicator */}
      <div
        className="fixed top-0 left-0 h-[3px] z-[9999] bg-gradient-to-r from-[#1769e8] to-[#48c6ef]"
        style={{ width: `${scrollProgress}%` }}
      />

      {/* HEADER */}
      <header className="sticky top-0 z-40 bg-white/95 backdrop-blur-md border-b border-[#e4ebf4]">
        <div className="w-[min(1160px,92%)] mx-auto min-h-[78px] flex items-center justify-between gap-4">
          <a href="#home" className="inline-flex items-center gap-2.5 shrink-0">
            <span className="w-10 h-10 rounded-xl bg-gradient-to-br from-[#1769e8] to-[#48c6ef] text-white font-black text-xl grid place-items-center shadow-md shadow-[#1769e8]/25">
              B
            </span>
            <span className="text-[#071a35] text-xl font-black tracking-[0.12em]">BHARVIX</span>
          </a>

          <nav className="hidden lg:flex items-center gap-6">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                className="text-xs font-bold text-slate-600 hover:text-[#1769e8] transition"
              >
                {item.label}
              </a>
            ))}
          </nav>

          <div className="hidden sm:flex items-center gap-2.5">
            {user ? (
              <button
                type="button"
                onClick={() => logOut()}
                className="px-3.5 py-2 rounded-lg border border-[#d6e2f0] text-xs font-bold text-[#071a35] hover:border-[#1769e8] transition"
              >
                {user.displayName?.split(' ')[0] || 'Account'} • Sign Out
              </button>
            ) : (
              <button
                type="button"
                onClick={() => signInWithGoogle()}
                className="px-3.5 py-2 rounded-lg border border-[#d6e2f0] text-xs font-bold text-[#071a35] hover:border-[#1769e8] hover:text-[#1769e8] transition"
              >
                Google Sign In
              </button>
            )}
            <a
              href="#contact"
              className="inline-flex items-center gap-1 px-4 py-2 rounded-lg bg-[#071a35] hover:bg-[#1769e8] text-white text-xs font-extrabold transition"
            >
              Get in Touch <ArrowUpRight className="w-3.5 h-3.5" />
            </a>
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            aria-label="Toggle navigation menu"
            className="lg:hidden p-2 rounded-lg text-[#071a35] hover:bg-[#f4f8fd]"
          >
            {menuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>

        {menuOpen && (
          <div className="lg:hidden border-t border-[#e4ebf4] bg-white px-5 py-4 space-y-2 shadow-lg">
            {navItems.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMenuOpen(false)}
                className="block py-2 text-sm font-bold text-slate-700 border-b border-slate-100"
              >
                {item.label}
              </a>
            ))}
            <button
              type="button"
              onClick={() => {
                setMenuOpen(false);
                if (user) logOut();
                else signInWithGoogle();
              }}
              className="w-full mt-2 rounded-lg bg-[#1769e8] text-white text-xs font-bold py-2.5"
            >
              {user ? 'Sign Out' : 'Continue with Google'}
            </button>
          </div>
        )}
      </header>

      <main>
        {/* HERO SECTION */}
        <section
          id="home"
          className="relative overflow-hidden py-20 lg:py-24 bg-gradient-to-br from-[#f7faff] to-[#edf5ff]"
        >
          <div className="w-[min(1160px,92%)] mx-auto grid grid-cols-1 lg:grid-cols-12 items-center gap-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 rounded-full bg-white border border-[#e4ebf4] px-3.5 py-1.5 text-[10px] font-black tracking-[0.14em] text-[#1769e8]">
                <span className="w-2 h-2 rounded-full bg-[#19bd81]" />
                DIGITAL INNOVATION PLATFORM
              </div>

              <h1 className="mt-6 text-4xl sm:text-5xl lg:text-6xl font-black text-[#071a35] leading-[1.08] tracking-tight">
                Building a
                <span className="block text-[#1769e8]">Smarter Digital</span>
                Future.
              </h1>

              <p className="mt-5 max-w-xl text-sm sm:text-base text-slate-600 leading-relaxed">
                Welcome to BHARVIX — one central destination for digital platforms, interactive 3D
                architecture, AI intelligence, semantic search, websites, and online solutions.
              </p>

              <div className="mt-7 flex flex-wrap gap-3">
                <a
                  href="#ai-suite"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-gradient-to-r from-[#1769e8] to-[#278be8] text-white text-xs font-extrabold shadow-lg shadow-[#1769e8]/25 hover:-translate-y-0.5 transition"
                >
                  Open AI Studio <ArrowUpRight className="w-4 h-4" />
                </a>
                <a
                  href="#nexus-3d"
                  className="inline-flex items-center gap-2 px-6 py-3 rounded-xl bg-white border border-[#cbd8e8] text-[#071a35] text-xs font-extrabold hover:border-[#1769e8] hover:text-[#1769e8] transition"
                >
                  Explore 3D Nexus
                </a>
              </div>

              <div className="mt-6 flex items-center gap-2 text-xs font-bold text-slate-500">
                <Check className="w-4 h-4 text-[#19bd81]" />
                Technology • Innovation • Digital Growth
              </div>

              <div className="mt-6 inline-flex items-center gap-3 rounded-xl bg-white border border-[#e4ebf4] px-4 py-3 shadow-sm">
                <span className="w-2.5 h-2.5 rounded-full bg-[#19bd81]" />
                <div>
                  <small className="block text-[9px] font-extrabold tracking-widest text-slate-400">
                    YOUR DIGITAL SPACE
                  </small>
                  <strong className="block text-xs sm:text-sm font-bold text-[#071a35]">
                    {clockText}
                  </strong>
                </div>
              </div>
            </div>

            {/* Hero Brand Emblem Card */}
            <div className="lg:col-span-5 flex justify-center">
              <div className="relative w-full max-w-[390px] rounded-3xl bg-gradient-to-br from-[#071a35] to-[#143c69] p-7 text-white shadow-2xl">
                <div className="flex items-center justify-between text-xs font-black">
                  <span className="text-2xl">B.</span>
                  <span className="inline-flex items-center gap-2 text-[9px] tracking-[0.14em] text-[#d2e8ff]">
                    <span className="w-2 h-2 rounded-full bg-[#19bd81]" />
                    MASTER PORTAL
                  </span>
                </div>
                <div className="h-[220px] flex items-center justify-center relative">
                  <div className="w-48 h-48 rounded-full border border-[#48c6ef]/30 absolute" />
                  <div className="w-36 h-36 rounded-full border border-dashed border-[#48c6ef]/45 absolute" />
                  <div className="w-24 h-24 rounded-3xl bg-gradient-to-br from-[#1769e8] to-[#48c6ef] grid place-items-center text-5xl font-black shadow-2xl shadow-[#48c6ef]/30">
                    B
                  </div>
                </div>
                <div className="pt-4 border-t border-white/15 flex items-center justify-between text-[11px] font-extrabold tracking-widest">
                  <span>BHARVIX</span>
                  <span className="text-[#9bbbdc] text-[9px]">EST. DIGITAL FUTURE</span>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* STATS STRIP */}
        <section className="py-8 bg-white border-b border-[#e4ebf4]">
          <div className="w-[min(1160px,92%)] mx-auto grid grid-cols-2 md:grid-cols-4 gap-5">
            {[
              { icon: <Globe className="w-5 h-5" />, title: 'One', sub: 'Master Portal' },
              { icon: <LayoutGrid className="w-5 h-5" />, title: 'Multiple', sub: 'Digital Platforms' },
              { icon: <Sparkles className="w-5 h-5" />, title: 'AI + 3D', sub: 'Interactive Tools' },
              { icon: <Layers className="w-5 h-5" />, title: 'Cloud', sub: 'SQL & Firestore' },
            ].map((s) => (
              <div key={s.sub} className="flex items-center gap-3">
                <div className="w-10 h-10 rounded-xl bg-[#edf5ff] text-[#1769e8] grid place-items-center shrink-0">
                  {s.icon}
                </div>
                <div>
                  <strong className="block text-sm font-black text-[#071a35]">{s.title}</strong>
                  <small className="block text-[11px] text-slate-500 font-medium">{s.sub}</small>
                </div>
              </div>
            ))}
          </div>
        </section>

        {/* ABOUT SECTION */}
        <section id="about" className="py-24 bg-[#f4f8fd]">
          <div className="w-[min(1160px,92%)] mx-auto">
            <div className="max-w-2xl mx-auto text-center mb-12">
              <span className="text-[10px] font-black tracking-[0.2em] text-[#1769e8]">
                ABOUT BHARVIX
              </span>
              <h2 className="mt-3 text-3xl sm:text-4xl font-black text-[#071a35] tracking-tight">
                Technology with a <span className="text-[#1769e8]">Purpose.</span>
              </h2>
              <p className="mt-3 text-sm text-slate-600">
                Our focus is to make digital experiences simpler, smarter, and more accessible.
              </p>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
              <div className="lg:col-span-7 rounded-3xl p-8 sm:p-10 bg-gradient-to-br from-[#071a35] to-[#153e6c] text-white shadow-xl">
                <div className="w-12 h-12 rounded-2xl bg-gradient-to-br from-[#1769e8] to-[#48c6ef] grid place-items-center text-xl font-black">
                  B.
                </div>
                <h3 className="mt-6 text-2xl font-black">Welcome to BHARVIX</h3>
                <p className="mt-4 text-sm text-[#b9cce2] leading-relaxed">
                  BHARVIX is a digital initiative focused on modern technology, website solutions,
                  and connected online platforms. Our goal is to bring useful digital services
                  together through one simple, reliable, and professional experience.
                </p>
                <a
                  href="#contact"
                  className="inline-block mt-6 text-xs font-extrabold text-[#6bcaf4] hover:underline"
                >
                  Connect With Us →
                </a>
              </div>

              <div className="lg:col-span-5 space-y-3">
                {[
                  { n: '01', t: 'Digital First', d: 'Modern cloud solutions for a connected world.' },
                  { n: '02', t: 'Simple Experience', d: 'Clean, accessible, easy-to-use digital workflows.' },
                  { n: '03', t: 'Future Focused', d: 'AI, 3D WebGL, and scalable ideas for tomorrow.' },
                ].map((c) => (
                  <div
                    key={c.n}
                    className="rounded-2xl bg-white border border-[#e4ebf4] p-5 hover:shadow-md transition"
                  >
                    <span className="text-[10px] font-black text-[#1769e8]">{c.n}</span>
                    <h3 className="text-base font-extrabold text-[#071a35] mt-1">{c.t}</h3>
                    <p className="text-xs text-slate-600 mt-1">{c.d}</p>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </section>

        {/* ECOSYSTEM / PLATFORM SERVICES */}
        <section id="platform" className="py-24 bg-white">
          <div className="w-[min(1160px,92%)] mx-auto">
            <div className="max-w-2xl mx-auto text-center mb-12">
              <span className="text-[10px] font-black tracking-[0.2em] text-[#1769e8]">
                OUR ECOSYSTEM
              </span>
              <h2 className="mt-3 text-3xl sm:text-4xl font-black text-[#071a35] tracking-tight">
                One Platform. <span className="text-[#1769e8]">New Possibilities.</span>
              </h2>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
              {SERVICES.map((svc) => (
                <article
                  key={svc.label}
                  className="rounded-2xl border border-[#e4ebf4] bg-white p-6 hover:-translate-y-1 hover:border-[#b6d5ff] hover:shadow-lg transition"
                >
                  <div className="w-12 h-12 rounded-xl bg-[#edf5ff] text-[#1769e8] grid place-items-center">
                    {svc.icon}
                  </div>
                  <span className="block mt-5 text-[10px] font-black tracking-wider text-slate-400">
                    {svc.label}
                  </span>
                  <h3 className="mt-2 text-base font-extrabold text-[#071a35]">{svc.title}</h3>
                  <p className="mt-2 text-xs text-slate-600 leading-relaxed">{svc.description}</p>
                </article>
              ))}
            </div>
          </div>
        </section>

        {/* THREE.JS INTERACTIVE 3D NEXUS */}
        <section id="nexus-3d" className="w-full">
          <NexusScene />
        </section>

        {/* AI SUITE (CHATBOT, LIVE SEARCH, SMART MATCH, EDITABLE SVG LAYERS) */}
        <AiSuite
          user={user}
          onBookmarkSaved={() => setBookmarkRefreshKey((k) => k + 1)}
        />

        {/* WEBSITES DIRECTORY (Official + Cloud SQL Managed) */}
        <section id="websites" className="py-24 bg-white border-b border-[#e4ebf4]">
          <div className="w-[min(1160px,92%)] mx-auto">
            <div className="max-w-2xl mx-auto text-center mb-12">
              <span className="text-[10px] font-black tracking-[0.2em] text-[#1769e8]">
                OUR DIGITAL NETWORK
              </span>
              <h2 className="mt-3 text-3xl sm:text-4xl font-black text-[#071a35] tracking-tight">
                Explore Our <span className="text-[#1769e8]">Websites.</span>
              </h2>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-center rounded-3xl border border-[#e4ebf4] bg-[#f4f8fd] p-7 sm:p-10 shadow-sm">
              <div className="lg:col-span-7">
                <span className="text-[10px] font-black tracking-wider text-slate-500">
                  OFFICIAL WEBSITE
                </span>
                <h3 className="mt-2 text-2xl sm:text-3xl font-black text-[#071a35]">
                  BHARVIX Digital Portal
                </h3>
                <p className="mt-3 text-sm text-slate-600 max-w-md leading-relaxed">
                  Welcome to the official BHARVIX digital presence. Explore our platform and
                  connect with us for digital enquiries.
                </p>
                <a
                  href="https://bharvix.in/"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#1769e8] hover:bg-[#1053bd] text-white text-xs font-extrabold px-5 py-3 shadow-md shadow-[#1769e8]/25 transition"
                >
                  Visit BHARVIX <ArrowUpRight className="w-4 h-4" />
                </a>
              </div>
              <div className="lg:col-span-5 flex justify-center">
                <div className="w-full max-w-[300px] rounded-2xl bg-white p-4 shadow-xl border border-[#e4ebf4] -rotate-2">
                  <div className="flex gap-1.5 mb-3">
                    <span className="w-2 h-2 rounded-full bg-slate-200" />
                    <span className="w-2 h-2 rounded-full bg-slate-200" />
                    <span className="w-2 h-2 rounded-full bg-slate-200" />
                  </div>
                  <div className="p-2 space-y-2.5">
                    <span className="block text-2xl font-black text-[#1769e8]">B.</span>
                    <div className="h-2 rounded-full bg-[#8cb9ef] w-11/12" />
                    <div className="h-2 rounded-full bg-[#dce8f6] w-2/3" />
                    <div className="h-14 rounded-lg bg-gradient-to-r from-[#1769e8] to-[#48c6ef] mt-3" />
                  </div>
                </div>
              </div>
            </div>

            {publicWebsites.length > 0 && (
              <div className="mt-8 grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-5">
                {publicWebsites.map((site) => (
                  <article
                    key={site.id}
                    className="rounded-2xl border border-[#e4ebf4] bg-white p-6 hover:-translate-y-0.5 hover:shadow-lg transition"
                  >
                    <span className="text-[10px] font-black uppercase tracking-wider text-[#1769e8]">
                      {site.category}
                    </span>
                    <h3 className="mt-2 text-base font-extrabold text-[#071a35]">{site.name}</h3>
                    <p className="mt-2 text-xs text-slate-600 leading-relaxed">{site.description}</p>
                    <a
                      href={site.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 mt-4 text-xs font-extrabold text-[#1769e8] hover:underline"
                    >
                      Visit Website →
                    </a>
                  </article>
                ))}
              </div>
            )}
          </div>
        </section>

        {/* AUTHENTICATED WORKSPACE (Cloud SQL + Firestore) */}
        <WorkspaceSection
          user={user}
          authReady={authReady}
          onWebsitesChanged={loadPublicWebsites}
          bookmarkRefreshKey={bookmarkRefreshKey}
        />

        {/* CONTACT SECTION */}
        <section id="contact" className="py-20 bg-[#f4f8fd]">
          <div className="w-[min(1160px,92%)] mx-auto">
            <div className="rounded-3xl bg-gradient-to-br from-[#071a35] to-[#143e6d] p-8 sm:p-12 text-white shadow-2xl grid grid-cols-1 lg:grid-cols-12 gap-10">
              <div className="lg:col-span-6">
                <span className="text-[10px] font-black tracking-[0.2em] text-[#48c6ef]">
                  GET IN TOUCH
                </span>
                <h2 className="mt-3 text-3xl sm:text-4xl font-black leading-tight">
                  Let&apos;s Connect and
                  <span className="block text-[#48c6ef]">Grow Together.</span>
                </h2>
                <p className="mt-4 text-sm text-[#b6cbe2]">
                  Have a question, idea, or digital enquiry? Contact BHARVIX through WhatsApp or email.
                </p>
                <a
                  href="https://wa.me/919455112247"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="mt-6 inline-flex items-center gap-2 rounded-xl bg-[#16a66a] hover:bg-[#118553] text-white text-xs font-extrabold px-6 py-3 transition"
                >
                  WhatsApp Us <ArrowUpRight className="w-4 h-4" />
                </a>
              </div>

              <div className="lg:col-span-6 space-y-3">
                {[
                  {
                    href: 'https://wa.me/919455112247',
                    icon: 'W',
                    label: 'WHATSAPP / SMS',
                    value: '+91 94551 12247',
                    external: true,
                  },
                  {
                    href: 'mailto:up.csc.com@gmail.com',
                    icon: '@',
                    label: 'EMAIL ADDRESS',
                    value: 'up.csc.com@gmail.com',
                    external: false,
                  },
                  {
                    href: 'https://instagram.com/ia.mmanish',
                    icon: '◎',
                    label: 'INSTAGRAM',
                    value: '@ia.mmanish',
                    external: true,
                  },
                ].map((c) => (
                  <a
                    key={c.label}
                    href={c.href}
                    target={c.external ? '_blank' : undefined}
                    rel={c.external ? 'noopener noreferrer' : undefined}
                    className="flex items-center gap-4 rounded-xl border border-white/15 bg-white/10 hover:bg-white/15 p-4 transition"
                  >
                    <span className="w-10 h-10 rounded-lg bg-[#48c6ef]/20 grid place-items-center font-black shrink-0">
                      {c.icon}
                    </span>
                    <div className="min-w-0">
                      <small className="block text-[9px] font-bold tracking-wider text-[#9cb9d8]">
                        {c.label}
                      </small>
                      <strong className="block text-sm font-bold break-all">{c.value}</strong>
                    </div>
                    <ArrowUpRight className="w-4 h-4 text-[#6bcaf4] ml-auto shrink-0" />
                  </a>
                ))}
              </div>
            </div>

            {/* Legal Guidance Card */}
            <div className="mt-8 rounded-2xl border border-[#e4ebf4] bg-white p-7 sm:p-9 flex flex-col sm:flex-row sm:items-center justify-between gap-5">
              <div className="flex items-start gap-4">
                <div className="w-12 h-12 rounded-xl bg-[#edf5ff] text-[#1769e8] grid place-items-center shrink-0">
                  <Scale className="w-6 h-6" />
                </div>
                <div>
                  <span className="text-[10px] font-black tracking-[0.18em] text-[#1769e8]">
                    LEGAL ASSISTANCE
                  </span>
                  <h3 className="text-xl font-black text-[#071a35] mt-1">Need Legal Guidance?</h3>
                  <p className="text-xs text-slate-600 mt-1">
                    For legal enquiries and assistance, connect directly with our Advocate contact.
                  </p>
                </div>
              </div>
              <a
                href="https://wa.me/919118466900"
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#071a35] hover:bg-[#1769e8] text-white text-xs font-extrabold px-5 py-3 whitespace-nowrap transition"
              >
                WhatsApp Advocate <ArrowUpRight className="w-4 h-4" />
              </a>
            </div>
          </div>
        </section>
      </main>

      {/* FOOTER */}
      <footer className="bg-[#06152b] text-white pt-16 pb-6">
        <div className="w-[min(1160px,92%)] mx-auto">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-10 pb-10 border-b border-white/10">
            <div>
              <a href="#home" className="inline-flex items-center gap-2.5">
                <span className="w-9 h-9 rounded-xl bg-gradient-to-br from-[#1769e8] to-[#48c6ef] grid place-items-center font-black">
                  B
                </span>
                <span className="font-black text-lg tracking-[0.12em]">BHARVIX</span>
              </a>
              <p className="mt-4 text-xs text-[#91a5bd] max-w-xs leading-relaxed">
                Building a smarter digital future through technology and innovation.
              </p>
            </div>
            <div>
              <h4 className="text-[10px] font-black tracking-[0.18em] text-[#66c5f2] mb-3">
                QUICK LINKS
              </h4>
              <div className="space-y-2 text-xs text-[#b7c5d7]">
                {navItems.slice(0, 6).map((item) => (
                  <a key={item.href} href={item.href} className="block hover:text-white transition">
                    {item.label}
                  </a>
                ))}
              </div>
            </div>
            <div>
              <h4 className="text-[10px] font-black tracking-[0.18em] text-[#66c5f2] mb-3">
                CONNECT
              </h4>
              <div className="space-y-2 text-xs text-[#b7c5d7]">
                <a
                  href="https://wa.me/919455112247"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block hover:text-white"
                >
                  WhatsApp
                </a>
                <a href="mailto:up.csc.com@gmail.com" className="block hover:text-white">
                  Email
                </a>
                <a
                  href="https://instagram.com/ia.mmanish"
                  target="_blank"
                  rel="noopener noreferrer"
                  className="block hover:text-white"
                >
                  Instagram
                </a>
              </div>
            </div>
          </div>

          <div className="pt-5 flex flex-wrap items-center justify-between gap-3 text-[11px] text-[#8195ad]">
            <p>© {new Date().getFullYear()} BHARVIX. All Rights Reserved.</p>
            <a href="#home" className="text-[#6bcaf4] hover:underline">
              Back to Top ↑
            </a>
          </div>
        </div>
      </footer>

      {showBackTop && (
        <button
          type="button"
          onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
          aria-label="Back to top"
          className="fixed right-6 bottom-6 z-40 w-11 h-11 rounded-xl bg-[#1769e8] hover:bg-[#1053bd] text-white grid place-items-center shadow-lg transition"
        >
          <ArrowUp className="w-5 h-5" />
        </button>
      )}
    </div>
  );
}

export default App;
