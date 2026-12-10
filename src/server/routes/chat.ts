import { Router } from 'express';
import { and, asc, desc, eq, gt } from 'drizzle-orm';
import { db } from '../../db/index.ts';
import { conversations, messages } from '../../db/schema.ts';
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
  getTtsAiClient,
  withRetry,
} from '../gemini.ts';

const router = Router();
router.use(requireAuth);

const ALLOWED_CHAT_MODELS = new Set([
  'gemini-4-hydrogen',
  'gemini-3.5-flash-lite',
  'gemini-4-neon',
]);

router.get('/conversations', async (req: AuthRequest, res) => {
  try {
    const rows = await db
      .select()
      .from(conversations)
      .where(eq(conversations.userId, req.authUser!.id))
      .orderBy(desc(conversations.updatedAt))
      .limit(50);

    res.json({ conversations: rows });
  } catch (error) {
    console.error('Fetch conversations error:', error);
    res.status(500).json({ error: 'Failed to load conversations.' });
  }
});

router.post('/conversations', async (req: AuthRequest, res) => {
  try {
    const { title, language, model } = req.body as {
      title?: string;
      language?: string;
      model?: string;
    };

    const safeTitle = (typeof title === 'string' && title.trim()) ? title.trim().slice(0, 120) : 'New Conversation';
    const safeLang = language === 'ha' ? 'ha' : 'en';
    const safeModel = model && ALLOWED_CHAT_MODELS.has(model) ? model : 'gemini-4-hydrogen';

    const [created] = await db
      .insert(conversations)
      .values({
        userId: req.authUser!.id,
        title: safeTitle,
        language: safeLang,
        model: safeModel,
      })
      .returning();

    res.status(201).json({ conversation: created });
  } catch (error) {
    console.error('Create conversation error:', error);
    res.status(500).json({ error: 'Failed to create conversation.' });
  }
});

router.patch('/conversations/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    const { title, language } = req.body as { title?: string; language?: string };
    const updates: Partial<typeof conversations.$inferInsert> = { updatedAt: new Date() };
    if (typeof title === 'string' && title.trim()) {
      updates.title = title.trim().slice(0, 120);
    }
    if (language === 'ha' || language === 'en') {
      updates.language = language;
    }

    const [updated] = await db
      .update(conversations)
      .set(updates)
      .where(and(eq(conversations.id, id), eq(conversations.userId, req.authUser!.id)))
      .returning();

    if (!updated) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    res.json({ conversation: updated });
  } catch (error) {
    console.error('Update conversation error:', error);
    res.status(500).json({ error: 'Failed to update conversation.' });
  }
});

router.delete('/conversations/:id', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    const deleted = await db
      .delete(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, req.authUser!.id)))
      .returning({ id: conversations.id });

    if (deleted.length === 0) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    res.json({ ok: true });
  } catch (error) {
    console.error('Delete conversation error:', error);
    res.status(500).json({ error: 'Failed to delete conversation.' });
  }
});

router.get('/conversations/:id/messages', async (req: AuthRequest, res) => {
  try {
    const id = Number(req.params.id);
    if (!Number.isInteger(id)) {
      res.status(400).json({ error: 'Invalid conversation ID.' });
      return;
    }

    const conv = await db
      .select()
      .from(conversations)
      .where(and(eq(conversations.id, id), eq(conversations.userId, req.authUser!.id)))
      .limit(1);

    if (conv.length === 0) {
      res.status(404).json({ error: 'Conversation not found.' });
      return;
    }

    const rows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, id), eq(messages.userId, req.authUser!.id)))
      .orderBy(asc(messages.createdAt), asc(messages.id));

    res.json({ conversation: conv[0], messages: rows });
  } catch (error) {
    console.error('Fetch messages error:', error);
    res.status(500).json({ error: 'Failed to load messages.' });
  }
});

router.post('/stream', async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const user = req.authUser!;
  const body = req.body as {
    conversationId?: number;
    prompt?: string;
    language?: 'en' | 'ha';
    model?: string;
    regenerateFromMessageId?: number;
    editMessageId?: number;
    attachment?: {
      name: string;
      mimeType: string;
      base64Data: string;
    } | null;
  };

  const model = body.model && ALLOWED_CHAT_MODELS.has(body.model) ? body.model : 'gemini-4-hydrogen';
  const language = body.language === 'ha' ? 'ha' : 'en';
  const prompt = typeof body.prompt === 'string' ? body.prompt.trim() : '';

  if (!prompt && !body.attachment) {
    res.status(400).json({ error: 'Message prompt or attachment is required.' });
    return;
  }

  try {
    const quota = await checkAndConsumeQuota(user);
    if (!quota.allowed) {
      res.status(429).json({
        error: `Daily quota reached (${quota.usedToday}/${quota.limit}). Upgrade to Premium or wait until tomorrow.`,
      });
      return;
    }

    let conversationId = body.conversationId;
    if (!conversationId) {
      const titleSnippet = prompt ? prompt.slice(0, 64) : (body.attachment?.name || 'Document Chat');
      const [createdConv] = await db
        .insert(conversations)
        .values({
          userId: user.id,
          title: titleSnippet,
          language,
          model,
        })
        .returning();
      conversationId = createdConv.id;
    } else {
      const existingConv = await db
        .select()
        .from(conversations)
        .where(and(eq(conversations.id, conversationId), eq(conversations.userId, user.id)))
        .limit(1);
      if (existingConv.length === 0) {
        res.status(404).json({ error: 'Conversation not found.' });
        return;
      }
    }

    // Handle message edit or regeneration cleanly
    if (body.editMessageId) {
      const [edited] = await db
        .update(messages)
        .set({ content: prompt })
        .where(
          and(
            eq(messages.id, body.editMessageId),
            eq(messages.conversationId, conversationId),
            eq(messages.userId, user.id)
          )
        )
        .returning();
      if (edited) {
        await db
          .delete(messages)
          .where(
            and(
              eq(messages.conversationId, conversationId),
              eq(messages.userId, user.id),
              gt(messages.id, edited.id)
            )
          );
      }
    } else if (body.regenerateFromMessageId) {
      await db
        .delete(messages)
        .where(
          and(
            eq(messages.conversationId, conversationId),
            eq(messages.userId, user.id),
            gt(messages.id, body.regenerateFromMessageId - 1)
          )
        );
    } else {
      await db.insert(messages).values({
        conversationId,
        userId: user.id,
        role: 'user',
        content: prompt || `[Uploaded ${body.attachment?.name}]`,
        attachmentName: body.attachment?.name?.slice(0, 180) ?? null,
        attachmentMime: body.attachment?.mimeType?.slice(0, 120) ?? null,
      });
    }

    const historyRows = await db
      .select()
      .from(messages)
      .where(and(eq(messages.conversationId, conversationId), eq(messages.userId, user.id)))
      .orderBy(asc(messages.createdAt), asc(messages.id))
      .limit(40);

    const systemInstruction =
      language === 'ha'
        ? 'Kai ne G-Creative AI, ƙwararren mataimakin fasahar AI wanda G-Creative suka haɓaka. Ka amsa cikin harshen Hausa mai kyau, sahihanci, da girmamawa (sai dai idan mai amfani ya rubuta da Turanci ko ya buƙaci Turanci). Yi amfani da bayani mai tsari da misalai masu amfani.'
        : 'You are G-Creative AI, a real-time bilingual (English & Hausa) creative and engineering assistant built by G-Creative. Be precise, helpful, structured, and responsive. If the user writes in Hausa or asks for Hausa, reply fluently in natural Hausa.';

    const contents = historyRows.map((msg, idx) => {
      const isLastUser = idx === historyRows.length - 1 && msg.role === 'user';
      const parts: Array<{ text?: string; inlineData?: { mimeType: string; data: string } }> = [];
      if (isLastUser && body.attachment?.base64Data && body.attachment?.mimeType) {
        parts.push({
          inlineData: {
            mimeType: body.attachment.mimeType,
            data: body.attachment.base64Data,
          },
        });
      }
      parts.push({ text: msg.content });
      return {
        role: msg.role === 'assistant' ? 'model' : 'user',
        parts,
      };
    });

    const ai = getAiClient();
    const streamResult = await withRetry(() =>
      ai.models.generateContentStream({
        model,
        contents,
        config: {
          systemInstruction,
        },
      })
    );

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders();

    res.write(`data: ${JSON.stringify({ type: 'meta', conversationId })}\n\n`);

    let fullText = '';
    for await (const chunk of streamResult) {
      const textChunk = chunk.text;
      if (textChunk) {
        fullText += textChunk;
        res.write(`data: ${JSON.stringify({ type: 'chunk', text: textChunk })}\n\n`);
      }
    }

    const finalText = fullText.trim();
    if (!finalText) {
      throw new Error('Model returned an empty response.');
    }

    const [savedAssistant] = await db
      .insert(messages)
      .values({
        conversationId,
        userId: user.id,
        role: 'assistant',
        content: finalText,
        modelUsed: model,
      })
      .returning();

    await db
      .update(conversations)
      .set({ updatedAt: new Date(), language, model })
      .where(eq(conversations.id, conversationId));

    await recordUsage({
      userId: user.id,
      studio: 'chat',
      action: body.attachment ? 'multimodal_chat' : 'text_chat',
      model,
      tokensOrUnits: Math.max(1, Math.ceil(finalText.length / 400)),
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.write(
      `data: ${JSON.stringify({
        type: 'done',
        conversationId,
        message: savedAssistant,
      })}\n\n`
    );
    res.end();
  } catch (error) {
    const classified = classifyGeminiError(error, model);
    await recordUsage({
      userId: user.id,
      studio: 'chat',
      action: 'text_chat',
      model,
      status: 'error',
      latencyMs: Date.now() - startedAt,
    });
    await recordErrorLog({
      userId: user.id,
      studio: 'chat',
      endpoint: '/api/chat/stream',
      statusCode: classified.statusCode,
      message: classified.message,
    });

    if (res.headersSent) {
      res.write(`data: ${JSON.stringify({ type: 'error', error: classified.message })}\n\n`);
      res.end();
    } else {
      res.status(classified.statusCode).json({ error: classified.message, code: classified.code });
    }
  }
});

router.post('/transcribe', async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const user = req.authUser!;
  const model = 'gemini-3.5-transcribe';
  try {
    const { base64Audio, mimeType, language } = req.body as {
      base64Audio?: string;
      mimeType?: string;
      language?: 'en' | 'ha';
    };

    if (!base64Audio || !mimeType) {
      res.status(400).json({ error: 'Audio data and MIME type are required.' });
      return;
    }

    const ai = getAiClient();
    const promptText =
      language === 'ha'
        ? 'Transcribe this spoken audio accurately in Hausa or English as spoken. Output only the clean transcript.'
        : 'Transcribe this spoken audio accurately. Output only the clean transcript.';

    const response = await withRetry(() =>
      ai.models.generateContent({
        model,
        contents: {
          parts: [
            { inlineData: { mimeType, data: base64Audio } },
            { text: promptText },
          ],
        },
      })
    );

    const transcript = (response.text ?? '').trim();
    await recordUsage({
      userId: user.id,
      studio: 'speech',
      action: 'transcribe',
      model,
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.json({ transcript });
  } catch (error) {
    const classified = classifyGeminiError(error, model);
    await recordErrorLog({
      userId: user.id,
      studio: 'speech',
      endpoint: '/api/chat/transcribe',
      statusCode: classified.statusCode,
      message: classified.message,
    });
    res.status(classified.statusCode).json({ error: classified.message });
  }
});

router.post('/tts', async (req: AuthRequest, res) => {
  const startedAt = Date.now();
  const user = req.authUser!;
  const model = 'gemini-3.8-flash-lite-tts';
  try {
    const { text, voiceName, language } = req.body as {
      text?: string;
      voiceName?: string;
      language?: 'en' | 'ha';
    };

    const cleanText = typeof text === 'string' ? text.trim().slice(0, 3000) : '';
    if (!cleanText) {
      res.status(400).json({ error: 'Text is required for speech output.' });
      return;
    }

    const voice =
      voiceName && ['Kore', 'Puck', 'Charon', 'Fenrir', 'Zephyr'].includes(voiceName)
        ? voiceName
        : 'Kore';

    const ttsAi = getTtsAiClient();
    const response = await withRetry(() =>
      ttsAi.models.generateContent({
        model,
        contents: [
          {
            role: 'user',
            parts: [
              {
                text: cleanText,
                speechMetadata: {
                  style:
                    language === 'ha'
                      ? 'Clear, warm natural Hausa and English bilingual narrator'
                      : 'Clear, articulate studio voice assistant',
                },
              },
            ],
          },
        ],
        config: {
          responseModalities: ['AUDIO'],
          speechConfig: {
            voiceConfig: {
              prebuiltVoiceConfig: { voiceName: voice },
            },
          },
        },
      })
    );

    const base64Audio =
      response.candidates?.[0]?.content?.parts?.[0]?.inlineData?.data;
    if (!base64Audio) {
      throw new Error('Speech engine did not return audio data.');
    }

    await recordUsage({
      userId: user.id,
      studio: 'speech',
      action: 'tts',
      model,
      status: 'success',
      latencyMs: Date.now() - startedAt,
    });

    res.json({ audioDataUrl: `data:audio/wav;base64,${base64Audio}` });
  } catch (error) {
    const classified = classifyGeminiError(error, model);
    await recordErrorLog({
      userId: user.id,
      studio: 'speech',
      endpoint: '/api/chat/tts',
      statusCode: classified.statusCode,
      message: classified.message,
    });
    res.status(classified.statusCode).json({ error: classified.message });
  }
});

export default router;
