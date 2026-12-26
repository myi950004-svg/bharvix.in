import { useEffect, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  Bookmark,
  Database,
  Globe,
  Loader2,
  LogOut,
  Mail,
  Plus,
  Settings,
  Trash2,
} from 'lucide-react';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  authFetch,
  db,
  handleFirestoreError,
  logOut,
  OperationType,
  signInWithGoogle,
} from '../lib/firebase';

export interface ManagedWebsite {
  id: number;
  name: string;
  url: string;
  description: string;
  category: string;
  status: string;
  createdAt: string;
}

interface Enquiry {
  id: number;
  subject: string;
  message: string;
  category: string;
  status: string;
  createdAt: string;
}

interface FirestoreBookmark {
  id: string;
  title: string;
  url: string;
  category: string;
  note: string;
}

interface WorkspaceSectionProps {
  user: User | null;
  authReady: boolean;
  onWebsitesChanged: () => void;
  bookmarkRefreshKey: number;
}

export function WorkspaceSection({
  user,
  authReady,
  onWebsitesChanged,
  bookmarkRefreshKey,
}: WorkspaceSectionProps) {
  const [subTab, setSubTab] = useState<'sites' | 'enquiries' | 'bookmarks' | 'prefs'>('sites');
  const [mySites, setMySites] = useState<ManagedWebsite[]>([]);
  const [enquiries, setEnquiries] = useState<Enquiry[]>([]);
  const [bookmarks, setBookmarks] = useState<FirestoreBookmark[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Website form
  const [siteName, setSiteName] = useState('');
  const [siteUrl, setSiteUrl] = useState('https://');
  const [siteCategory, setSiteCategory] = useState('Digital Platform');
  const [siteDesc, setSiteDesc] = useState('');

  // Enquiry form
  const [enqSubject, setEnqSubject] = useState('');
  const [enqCategory, setEnqCategory] = useState<'general' | 'website' | 'technology' | 'legal'>('general');
  const [enqMessage, setEnqMessage] = useState('');

  // Preferences form (Firestore)
  const [displayName, setDisplayName] = useState('');
  const [themeMode, setThemeMode] = useState<'light' | 'ocean' | 'midnight'>('light');
  const [preferredModel, setPreferredModel] = useState<
    'gemini-helium' | 'gemini-3.5-flash-lite' | 'gemini-4-neon' | 'gemini-4-carbon'
  >('gemini-helium');

  const loadSqlData = async () => {
    if (!user) return;
    setLoading(true);
    setError('');
    try {
      const [sitesRes, enqRes] = await Promise.all([
        authFetch('/api/me/websites'),
        authFetch('/api/enquiries'),
      ]);
      const sitesJson = await sitesRes.json();
      const enqJson = await enqRes.json();
      if (sitesRes.ok) setMySites(sitesJson.websites || []);
      if (enqRes.ok) setEnquiries(enqJson.enquiries || []);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load workspace records.');
    } finally {
      setLoading(false);
    }
  };

  const loadFirestoreData = async () => {
    if (!user || !user.emailVerified) return;
    const bmPath = `users/${user.uid}/bookmarks`;
    try {
      const q = query(
        collection(db, bmPath),
        where('ownerId', '==', user.uid),
        orderBy('createdAt', 'desc'),
        limit(30),
      );
      const snap = await getDocs(q);
      setBookmarks(
        snap.docs.map((d) => ({
          id: d.id,
          title: String(d.data().title ?? ''),
          url: String(d.data().url ?? ''),
          category: String(d.data().category ?? ''),
          note: String(d.data().note ?? ''),
        })),
      );
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.LIST, bmPath);
      } catch {
        // Ignore gracefully
      }
    }

    const profilePath = `users/${user.uid}`;
    try {
      const profSnap = await getDoc(doc(db, profilePath));
      if (profSnap.exists()) {
        const data = profSnap.data();
        setDisplayName(String(data.displayName ?? user.displayName ?? ''));
        setThemeMode((data.themeMode as typeof themeMode) || 'light');
        setPreferredModel((data.preferredModel as typeof preferredModel) || 'gemini-helium');
      } else {
        setDisplayName(user.displayName ?? '');
      }
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.GET, profilePath);
      } catch {
        // Ignore gracefully
      }
    }
  };

  useEffect(() => {
    if (!authReady || !user) {
      setMySites([]);
      setEnquiries([]);
      setBookmarks([]);
      return;
    }
    loadSqlData();
    loadFirestoreData();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [authReady, user?.uid, bookmarkRefreshKey]);

  const handleAddSite = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/websites', {
        method: 'POST',
        body: JSON.stringify({
          name: siteName,
          url: siteUrl,
          category: siteCategory,
          description: siteDesc,
          status: 'active',
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not add website.');
        return;
      }
      setMySites((prev) => [data.website, ...prev]);
      setSiteName('');
      setSiteUrl('https://');
      setSiteDesc('');
      setNotice('Website added to Cloud SQL and published to the portal network.');
      onWebsitesChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save website.');
    }
  };

  const handleDeleteSite = async (id: number) => {
    try {
      const res = await authFetch(`/api/websites/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setMySites((prev) => prev.filter((s) => s.id !== id));
        onWebsitesChanged();
      }
    } catch {
      setError('Failed to delete website.');
    }
  };

  const handleAddEnquiry = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/enquiries', {
        method: 'POST',
        body: JSON.stringify({
          subject: enqSubject,
          category: enqCategory,
          message: enqMessage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not submit enquiry.');
        return;
      }
      setEnquiries((prev) => [data.enquiry, ...prev]);
      setEnqSubject('');
      setEnqMessage('');
      setNotice('Enquiry saved to Cloud SQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to submit enquiry.');
    }
  };

  const handleDeleteEnquiry = async (id: number) => {
    try {
      const res = await authFetch(`/api/enquiries/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setEnquiries((prev) => prev.filter((x) => x.id !== id));
      }
    } catch {
      setError('Failed to delete enquiry.');
    }
  };

  const handleDeleteBookmark = async (id: string) => {
    if (!user) return;
    const path = `users/${user.uid}/bookmarks/${id}`;
    try {
      await deleteDoc(doc(db, path));
      setBookmarks((prev) => prev.filter((b) => b.id !== id));
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, path);
      } catch {
        setError('Could not remove bookmark.');
      }
    }
  };

  const handleSavePrefs = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !user.emailVerified) {
      setError('A verified Google email is required to save preferences.');
      return;
    }
    setError('');
    setNotice('');
    const path = `users/${user.uid}`;
    try {
      await setDoc(doc(db, path), {
        uid: user.uid,
        displayName: displayName.slice(0, 120),
        themeMode,
        preferredModel,
        updatedAt: serverTimestamp(),
      });
      setNotice('Preferences synced to Firestore.');
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, path);
      } catch {
        setError('Failed to save preferences.');
      }
    }
  };

  return (
    <section id="workspace" className="py-24 bg-white">
      <div className="w-[min(1160px,92%)] mx-auto">
        <div className="max-w-2xl mx-auto text-center mb-10">
          <span className="text-[10px] font-black tracking-[0.2em] text-[#1769e8] uppercase">
            Cloud Portal Workspace
          </span>
          <h2 className="mt-3 text-3xl sm:text-4xl font-black text-[#071a35] tracking-tight">
            Manage Your <span className="text-[#1769e8]">Digital Records.</span>
          </h2>
          <p className="mt-3 text-sm text-slate-600">
            Secure Google Sign-In unifying Cloud SQL websites & enquiries with Firestore bookmarks and preferences.
          </p>
        </div>

        {!user ? (
          <div className="max-w-xl mx-auto rounded-3xl border border-[#e4ebf4] bg-[#f4f8fd] p-8 sm:p-10 text-center shadow-[0_18px_55px_rgba(7,26,53,0.06)]">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-[#071a35] text-white flex items-center justify-center mb-5">
              <Database className="w-7 h-7 text-[#48c6ef]" />
            </div>
            <h3 className="text-xl font-black text-[#071a35]">Sign in to Unlock Your Workspace</h3>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Add websites to the live BHARVIX directory, submit enquiries, manage saved AI bookmarks, and keep your chat history synced across sessions.
            </p>
            <button
              type="button"
              onClick={() => signInWithGoogle()}
              className="mt-6 inline-flex items-center gap-2.5 rounded-xl bg-[#1769e8] hover:bg-[#1053bd] text-white font-bold text-sm px-6 py-3 shadow-lg shadow-[#1769e8]/25 transition"
            >
              Continue with Google
            </button>
          </div>
        ) : (
          <div className="rounded-3xl border border-[#e4ebf4] bg-[#f4f8fd] p-5 sm:p-7 space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-4 pb-4 border-b border-[#d6e2f0]">
              <div className="flex items-center gap-3">
                {user.photoURL ? (
                  <img src={user.photoURL} alt="" className="w-10 h-10 rounded-xl object-cover border border-white shadow" />
                ) : (
                  <div className="w-10 h-10 rounded-xl bg-[#071a35] text-white font-black flex items-center justify-center">
                    {(user.displayName || user.email || 'U').charAt(0).toUpperCase()}
                  </div>
                )}
                <div>
                  <p className="text-sm font-black text-[#071a35]">{user.displayName || 'BHARVIX Member'}</p>
                  <p className="text-xs text-slate-500">{user.email}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => logOut()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#cbd8e8] bg-white px-3.5 py-2 text-xs font-bold text-slate-700 hover:text-red-600 transition"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>

            <div className="flex flex-wrap gap-2">
              {[
                { id: 'sites', label: `Websites (${mySites.length})`, icon: <Globe className="w-3.5 h-3.5" /> },
                { id: 'enquiries', label: `Enquiries (${enquiries.length})`, icon: <Mail className="w-3.5 h-3.5" /> },
                { id: 'bookmarks', label: `Bookmarks (${bookmarks.length})`, icon: <Bookmark className="w-3.5 h-3.5" /> },
                { id: 'prefs', label: 'Preferences', icon: <Settings className="w-3.5 h-3.5" /> },
              ].map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => {
                    setSubTab(t.id as typeof subTab);
                    setError('');
                    setNotice('');
                  }}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-xs font-extrabold transition ${
                    subTab === t.id
                      ? 'bg-[#071a35] text-white'
                      : 'bg-white border border-[#d6e2f0] text-slate-600 hover:border-[#1769e8]'
                  }`}
                >
                  {t.icon}
                  {t.label}
                </button>
              ))}
            </div>

            {error && (
              <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 font-semibold">
                {error}
              </div>
            )}
            {notice && (
              <div className="rounded-xl border border-[#b6d5ff] bg-[#edf5ff] px-4 py-2.5 text-xs text-[#071a35] font-semibold">
                {notice}
              </div>
            )}

            {loading ? (
              <div className="py-10 flex items-center justify-center gap-2 text-sm text-slate-500 font-semibold">
                <Loader2 className="w-4 h-4 animate-spin text-[#1769e8]" />
                Syncing records...
              </div>
            ) : (
              <>
                {subTab === 'sites' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <form
                      onSubmit={handleAddSite}
                      className="lg:col-span-5 bg-white border border-[#e4ebf4] rounded-2xl p-5 space-y-3"
                    >
                      <h4 className="text-sm font-black text-[#071a35]">Add Portal Website</h4>
                      <input
                        type="text"
                        required
                        value={siteName}
                        onChange={(e) => setSiteName(e.target.value)}
                        placeholder="Website name"
                        className="w-full rounded-lg border border-[#d6e2f0] px-3 py-2 text-sm"
                      />
                      <input
                        type="url"
                        required
                        value={siteUrl}
                        onChange={(e) => setSiteUrl(e.target.value)}
                        placeholder="https://example.com"
                        className="w-full rounded-lg border border-[#d6e2f0] px-3 py-2 text-sm"
                      />
                      <input
                        type="text"
                        required
                        value={siteCategory}
                        onChange={(e) => setSiteCategory(e.target.value)}
                        placeholder="Category"
                        className="w-full rounded-lg border border-[#d6e2f0] px-3 py-2 text-sm"
                      />
                      <textarea
                        required
                        rows={3}
                        value={siteDesc}
                        onChange={(e) => setSiteDesc(e.target.value)}
                        placeholder="Short description"
                        className="w-full rounded-lg border border-[#d6e2f0] px-3 py-2 text-sm"
                      />
                      <button
                        type="submit"
                        className="w-full inline-flex items-center justify-center gap-1.5 rounded-lg bg-[#1769e8] hover:bg-[#1053bd] text-white font-bold text-xs py-2.5 transition"
                      >
                        <Plus className="w-4 h-4" />
                        Add Website
                      </button>
                    </form>

                    <div className="lg:col-span-7 space-y-3">
                      {mySites.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-[#cbd8e8] bg-white p-8 text-center text-sm text-slate-500">
                          No websites added yet. Publish your first website on the left.
                        </div>
                      ) : (
                        mySites.map((s) => (
                          <div
                            key={s.id}
                            className="flex items-start justify-between gap-3 rounded-2xl bg-white border border-[#e4ebf4] p-4"
                          >
                            <div className="min-w-0">
                              <span className="text-[10px] font-black uppercase tracking-wider text-[#1769e8]">
                                {s.category}
                              </span>
                              <h5 className="text-sm font-extrabold text-[#071a35] mt-0.5">{s.name}</h5>
                              <p className="text-xs text-slate-600 mt-1">{s.description}</p>
                              <a
                                href={s.url}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-block text-xs font-bold text-[#1769e8] hover:underline mt-2 break-all"
                              >
                                {s.url}
                              </a>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteSite(s.id)}
                              className="p-2 text-slate-400 hover:text-red-600 transition shrink-0"
                              title="Delete website"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {subTab === 'enquiries' && (
                  <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                    <form
                      onSubmit={handleAddEnquiry}
                      className="lg:col-span-5 bg-white border border-[#e4ebf4] rounded-2xl p-5 space-y-3"
                    >
                      <h4 className="text-sm font-black text-[#071a35]">Submit Enquiry</h4>
                      <input
                        type="text"
                        required
                        value={enqSubject}
                        onChange={(e) => setEnqSubject(e.target.value)}
                        placeholder="Enquiry subject"
                        className="w-full rounded-lg border border-[#d6e2f0] px-3 py-2 text-sm"
                      />
                      <select
                        value={enqCategory}
                        onChange={(e) => setEnqCategory(e.target.value as typeof enqCategory)}
                        className="w-full rounded-lg border border-[#d6e2f0] px-3 py-2 text-sm"
                      >
                        <option value="general">General</option>
                        <option value="website">Website Solution</option>
                        <option value="technology">Technology</option>
                        <option value="legal">Legal Guidance</option>
                      </select>
                      <textarea
                        required
                        rows={4}
                        value={enqMessage}
                        onChange={(e) => setEnqMessage(e.target.value)}
                        placeholder="How can BHARVIX assist you?"
                        className="w-full rounded-lg border border-[#d6e2f0] px-3 py-2 text-sm"
                      />
                      <button
                        type="submit"
                        className="w-full rounded-lg bg-[#071a35] hover:bg-[#1769e8] text-white font-bold text-xs py-2.5 transition"
                      >
                        Submit Enquiry
                      </button>
                    </form>

                    <div className="lg:col-span-7 space-y-3">
                      {enquiries.length === 0 ? (
                        <div className="rounded-2xl border border-dashed border-[#cbd8e8] bg-white p-8 text-center text-sm text-slate-500">
                          No enquiries submitted yet.
                        </div>
                      ) : (
                        enquiries.map((eq) => (
                          <div
                            key={eq.id}
                            className="flex items-start justify-between gap-3 rounded-2xl bg-white border border-[#e4ebf4] p-4"
                          >
                            <div>
                              <span className="text-[10px] font-black uppercase tracking-wider text-[#1769e8]">
                                {eq.category} • {eq.status}
                              </span>
                              <h5 className="text-sm font-extrabold text-[#071a35] mt-0.5">{eq.subject}</h5>
                              <p className="text-xs text-slate-600 mt-1">{eq.message}</p>
                            </div>
                            <button
                              type="button"
                              onClick={() => handleDeleteEnquiry(eq.id)}
                              className="p-2 text-slate-400 hover:text-red-600 transition shrink-0"
                              title="Delete enquiry"
                            >
                              <Trash2 className="w-4 h-4" />
                            </button>
                          </div>
                        ))
                      )}
                    </div>
                  </div>
                )}

                {subTab === 'bookmarks' && (
                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
                    {bookmarks.length === 0 ? (
                      <div className="md:col-span-2 lg:col-span-3 rounded-2xl border border-dashed border-[#cbd8e8] bg-white p-8 text-center text-sm text-slate-500">
                        Save links from Live Search or Smart Match to see them here.
                      </div>
                    ) : (
                      bookmarks.map((b) => (
                        <div
                          key={b.id}
                          className="rounded-2xl bg-white border border-[#e4ebf4] p-4 flex flex-col justify-between gap-3"
                        >
                          <div>
                            <span className="text-[10px] font-black uppercase tracking-wider text-[#1769e8]">
                              {b.category}
                            </span>
                            <h5 className="text-sm font-extrabold text-[#071a35] mt-0.5">{b.title}</h5>
                            {b.note && <p className="text-xs text-slate-600 mt-1 line-clamp-3">{b.note}</p>}
                          </div>
                          <div className="flex items-center justify-between pt-2 border-t border-slate-100">
                            <a
                              href={b.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-xs font-bold text-[#1769e8] hover:underline"
                            >
                              Visit →
                            </a>
                            <button
                              type="button"
                              onClick={() => handleDeleteBookmark(b.id)}
                              className="text-slate-400 hover:text-red-600"
                              title="Delete bookmark"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                )}

                {subTab === 'prefs' && (
                  <form
                    onSubmit={handleSavePrefs}
                    className="max-w-lg bg-white border border-[#e4ebf4] rounded-2xl p-6 space-y-4"
                  >
                    <h4 className="text-sm font-black text-[#071a35]">Portal Preferences</h4>
                    <div>
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                        Display Name
                      </label>
                      <input
                        type="text"
                        value={displayName}
                        onChange={(e) => setDisplayName(e.target.value)}
                        className="w-full rounded-lg border border-[#d6e2f0] px-3 py-2 text-sm"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                        Theme Preference
                      </label>
                      <select
                        value={themeMode}
                        onChange={(e) => setThemeMode(e.target.value as typeof themeMode)}
                        className="w-full rounded-lg border border-[#d6e2f0] px-3 py-2 text-sm"
                      >
                        <option value="light">Light Sky</option>
                        <option value="ocean">Ocean Blue</option>
                        <option value="midnight">Midnight Navy</option>
                      </select>
                    </div>
                    <div>
                      <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                        Default Gemini Model
                      </label>
                      <select
                        value={preferredModel}
                        onChange={(e) => setPreferredModel(e.target.value as typeof preferredModel)}
                        className="w-full rounded-lg border border-[#d6e2f0] px-3 py-2 text-sm"
                      >
                        <option value="gemini-helium">gemini-helium</option>
                        <option value="gemini-3.5-flash-lite">gemini-3.5-flash-lite</option>
                        <option value="gemini-4-neon">gemini-4-neon</option>
                        <option value="gemini-4-carbon">gemini-4-carbon</option>
                      </select>
                    </div>
                    <button
                      type="submit"
                      className="rounded-lg bg-[#1769e8] hover:bg-[#1053bd] text-white font-bold text-xs px-5 py-2.5 transition"
                    >
                      Save Preferences
                    </button>
                  </form>
                )}
              </>
            )}
          </div>
        )}
      </div>
    </section>
  );
}
