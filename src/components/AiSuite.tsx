import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import {
  Bookmark,
  Bot,
  ExternalLink,
  Globe,
  ImagePlus,
  Layers,
  Loader2,
  Mic,
  Search,
  Send,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  addDoc,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import { SvgLayerStudio } from './SvgLayerStudio';

type SuiteTab = 'chat' | 'search' | 'match' | 'layers';
type GeminiModel = 'gemini-helium' | 'gemini-3.5-flash-lite' | 'gemini-4-neon' | 'gemini-4-carbon';

interface ChatMessage {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  model: string;
  sources?: Array<{ url: string; title?: string }>;
}

interface SearchSource {
  url: string;
  title?: string;
}

interface SemanticMatch {
  id: string;
  title: string;
  category: string;
  description: string;
  url: string;
  tags: string[];
  score: number;
}

const ROLE_PERSONAS: Array<{ id: string; label: string; instruction: string }> = [
  {
    id: 'advisor',
    label: 'Digital Advisor',
    instruction:
      'You are BHARVIX Digital Advisor. Help visitors navigate digital platforms, websites, online growth strategies, and modern cloud services clearly in Markdown.',
  },
  {
    id: 'architect',
    label: 'Code Architect',
    instruction:
      'You are a Principal Full-Stack Architect for BHARVIX. Provide clean, production-grade technical guidance on TypeScript, React, SQL, and Firebase.',
  },
  {
    id: 'strategist',
    label: 'Growth Strategist',
    instruction:
      'You are a Digital Growth Strategist. Give actionable advice on SEO, branding, web conversion, and launching online businesses in India and globally.',
  },
  {
    id: 'legal',
    label: 'Legal Info Guide',
    instruction:
      'You provide general educational information on digital compliance, privacy policies, and cyber hygiene, reminding users to consult the BHARVIX Advocate for formal legal advice.',
  },
];

const MODEL_OPTIONS: Array<{ id: GeminiModel; label: string; hint: string }> = [
  { id: 'gemini-helium', label: 'gemini-helium', hint: 'General & Search' },
  { id: 'gemini-3.5-flash-lite', label: 'gemini-3.5-flash-lite', hint: 'Fast responses' },
  { id: 'gemini-4-neon', label: 'gemini-4-neon', hint: 'Pro complex (paid key)' },
  { id: 'gemini-4-carbon', label: 'gemini-4-carbon', hint: 'Deep reasoning (paid key)' },
];

function fileToBase64(file: File): Promise<{ base64: string; mimeType: string }> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const commaIdx = result.indexOf(',');
      resolve({
        base64: commaIdx >= 0 ? result.slice(commaIdx + 1) : result,
        mimeType: file.type,
      });
    };
    reader.onerror = () => reject(new Error('Failed to read uploaded file'));
    reader.readAsDataURL(file);
  });
}

interface AiSuiteProps {
  user: User | null;
  onBookmarkSaved?: () => void;
}

export function AiSuite({ user, onBookmarkSaved }: AiSuiteProps) {
  const [activeTab, setActiveTab] = useState<SuiteTab>('chat');

  // Chatbot state
  const [selectedModel, setSelectedModel] = useState<GeminiModel>('gemini-helium');
  const [personaId, setPersonaId] = useState<string>('advisor');
  const [customInstruction, setCustomInstruction] = useState<string>(ROLE_PERSONAS[0].instruction);
  const [useSearchInChat, setUseSearchInChat] = useState<boolean>(true);
  const [sessionId, setSessionId] = useState<string | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([
    {
      id: 'welcome',
      role: 'assistant',
      content:
        'Welcome to **BHARVIX Intelligence**. Choose a role persona, toggle live Google Search grounding, or switch models anytime. How can I help you build today?',
      model: 'gemini-helium',
    },
  ]);
  const [chatInput, setChatInput] = useState('');
  const [chatLoading, setChatLoading] = useState(false);
  const [chatError, setChatError] = useState('');
  const threadEndRef = useRef<HTMLDivElement | null>(null);

  // Live Google Search state
  const [searchQuery, setSearchQuery] = useState('');
  const [searchAnswer, setSearchAnswer] = useState('');
  const [searchSources, setSearchSources] = useState<SearchSource[]>([]);
  const [searchLoading, setSearchLoading] = useState(false);
  const [searchError, setSearchError] = useState('');

  // Semantic & Multimodal Match state
  const [matchQuery, setMatchQuery] = useState('');
  const [matchImage, setMatchImage] = useState<{ name: string; base64: string; mimeType: string } | null>(null);
  const [matchAudio, setMatchAudio] = useState<{ name: string; base64: string; mimeType: string } | null>(null);
  const [matches, setMatches] = useState<SemanticMatch[]>([]);
  const [matchLoading, setMatchLoading] = useState(false);
  const [matchError, setMatchError] = useState('');
  const [toast, setToast] = useState('');

  useEffect(() => {
    threadEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  }, [messages, chatLoading]);

  // Load most recent Firestore chat session when user signs in
  useEffect(() => {
    if (!user || !user.emailVerified) {
      setSessionId(null);
      return;
    }
    let cancelled = false;
    (async () => {
      const sessionsPath = `users/${user.uid}/chatSessions`;
      try {
        const q = query(
          collection(db, sessionsPath),
          where('ownerId', '==', user.uid),
          orderBy('updatedAt', 'desc'),
          limit(1),
        );
        const snap = await getDocs(q);
        if (cancelled || snap.empty) return;
        const latest = snap.docs[0];
        setSessionId(latest.id);
        const msgsPath = `${sessionsPath}/${latest.id}/messages`;
        const mq = query(
          collection(db, msgsPath),
          where('ownerId', '==', user.uid),
          orderBy('createdAt', 'asc'),
          limit(40),
        );
        const mSnap = await getDocs(mq);
        if (!cancelled && !mSnap.empty) {
          setMessages(
            mSnap.docs.map((d) => {
              const data = d.data();
              return {
                id: d.id,
                role: data.role as 'user' | 'assistant',
                content: String(data.content ?? ''),
                model: String(data.model ?? 'gemini-helium'),
              };
            }),
          );
        }
      } catch (err) {
        handleFirestoreError(err, OperationType.LIST, sessionsPath);
      }
    })().catch(() => {
      // Keep UI usable without crashing
    });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(''), 2800);
  };

  const handleSaveBookmark = async (title: string, url: string, category: string, note: string) => {
    if (!user) {
      showToast('Sign in with Google to save bookmarks to Firestore.');
      return;
    }
    if (!user.emailVerified) {
      showToast('A verified Google email is required to save bookmarks.');
      return;
    }
    const safeHref = /^https?:\/\//i.test(url) ? url : `${window.location.origin}${url.startsWith('#') ? url : '#websites'}`;
    const path = `users/${user.uid}/bookmarks`;
    try {
      await addDoc(collection(db, path), {
        ownerId: user.uid,
        title: title.slice(0, 160),
        url: safeHref.slice(0, 500),
        category: category.slice(0, 60),
        note: note.slice(0, 500),
        createdAt: serverTimestamp(),
      });
      showToast('Saved bookmark to Firestore.');
      onBookmarkSaved?.();
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.CREATE, path);
      } catch {
        showToast('Could not save bookmark. Check account permissions.');
      }
    }
  };

  const handlePersonaChange = (id: string) => {
    setPersonaId(id);
    const found = ROLE_PERSONAS.find((p) => p.id === id);
    if (found) setCustomInstruction(found.instruction);
  };

  const handleSendChat = async () => {
    const trimmed = chatInput.trim();
    if (!trimmed || chatLoading) return;
    setChatError('');
    setChatInput('');

    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      role: 'user',
      content: trimmed,
      model: selectedModel,
    };
    const nextHistory = [...messages.filter((m) => m.id !== 'welcome'), userMsg];
    setMessages((prev) => [...prev, userMsg]);
    setChatLoading(true);

    let activeSid = sessionId;
    if (user && user.emailVerified) {
      try {
        const personaLabel = ROLE_PERSONAS.find((p) => p.id === personaId)?.label ?? 'Digital Advisor';
        if (!activeSid) {
          const newSessionRef = doc(collection(db, `users/${user.uid}/chatSessions`));
          activeSid = newSessionRef.id;
          await setDoc(newSessionRef, {
            ownerId: user.uid,
            title: trimmed.slice(0, 110),
            rolePersona: personaLabel,
            model: selectedModel,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setSessionId(activeSid);
        } else {
          await updateDoc(doc(db, `users/${user.uid}/chatSessions/${activeSid}`), {
            updatedAt: serverTimestamp(),
            model: selectedModel,
          });
        }
        await addDoc(collection(db, `users/${user.uid}/chatSessions/${activeSid}/messages`), {
          ownerId: user.uid,
          role: 'user',
          content: trimmed.slice(0, 16000),
          model: selectedModel,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.WRITE, `users/${user.uid}/chatSessions`);
        } catch {
          // Continue chat even if Firestore write fails
        }
      }
    }

    try {
      const personaLabel = ROLE_PERSONAS.find((p) => p.id === personaId)?.label ?? 'Digital Advisor';
      const res = await fetch('/api/gemini/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          model: selectedModel,
          rolePersona: personaLabel,
          systemInstruction: customInstruction,
          useSearch: useSearchInChat && selectedModel === 'gemini-helium',
          history: nextHistory.slice(0, -1).map((m) => ({ role: m.role, content: m.content })),
          message: trimmed,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setChatError(data.error || 'Chat request failed.');
        return;
      }

      const assistantMsg: ChatMessage = {
        id: `a-${Date.now()}`,
        role: 'assistant',
        content: data.reply,
        model: data.model || selectedModel,
        sources: data.sources ?? [],
      };
      setMessages((prev) => [...prev, assistantMsg]);

      if (user && user.emailVerified && activeSid) {
        try {
          await addDoc(collection(db, `users/${user.uid}/chatSessions/${activeSid}/messages`), {
            ownerId: user.uid,
            role: 'assistant',
            content: String(data.reply).slice(0, 16000),
            model: data.model || selectedModel,
            createdAt: serverTimestamp(),
          });
        } catch {
          // Keep message in UI
        }
      }
    } catch (err) {
      setChatError(err instanceof Error ? err.message : 'Network error sending message.');
    } finally {
      setChatLoading(false);
    }
  };

  const handleResetChat = () => {
    setSessionId(null);
    setChatError('');
    setMessages([
      {
        id: 'welcome',
        role: 'assistant',
        content: 'Started a fresh thread. Ask me anything about technology, websites, digital platforms, or strategy.',
        model: selectedModel,
      },
    ]);
  };

  const handleWebSearch = async () => {
    const q = searchQuery.trim();
    if (!q || searchLoading) return;
    setSearchError('');
    setSearchLoading(true);
    try {
      const res = await fetch('/api/gemini/search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ query: q }),
      });
      const data = await res.json();
      if (!res.ok) {
        setSearchError(data.error || 'Search failed.');
        return;
      }
      setSearchAnswer(data.answer || '');
      setSearchSources(data.sources || []);
    } catch (err) {
      setSearchError(err instanceof Error ? err.message : 'Search network error.');
    } finally {
      setSearchLoading(false);
    }
  };

  const handleSemanticMatch = async () => {
    if (!matchQuery.trim() && !matchImage && !matchAudio) {
      setMatchError('Enter text, upload an image, or upload an audio clip to search.');
      return;
    }
    setMatchError('');
    setMatchLoading(true);
    try {
      const res = await fetch('/api/gemini/semantic-search', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          query: matchQuery.trim(),
          ...(matchImage ? { imageData: matchImage.base64, imageMimeType: matchImage.mimeType } : {}),
          ...(matchAudio ? { audioData: matchAudio.base64, audioMimeType: matchAudio.mimeType } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setMatchError(data.error || 'Semantic search failed.');
        return;
      }
      setMatches(data.matches || []);
    } catch (err) {
      setMatchError(err instanceof Error ? err.message : 'Network error running semantic search.');
    } finally {
      setMatchLoading(false);
    }
  };

  const tabs: Array<{ id: SuiteTab; label: string; icon: React.ReactNode }> = [
    { id: 'chat', label: 'AI Chatbot', icon: <Bot className="w-4 h-4" /> },
    { id: 'search', label: 'Live Search', icon: <Globe className="w-4 h-4" /> },
    { id: 'match', label: 'Smart Match', icon: <Search className="w-4 h-4" /> },
    { id: 'layers', label: 'Editable Layers', icon: <Layers className="w-4 h-4" /> },
  ];

  return (
    <section id="ai-suite" className="py-24 bg-[#f4f8fd] border-y border-[#e4ebf4]">
      <div className="w-[min(1160px,92%)] mx-auto">
        <div className="max-w-2xl mx-auto text-center mb-10">
          <span className="text-[10px] font-black tracking-[0.2em] text-[#1769e8] uppercase">
            BHARVIX Intelligence Studio
          </span>
          <h2 className="mt-3 text-3xl sm:text-4xl font-black text-[#071a35] tracking-tight">
            Smart Tools. <span className="text-[#1769e8]">One Workspace.</span>
          </h2>
          <p className="mt-3 text-sm text-slate-600">
            Multi-turn Gemini chatbot, live Google Search grounding, multimodal embedding match, and editable layered SVG design.
          </p>
        </div>

        {/* Clean Tab Bar */}
        <div className="flex flex-wrap justify-center gap-2 mb-6">
          {tabs.map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={`inline-flex items-center gap-2 px-5 py-2.5 rounded-xl text-xs font-extrabold transition border ${
                activeTab === tab.id
                  ? 'bg-[#071a35] text-white border-[#071a35] shadow-md'
                  : 'bg-white text-slate-600 border-[#e4ebf4] hover:border-[#1769e8] hover:text-[#1769e8]'
              }`}
            >
              {tab.icon}
              {tab.label}
            </button>
          ))}
        </div>

        {toast && (
          <div className="mb-4 max-w-md mx-auto rounded-lg bg-[#071a35] text-white text-xs font-bold px-4 py-2 text-center shadow-lg">
            {toast}
          </div>
        )}

        <div className="bg-white border border-[#e4ebf4] rounded-3xl p-5 sm:p-7 shadow-[0_18px_55px_rgba(7,26,53,0.06)]">
          {/* TAB 1: MULTI-TURN GEMINI CHATBOT */}
          {activeTab === 'chat' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3 pb-4 border-b border-[#e4ebf4]">
                <div className="md:col-span-4">
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                    Role Persona
                  </label>
                  <select
                    value={personaId}
                    onChange={(e) => handlePersonaChange(e.target.value)}
                    className="w-full rounded-lg border border-[#d6e2f0] bg-[#f8fbff] px-3 py-2 text-xs font-bold text-[#071a35]"
                  >
                    {ROLE_PERSONAS.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.label}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-4">
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                    Gemini Model
                  </label>
                  <select
                    value={selectedModel}
                    onChange={(e) => setSelectedModel(e.target.value as GeminiModel)}
                    className="w-full rounded-lg border border-[#d6e2f0] bg-[#f8fbff] px-3 py-2 text-xs font-bold text-[#071a35]"
                  >
                    {MODEL_OPTIONS.map((m) => (
                      <option key={m.id} value={m.id}>
                        {m.label} — {m.hint}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="md:col-span-4 flex items-end justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-bold text-[#071a35] cursor-pointer py-2">
                    <input
                      type="checkbox"
                      checked={useSearchInChat && selectedModel === 'gemini-helium'}
                      disabled={selectedModel !== 'gemini-helium'}
                      onChange={(e) => setUseSearchInChat(e.target.checked)}
                      className="accent-[#1769e8] w-4 h-4"
                    />
                    Google Search Grounding
                  </label>
                  <button
                    type="button"
                    onClick={handleResetChat}
                    className="inline-flex items-center gap-1 text-xs font-bold text-slate-500 hover:text-red-600 py-2 px-2 transition"
                    title="Start new conversation"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    New
                  </button>
                </div>
                <div className="md:col-span-12">
                  <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
                    System Instruction
                  </label>
                  <input
                    type="text"
                    value={customInstruction}
                    onChange={(e) => setCustomInstruction(e.target.value)}
                    className="w-full rounded-lg border border-[#e4ebf4] bg-[#f8fbff] px-3 py-2 text-xs text-slate-700 focus:outline-none focus:ring-2 focus:ring-[#1769e8]"
                  />
                </div>
              </div>

              {/* Scrollable Message Thread */}
              <div className="h-[380px] overflow-y-auto space-y-3 pr-1">
                {messages.map((msg) => (
                  <div
                    key={msg.id}
                    className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                  >
                    <div
                      className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                        msg.role === 'user'
                          ? 'bg-[#1769e8] text-white'
                          : 'bg-[#f4f8fd] border border-[#e4ebf4] text-[#182b45]'
                      }`}
                    >
                      {msg.role === 'assistant' ? (
                        <div className="bharvix-prose">
                          <ReactMarkdown>{msg.content}</ReactMarkdown>
                        </div>
                      ) : (
                        <p className="whitespace-pre-wrap">{msg.content}</p>
                      )}

                      {msg.sources && msg.sources.length > 0 && (
                        <div className="mt-2.5 pt-2 border-t border-[#d6e2f0] flex flex-wrap gap-1.5">
                          {msg.sources.slice(0, 4).map((src) => (
                            <a
                              key={src.url}
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="inline-flex items-center gap-1 rounded-md bg-white border border-[#d6e2f0] px-2 py-0.5 text-[10px] font-bold text-[#1769e8] hover:border-[#1769e8]"
                            >
                              <ExternalLink className="w-2.5 h-2.5" />
                              {src.title ? src.title.slice(0, 28) : new URL(src.url).hostname}
                            </a>
                          ))}
                        </div>
                      )}
                      <p
                        className={`text-[9px] font-bold mt-1.5 uppercase tracking-wider ${
                          msg.role === 'user' ? 'text-blue-100' : 'text-slate-400'
                        }`}
                      >
                        {msg.role === 'user' ? 'You' : msg.model}
                      </p>
                    </div>
                  </div>
                ))}
                {chatLoading && (
                  <div className="flex justify-start">
                    <div className="inline-flex items-center gap-2 rounded-2xl bg-[#f4f8fd] border border-[#e4ebf4] px-4 py-3 text-xs font-bold text-slate-500">
                      <Loader2 className="w-4 h-4 animate-spin text-[#1769e8]" />
                      Thinking with {selectedModel}...
                    </div>
                  </div>
                )}
                <div ref={threadEndRef} />
              </div>

              {chatError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-2.5 text-xs text-red-700 font-semibold">
                  {chatError}
                </div>
              )}

              <div className="flex gap-2.5">
                <input
                  type="text"
                  value={chatInput}
                  onChange={(e) => setChatInput(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && !e.shiftKey && handleSendChat()}
                  placeholder="Ask BHARVIX AI anything..."
                  className="flex-1 rounded-xl border border-[#d6e2f0] bg-[#f8fbff] px-4 py-3 text-sm text-[#071a35] focus:outline-none focus:ring-2 focus:ring-[#1769e8]"
                />
                <button
                  type="button"
                  disabled={chatLoading || !chatInput.trim()}
                  onClick={handleSendChat}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#071a35] hover:bg-[#1769e8] disabled:opacity-50 text-white text-sm font-bold px-5 py-3 transition"
                >
                  <Send className="w-4 h-4" />
                  Send
                </button>
              </div>
              {user && (
                <p className="text-[11px] text-slate-500 font-medium">
                  Signed in as <strong className="text-[#071a35]">{user.email}</strong> — conversation turns sync to Firestore.
                </p>
              )}
            </div>
          )}

          {/* TAB 2: LIVE GOOGLE SEARCH GROUNDING */}
          {activeTab === 'search' && (
            <div className="space-y-5">
              <div className="flex flex-col sm:flex-row gap-3">
                <input
                  type="text"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  onKeyDown={(e) => e.key === 'Enter' && handleWebSearch()}
                  placeholder="Search live web facts, tech updates, or digital India news..."
                  className="flex-1 rounded-xl border border-[#d6e2f0] bg-[#f8fbff] px-4 py-3 text-sm text-[#071a35] focus:outline-none focus:ring-2 focus:ring-[#1769e8]"
                />
                <button
                  type="button"
                  disabled={searchLoading || !searchQuery.trim()}
                  onClick={handleWebSearch}
                  className="inline-flex items-center justify-center gap-2 rounded-xl bg-[#1769e8] hover:bg-[#1053bd] disabled:opacity-50 text-white font-bold text-sm px-6 py-3 transition"
                >
                  {searchLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Globe className="w-4 h-4" />}
                  Search Web
                </button>
              </div>

              {searchError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 font-medium">
                  {searchError}
                </div>
              )}

              {searchAnswer ? (
                <div className="space-y-4">
                  <div className="rounded-2xl bg-[#f4f8fd] border border-[#e4ebf4] p-5 text-sm text-[#182b45] leading-relaxed bharvix-prose">
                    <ReactMarkdown>{searchAnswer}</ReactMarkdown>
                  </div>
                  {searchSources.length > 0 && (
                    <div>
                      <h4 className="text-[11px] font-black uppercase tracking-wider text-slate-500 mb-2.5">
                        Verified Web Sources ({searchSources.length})
                      </h4>
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                        {searchSources.map((src) => (
                          <div
                            key={src.url}
                            className="flex items-center justify-between gap-2 rounded-xl border border-[#e4ebf4] bg-white px-3.5 py-2.5"
                          >
                            <a
                              href={src.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="min-w-0 flex-1 text-xs font-bold text-[#1769e8] hover:underline truncate flex items-center gap-2"
                            >
                              <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                              <span className="truncate">{src.title || src.url}</span>
                            </a>
                            <button
                              type="button"
                              onClick={() =>
                                handleSaveBookmark(
                                  src.title || 'Web Source',
                                  src.url,
                                  'Live Search',
                                  `From query: ${searchQuery}`,
                                )
                              }
                              className="p-1.5 rounded-md text-slate-400 hover:text-[#1769e8] hover:bg-[#edf5ff] transition"
                              title="Bookmark to Firestore"
                            >
                              <Bookmark className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-[#cbd8e8] py-12 text-center text-sm text-slate-500">
                  Powered by <strong className="text-[#071a35]">gemini-helium</strong> with Google Search grounding. Try asking about current web technologies or live digital news.
                </div>
              )}
            </div>
          )}

          {/* TAB 3: SMART SEMANTIC & MULTIMODAL MATCH */}
          {activeTab === 'match' && (
            <div className="space-y-5">
              <div className="grid grid-cols-1 md:grid-cols-12 gap-3">
                <div className="md:col-span-6">
                  <input
                    type="text"
                    value={matchQuery}
                    onChange={(e) => setMatchQuery(e.target.value)}
                    onKeyDown={(e) => e.key === 'Enter' && handleSemanticMatch()}
                    placeholder="Describe what you need (e.g., legal help, website design, contact)..."
                    className="w-full rounded-xl border border-[#d6e2f0] bg-[#f8fbff] px-4 py-3 text-sm text-[#071a35] focus:outline-none focus:ring-2 focus:ring-[#1769e8]"
                  />
                </div>
                <div className="md:col-span-2">
                  <label className="w-full h-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#d6e2f0] bg-white hover:border-[#1769e8] text-xs font-bold text-[#071a35] px-3 py-3 cursor-pointer transition">
                    <ImagePlus className="w-4 h-4 text-[#1769e8]" />
                    <span className="truncate">{matchImage ? matchImage.name.slice(0, 10) : 'Image'}</span>
                    <input
                      type="file"
                      accept="image/png,image/jpeg,image/webp"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const data = await fileToBase64(file);
                        setMatchImage({ name: file.name, ...data });
                      }}
                    />
                  </label>
                </div>
                <div className="md:col-span-2">
                  <label className="w-full h-full inline-flex items-center justify-center gap-1.5 rounded-xl border border-[#d6e2f0] bg-white hover:border-[#1769e8] text-xs font-bold text-[#071a35] px-3 py-3 cursor-pointer transition">
                    <Mic className="w-4 h-4 text-[#1769e8]" />
                    <span className="truncate">{matchAudio ? matchAudio.name.slice(0, 10) : 'Audio'}</span>
                    <input
                      type="file"
                      accept="audio/mpeg,audio/wav,audio/ogg,audio/mp4,audio/webm"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        if (!file) return;
                        const data = await fileToBase64(file);
                        setMatchAudio({ name: file.name, ...data });
                      }}
                    />
                  </label>
                </div>
                <div className="md:col-span-2">
                  <button
                    type="button"
                    disabled={matchLoading}
                    onClick={handleSemanticMatch}
                    className="w-full h-full inline-flex items-center justify-center gap-2 rounded-xl bg-[#071a35] hover:bg-[#1769e8] disabled:opacity-50 text-white text-sm font-bold px-4 py-3 transition"
                  >
                    {matchLoading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
                    Match
                  </button>
                </div>
              </div>

              {(matchImage || matchAudio) && (
                <div className="flex flex-wrap gap-2 text-xs">
                  {matchImage && (
                    <button
                      type="button"
                      onClick={() => setMatchImage(null)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#edf5ff] text-[#1769e8] px-2.5 py-1 font-bold"
                    >
                      Image: {matchImage.name} ×
                    </button>
                  )}
                  {matchAudio && (
                    <button
                      type="button"
                      onClick={() => setMatchAudio(null)}
                      className="inline-flex items-center gap-1.5 rounded-md bg-[#edf5ff] text-[#1769e8] px-2.5 py-1 font-bold"
                    >
                      Audio: {matchAudio.name} ×
                    </button>
                  )}
                </div>
              )}

              {matchError && (
                <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 font-medium">
                  {matchError}
                </div>
              )}

              {matches.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {matches.map((m) => (
                    <div
                      key={m.id}
                      className="rounded-2xl border border-[#e4ebf4] bg-[#f8fbff] p-4 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2 mb-2">
                          <span className="text-[10px] font-black uppercase tracking-wider text-[#1769e8]">
                            {m.category}
                          </span>
                          <span className="text-[11px] font-black text-[#071a35] bg-white border border-[#d6e2f0] px-2 py-0.5 rounded-md">
                            {Math.round(Math.max(0, m.score) * 100)}% match
                          </span>
                        </div>
                        <h4 className="text-sm font-extrabold text-[#071a35]">{m.title}</h4>
                        <p className="text-xs text-slate-600 mt-1 leading-relaxed">{m.description}</p>
                      </div>
                      <div className="flex items-center justify-between pt-2 border-t border-[#e4ebf4]">
                        <a
                          href={m.url}
                          target={m.url.startsWith('http') ? '_blank' : undefined}
                          rel={m.url.startsWith('http') ? 'noopener noreferrer' : undefined}
                          className="text-xs font-extrabold text-[#1769e8] hover:underline"
                        >
                          Open →
                        </a>
                        <button
                          type="button"
                          onClick={() => handleSaveBookmark(m.title, m.url, m.category, m.description)}
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-slate-500 hover:text-[#1769e8]"
                        >
                          <Bookmark className="w-3.5 h-3.5" />
                          Save
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-[#cbd8e8] py-12 text-center text-sm text-slate-500">
                  Ranks BHARVIX resources and live Cloud SQL websites using <strong className="text-[#071a35]">gemini-embedding-2</strong> cosine similarity across text, image, and audio inputs.
                </div>
              )}
            </div>
          )}

          {/* TAB 4: EDITABLE LAYERED SVG STUDIO */}
          {activeTab === 'layers' && <SvgLayerStudio user={user} />}
        </div>
      </div>
    </section>
  );
}
