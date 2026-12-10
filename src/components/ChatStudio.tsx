import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Edit3,
  FileText,
  Loader2,
  Mic,
  MicOff,
  Paperclip,
  Plus,
  RefreshCw,
  Send,
  Share2,
  Trash2,
  Volume2,
  X,
} from 'lucide-react';
import { apiFetch, apiJson } from '../lib/api.ts';
import { getStrings } from '../lib/i18n.ts';
import type { AppLanguage, ChatMessageItem, ConversationItem, UserProfile } from '../types.ts';

interface ChatStudioProps {
  user: UserProfile | null;
  language: AppLanguage;
  preferredVoice: string;
  onRequireAuth: () => void;
  onQuotaUsed: () => void;
}

interface AttachmentPayload {
  name: string;
  mimeType: string;
  base64Data: string;
}

export function ChatStudio({
  user,
  language,
  preferredVoice,
  onRequireAuth,
  onQuotaUsed,
}: ChatStudioProps) {
  const s = getStrings(language);
  const [conversations, setConversations] = useState<ConversationItem[]>([]);
  const [activeConvId, setActiveConvId] = useState<number | null>(null);
  const [messages, setMessages] = useState<ChatMessageItem[]>([]);
  const [prompt, setPrompt] = useState('');
  const [model, setModel] = useState('gemini-4-hydrogen');
  const [chatLang, setChatLang] = useState<AppLanguage>(language);
  const [attachment, setAttachment] = useState<AttachmentPayload | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [isStreaming, setIsStreaming] = useState(false);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<number | null>(null);
  const [editingMsgId, setEditingMsgId] = useState<number | null>(null);
  const [editingText, setEditingText] = useState('');
  const [isRecording, setIsRecording] = useState(false);
  const [transcribing, setTranscribing] = useState(false);
  const [speakingMsgId, setSpeakingMsgId] = useState<number | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const audioChunksRef = useRef<BlobPart[]>([]);
  const messagesEndRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    setChatLang(language);
  }, [language]);

  useEffect(() => {
    if (!user) {
      setConversations([]);
      setMessages([]);
      setActiveConvId(null);
      return;
    }
    void loadConversations();
  }, [user?.id]);

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, streamingText]);

  const loadConversations = async () => {
    setLoadingHistory(true);
    try {
      const data = await apiJson<{ conversations: ConversationItem[] }>('/api/chat/conversations');
      setConversations(data.conversations);
      if (data.conversations.length > 0 && !activeConvId) {
        await selectConversation(data.conversations[0].id);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load chat history.');
    } finally {
      setLoadingHistory(false);
    }
  };

  const selectConversation = async (id: number) => {
    setActiveConvId(id);
    setError(null);
    try {
      const data = await apiJson<{
        conversation: ConversationItem;
        messages: ChatMessageItem[];
      }>(`/api/chat/conversations/${id}/messages`);
      setMessages(data.messages);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to load messages.');
    }
  };

  const handleNewChat = () => {
    setActiveConvId(null);
    setMessages([]);
    setStreamingText('');
    setAttachment(null);
    setError(null);
  };

  const handleDeleteConversation = async (id: number) => {
    try {
      await apiJson(`/api/chat/conversations/${id}`, { method: 'DELETE' });
      const remaining = conversations.filter((c) => c.id !== id);
      setConversations(remaining);
      if (activeConvId === id) {
        if (remaining.length > 0) {
          await selectConversation(remaining[0].id);
        } else {
          handleNewChat();
        }
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete conversation.');
    }
  };

  const handleFileChange = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 8 * 1024 * 1024) {
      setError('Attachments must be smaller than 8 MB.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const result = String(reader.result || '');
      const base64 = result.includes(',') ? result.split(',')[1] : result;
      setAttachment({
        name: file.name,
        mimeType: file.type || 'application/octet-stream',
        base64Data: base64,
      });
      setError(null);
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const toggleVoiceRecording = async () => {
    if (!user) {
      onRequireAuth();
      return;
    }

    if (isRecording && mediaRecorderRef.current) {
      mediaRecorderRef.current.stop();
      setIsRecording(false);
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const recorder = new MediaRecorder(stream);
      audioChunksRef.current = [];

      recorder.ondataavailable = (ev) => {
        if (ev.data.size > 0) {
          audioChunksRef.current.push(ev.data);
        }
      };

      recorder.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        const blob = new Blob(audioChunksRef.current, { type: recorder.mimeType || 'audio/webm' });
        setTranscribing(true);
        setError(null);
        try {
          const base64Audio = await new Promise<string>((resolve) => {
            const r = new FileReader();
            r.onload = () => {
              const str = String(r.result || '');
              resolve(str.includes(',') ? str.split(',')[1] : str);
            };
            r.readAsDataURL(blob);
          });

          const data = await apiJson<{ transcript: string }>('/api/chat/transcribe', {
            method: 'POST',
            body: JSON.stringify({
              base64Audio,
              mimeType: blob.type || 'audio/webm',
              language: chatLang,
            }),
          });
          if (data.transcript) {
            setPrompt((prev) => (prev ? `${prev} ${data.transcript}` : data.transcript));
          }
          onQuotaUsed();
        } catch (err) {
          setError(err instanceof Error ? err.message : 'Voice transcription failed.');
        } finally {
          setTranscribing(false);
        }
      };

      mediaRecorderRef.current = recorder;
      recorder.start();
      setIsRecording(true);
    } catch {
      setError('Microphone permission is required for voice input.');
    }
  };

  const streamChat = async (payload: {
    promptText: string;
    convId?: number | null;
    editMessageId?: number;
    regenerateFromMessageId?: number;
    attached?: AttachmentPayload | null;
  }) => {
    if (!user) {
      onRequireAuth();
      return;
    }

    setIsStreaming(true);
    setStreamingText('');
    setError(null);

    try {
      const res = await apiFetch('/api/chat/stream', {
        method: 'POST',
        body: JSON.stringify({
          conversationId: payload.convId || undefined,
          prompt: payload.promptText,
          language: chatLang,
          model,
          editMessageId: payload.editMessageId,
          regenerateFromMessageId: payload.regenerateFromMessageId,
          attachment: payload.attached || null,
        }),
      });

      if (!res.ok) {
        const errJson = (await res.json().catch(() => ({}))) as { error?: string };
        throw new Error(errJson.error || `Chat failed (${res.status})`);
      }

      if (!res.body) {
        throw new Error('Streaming response body is unavailable.');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let resolvedConvId = payload.convId || null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });

        const lines = buffer.split('\n\n');
        buffer = lines.pop() || '';

        for (const chunkLine of lines) {
          const dataLine = chunkLine
            .split('\n')
            .find((line) => line.startsWith('data: '));
          if (!dataLine) continue;

          const eventData = JSON.parse(dataLine.slice(6)) as {
            type: 'meta' | 'chunk' | 'done' | 'error';
            conversationId?: number;
            text?: string;
            message?: ChatMessageItem;
            error?: string;
          };

          if (eventData.type === 'meta' && eventData.conversationId) {
            resolvedConvId = eventData.conversationId;
            setActiveConvId(eventData.conversationId);
          } else if (eventData.type === 'chunk' && eventData.text) {
            setStreamingText((prev) => prev + eventData.text);
          } else if (eventData.type === 'error') {
            throw new Error(eventData.error || 'Streaming error');
          } else if (eventData.type === 'done' && eventData.conversationId) {
            resolvedConvId = eventData.conversationId;
          }
        }
      }

      if (resolvedConvId) {
        await selectConversation(resolvedConvId);
        const list = await apiJson<{ conversations: ConversationItem[] }>('/api/chat/conversations');
        setConversations(list.conversations);
      }
      onQuotaUsed();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to complete chat response.');
    } finally {
      setIsStreaming(false);
      setStreamingText('');
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() && !attachment) return;
    if (!user) {
      onRequireAuth();
      return;
    }

    const outgoingPrompt = prompt.trim();
    const outgoingAttachment = attachment;
    const optimisticMsg: ChatMessageItem = {
      id: Date.now(),
      conversationId: activeConvId || 0,
      role: 'user',
      content: outgoingPrompt || `[Uploaded ${outgoingAttachment?.name}]`,
      attachmentName: outgoingAttachment?.name ?? null,
      attachmentMime: outgoingAttachment?.mimeType ?? null,
      modelUsed: null,
      createdAt: new Date().toISOString(),
    };

    setMessages((prev) => [...prev, optimisticMsg]);
    setPrompt('');
    setAttachment(null);

    await streamChat({
      promptText: outgoingPrompt,
      convId: activeConvId,
      attached: outgoingAttachment,
    });
  };

  const handleRegenerate = async (assistantMsgIndex: number) => {
    const assistantMsg = messages[assistantMsgIndex];
    const priorUserMsg = [...messages.slice(0, assistantMsgIndex)]
      .reverse()
      .find((m) => m.role === 'user');
    if (!assistantMsg || !priorUserMsg || !activeConvId) return;

    setMessages((prev) => prev.slice(0, assistantMsgIndex));
    await streamChat({
      promptText: priorUserMsg.content,
      convId: activeConvId,
      regenerateFromMessageId: assistantMsg.id,
    });
  };

  const handleSaveEdit = async (msgId: number) => {
    if (!editingText.trim() || !activeConvId) return;
    const idx = messages.findIndex((m) => m.id === msgId);
    if (idx === -1) return;

    const updated = messages.slice(0, idx + 1).map((m) =>
      m.id === msgId ? { ...m, content: editingText.trim() } : m
    );
    setMessages(updated);
    setEditingMsgId(null);

    await streamChat({
      promptText: editingText.trim(),
      convId: activeConvId,
      editMessageId: msgId,
    });
  };

  const handleSpeak = async (msg: ChatMessageItem) => {
    if (!user) {
      onRequireAuth();
      return;
    }
    setSpeakingMsgId(msg.id);
    setError(null);
    try {
      const data = await apiJson<{ audioDataUrl: string }>('/api/chat/tts', {
        method: 'POST',
        body: JSON.stringify({
          text: msg.content,
          voiceName: preferredVoice || 'Kore',
          language: chatLang,
        }),
      });
      const audio = new Audio(data.audioDataUrl);
      audio.onended = () => setSpeakingMsgId(null);
      audio.onerror = () => setSpeakingMsgId(null);
      await audio.play();
      onQuotaUsed();
    } catch (err) {
      setSpeakingMsgId(null);
      setError(err instanceof Error ? err.message : 'Speech synthesis failed.');
    }
  };

  const handleCopy = async (id: number, content: string) => {
    await navigator.clipboard.writeText(content);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 1500);
  };

  const handleShare = async (content: string) => {
    if (navigator.share) {
      await navigator.share({ title: 'G-Creative AI Response', text: content }).catch(() => {});
    } else {
      await navigator.clipboard.writeText(content);
    }
  };

  return (
    <div className="h-[calc(100vh-4rem)] max-w-7xl mx-auto px-4 sm:px-6 py-4 grid grid-cols-1 lg:grid-cols-12 gap-4">
      {/* Saved Conversations Drawer */}
      <aside className="lg:col-span-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] flex flex-col overflow-hidden max-h-56 lg:max-h-none">
        <div className="p-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
          <span className="text-sm font-semibold text-slate-900 dark:text-white">
            {language === 'ha' ? 'Tarihin Tattaunawa' : 'Conversations'}
          </span>
          <button
            type="button"
            onClick={handleNewChat}
            className="min-h-[36px] px-3 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-500 text-white text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{s.newChat}</span>
          </button>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-1">
          {!user ? (
            <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
              {s.authRequiredTitle}
            </div>
          ) : loadingHistory ? (
            <div className="p-3 flex items-center gap-2 text-xs text-slate-500">
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
              <span>Loading history...</span>
            </div>
          ) : conversations.length === 0 ? (
            <div className="p-3 text-xs text-slate-500 dark:text-slate-400">
              {language === 'ha'
                ? 'Babu tattaunawa tukuna. Fara sabuwar tambaya.'
                : 'No saved conversations yet.'}
            </div>
          ) : (
            conversations.map((conv) => (
              <div
                key={conv.id}
                className={`group flex items-center justify-between gap-2 rounded-xl px-3 py-2 text-xs cursor-pointer transition-colors ${
                  activeConvId === conv.id
                    ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 font-medium'
                    : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800/70'
                }`}
                onClick={() => selectConversation(conv.id)}
              >
                <div className="truncate flex-1">{conv.title}</div>
                <button
                  type="button"
                  aria-label="Delete conversation"
                  onClick={(e) => {
                    e.stopPropagation();
                    void handleDeleteConversation(conv.id);
                  }}
                  className="opacity-70 hover:opacity-100 text-slate-400 hover:text-red-500 p-1"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            ))
          )}
        </div>
      </aside>

      {/* Active Chat Panel */}
      <section className="lg:col-span-9 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#131822] flex flex-col overflow-hidden">
        {/* Chat Controls */}
        <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              {language === 'ha' ? 'Tattaunawar AI Kai Tsaye' : 'Bilingual AI Chat Studio'}
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              English & Hausa · Voice Input & Speech Output · Image & Document Analysis
            </p>
          </div>
          <div className="flex items-center gap-2">
            <select
              aria-label="Response language"
              value={chatLang}
              onChange={(e) => setChatLang(e.target.value as AppLanguage)}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200"
            >
              <option value="en">English</option>
              <option value="ha">Hausa</option>
            </select>
            <select
              aria-label="Chat model"
              value={model}
              onChange={(e) => setModel(e.target.value)}
              className="h-9 px-2.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-medium text-slate-800 dark:text-slate-200"
            >
              <option value="gemini-4-hydrogen">Gemini 4 Hydrogen (Standard)</option>
              <option value="gemini-3.5-flash-lite">Gemini 3.5 Flash Lite</option>
              <option value="gemini-4-neon">Gemini 4 Neon (Paid Key)</option>
            </select>
          </div>
        </div>

        {/* Messages Feed */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {messages.length === 0 && !isStreaming && (
            <div className="h-full flex flex-col items-center justify-center text-center max-w-lg mx-auto space-y-4 py-8">
              <h3 className="text-lg font-semibold text-slate-900 dark:text-white">
                {chatLang === 'ha'
                  ? 'Sannu! Ta yaya zan taimaka maka yau?'
                  : 'Ask anything in English or Hausa'}
              </h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {chatLang === 'ha'
                  ? 'Za ka iya magana da murya, loda hoto ko takarda, ko rubuta tambaya kai tsaye.'
                  : 'Upload photos, PDFs, or documents for analysis, dictate with your microphone, or listen to responses aloud.'}
              </p>
              <div className="flex flex-wrap justify-center gap-2">
                {[
                  'Explain Nigerian fintech APIs in simple Hausa',
                  'Summarize key growth strategies for a digital studio',
                  'Rubuta min waƙar yabo ta Hausa mai daɗi',
                ].map((sample) => (
                  <button
                    key={sample}
                    type="button"
                    onClick={() => setPrompt(sample)}
                    className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors"
                  >
                    {sample}
                  </button>
                ))}
              </div>
            </div>
          )}

          {messages.map((msg, idx) => (
            <div
              key={msg.id}
              className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
            >
              <div
                className={`max-w-[85%] rounded-2xl px-4 py-3 space-y-2 ${
                  msg.role === 'user'
                    ? 'bg-slate-900 dark:bg-amber-600/20 border border-slate-800 dark:border-amber-500/30 text-white dark:text-slate-100'
                    : 'bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100'
                }`}
              >
                {msg.attachmentName && (
                  <div className="flex items-center gap-1.5 text-xs opacity-80">
                    <FileText className="w-3.5 h-3.5" />
                    <span>{msg.attachmentName}</span>
                  </div>
                )}

                {editingMsgId === msg.id ? (
                  <div className="space-y-2">
                    <textarea
                      value={editingText}
                      onChange={(e) => setEditingText(e.target.value)}
                      rows={3}
                      className="w-full min-w-[240px] rounded-xl p-2 bg-white dark:bg-slate-950 text-slate-900 dark:text-white text-sm border border-slate-300 dark:border-slate-700"
                    />
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => void handleSaveEdit(msg.id)}
                        className="px-3 py-1.5 rounded-lg bg-amber-600 text-white text-xs font-medium"
                      >
                        Save & Resend
                      </button>
                      <button
                        type="button"
                        onClick={() => setEditingMsgId(null)}
                        className="px-3 py-1.5 rounded-lg text-xs text-slate-400 hover:text-white"
                      >
                        Cancel
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="text-sm leading-relaxed whitespace-pre-wrap break-words">
                    {msg.content}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-1 text-[11px] opacity-75">
                  <button
                    type="button"
                    onClick={() => void handleCopy(msg.id, msg.content)}
                    className="inline-flex items-center gap-1 hover:opacity-100"
                  >
                    {copiedId === msg.id ? (
                      <Check className="w-3 h-3 text-emerald-400" />
                    ) : (
                      <Copy className="w-3 h-3" />
                    )}
                    <span>{s.copy}</span>
                  </button>

                  {msg.role === 'user' && (
                    <button
                      type="button"
                      onClick={() => {
                        setEditingMsgId(msg.id);
                        setEditingText(msg.content);
                      }}
                      className="inline-flex items-center gap-1 hover:opacity-100"
                    >
                      <Edit3 className="w-3 h-3" />
                      <span>{s.edit}</span>
                    </button>
                  )}

                  {msg.role === 'assistant' && (
                    <>
                      <button
                        type="button"
                        onClick={() => void handleRegenerate(idx)}
                        disabled={isStreaming}
                        className="inline-flex items-center gap-1 hover:opacity-100 disabled:opacity-40"
                      >
                        <RefreshCw className="w-3 h-3" />
                        <span>{s.regenerate}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleSpeak(msg)}
                        className="inline-flex items-center gap-1 hover:opacity-100"
                      >
                        {speakingMsgId === msg.id ? (
                          <Loader2 className="w-3 h-3 animate-spin" />
                        ) : (
                          <Volume2 className="w-3 h-3" />
                        )}
                        <span>{s.speakReply}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleShare(msg.content)}
                        className="inline-flex items-center gap-1 hover:opacity-100"
                      >
                        <Share2 className="w-3 h-3" />
                        <span>{s.share}</span>
                      </button>
                    </>
                  )}
                </div>
              </div>
            </div>
          ))}

          {isStreaming && (
            <div className="flex justify-start">
              <div className="max-w-[85%] rounded-2xl px-4 py-3 bg-slate-50 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-800 text-sm text-slate-800 dark:text-slate-100 whitespace-pre-wrap">
                {streamingText || (
                  <span className="inline-flex items-center gap-2 text-slate-400">
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Thinking...</span>
                  </span>
                )}
              </div>
            </div>
          )}

          <div ref={messagesEndRef} />
        </div>

        {/* Composer */}
        <form
          onSubmit={handleSubmit}
          className="p-3 sm:p-4 border-t border-slate-200 dark:border-slate-800 space-y-2"
        >
          {error && (
            <div className="p-2.5 rounded-xl border border-red-300 dark:border-red-900/70 bg-red-50 dark:bg-red-950/40 text-xs text-red-700 dark:text-red-300">
              {error}
            </div>
          )}

          {attachment && (
            <div className="flex items-center justify-between px-3 py-1.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-xs text-slate-700 dark:text-slate-200">
              <span className="truncate">Attached: {attachment.name}</span>
              <button
                type="button"
                onClick={() => setAttachment(null)}
                aria-label="Remove attachment"
                className="text-slate-400 hover:text-red-500 ml-2"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          )}

          <div className="flex items-end gap-2">
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*,.pdf,.txt,.csv,.json,.md"
              onChange={handleFileChange}
              className="hidden"
            />
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              title={s.attachFile}
              aria-label={s.attachFile}
              className="min-w-[44px] min-h-[44px] rounded-xl border border-slate-200 dark:border-slate-700 flex items-center justify-center text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors shrink-0"
            >
              <Paperclip className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={toggleVoiceRecording}
              disabled={transcribing}
              title={s.voiceInput}
              aria-label={s.voiceInput}
              className={`min-w-[44px] min-h-[44px] rounded-xl border flex items-center justify-center transition-colors shrink-0 ${
                isRecording
                  ? 'border-red-500 bg-red-500/15 text-red-500'
                  : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
              }`}
            >
              {transcribing ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : isRecording ? (
                <MicOff className="w-4 h-4" />
              ) : (
                <Mic className="w-4 h-4" />
              )}
            </button>

            <textarea
              value={prompt}
              onChange={(e) => setPrompt(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  void handleSubmit(e);
                }
              }}
              rows={1}
              placeholder={s.typeMessage}
              className="flex-1 min-h-[44px] max-h-36 px-3.5 py-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm text-slate-900 dark:text-white resize-none focus:outline-none focus:ring-2 focus:ring-amber-500/40"
            />

            <button
              type="submit"
              disabled={isStreaming || (!prompt.trim() && !attachment)}
              className="min-h-[44px] px-4 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-sm font-medium inline-flex items-center gap-2 transition-colors disabled:opacity-50 shrink-0"
            >
              {isStreaming ? (
                <Loader2 className="w-4 h-4 animate-spin" />
              ) : (
                <Send className="w-4 h-4" />
              )}
              <span className="hidden sm:inline">{s.send}</span>
            </button>
          </div>
        </form>
      </section>
    </div>
  );
}
