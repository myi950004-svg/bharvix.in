import 'dotenv/config';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';
import { createServer as createViteServer } from 'vite';
import { requireAuth, type AuthRequest } from './src/middleware/auth.ts';
import {
  createEnquiry,
  createWebsite,
  deleteEnquiryForUser,
  deleteSvgProjectForUser,
  deleteWebsiteForUser,
  getOrCreateUser,
  listEnquiriesForUid,
  listPublicActiveWebsites,
  listSvgProjectsForUid,
  listWebsitesForUid,
  saveSvgProject,
  updateWebsiteForUser,
} from './src/db/queries.ts';
import {
  cosineSimilarity,
  extractGeminiError,
  extractUrlCitations,
  getGeminiClient,
} from './src/lib/gemini.ts';
import { PORTAL_CORPUS, type PortalDocument } from './src/lib/catalog.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const PORT = Number(process.env.PORT) || 3000;
const HOST = '0.0.0.0';

app.use(express.json({ limit: '10mb' }));

// Validation Schemas
const safeHttpUrl = z
  .string()
  .trim()
  .min(1)
  .max(500)
  .refine((val) => {
    try {
      const parsed = new URL(val);
      return parsed.protocol === 'http:' || parsed.protocol === 'https:';
    } catch {
      return false;
    }
  }, 'URL must start with http:// or https://');

const createWebsiteSchema = z.object({
  name: z.string().trim().min(1).max(120),
  url: safeHttpUrl,
  description: z.string().trim().min(1).max(400),
  category: z.string().trim().min(1).max(60),
  status: z.enum(['active', 'draft', 'archived']).optional().default('active'),
});

const updateWebsiteSchema = createWebsiteSchema.partial();

const createEnquirySchema = z.object({
  subject: z.string().trim().min(2).max(140),
  message: z.string().trim().min(5).max(2000),
  category: z.enum(['general', 'website', 'technology', 'legal']).optional().default('general'),
});

const saveSvgSchema = z.object({
  title: z.string().trim().min(1).max(120),
  prompt: z.string().trim().min(1).max(600),
  svgContent: z.string().trim().min(10).max(200_000),
});

const ALLOWED_CHAT_MODELS = [
  'gemini-helium',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
  'gemini-4-carbon',
] as const;

const chatSchema = z.object({
  model: z.enum(ALLOWED_CHAT_MODELS).default('gemini-helium'),
  rolePersona: z.string().trim().min(1).max(80).default('BHARVIX Digital Advisor'),
  systemInstruction: z.string().trim().max(1500).optional(),
  useSearch: z.boolean().optional().default(false),
  history: z
    .array(
      z.object({
        role: z.enum(['user', 'assistant']),
        content: z.string().max(16000),
      }),
    )
    .max(30)
    .default([]),
  message: z.string().trim().min(1).max(4000),
});

const searchSchema = z.object({
  query: z.string().trim().min(2).max(600),
});

const semanticSearchSchema = z.object({
  query: z.string().trim().max(600).optional().default(''),
  imageData: z.string().max(6_000_000).optional(),
  imageMimeType: z
    .enum(['image/png', 'image/jpeg', 'image/webp'])
    .optional(),
  audioData: z.string().max(8_000_000).optional(),
  audioMimeType: z
    .enum(['audio/mpeg', 'audio/wav', 'audio/ogg', 'audio/mp4', 'audio/webm'])
    .optional(),
});

const svgLayerSchema = z.object({
  prompt: z.string().trim().min(3).max(500),
  style: z.enum(['modern-tech', 'minimal-brand', 'editorial-badge', 'blueprint']).default('modern-tech'),
  palette: z.enum(['bharvix-blue', 'midnight-gold', 'emerald-slate', 'sunset-coral']).default('bharvix-blue'),
});

// Cache embeddings for static portal documents in memory to avoid recomputing every search
const corpusEmbeddingCache = new Map<string, number[]>();

// Helper to ensure user row exists in Cloud SQL
async function syncSqlUser(req: AuthRequest) {
  const uid = req.user!.uid;
  const email = req.user!.email ?? '';
  const name = typeof req.user!.name === 'string' ? req.user!.name : null;
  return getOrCreateUser(uid, email, name);
}

// ==========================================
// CLOUD SQL ROUTES
// ==========================================

app.get('/api/websites', async (_req, res) => {
  try {
    const websites = await listPublicActiveWebsites();
    res.json({ websites });
  } catch (error) {
    console.error('GET /api/websites error:', error);
    const message = error instanceof Error ? error.message : 'Failed to load websites';
    res.status(500).json({ error: message });
  }
});

app.get('/api/me/websites', requireAuth, async (req: AuthRequest, res) => {
  try {
    await syncSqlUser(req);
    const websites = await listWebsitesForUid(req.user!.uid);
    res.json({ websites });
  } catch (error) {
    console.error('GET /api/me/websites error:', error);
    const message = error instanceof Error ? error.message : 'Failed to load your websites';
    res.status(500).json({ error: message });
  }
});

app.post('/api/websites', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createWebsiteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid website data' });
    return;
  }
  try {
    const user = await syncSqlUser(req);
    const website = await createWebsite(user.id, parsed.data);
    res.status(201).json({ website });
  } catch (error) {
    console.error('POST /api/websites error:', error);
    const message = error instanceof Error ? error.message : 'Failed to create website';
    res.status(500).json({ error: message });
  }
});

app.patch('/api/websites/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid website ID' });
    return;
  }
  const parsed = updateWebsiteSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid update payload' });
    return;
  }
  try {
    const user = await syncSqlUser(req);
    const website = await updateWebsiteForUser(user.id, id, parsed.data);
    if (!website) {
      res.status(404).json({ error: 'Website not found' });
      return;
    }
    res.json({ website });
  } catch (error) {
    console.error('PATCH /api/websites/:id error:', error);
    const message = error instanceof Error ? error.message : 'Failed to update website';
    res.status(500).json({ error: message });
  }
});

app.delete('/api/websites/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid website ID' });
    return;
  }
  try {
    const user = await syncSqlUser(req);
    const deleted = await deleteWebsiteForUser(user.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'Website not found' });
      return;
    }
    res.json({ ok: true, id: deleted.id });
  } catch (error) {
    console.error('DELETE /api/websites/:id error:', error);
    const message = error instanceof Error ? error.message : 'Failed to delete website';
    res.status(500).json({ error: message });
  }
});

app.get('/api/enquiries', requireAuth, async (req: AuthRequest, res) => {
  try {
    await syncSqlUser(req);
    const enquiries = await listEnquiriesForUid(req.user!.uid);
    res.json({ enquiries });
  } catch (error) {
    console.error('GET /api/enquiries error:', error);
    const message = error instanceof Error ? error.message : 'Failed to load enquiries';
    res.status(500).json({ error: message });
  }
});

app.post('/api/enquiries', requireAuth, async (req: AuthRequest, res) => {
  const parsed = createEnquirySchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid enquiry data' });
    return;
  }
  try {
    const user = await syncSqlUser(req);
    const enquiry = await createEnquiry(user.id, parsed.data);
    res.status(201).json({ enquiry });
  } catch (error) {
    console.error('POST /api/enquiries error:', error);
    const message = error instanceof Error ? error.message : 'Failed to submit enquiry';
    res.status(500).json({ error: message });
  }
});

app.delete('/api/enquiries/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid enquiry ID' });
    return;
  }
  try {
    const user = await syncSqlUser(req);
    const deleted = await deleteEnquiryForUser(user.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'Enquiry not found' });
      return;
    }
    res.json({ ok: true, id: deleted.id });
  } catch (error) {
    console.error('DELETE /api/enquiries/:id error:', error);
    const message = error instanceof Error ? error.message : 'Failed to delete enquiry';
    res.status(500).json({ error: message });
  }
});

app.get('/api/svg-projects', requireAuth, async (req: AuthRequest, res) => {
  try {
    await syncSqlUser(req);
    const projects = await listSvgProjectsForUid(req.user!.uid);
    res.json({ projects });
  } catch (error) {
    console.error('GET /api/svg-projects error:', error);
    const message = error instanceof Error ? error.message : 'Failed to load SVG projects';
    res.status(500).json({ error: message });
  }
});

app.post('/api/svg-projects', requireAuth, async (req: AuthRequest, res) => {
  const parsed = saveSvgSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid SVG project data' });
    return;
  }
  try {
    const user = await syncSqlUser(req);
    const project = await saveSvgProject(user.id, parsed.data);
    res.status(201).json({ project });
  } catch (error) {
    console.error('POST /api/svg-projects error:', error);
    const message = error instanceof Error ? error.message : 'Failed to save SVG project';
    res.status(500).json({ error: message });
  }
});

app.delete('/api/svg-projects/:id', requireAuth, async (req: AuthRequest, res) => {
  const id = Number(req.params.id);
  if (!Number.isInteger(id) || id <= 0) {
    res.status(400).json({ error: 'Invalid project ID' });
    return;
  }
  try {
    const user = await syncSqlUser(req);
    const deleted = await deleteSvgProjectForUser(user.id, id);
    if (!deleted) {
      res.status(404).json({ error: 'SVG project not found' });
      return;
    }
    res.json({ ok: true, id: deleted.id });
  } catch (error) {
    console.error('DELETE /api/svg-projects/:id error:', error);
    const message = error instanceof Error ? error.message : 'Failed to delete SVG project';
    res.status(500).json({ error: message });
  }
});

// ==========================================
// GEMINI AI ROUTES (SERVER-SIDE ONLY)
// ==========================================

app.post('/api/gemini/chat', async (req, res) => {
  const parsed = chatSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid chat payload' });
    return;
  }

  const { model, rolePersona, systemInstruction, useSearch, history, message } = parsed.data;
  const sysPrompt =
    systemInstruction?.trim() ||
    `You are ${rolePersona} for BHARVIX Master Digital Portal. Give clear, concise, practical answers. Format helpful lists and headings cleanly in Markdown.`;

  const transcript = history
    .slice(-16)
    .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
    .join('\n\n');

  const combinedInput = transcript
    ? `Conversation history:\n${transcript}\n\nLatest user message:\n${message}`
    : message;

  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model,
      input: combinedInput,
      system_instruction: sysPrompt,
      ...(useSearch && model === 'gemini-helium'
        ? { tools: [{ type: 'google_search' }] }
        : {}),
      store: false,
    });

    const reply = interaction.output_text?.trim() ?? '';
    if (!reply) {
      res.status(502).json({ error: 'The model returned an empty response. Please try again.' });
      return;
    }

    const sources = extractUrlCitations(interaction);
    res.json({ reply, model, sources });
  } catch (error) {
    console.error('POST /api/gemini/chat error:', error);
    const formatted = extractGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.post('/api/gemini/search', async (req, res) => {
  const parsed = searchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid search query' });
    return;
  }

  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      input: parsed.data.query,
      system_instruction:
        'You are BHARVIX Live Web Research. Answer accurately with up-to-date facts using Google Search grounding. Provide crisp bullet points and concise context in Markdown.',
      tools: [{ type: 'google_search' }],
      store: false,
    });

    const answer = interaction.output_text?.trim() ?? '';
    const sources = extractUrlCitations(interaction);
    res.json({ answer, sources, query: parsed.data.query });
  } catch (error) {
    console.error('POST /api/gemini/search error:', error);
    const formatted = extractGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

app.post('/api/gemini/semantic-search', async (req, res) => {
  const parsed = semanticSearchSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid search payload' });
    return;
  }

  const { query, imageData, imageMimeType, audioData, audioMimeType } = parsed.data;
  if (!query && !imageData && !audioData) {
    res.status(400).json({ error: 'Provide a text query, an image, or an audio clip to match.' });
    return;
  }

  try {
    const ai = getGeminiClient();
    // Combine static portal corpus with live active Cloud SQL websites
    let dynamicDocs: PortalDocument[] = [];
    try {
      const dbSites = await listPublicActiveWebsites();
      dynamicDocs = dbSites.map((s) => ({
        id: `sql-site-${s.id}`,
        title: s.name,
        category: s.category,
        description: s.description,
        url: s.url,
        tags: ['directory', 'network', s.category.toLowerCase()],
      }));
    } catch {
      // Keep static corpus searchable if DB is briefly unreachable
    }

    const docs = [...PORTAL_CORPUS, ...dynamicDocs];

    // Embed query (text + optional image/audio via gemini-embedding-2)
    const queryContents: Array<
      string | { inlineData: { data: string; mimeType: string } }
    > = [];
    if (query) queryContents.push(query);
    if (imageData && imageMimeType) {
      queryContents.push({ inlineData: { data: imageData, mimeType: imageMimeType } });
    }
    if (audioData && audioMimeType) {
      queryContents.push({ inlineData: { data: audioData, mimeType: audioMimeType } });
    }

    const queryResult = await ai.models.embedContent({
      model: 'gemini-embedding-2',
      contents: queryContents,
    });

    const queryVectors = (queryResult.embeddings ?? [])
      .map((e) => e.values ?? [])
      .filter((v) => v.length > 0);

    if (queryVectors.length === 0) {
      res.status(502).json({ error: 'Could not compute embedding for your query.' });
      return;
    }

    // Average multiple modality vectors into one query vector
    const dim = queryVectors[0].length;
    const queryVector = new Array<number>(dim).fill(0);
    for (const vec of queryVectors) {
      for (let i = 0; i < dim; i++) {
        queryVector[i] += (vec[i] ?? 0) / queryVectors.length;
      }
    }

    // Compute missing document embeddings
    const missingDocs = docs.filter((d) => !corpusEmbeddingCache.has(d.id));
    if (missingDocs.length > 0) {
      const texts = missingDocs.map(
        (d) => `${d.title} | ${d.category} | ${d.description} | Tags: ${d.tags.join(', ')}`,
      );
      const docResult = await ai.models.embedContent({
        model: 'gemini-embedding-2',
        contents: texts,
      });
      const embeddings = docResult.embeddings ?? [];
      missingDocs.forEach((doc, idx) => {
        const vals = embeddings[idx]?.values;
        if (vals && vals.length > 0) {
          corpusEmbeddingCache.set(doc.id, vals);
        }
      });
    }

    const matches = docs
      .map((doc) => {
        const docVec = corpusEmbeddingCache.get(doc.id);
        const score = docVec ? cosineSimilarity(queryVector, docVec) : 0;
        return { ...doc, score: Number(score.toFixed(4)) };
      })
      .sort((a, b) => b.score - a.score)
      .slice(0, 6);

    res.json({
      matches,
      model: 'gemini-embedding-2',
      modalities: [
        ...(query ? ['text'] : []),
        ...(imageData ? ['image'] : []),
        ...(audioData ? ['audio'] : []),
      ],
    });
  } catch (error) {
    console.error('POST /api/gemini/semantic-search error:', error);
    const formatted = extractGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

const PALETTE_HINTS: Record<string, string> = {
  'bharvix-blue': 'deep navy #071a35, royal blue #1769e8, bright cyan #48c6ef, white #ffffff, soft sky #edf5ff',
  'midnight-gold': 'obsidian #0b1220, slate #1e293b, warm gold #d4a843, cream #fef8e7, champagne #f3e1b6',
  'emerald-slate': 'deep teal #062a2a, emerald #10b981, mint #6ee7b7, slate #334155, crisp white #f8fafc',
  'sunset-coral': 'indigo #17153b, coral #f97316, warm rose #fb7185, amber #fbbf24, ivory #fff7ed',
};

app.post('/api/gemini/svg-layers', async (req, res) => {
  const parsed = svgLayerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ error: parsed.error.issues[0]?.message ?? 'Invalid SVG prompt' });
    return;
  }

  const { prompt, style, palette } = parsed.data;
  const paletteDesc = PALETTE_HINTS[palette] ?? PALETTE_HINTS['bharvix-blue'];

  try {
    const ai = getGeminiClient();
    const interaction = await ai.interactions.create({
      model: 'gemini-helium',
      system_instruction: `You are an expert vector graphics designer. Output ONLY raw, valid SVG markup starting with <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 800 500"> and ending with </svg>. No markdown fences, no commentary.
Structure the SVG into 4 to 6 clearly named semantic <g id="..." data-layer="Layer Name"> layers from back to front: e.g., background, grid_accents, primary_emblem, secondary_shapes, typography, highlights.
Rules:
- NO <script>, NO event handlers (onload, onclick, etc.), NO external URLs or <image href=...>, NO <foreignObject>.
- Include at least 2 editable <text> elements with clean sans-serif typography (font-family="Inter, Arial, sans-serif").
- Use crisp geometric forms, gradients in <defs>, balanced negative space, and harmonious composition.`,
      input: `Design a polished ${style} layered SVG illustration for: "${prompt}". Color palette: ${paletteDesc}.`,
      store: false,
    });

    const rawText = interaction.output_text?.trim() ?? '';
    const svgMatch = rawText.match(/<svg[\s\S]*<\/svg>/i);
    if (!svgMatch) {
      res.status(502).json({ error: 'The model did not return valid SVG markup. Please refine your prompt.' });
      return;
    }

    res.json({
      svg: svgMatch[0],
      model: 'gemini-helium',
      note: 'Generated as editable layered SVG via gemini-helium (paid gemini-nano-banana-3 setup was skipped).',
    });
  } catch (error) {
    console.error('POST /api/gemini/svg-layers error:', error);
    const formatted = extractGeminiError(error);
    res.status(formatted.status).json({ error: formatted.message });
  }
});

// ==========================================
// VITE / STATIC FRONTEND MOUNT
// ==========================================

async function startServer() {
  const isProd = process.env.NODE_ENV === 'production';

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.use((req, res, next) => {
      if (req.method === 'GET' && !req.path.startsWith('/api/')) {
        res.sendFile(path.join(distPath, 'index.html'));
        return;
      }
      next();
    });
  }

  app.listen(PORT, HOST, () => {
    console.log(`BHARVIX Master Portal running at http://${HOST}:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
