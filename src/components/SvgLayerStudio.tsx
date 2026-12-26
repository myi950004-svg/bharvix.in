import { useEffect, useMemo, useState } from 'react';
import DOMPurify from 'dompurify';
import {
  ArrowDown,
  ArrowUp,
  Download,
  Eye,
  EyeOff,
  FolderOpen,
  Layers,
  Loader2,
  Save,
  Sparkles,
  Trash2,
} from 'lucide-react';
import type { User } from 'firebase/auth';
import { authFetch } from '../lib/firebase';

interface LayerItem {
  id: string;
  label: string;
  visible: boolean;
  fillColor: string;
  markup: string;
  texts: Array<{ index: number; value: string }>;
}

interface SavedSvgProject {
  id: number;
  title: string;
  prompt: string;
  svgContent: string;
  createdAt: string;
}

const DEFAULT_SVG = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500">
  <defs>
    <linearGradient id="bgGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#071a35" />
      <stop offset="100%" stop-color="#143d70" />
    </linearGradient>
    <linearGradient id="accentGrad" x1="0%" y1="0%" x2="100%" y2="0%">
      <stop offset="0%" stop-color="#1769e8" />
      <stop offset="100%" stop-color="#48c6ef" />
    </linearGradient>
  </defs>
  <g id="background" data-layer="Background Canvas">
    <rect x="0" y="0" width="800" height="500" rx="24" fill="url(#bgGrad)" />
  </g>
  <g id="grid_accents" data-layer="Orbital Rings">
    <circle cx="590" cy="250" r="155" fill="none" stroke="#48c6ef" stroke-opacity="0.28" stroke-width="2" />
    <circle cx="590" cy="250" r="110" fill="none" stroke="#48c6ef" stroke-opacity="0.45" stroke-width="2" stroke-dasharray="10 8" />
    <line x1="64" y1="360" x2="360" y2="360" stroke="#48c6ef" stroke-opacity="0.35" stroke-width="2" />
  </g>
  <g id="primary_emblem" data-layer="Emblem Monogram">
    <rect x="520" y="180" width="140" height="140" rx="34" fill="url(#accentGrad)" />
    <text x="590" y="274" text-anchor="middle" font-family="Inter, Arial, sans-serif" font-size="78" font-weight="900" fill="#ffffff">B</text>
  </g>
  <g id="typography" data-layer="Headline & Subtitle">
    <text x="64" y="170" font-family="Inter, Arial, sans-serif" font-size="14" font-weight="800" letter-spacing="3" fill="#48c6ef">BHARVIX MASTER PORTAL</text>
    <text x="64" y="236" font-family="Inter, Arial, sans-serif" font-size="52" font-weight="900" fill="#ffffff">Smarter Digital</text>
    <text x="64" y="298" font-family="Inter, Arial, sans-serif" font-size="52" font-weight="900" fill="#48c6ef">Architecture.</text>
    <text x="64" y="400" font-family="Inter, Arial, sans-serif" font-size="18" font-weight="500" fill="#b7d2ef">Editable vector layers powered by BHARVIX Studio.</text>
  </g>
</svg>`;

function parseSvgToLayers(rawSvg: string): {
  viewBox: string;
  defsMarkup: string;
  layers: LayerItem[];
} {
  const sanitized = DOMPurify.sanitize(rawSvg, { USE_PROFILES: { svg: true } });
  const parser = new DOMParser();
  const doc = parser.parseFromString(sanitized, 'image/svg+xml');
  const svgEl = doc.querySelector('svg');
  if (!svgEl) {
    return { viewBox: '0 0 800 500', defsMarkup: '', layers: [] };
  }

  const viewBox = svgEl.getAttribute('viewBox') || '0 0 800 500';
  const defsEl = svgEl.querySelector('defs');
  const defsMarkup = defsEl ? defsEl.outerHTML : '';

  const groups = Array.from(svgEl.children).filter(
    (child) => child.tagName.toLowerCase() === 'g',
  );

  const layers: LayerItem[] = groups.map((g, idx) => {
    const id = g.getAttribute('id') || `layer-${idx + 1}`;
    const label = g.getAttribute('data-layer') || id.replace(/[_-]+/g, ' ');
    const shapeEl = g.querySelector('rect, circle, path, polygon, ellipse, text');
    const rawFill = shapeEl?.getAttribute('fill') || '';
    const fillColor = /^#[0-9a-fA-F]{6}$/.test(rawFill) ? rawFill : '#48c6ef';
    const textEls = Array.from(g.querySelectorAll('text'));
    const texts = textEls.map((t, tIdx) => ({
      index: tIdx,
      value: t.textContent ?? '',
    }));

    return {
      id,
      label,
      visible: g.getAttribute('display') !== 'none',
      fillColor,
      markup: g.innerHTML,
      texts,
    };
  });

  if (layers.length === 0) {
    return {
      viewBox,
      defsMarkup,
      layers: [
        {
          id: 'main_layer',
          label: 'Vector Layer',
          visible: true,
          fillColor: '#48c6ef',
          markup: svgEl.innerHTML,
          texts: [],
        },
      ],
    };
  }

  return { viewBox, defsMarkup, layers };
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildSvgString(viewBox: string, defsMarkup: string, layers: LayerItem[]): string {
  const groupsXml = layers
    .map((layer) => {
      const displayAttr = layer.visible ? '' : ' display="none"';
      return `  <g id="${escapeXml(layer.id)}" data-layer="${escapeXml(layer.label)}"${displayAttr}>\n    ${layer.markup}\n  </g>`;
    })
    .join('\n');

  const raw = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${escapeXml(viewBox)}">\n${defsMarkup ? `  ${defsMarkup}\n` : ''}${groupsXml}\n</svg>`;
  return DOMPurify.sanitize(raw, { USE_PROFILES: { svg: true } });
}

interface SvgLayerStudioProps {
  user: User | null;
}

export function SvgLayerStudio({ user }: SvgLayerStudioProps) {
  const initialParsed = useMemo(() => parseSvgToLayers(DEFAULT_SVG), []);
  const [prompt, setPrompt] = useState('Futuristic BHARVIX digital hub banner with geometric emblem');
  const [style, setStyle] = useState<'modern-tech' | 'minimal-brand' | 'editorial-badge' | 'blueprint'>('modern-tech');
  const [palette, setPalette] = useState<'bharvix-blue' | 'midnight-gold' | 'emerald-slate' | 'sunset-coral'>('bharvix-blue');
  const [viewBox, setViewBox] = useState(initialParsed.viewBox);
  const [defsMarkup, setDefsMarkup] = useState(initialParsed.defsMarkup);
  const [layers, setLayers] = useState<LayerItem[]>(initialParsed.layers);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const [statusNote, setStatusNote] = useState('');
  const [saveTitle, setSaveTitle] = useState('BHARVIX Digital Banner');
  const [saving, setSaving] = useState(false);
  const [savedProjects, setSavedProjects] = useState<SavedSvgProject[]>([]);

  const finalSvg = useMemo(
    () => buildSvgString(viewBox, defsMarkup, layers),
    [viewBox, defsMarkup, layers],
  );

  useEffect(() => {
    if (!user) {
      setSavedProjects([]);
      return;
    }
    let cancelled = false;
    authFetch('/api/svg-projects')
      .then((res) => (res.ok ? res.json() : Promise.reject(new Error('Failed to load projects'))))
      .then((data) => {
        if (!cancelled) setSavedProjects(data.projects ?? []);
      })
      .catch(() => {
        // Keep editor usable
      });
    return () => {
      cancelled = true;
    };
  }, [user]);

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    setError('');
    setStatusNote('');
    try {
      const res = await fetch('/api/gemini/svg-layers', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ prompt, style, palette }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'SVG generation failed.');
        return;
      }
      const parsed = parseSvgToLayers(data.svg);
      setViewBox(parsed.viewBox);
      setDefsMarkup(parsed.defsMarkup);
      setLayers(parsed.layers);
      setSaveTitle(prompt.trim().slice(0, 48));
      setStatusNote(data.note || 'Generated editable layered SVG.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Network error generating SVG.');
    } finally {
      setLoading(false);
    }
  };

  const toggleLayer = (idx: number) => {
    setLayers((prev) =>
      prev.map((l, i) => (i === idx ? { ...l, visible: !l.visible } : l)),
    );
  };

  const moveLayer = (idx: number, dir: -1 | 1) => {
    setLayers((prev) => {
      const next = [...prev];
      const target = idx + dir;
      if (target < 0 || target >= next.length) return prev;
      [next[idx], next[target]] = [next[target], next[idx]];
      return next;
    });
  };

  const updateLayerColor = (idx: number, color: string) => {
    setLayers((prev) =>
      prev.map((layer, i) => {
        if (i !== idx) return layer;
        const parser = new DOMParser();
        const doc = parser.parseFromString(`<svg xmlns="http://www.w3.org/2000/svg"><g>${layer.markup}</g></svg>`, 'image/svg+xml');
        const g = doc.querySelector('g');
        if (g) {
          g.querySelectorAll('[fill]').forEach((el) => {
            const val = el.getAttribute('fill') || '';
            if (!val.startsWith('url(') && val !== 'none') {
              el.setAttribute('fill', color);
            }
          });
          g.querySelectorAll('[stroke]').forEach((el) => {
            const val = el.getAttribute('stroke') || '';
            if (!val.startsWith('url(') && val !== 'none') {
              el.setAttribute('stroke', color);
            }
          });
        }
        return {
          ...layer,
          fillColor: color,
          markup: g ? g.innerHTML : layer.markup,
        };
      }),
    );
  };

  const updateLayerText = (layerIdx: number, textIdx: number, newValue: string) => {
    setLayers((prev) =>
      prev.map((layer, i) => {
        if (i !== layerIdx) return layer;
        const parser = new DOMParser();
        const doc = parser.parseFromString(`<svg xmlns="http://www.w3.org/2000/svg"><g>${layer.markup}</g></svg>`, 'image/svg+xml');
        const g = doc.querySelector('g');
        if (g) {
          const textEls = g.querySelectorAll('text');
          if (textEls[textIdx]) {
            textEls[textIdx].textContent = newValue;
          }
        }
        const updatedTexts = layer.texts.map((t) =>
          t.index === textIdx ? { ...t, value: newValue } : t,
        );
        return {
          ...layer,
          texts: updatedTexts,
          markup: g ? g.innerHTML : layer.markup,
        };
      }),
    );
  };

  const handleExport = () => {
    const blob = new Blob([finalSvg], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${(saveTitle || 'bharvix-layers').toLowerCase().replace(/[^a-z0-9]+/g, '-')}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleSaveToSql = async () => {
    if (!user) {
      setError('Sign in with Google to save SVG projects to Cloud SQL.');
      return;
    }
    setSaving(true);
    setError('');
    try {
      const res = await authFetch('/api/svg-projects', {
        method: 'POST',
        body: JSON.stringify({
          title: saveTitle.trim() || 'Untitled Layered SVG',
          prompt: prompt.trim() || 'Custom layer composition',
          svgContent: finalSvg,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || 'Could not save SVG project.');
        return;
      }
      setSavedProjects((prev) => [data.project, ...prev]);
      setStatusNote('Saved layered SVG project to Cloud SQL PostgreSQL.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed.');
    } finally {
      setSaving(false);
    }
  };

  const handleLoadProject = (proj: SavedSvgProject) => {
    const parsed = parseSvgToLayers(proj.svgContent);
    setViewBox(parsed.viewBox);
    setDefsMarkup(parsed.defsMarkup);
    setLayers(parsed.layers);
    setSaveTitle(proj.title);
    setPrompt(proj.prompt);
    setStatusNote(`Loaded "${proj.title}" from Cloud SQL.`);
  };

  const handleDeleteProject = async (id: number) => {
    try {
      const res = await authFetch(`/api/svg-projects/${id}`, { method: 'DELETE' });
      if (res.ok) {
        setSavedProjects((prev) => prev.filter((p) => p.id !== id));
      }
    } catch {
      // Ignore
    }
  };

  return (
    <div className="space-y-6">
      {/* Generation Bar */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-3 bg-[#f4f8fd] border border-[#e4ebf4] rounded-xl p-4">
        <div className="lg:col-span-6">
          <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
            Layered Graphic Prompt
          </label>
          <input
            type="text"
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Describe a layered banner, emblem, or diagram..."
            className="w-full rounded-lg border border-[#d6e2f0] bg-white px-3.5 py-2.5 text-sm text-[#071a35] focus:outline-none focus:ring-2 focus:ring-[#1769e8]"
          />
        </div>
        <div className="lg:col-span-2">
          <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
            Style
          </label>
          <select
            value={style}
            onChange={(e) => setStyle(e.target.value as typeof style)}
            className="w-full rounded-lg border border-[#d6e2f0] bg-white px-3 py-2.5 text-sm text-[#071a35] focus:outline-none focus:ring-2 focus:ring-[#1769e8]"
          >
            <option value="modern-tech">Modern Tech</option>
            <option value="minimal-brand">Minimal Brand</option>
            <option value="editorial-badge">Editorial Badge</option>
            <option value="blueprint">Blueprint</option>
          </select>
        </div>
        <div className="lg:col-span-2">
          <label className="block text-[10px] font-extrabold uppercase tracking-wider text-slate-500 mb-1">
            Palette
          </label>
          <select
            value={palette}
            onChange={(e) => setPalette(e.target.value as typeof palette)}
            className="w-full rounded-lg border border-[#d6e2f0] bg-white px-3 py-2.5 text-sm text-[#071a35] focus:outline-none focus:ring-2 focus:ring-[#1769e8]"
          >
            <option value="bharvix-blue">BHARVIX Blue</option>
            <option value="midnight-gold">Midnight Gold</option>
            <option value="emerald-slate">Emerald Slate</option>
            <option value="sunset-coral">Sunset Coral</option>
          </select>
        </div>
        <div className="lg:col-span-2 flex items-end">
          <button
            type="button"
            disabled={loading}
            onClick={handleGenerate}
            className="w-full inline-flex items-center justify-center gap-2 rounded-lg bg-[#1769e8] hover:bg-[#1053bd] disabled:opacity-60 text-white font-bold text-sm px-4 py-2.5 transition"
          >
            {loading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Sparkles className="w-4 h-4" />}
            Generate
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700 font-medium">
          {error}
        </div>
      )}
      {statusNote && (
        <div className="rounded-xl border border-[#b6d5ff] bg-[#edf5ff] px-4 py-2.5 text-xs text-[#071a35] font-semibold">
          {statusNote}
        </div>
      )}

      {/* Preview + Inspector Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
        <div className="lg:col-span-7 space-y-3">
          <div
            className="rounded-2xl border border-[#e4ebf4] bg-[#eef3f9] p-4 flex items-center justify-center min-h-[340px] overflow-hidden [&>svg]:w-full [&>svg]:h-auto [&>svg]:max-h-[420px] [&>svg]:rounded-xl [&>svg]:shadow-md"
            dangerouslySetInnerHTML={{ __html: finalSvg }}
          />
          <div className="flex flex-wrap items-center gap-2.5">
            <input
              type="text"
              value={saveTitle}
              onChange={(e) => setSaveTitle(e.target.value)}
              placeholder="Project title"
              className="flex-1 min-w-[180px] rounded-lg border border-[#d6e2f0] bg-white px-3 py-2 text-xs font-semibold text-[#071a35]"
            />
            <button
              type="button"
              onClick={handleSaveToSql}
              disabled={saving}
              className="inline-flex items-center gap-1.5 rounded-lg bg-[#071a35] hover:bg-[#102b50] disabled:opacity-60 text-white text-xs font-bold px-3.5 py-2 transition"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              Save to Cloud SQL
            </button>
            <button
              type="button"
              onClick={handleExport}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[#cbd8e8] bg-white hover:border-[#1769e8] text-[#071a35] text-xs font-bold px-3.5 py-2 transition"
            >
              <Download className="w-3.5 h-3.5" />
              Export .svg
            </button>
          </div>
        </div>

        {/* Layers Panel */}
        <div className="lg:col-span-5 bg-[#f4f8fd] border border-[#e4ebf4] rounded-2xl p-4 space-y-3 max-h-[480px] overflow-y-auto">
          <div className="flex items-center justify-between pb-2 border-b border-[#e4ebf4]">
            <h4 className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-wider text-[#071a35]">
              <Layers className="w-4 h-4 text-[#1769e8]" />
              Layers ({layers.length})
            </h4>
            <span className="text-[11px] font-semibold text-slate-500">Toggle • Order • Copy • Color</span>
          </div>

          {layers.map((layer, idx) => (
            <div
              key={`${layer.id}-${idx}`}
              className="rounded-xl bg-white border border-[#e4ebf4] p-3 space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => toggleLayer(idx)}
                    aria-label={layer.visible ? 'Hide layer' : 'Show layer'}
                    className={`p-1.5 rounded-md border transition ${
                      layer.visible
                        ? 'bg-[#edf5ff] border-[#b6d5ff] text-[#1769e8]'
                        : 'bg-slate-100 border-slate-200 text-slate-400'
                    }`}
                  >
                    {layer.visible ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                  </button>
                  <span className="text-xs font-extrabold text-[#071a35] truncate capitalize">
                    {layer.label}
                  </span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <input
                    type="color"
                    value={layer.fillColor}
                    onChange={(e) => updateLayerColor(idx, e.target.value)}
                    title="Restyle layer color"
                    className="w-6 h-6 rounded border border-slate-200 cursor-pointer"
                  />
                  <button
                    type="button"
                    onClick={() => moveLayer(idx, -1)}
                    disabled={idx === 0}
                    className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 text-slate-600"
                    title="Send backward"
                  >
                    <ArrowUp className="w-3.5 h-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={() => moveLayer(idx, 1)}
                    disabled={idx === layers.length - 1}
                    className="p-1 rounded hover:bg-slate-100 disabled:opacity-30 text-slate-600"
                    title="Bring forward"
                  >
                    <ArrowDown className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {layer.texts.length > 0 && (
                <div className="space-y-1.5 pt-1 border-t border-slate-100">
                  {layer.texts.map((t) => (
                    <input
                      key={t.index}
                      type="text"
                      value={t.value}
                      onChange={(e) => updateLayerText(idx, t.index, e.target.value)}
                      className="w-full rounded-md border border-[#e4ebf4] bg-[#f8fbff] px-2.5 py-1.5 text-xs text-[#071a35] focus:outline-none focus:ring-1 focus:ring-[#1769e8]"
                    />
                  ))}
                </div>
              )}
            </div>
          ))}
        </div>
      </div>

      {/* Saved Cloud SQL SVG Projects */}
      {user && savedProjects.length > 0 && (
        <div className="pt-2">
          <h4 className="inline-flex items-center gap-2 text-xs font-black uppercase tracking-wider text-slate-500 mb-3">
            <FolderOpen className="w-4 h-4 text-[#1769e8]" />
            Saved in Cloud SQL ({savedProjects.length})
          </h4>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {savedProjects.map((proj) => (
              <div
                key={proj.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-[#e4ebf4] bg-white px-3.5 py-2.5"
              >
                <button
                  type="button"
                  onClick={() => handleLoadProject(proj)}
                  className="text-left min-w-0 flex-1"
                >
                  <p className="text-xs font-bold text-[#071a35] truncate">{proj.title}</p>
                  <p className="text-[10px] text-slate-500 truncate">{proj.prompt}</p>
                </button>
                <button
                  type="button"
                  onClick={() => handleDeleteProject(proj.id)}
                  className="p-1.5 text-slate-400 hover:text-red-600 transition"
                  title="Delete project"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
