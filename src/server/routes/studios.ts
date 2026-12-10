import { Background, ImageTask, Type } from '@google/genai';
import { Router } from 'express';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { generatedImages, projects, type ProjectFileItem } from '../../db/schema.ts';
import {
  checkAndConsumeQuota,
  recordErrorLog,
  recordUsage,
  requireAuth,
  type AuthRequest,
} from '../auth.ts';
import {
  classifyGeminiError,
  getAiClient,
  getBetaAiClient,
  withRetry,
} from '../gemini.ts';

const router = Router();
router.use(requireAuth);

// ========================
// 1. AI PHOTO STUDIO
// ========================
router.get('/photo/history', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(generatedImages)
      .where(eq(generatedImages.userId, req.authUser!.id))
      .orderBy(desc(generatedImages.createdAt))
      .limit(30);
    res.json({ images: rows });
  } catch (error) {
    console.error('Fetch photo history error:', error);
    res.status(500).json({ error: 'Failed to load photo history.' });
  }
});

router.delete('/photo/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid image ID.' });
      return;
    }
    const deleted = await db
      .delete(generatedImages)
      .where(and(eq(generatedImages.id, id), eq(generatedImages.userId, req.authUser!.id)))
      .returning({ id: generatedImages.id });

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Image not found.' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete photo error:', error);
    res.status(500).json({ error: 'Failed to delete image.' });
  }
});

router.post('/photo/process', async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const user = req.authUser!;
  const body = req.body as {
    prompt?: string;
    mode?: 'generate' | 'edit' | 'remove_bg' | 'upscale' | 'portrait' | 'poster' | 'logo';
    aspectRatio?: string;
    resolution?: '1K' | '2K' | '4K';
    model?: 'gemini-3.1-flash-lite-image' | 'gemini-nano-banana-3';
    sourceImageBase64?: string;
    sourceImageMime?: string;
  };

  const mode = body.mode || 'generate';
  const resolution = body.resolution || '1K';
  const aspectRatio = body.aspectRatio || '1:1';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';

  const needsNanoBanana3 =
    body.model === 'gemini-nano-banana-3' ||
    resolution === '2K' ||
    resolution === '4K' ||
    mode === 'remove_bg' ||
    mode === 'upscale';

  const model = needsNanoBanana3 ? 'gemini-nano-banana-3' : 'gemini-3.1-flash-lite-image';

  if (mode !== 'upscale' && mode !== 'remove_bg' && !prompt) {
    res.status(400).json({ error: 'Please provide a prompt describing the image or edit.' });
    return;
  }

  if (
    ['edit', 'remove_bg', 'upscale', 'portrait'].includes(mode) &&
    (!body.sourceImageBase64 || !body.sourceImageMime)
  ) {
    res.status(400).json({ error: 'Please upload a reference image for this editing mode.' });
    return;
  }

  try {
    const quota = await checkAndConsumeQuota(user);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Daily quota reached (${quota.usedToday}/${quota.limit}).`,
      });
      return;
    }

    let imageUrl = '';

    if (mode === 'upscale') {
      const betaAi = getBetaAiClient();
      const targetSize = resolution === '4K' ? '4K' : '2K';
      const response = await withRetry(() =>
        betaAi.models.generateContent({
          model: 'gemini-nano-banana-3',
          contents: {
            parts: [
              {
                inlineData: {
                  data: body.sourceImageBase64!,
                  mimeType: body.sourceImageMime!,
                },
              },
            ],
          },
          config: {
            imageConfig: {
              task: ImageTask.UPSCALE,
              imageSize: targetSize,
            },
          },
        })
      );

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.thought) continue;
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          imageUrl = `data:${mime};base64,${part.inlineData.data}`;
          break;
        }
      }
    } else if (mode === 'remove_bg') {
      const betaAi = getBetaAiClient();
      const instruction = prompt
        ? `Remove the background cleanly and isolate the primary subject. ${prompt}`
        : 'Remove the background cleanly, leaving only the sharp primary subject on a transparent background.';
      const response = await withRetry(() =>
        betaAi.models.generateContent({
          model: 'gemini-nano-banana-3',
          contents: {
            parts: [
              {
                inlineData: {
                  data: body.sourceImageBase64!,
                  mimeType: body.sourceImageMime!,
                },
              },
              { text: instruction },
            ],
          },
          config: {
            imageConfig: {
              aspectRatio,
              background: Background.TRANSPARENT,
            },
          },
        })
      );

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.thought) continue;
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          imageUrl = `data:${mime};base64,${part.inlineData.data}`;
          break;
        }
      }
    } else {
      const ai = getAiClient();
      let finalPrompt = prompt;
      if (mode === 'portrait') {
        finalPrompt =
          `Professional portrait photography edit. Strictly preserve the exact facial features, bone structure, skin tone, hair, and personal identity of the person in the reference image without altering their likeness. Requested refinement: ${prompt}`;
      } else if (mode === 'poster') {
        finalPrompt =
          `High-impact graphic design poster / flyer / album cover artwork with crisp typography hierarchy, balanced layout, and print-ready lighting. Concept: ${prompt}`;
      } else if (mode === 'logo') {
        finalPrompt =
          `Clean vector-grade professional brand mark and logo design with balanced negative space, crisp silhouette, and studio presentation. Concept: ${prompt}`;
      }

      const parts: Array<{ text?: string; inlineData?: { data: string; mimeType: string } }> = [];
      if (body.sourceImageBase64 && body.sourceImageMime) {
        parts.push({
          inlineData: {
            data: body.sourceImageBase64,
            mimeType: body.sourceImageMime,
          },
        });
      }
      parts.push({ text: finalPrompt });

      const config: {
        imageConfig?: { aspectRatio?: string; imageSize?: string };
      } = {
        imageConfig: {
          aspectRatio,
          ...(needsNanoBanana3 ? { imageSize: resolution } : {}),
        },
      };

      const response = await withRetry(() =>
        ai.models.generateContent({
          model,
          contents: { parts },
          config,
        })
      );

      for (const part of response.candidates?.[0]?.content?.parts ?? []) {
        if (part.thought) continue;
        if (part.inlineData?.data) {
          const mime = part.inlineData.mimeType ?? 'image/png';
          imageUrl = `data:${mime};base64,${part.inlineData.data}`;
          break;
        }
      }
    }

    if (!imageUrl) {
      throw new Error('Image model returned no image output.');
    }

    const [saved] = await db
      .insert(generatedImages)
      .values({
        userId: user.id,
        prompt: prompt || `[${mode}]`,
        mode,
        aspectRatio,
        resolution,
        modelUsed: model,
        imageDataUrl: imageUrl,
      })
      .returning();

    await recordUsage({
      userId: user.id,
      studio: 'photo',
      action: mode,
      model,
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.json({ image: saved });
  } catch (error) {
    const classified = classifyGeminiError(error, model);
    await recordUsage({
      userId: user.id,
      studio: 'photo',
      action: mode,
      model,
      status: 'error',
      latencyMs: Date.now() - startedAt,
    });
    await recordErrorLog({
      userId: user.id,
      studio: 'photo',
      endpoint: '/api/photo/process',
      statusCode: classified.statusCode,
      message: classified.message,
    });
    res.status(classified.statusCode).json({ error: classified.message, code: classified.code });
  }
});

// ========================
// 2. AI CODING STUDIO & PROJECTS
// ========================
router.post('/code/assist', async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const user = req.authUser!;
  const body = req.body as {
    prompt?: string;
    task?: 'generate' | 'debug' | 'explain' | 'website';
    stack?: 'html' | 'css' | 'javascript' | 'python' | 'php' | 'react';
    model?: 'gemini-4-hydrogen' | 'gemini-4-neon';
    currentFiles?: ProjectFileItem[];
    language?: 'en' | 'ha';
  };

  const model = body.model === 'gemini-4-neon' ? 'gemini-4-neon' : 'gemini-4-hydrogen';
  const task = body.task || 'generate';
  const stack = body.stack || 'html';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';

  if (!prompt) {
    res.status(400).json({ error: 'Please enter a coding prompt or error to analyze.' });
    return;
  }

  try {
    const quota = await checkAndConsumeQuota(user);
    if (!quota.allowed) {
      res.status(429).json({ error: `Daily quota reached (${quota.usedToday}/${quota.limit}).` });
      return;
    }

    const ai = getAiClient();
    const filesContext = (body.currentFiles || [])
      .slice(0, 8)
      .map((f) => `--- ${f.path} (${f.language}) ---\n${f.content.slice(0, 8000)}`)
      .join('\n\n');

    const systemInstruction = `You are G-Creative AI Coding Studio, an expert senior software engineer.
Target stack: ${stack}. Mode: ${task}. Language for explanation: ${body.language === 'ha' ? 'Hausa with English technical terms' : 'English'}.
When building websites or HTML/JS/CSS/React prototypes, always include a self-contained runnable index.html (or clean multi-file HTML/CSS/JS) so the live HTML preview sandbox works immediately.
For Python or PHP tasks, generate clean production-grade files plus a helpful summary/explanation.`;

    const userPrompt = filesContext
      ? `Current project files:\n${filesContext}\n\nRequest (${task} in ${stack}):\n${prompt}`
      : `Request (${task} in ${stack}):\n${prompt}`;

    const response = await withRetry(() =>
      ai.models.generateContent({
        model,
        contents: userPrompt,
        config: {
          systemInstruction,
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              summary: { type: Type.STRING },
              explanation: { type: Type.STRING },
              files: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    path: { type: Type.STRING },
                    language: { type: Type.STRING },
                    content: { type: Type.STRING },
                  },
                  required: ['path', 'language', 'content'],
                },
              },
            },
            required: ['summary', 'explanation', 'files'],
          },
        },
      })
    );

    const parsed = JSON.parse((response.text ?? '{}').trim()) as {
      summary?: string;
      explanation?: string;
      files?: ProjectFileItem[];
    };

    await recordUsage({
      userId: user.id,
      studio: 'code',
      action: `${task}_${stack}`,
      model,
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.json({
      summary: parsed.summary || 'Completed',
      explanation: parsed.explanation || '',
      files: Array.isArray(parsed.files) ? parsed.files : [],
      modelUsed: model,
    });
  } catch (error) {
    const classified = classifyGeminiError(error, model);
    await recordUsage({
      userId: user.id,
      studio: 'code',
      action: task,
      model,
      status: 'error',
      latencyMs: Date.now() - startedAt,
    });
    await recordErrorLog({
      userId: user.id,
      studio: 'code',
      endpoint: '/api/code/assist',
      statusCode: classified.statusCode,
      message: classified.message,
    });
    res.status(classified.statusCode).json({ error: classified.message, code: classified.code });
  }
});

router.get('/projects', async (req: AuthRequest, res) => {
  try {
    const studioType = typeof req.query.studioType === 'string' ? req.query.studioType : null;
    const rows = studioType
      ? await db
          .select()
          .from(projects)
          .where(and(eq(projects.userId, req.authUser!.id), eq(projects.studioType, studioType)))
          .orderBy(desc(projects.updatedAt))
          .limit(50)
      : await db
          .select()
          .from(projects)
          .where(eq(projects.userId, req.authUser!.id))
          .orderBy(desc(projects.updatedAt))
          .limit(50);

    res.json({ projects: rows });
  } catch (error) {
    console.error('Fetch projects error:', error);
    res.status(500).json({ error: 'Failed to load saved projects.' });
  }
});

router.post('/projects', async (req: AuthRequest, res) => {
  try {
    const { name, studioType, description, filesJson, metadataJson, githubRepo } = req.body as {
      name?: string;
      studioType?: 'code' | 'music' | 'video';
      description?: string;
      filesJson?: ProjectFileItem[];
      metadataJson?: Record<string, unknown>;
      githubRepo?: string;
    };

    const cleanName = typeof name === 'string' ? name.trim().slice(0, 120) : '';
    if (!cleanName) {
      res.status(400).json({ error: 'Project name is required.' });
      return;
    }

    const [created] = await db
      .insert(projects)
      .values({
        userId: req.authUser!.id,
        name: cleanName,
        studioType: studioType || 'code',
        description: (description || '').slice(0, 500),
        filesJson: Array.isArray(filesJson) ? filesJson : [],
        metadataJson: metadataJson && typeof metadataJson === 'object' ? metadataJson : {},
        githubRepo: githubRepo ? githubRepo.trim().slice(0, 180) : null,
      })
      .returning();

    res.status(201).json({ project: created });
  } catch (error) {
    console.error('Create project error:', error);
    res.status(500).json({ error: 'Failed to save project.' });
  }
});

router.patch('/projects/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }

    const { name, description, filesJson, metadataJson, githubRepo } = req.body as {
      name?: string;
      description?: string;
      filesJson?: ProjectFileItem[];
      metadataJson?: Record<string, unknown>;
      githubRepo?: string;
    };

    const updates: Partial<typeof projects.$inferInsert> = { updatedAt: new Date() };
    if (typeof name === 'string' && name.trim()) updates.name = name.trim().slice(0, 120);
    if (typeof description === 'string') updates.description = description.slice(0, 500);
    if (Array.isArray(filesJson)) updates.filesJson = filesJson;
    if (metadataJson && typeof metadataJson === 'object') updates.metadataJson = metadataJson;
    if (typeof githubRepo === 'string') updates.githubRepo = githubRepo.trim().slice(0, 180) || null;

    const [updated] = await db
      .update(projects)
      .set(updates)
      .where(and(eq(projects.id, id), eq(projects.userId, req.authUser!.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ project: updated });
  } catch (error) {
    console.error('Update project error:', error);
    res.status(500).json({ error: 'Failed to update project.' });
  }
});

router.delete('/projects/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid project ID.' });
      return;
    }

    const deleted = await db
      .delete(projects)
      .where(and(eq(projects.id, id), eq(projects.userId, req.authUser!.id)))
      .returning({ id: projects.id });

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Project not found.' });
      return;
    }
    res.json({ ok: true });
  } catch (error) {
    console.error('Delete project error:', error);
    res.status(500).json({ error: 'Failed to delete project.' });
  }
});

router.get('/github/status', (_req, res) => {
  const configured = Boolean(process.env.GITHUB_TOKEN?.trim());
  res.json({
    serverTokenConfigured: configured,
    message: configured
      ? 'Server GITHUB_TOKEN is connected.'
      : 'No server GITHUB_TOKEN configured. Provide a personal access token when pushing, or add GITHUB_TOKEN to server environment secrets.',
  });
});

router.post('/github/push', async (req: AuthRequest, res) => {
  try {
    const { repo, branch, commitMessage, files, token } = req.body as {
      repo?: string; // format: owner/repo
      branch?: string;
      commitMessage?: string;
      files?: ProjectFileItem[];
      token?: string;
    };

    const ghToken = (typeof token === 'string' && token.trim()) || process.env.GITHUB_TOKEN?.trim();
    if (!ghToken) {
      res.status(400).json({
        error:
          'GitHub access token is required. Configure GITHUB_TOKEN in server environment secrets or supply a repository-scoped Personal Access Token.',
      });
      return;
    }

    const cleanRepo = typeof repo === 'string' ? repo.trim() : '';
    if (!/^[a-zA-Z0-9_.-]+\/[a-zA-Z0-9_.-]+$/.test(cleanRepo)) {
      res.status(400).json({ error: 'Repository must be in "owner/repo" format.' });
      return;
    }

    if (!Array.isArray(files) || files.length === 0) {
      res.status(400).json({ error: 'At least one file is required to push to GitHub.' });
      return;
    }

    const targetBranch = (branch || 'main').trim();
    const message = (commitMessage || 'Update from G-Creative AI Coding Studio').trim();
    const pushedFiles: string[] = [];

    for (const file of files.slice(0, 20)) {
      const safePath = file.path.replace(/^\/+/, '').replace(/\.\./g, '');
      if (!safePath) continue;

      const apiUrl = `https://api.github.com/repos/${cleanRepo}/contents/${encodeURIComponent(safePath).replace(/%2F/g, '/')}`;
      const headers = {
        Authorization: `Bearer ${ghToken}`,
        Accept: 'application/vnd.github+json',
        'User-Agent': 'G-Creative-AI',
        'Content-Type': 'application/json',
      };

      let existingSha: string | undefined;
      const checkRes = await fetch(`${apiUrl}?ref=${encodeURIComponent(targetBranch)}`, { headers });
      if (checkRes.ok) {
        const existingJson = (await checkRes.json()) as { sha?: string };
        existingSha = existingJson.sha;
      }

      const putRes = await fetch(apiUrl, {
        method: 'PUT',
        headers,
        body: JSON.stringify({
          message,
          content: Buffer.from(file.content, 'utf8').toString('base64'),
          branch: targetBranch,
          ...(existingSha ? { sha: existingSha } : {}),
        }),
      });

      if (!putRes.ok) {
        const errBody = await putRes.text();
        throw new Error(`GitHub API error (${putRes.status}) on ${safePath}: ${errBody}`);
      }
      pushedFiles.push(safePath);
    }

    res.json({
      ok: true,
      repo: cleanRepo,
      branch: targetBranch,
      pushedFiles,
      repoUrl: `https://github.com/${cleanRepo}`,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : 'GitHub push failed.';
    await recordErrorLog({
      userId: req.authUser!.id,
      studio: 'code',
      endpoint: '/api/github/push',
      statusCode: 502,
      message,
    });
    res.status(502).json({ error: message });
  }
});

// ========================
// 3. AI MUSIC STUDIO
// ========================
router.post('/music/compose', async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const user = req.authUser!;
  const model = 'gemini-4-hydrogen';

  const body = req.body as {
    theme?: string;
    style?: string;
    language?: 'en' | 'ha' | 'bilingual';
    tempo?: string;
    mood?: string;
  };

  const theme = typeof body.theme === 'string' ? body.theme.trim() : '';
  if (!theme) {
    res.status(400).json({ error: 'Please describe the song theme, message, or vibe.' });
    return;
  }

  try {
    const quota = await checkAndConsumeQuota(user);
    if (!quota.allowed) {
      res.status(429).json({ error: `Daily quota reached (${quota.usedToday}/${quota.limit}).` });
      return;
    }

    const ai = getAiClient();
    const style = body.style || 'Afro Gospel';
    const langInstruction =
      body.language === 'ha'
        ? 'Write authentic, deeply moving lyrics in Hausa (with natural Hausa idioms and worship/praise cadence).'
        : body.language === 'bilingual'
          ? 'Write bilingual Hausa and English lyrics blending natural Hausa verses/chorus lines with English.'
          : 'Write expressive, singable lyrics in English.';

    const response = await withRetry(() =>
      ai.models.generateContent({
        model,
        contents: `Compose a complete music production blueprint.
Style: ${style}
Mood: ${body.mood || 'Uplifting and soulful'}
Tempo: ${body.tempo || '98 BPM'}
Theme: ${theme}
${langInstruction}
Include authentic chord progressions, music theory notes, a production/instrumentation prompt tailored for ${style} (drums, bassline, guitars, brass, percussion), and step-by-step vocal mixing & mastering guidance.`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              style: { type: Type.STRING },
              tempoBpm: { type: Type.STRING },
              keySignature: { type: Type.STRING },
              lyrics: { type: Type.STRING },
              productionPrompt: { type: Type.STRING },
              chordProgression: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    section: { type: Type.STRING },
                    chords: { type: Type.STRING },
                    voicingNotes: { type: Type.STRING },
                  },
                  required: ['section', 'chords', 'voicingNotes'],
                },
              },
              mixingMasteringGuide: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    stage: { type: Type.STRING },
                    settings: { type: Type.STRING },
                    guidance: { type: Type.STRING },
                  },
                  required: ['stage', 'settings', 'guidance'],
                },
              },
            },
            required: [
              'title',
              'style',
              'tempoBpm',
              'keySignature',
              'lyrics',
              'productionPrompt',
              'chordProgression',
              'mixingMasteringGuide',
            ],
          },
        },
      })
    );

    const composition = JSON.parse((response.text ?? '{}').trim());
    await recordUsage({
      userId: user.id,
      studio: 'music',
      action: 'compose_blueprint',
      model,
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.json({ composition });
  } catch (error) {
    const classified = classifyGeminiError(error, model);
    await recordErrorLog({
      userId: user.id,
      studio: 'music',
      endpoint: '/api/music/compose',
      statusCode: classified.statusCode,
      message: classified.message,
    });
    res.status(classified.statusCode).json({ error: classified.message });
  }
});

router.post('/music/generate-audio', async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const user = req.authUser!;
  const body = req.body as {
    prompt?: string;
    durationMode?: 'clip' | 'pro';
  };

  const model = body.durationMode === 'pro' ? 'lyria-3-pro-preview' : 'lyria-3-clip-preview';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';

  if (!prompt) {
    res.status(400).json({ error: 'Music production prompt is required.' });
    return;
  }

  try {
    const quota = await checkAndConsumeQuota(user);
    if (!quota.allowed) {
      res.status(429).json({ error: `Daily quota reached (${quota.usedToday}/${quota.limit}).` });
      return;
    }

    const ai = getAiClient();
    const response = await withRetry(() =>
      ai.models.generateContentStream({
        model,
        contents: prompt,
      })
    );

    const audioChunks: Buffer[] = [];
    let lyrics = '';
    let mimeType = 'audio/mpeg';

    for await (const chunk of response) {
      const parts = chunk.candidates?.[0]?.content?.parts;
      if (!parts) continue;
      for (const part of parts) {
        if (part.inlineData?.data) {
          if (audioChunks.length === 0 && part.inlineData.mimeType) {
            mimeType = part.inlineData.mimeType;
          }
          audioChunks.push(Buffer.from(part.inlineData.data, 'base64'));
        }
        if (part.text) {
          lyrics += part.text;
        }
      }
    }

    if (audioChunks.length === 0) {
      throw new Error('Lyria did not return audio chunks.');
    }

    const audioBase64 = Buffer.concat(audioChunks).toString('base64');
    await recordUsage({
      userId: user.id,
      studio: 'music',
      action: 'generate_audio',
      model,
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.json({
      audioDataUrl: `data:${mimeType};base64,${audioBase64}`,
      lyrics: lyrics.trim(),
      modelUsed: model,
    });
  } catch (error) {
    const classified = classifyGeminiError(error, model);
    await recordUsage({
      userId: user.id,
      studio: 'music',
      action: 'generate_audio',
      model,
      status: 'error',
      latencyMs: Date.now() - startedAt,
    });
    await recordErrorLog({
      userId: user.id,
      studio: 'music',
      endpoint: '/api/music/generate-audio',
      statusCode: classified.statusCode,
      message: classified.message,
    });
    res.status(classified.statusCode).json({ error: classified.message, code: classified.code });
  }
});

// ========================
// 4. AI VIDEO STUDIO
// ========================
router.post('/video/blueprint', async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const user = req.authUser!;
  const model = 'gemini-4-hydrogen';
  const body = req.body as {
    concept?: string;
    platform?: 'YouTube' | 'TikTok' | 'Cinema' | 'Gospel Short';
    language?: 'en' | 'ha';
    characterNotes?: string;
    sceneCount?: number;
  };

  const concept = typeof body.concept === 'string' ? body.concept.trim() : '';
  if (!concept) {
    res.status(400).json({ error: 'Please describe your video concept or story idea.' });
    return;
  }

  try {
    const quota = await checkAndConsumeQuota(user);
    if (!quota.allowed) {
      res.status(429).json({ error: `Daily quota reached (${quota.usedToday}/${quota.limit}).` });
      return;
    }

    const ai = getAiClient();
    const sceneCount = Math.min(8, Math.max(3, Number(body.sceneCount) || 4));
    const response = await withRetry(() =>
      ai.models.generateContent({
        model,
        contents: `Create a production-ready video script and scene-by-scene storyboard.
Platform: ${body.platform || 'YouTube'}
Language: ${body.language === 'ha' ? 'Hausa dialogue & voiceover with English visual camera prompts' : 'English'}
Concept: ${concept}
Character consistency notes: ${body.characterNotes || 'Maintain consistent wardrobe, facial features, age, and lighting across all scenes.'}
Number of scenes: ${sceneCount}`,
        config: {
          responseMimeType: 'application/json',
          responseSchema: {
            type: Type.OBJECT,
            properties: {
              title: { type: Type.STRING },
              hook: { type: Type.STRING },
              characterBible: { type: Type.STRING },
              fullScript: { type: Type.STRING },
              youtubeTikTokMetadata: { type: Type.STRING },
              scenes: {
                type: Type.ARRAY,
                items: {
                  type: Type.OBJECT,
                  properties: {
                    sceneNumber: { type: Type.INTEGER },
                    durationSec: { type: Type.INTEGER },
                    visualPrompt: { type: Type.STRING },
                    cameraMovement: { type: Type.STRING },
                    dialogueOrVoiceover: { type: Type.STRING },
                  },
                  required: [
                    'sceneNumber',
                    'durationSec',
                    'visualPrompt',
                    'cameraMovement',
                    'dialogueOrVoiceover',
                  ],
                },
              },
            },
            required: [
              'title',
              'hook',
              'characterBible',
              'fullScript',
              'youtubeTikTokMetadata',
              'scenes',
            ],
          },
        },
      })
    );

    const blueprint = JSON.parse((response.text ?? '{}').trim());
    await recordUsage({
      userId: user.id,
      studio: 'video',
      action: 'create_blueprint',
      model,
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.json({ blueprint });
  } catch (error) {
    const classified = classifyGeminiError(error, model);
    await recordErrorLog({
      userId: user.id,
      studio: 'video',
      endpoint: '/api/video/blueprint',
      statusCode: classified.statusCode,
      message: classified.message,
    });
    res.status(classified.statusCode).json({ error: classified.message });
  }
});

router.post('/video/generate', async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const user = req.authUser!;
  const model = 'gemini-omni-1.2-flash';

  const body = req.body as {
    prompt?: string;
    aspectRatio?: '16:9' | '9:16';
    duration?: string;
    resolution?: '360p' | '720p' | '1080p';
    characterBible?: string;
    referenceImageBase64?: string;
    referenceImageMime?: string;
  };

  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';
  if (!prompt) {
    res.status(400).json({ error: 'Video prompt is required.' });
    return;
  }

  try {
    const quota = await checkAndConsumeQuota(user);
    if (!quota.allowed) {
      res.status(429).json({ error: `Daily quota reached (${quota.usedToday}/${quota.limit}).` });
      return;
    }

    const ai = getAiClient();
    const combinedPrompt = body.characterBible?.trim()
      ? `${prompt}\n\nMaintain strict visual and character consistency: ${body.characterBible.trim()}`
      : prompt;

    const inputPayload =
      body.referenceImageBase64 && body.referenceImageMime
        ? [
            {
              type: 'image' as const,
              mime_type: body.referenceImageMime,
              data: body.referenceImageBase64,
            },
            {
              type: 'text' as const,
              text: combinedPrompt,
            },
          ]
        : combinedPrompt;

    const interaction = await ai.interactions.create(
      {
        model,
        input: inputPayload,
        background: false,
        store: false,
        stream: false,
        response_format: {
          type: 'video',
          aspect_ratio: body.aspectRatio === '9:16' ? '9:16' : '16:9',
          duration: body.duration || '6s',
          resolution: body.resolution || '720p',
        },
      },
      { timeout: 300_000 }
    );

    const videoPart = interaction.output_video;
    if (!videoPart?.data && !videoPart?.uri) {
      throw new Error('Video generation returned no video output.');
    }

    const mime = videoPart.mime_type || 'video/mp4';
    const videoUrl = videoPart.data
      ? `data:${mime};base64,${videoPart.data}`
      : videoPart.uri!;

    await recordUsage({
      userId: user.id,
      studio: 'video',
      action: body.referenceImageBase64 ? 'image_to_video' : 'text_to_video',
      model,
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.json({ videoUrl, modelUsed: model });
  } catch (error) {
    const classified = classifyGeminiError(error, model);
    await recordUsage({
      userId: user.id,
      studio: 'video',
      action: 'video_generate',
      model,
      status: 'error',
      latencyMs: Date.now() - startedAt,
    });
    await recordErrorLog({
      userId: user.id,
      studio: 'video',
      endpoint: '/api/video/generate',
      statusCode: classified.statusCode,
      message: classified.message,
    });
    res.status(classified.statusCode).json({ error: classified.message, code: classified.code });
  }
});

export default router;
