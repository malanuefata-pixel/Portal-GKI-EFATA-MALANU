import express from 'express';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI, Type } from '@google/genai';
import dotenv from 'dotenv';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const isProduction = process.env.NODE_ENV === 'production';
const CACHE_TTL_MS = Math.max(
  15_000,
  Number.parseInt(process.env.PORTAL_CACHE_TTL_MS || '300000', 10) || 300_000
);
const FORCE_REFRESH_COOLDOWN_MS = 15_000;
const ALLOWED_GAS_HOSTS = new Set(['script.google.com', 'script.googleusercontent.com']);

interface PortalCacheEntry {
  data: Record<string, unknown>;
  fetchedAt: number;
}

let portalCache: PortalCacheEntry | null = null;
let lastAttemptAt = 0;

function getValidatedGasUrl(): string | null {
  const raw = (process.env.GOOGLE_APPS_SCRIPT_URL || '').trim();
  if (!raw) return null;
  try {
    const parsed = new URL(raw);
    if (parsed.protocol !== 'https:') return null;
    if (!ALLOWED_GAS_HOSTS.has(parsed.hostname.toLowerCase())) return null;
    parsed.searchParams.set('action', 'pull');
    return parsed.toString();
  } catch {
    return null;
  }
}

const FALLBACK_BANK = [
  {
    devotion: {
      title: 'Kekuatan di Tengah Badai Kehidupan',
      scripture: 'Markus 4:39',
      content:
        'Ia bangun, menghardik angin itu dan berkata kepada danau itu: "Diam! Tenanglah!" Lalu angin itu reda dan danau itu menjadi teduh sekali. Yesus menyertai perahu kehidupan kita. Apapun badai pergumulan—baik ekonomi, kesehatan, maupun keluarga—Tuhan berkuasa mendatangkan ketenangan.',
      reflection: 'Sudahkah kita menyerahkan kekuatiran kita kepada Tuhan dalam doa hari ini?',
    },
    quiz: {
      question: 'Siapakah yang menenangkan badai di Danau Galilea bersama para murid?',
      options: ['Musa', 'Yesus Kristus', 'Elia', 'Daud'],
      correctAnswerIndex: 1,
      explanation:
        'Yesus Kristus menunjukkan kuasa-Nya atas alam semesta dengan menghardik angin dan danau hingga tenang.',
      bibleReference: 'Markus 4:39',
    },
  },
  {
    devotion: {
      title: 'Kasih yang Menyatukan dan Mengampuni',
      scripture: 'Kolose 3:14',
      content:
        'Dan di atas semuanya itu: kenakanlah kasih, sebagai pengikat yang mempersatukan. Sebagai jemaat GKI Efata Malanu, kasih Kristus adalah dasar persekutuan kita dalam melayani sesama di Klasis Sorong.',
      reflection: 'Bagaimana kita dapat menunjukkan kasih kepada sesama anggota jemaat minggu ini?',
    },
    quiz: {
      question: 'Menurut Surat Kolose 3:14, apakah pengikat yang mempersatukan orang percaya?',
      options: ['Kekayaan', 'Kasih', 'Kecerdasan', 'Kekuasaan'],
      correctAnswerIndex: 1,
      explanation:
        'Kasih adalah pengikat utama yang menyatukan tubuh Kristus dalam ikatan kesempurnaan.',
      bibleReference: 'Kolose 3:14',
    },
  },
  {
    devotion: {
      title: 'Harapan Baru di Setiap Pagi',
      scripture: 'Ratapan 3:22–23',
      content:
        'Tak berkesudahan kasih setia TUHAN, tak habis-habisnya rahmat-Nya, selalu baru tiap pagi; besar kesetiaan-Mu! Setiap hari baru mengingatkan kita akan kesetiaan Allah yang tak pernah gagal.',
      reflection: 'Sebutkan satu berkat baru yang Anda syukuri hari ini.',
    },
    quiz: {
      question: 'Berapa sering rahmat dan kasih setia Tuhan diperbaharui bagi umat-Nya?',
      options: ['Setiap tahun', 'Setiap bulan', 'Tiap pagi', 'Setiap hari sabat'],
      correctAnswerIndex: 2,
      explanation: 'Rahmat Tuhan selalu baru tiap pagi, membuktikan kesetiaan-Nya yang besar.',
      bibleReference: 'Ratapan 3:23',
    },
  },
];

function getDailyFallback() {
  const dayOfYear = Math.floor(
    (Date.now() - new Date(new Date().getFullYear(), 0, 0).getTime()) / 86400000
  );
  return FALLBACK_BANK[dayOfYear % FALLBACK_BANK.length];
}

function getDistDir(): string {
  const adjacent = path.resolve(__dirname, 'dist');
  if (fs.existsSync(adjacent)) return adjacent;
  return path.resolve(__dirname, '..', 'dist');
}

async function startServer() {
  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '1mb' }));

  const geminiApiKey = (process.env.GEMINI_API_KEY || '').trim();
  const ai = geminiApiKey
    ? new GoogleGenAI({
        apiKey: geminiApiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      })
    : null;

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      mode: isProduction ? 'production' : 'development',
      gasConfigured: Boolean(getValidatedGasUrl()),
      geminiConfigured: Boolean(ai),
      cacheAgeMs: portalCache ? Date.now() - portalCache.fetchedAt : null,
    });
  });

  // Read-only cached proxy for church data from Google Apps Script Web App.
  app.get('/api/portal-data', async (req, res) => {
    const gasUrl = getValidatedGasUrl();
    if (!gasUrl) {
      return res.json({
        ok: true,
        configured: false,
        data: null,
        message: 'URL Google Apps Script belum dipasang di .env server.',
      });
    }

    const now = Date.now();
    const forceRefresh = req.query.refresh === '1';
    const isFresh = portalCache && now - portalCache.fetchedAt < CACHE_TTL_MS;
    const isCooldownActive = now - lastAttemptAt < FORCE_REFRESH_COOLDOWN_MS;

    if (portalCache && (isFresh || (forceRefresh && isCooldownActive))) {
      return res.json({
        ok: true,
        configured: true,
        cached: true,
        data: portalCache.data,
        updatedAt: new Date(portalCache.fetchedAt).toISOString(),
        message: 'Data dimuat dari cache server gereja.',
      });
    }

    lastAttemptAt = now;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 10_000);

    try {
      const upstream = await fetch(gasUrl, {
        method: 'GET',
        signal: controller.signal,
        headers: { Accept: 'application/json' },
      });
      if (!upstream.ok) {
        throw new Error(`HTTP ${upstream.status}`);
      }
      const json = (await upstream.json()) as { ok?: boolean; data?: Record<string, unknown> };
      if (!json?.data || typeof json.data !== 'object') {
        throw new Error('Format JSON Google Apps Script tidak sesuai');
      }
      portalCache = {
        data: json.data,
        fetchedAt: Date.now(),
      };
      return res.json({
        ok: true,
        configured: true,
        cached: false,
        data: portalCache.data,
        updatedAt: new Date(portalCache.fetchedAt).toISOString(),
        message: 'Data terbaru berhasil ditarik dari Google Sheets.',
      });
    } catch (err) {
      console.warn(
        'Google Sheets pull failed:',
        err instanceof Error ? err.message : 'Unknown error'
      );
      if (portalCache) {
        return res.json({
          ok: true,
          configured: true,
          cached: true,
          stale: true,
          data: portalCache.data,
          updatedAt: new Date(portalCache.fetchedAt).toISOString(),
          message: 'Menampilkan cache server terbaru karena Google Sheets sedang sibuk.',
        });
      }
      return res.status(502).json({
        ok: false,
        configured: true,
        data: null,
        message: 'Gagal menghubungi Google Apps Script saat ini.',
      });
    } finally {
      clearTimeout(timer);
    }
  });

  app.post('/api/gemini/quiz-devotion', async (req, res) => {
    try {
      if (!ai) {
        return res.json({ ok: true, data: getDailyFallback() });
      }

      const rawPrompt = typeof req.body?.prompt === 'string' ? req.body.prompt.trim() : '';
      const prompt =
        rawPrompt.slice(0, 800) ||
        'Berikan Kuis Alkitab interaktif harian (pilihan ganda 4 opsi) dan Renungan Rohani singkat yang mendalam untuk warga jemaat GKI di Tanah Papua dalam bahasa Indonesia yang ramah, hangat, dan teologis.';

      let responseText = '';
      try {
        const response = await ai.models.generateContent({
          model: 'gemini-3.1-flash-lite',
          contents: prompt,
          config: {
            systemInstruction:
              'Anda adalah Asisten Teologi dan Pembina Rohani Kristen Protestan (GKI di Tanah Papua). Buatlah Renungan Harian yang menyentuh hati serta Kuis Alkitab interaktif dengan 4 pilihan jawaban, indeks jawaban benar (0-3), penjelasan teologis, dan referensi Alkitab. Berikan hasil dalam format JSON.',
            responseMimeType: 'application/json',
            responseSchema: {
              type: Type.OBJECT,
              properties: {
                devotion: {
                  type: Type.OBJECT,
                  properties: {
                    title: { type: Type.STRING },
                    scripture: { type: Type.STRING },
                    content: { type: Type.STRING },
                    reflection: { type: Type.STRING },
                  },
                  required: ['title', 'scripture', 'content', 'reflection'],
                },
                quiz: {
                  type: Type.OBJECT,
                  properties: {
                    question: { type: Type.STRING },
                    options: {
                      type: Type.ARRAY,
                      items: { type: Type.STRING },
                    },
                    correctAnswerIndex: { type: Type.INTEGER },
                    explanation: { type: Type.STRING },
                    bibleReference: { type: Type.STRING },
                  },
                  required: [
                    'question',
                    'options',
                    'correctAnswerIndex',
                    'explanation',
                    'bibleReference',
                  ],
                },
              },
              required: ['devotion', 'quiz'],
            },
          },
        });
        responseText = response.text || '';
      } catch (aiErr: unknown) {
        const message = aiErr instanceof Error ? aiErr.message : 'Unknown error';
        console.warn('Gemini primary call failed (using fallback bank):', message);
        return res.json({ ok: true, data: getDailyFallback() });
      }

      const data = JSON.parse(responseText || '{}');
      if (!data.devotion || !data.quiz) {
        throw new Error('Invalid JSON structure from model');
      }
      res.json({ ok: true, data });
    } catch (error: unknown) {
      console.error('Gemini Quiz API error:', error);
      res.json({ ok: true, data: getDailyFallback() });
    }
  });

  // Dynamic Digital Asset Links JSON for Android TWA when fingerprint is provided via .env
  app.get('/.well-known/assetlinks.json', (_req, res, next) => {
    const fingerprints = (process.env.ANDROID_SHA256_CERT_FINGERPRINT || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);

    if (fingerprints.length === 0) {
      return next();
    }

    const packageName =
      (process.env.ANDROID_PACKAGE_NAME || 'id.my.efatamalanu.portal').trim() ||
      'id.my.efatamalanu.portal';

    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=300');
    return res.json([
      {
        relation: ['delegate_permission/common.handle_all_urls'],
        target: {
          namespace: 'android_app',
          package_name: packageName,
          sha256_cert_fingerprints: fingerprints,
        },
      },
    ]);
  });

  if (isProduction) {
    const distDir = getDistDir();

    app.use('/api', (_req, res) => {
      res.status(404).json({ ok: false, error: 'Endpoint tidak ditemukan.' });
    });

    app.use(
      express.static(distDir, {
        index: 'index.html',
        dotfiles: 'allow',
        maxAge: '1h',
      })
    );

    app.get('/.well-known/*', (_req, res) => {
      res.status(404).json({ ok: false, error: 'File .well-known tidak ditemukan.' });
    });

    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  } else {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
    });

    // In Vite 8, @vite/client still calls transport.connect() in middlewareMode
    // even when hmr/ws are false, which throws "WebSocket closed without opened."
    // Keep all style/overlay exports intact while skipping the WS handshake.
    app.get('/@vite/client', async (_req, res, next) => {
      try {
        const transformed = await vite.transformRequest('/@vite/client');
        if (!transformed?.code) {
          return next();
        }
        const patched = transformed.code
          .replace(
            'transport.connect(createHMRHandler(handleMessage));',
            '/* WebSocket disabled in middleware mode */'
          )
          .replace(
            'else throw new SendBeforeConnectError("send was called before connect");',
            'else return;'
          )
          .replace(
            'else throw new SendBeforeConnectError("invoke was called before connect");',
            'else return;'
          );
        res.setHeader('Content-Type', 'application/javascript; charset=utf-8');
        res.setHeader('Cache-Control', 'no-store');
        res.send(patched);
      } catch {
        next();
      }
    });

    app.use(vite.middlewares);
  }

  const port = Number.parseInt(process.env.PORT || '3000', 10) || 3000;
  app.listen(port, '0.0.0.0', () => {
    console.log(
      `GKI Efata Malanu server running on port ${port} (${isProduction ? 'production' : 'development'})`
    );
  });
}

startServer();
