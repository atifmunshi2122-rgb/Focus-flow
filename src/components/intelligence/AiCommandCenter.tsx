import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  Bot,
  Check,
  Coins,
  Copy,
  GraduationCap,
  HeartPulse,
  ListChecks,
  Loader2,
  MessageSquare,
  RefreshCw,
  Send,
  Shield,
  Sparkles,
  Square,
  Trash2,
  Volume2,
  Wallet,
  Zap,
} from 'lucide-react';
import { useApp } from '../../context/AppContext.tsx';
import { auth } from '../../lib/firebase.ts';
import { DEFAULT_TIMEZONE, getTodayDateString } from '../../lib/dateTime.ts';
import {
  loadSystemAudioPrefs,
  speakSystemVoiceFromUserGesture,
  stopAllSystemVoice,
} from '../../features/gamification/systemPopup/systemAudioEngine.ts';
import { buildCompactIntelligenceContext } from '../../features/intelligence/intelligenceContextBuilder.ts';
import {
  clearIntelligenceMessages,
  loadIntelligenceMessages,
  saveIntelligenceMessages,
} from '../../features/intelligence/intelligenceStore.ts';
import {
  INTELLIGENCE_MODES,
  type IntelligenceMessage,
  type IntelligenceModeId,
  type IntelligenceProtocol,
  type IntelligenceStatusDTO,
} from '../../features/intelligence/intelligenceTypes.ts';
import {
  connectLocalAi,
  disconnectLocalAi,
  sendLocalAiRequest,
  testLocalAiConnection,
  type LocalAiStatusSnapshot,
} from '../../features/intelligence/localAiCompanionClient.ts';
import {
  isLocalBridgeConnectionError,
  shouldFallbackLocalToCloud,
} from '../../features/intelligence/localAiFallback.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

const MODE_ICONS: Record<IntelligenceModeId, React.ComponentType<{ className?: string }>> = {
  chat: MessageSquare,
  daily: Sparkles,
  study: GraduationCap,
  tasks: ListChecks,
  analytics: Activity,
  finance: Wallet,
  health: HeartPulse,
  quests: Coins,
  voice: Volume2,
};

async function buildRequestHeaders(): Promise<Record<string, string>> {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  const user = auth.currentUser;
  if (user) {
    try {
      const token = await user.getIdToken();
      if (token) headers.Authorization = `Bearer ${token}`;
    } catch {
      // Let backend return 401 honestly if token refresh fails.
    }
  }
  return headers;
}

/** Safe React markdown/code renderer (pure React nodes, XSS-safe). */
function renderSafeContent(text: string): React.ReactNode {
  const segments = text.split(/(```[\s\S]*?```)/g);
  return segments.map((seg, idx) => {
    if (seg.startsWith('```') && seg.endsWith('```')) {
      const body = seg.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, '');
      return (
        <pre
          key={idx}
          className="my-2 overflow-x-auto rounded-xl border border-white/10 bg-black/50 p-3 font-mono text-[11px] leading-relaxed text-cyan-100"
        >
          <code>{body}</code>
        </pre>
      );
    }
    return (
      <div key={idx} className="whitespace-pre-wrap break-words leading-relaxed">
        {seg}
      </div>
    );
  });
}

export const AiCommandCenter: React.FC = () => {
  const { user, firebaseUser, settings, showToast } = useApp();
  const uid = firebaseUser?.uid || user?.id || 'usr_guest';
  const timezone = settings?.timezone || DEFAULT_TIMEZONE;
  const todayStr = useMemo(() => getTodayDateString(timezone), [timezone]);

  const [mode, setMode] = useState<IntelligenceModeId>('chat');
  const [protocol, setProtocol] = useState<IntelligenceProtocol>('chat');
  const [fastMode, setFastMode] = useState(false);
  const [selectedModel, setSelectedModel] = useState<string>('auto');
  const [models, setModels] = useState<string[]>(['auto', 'auto:fast']);
  const [status, setStatus] = useState<IntelligenceStatusDTO | null>(null);
  const [statusLoading, setStatusLoading] = useState(true);
  const [localAiStatus, setLocalAiStatus] = useState<LocalAiStatusSnapshot>({
    status: 'disconnected',
    label: 'COMPANION NOT CONNECTED',
  });
  const [pairingCodeInput, setPairingCodeInput] = useState('');
  const [localAiBusy, setLocalAiBusy] = useState(false);

  const [messages, setMessages] = useState<IntelligenceMessage[]>(() =>
    loadIntelligenceMessages(uid)
  );
  const [input, setInput] = useState('');
  const [generating, setGenerating] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmClear, setConfirmClear] = useState(false);
  const abortRef = useRef<AbortController | null>(null);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setMessages(loadIntelligenceMessages(uid));
  }, [uid]);

  useEffect(() => {
    saveIntelligenceMessages(uid, messages);
  }, [uid, messages]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length, generating]);

  const checkStatus = useCallback(async () => {
    setStatusLoading(true);
    try {
      const headers = await buildRequestHeaders();
      const res = await fetch('/api/intelligence/status', { headers });
      if (!res.ok) {
        setStatus({
          configured: false,
          available: false,
          isLoopback: false,
          isProduction: false,
          reason: `http_${res.status}`,
          defaultModel: 'auto',
          fastModel: 'auto:fast',
          embeddingModel: 'auto',
          supportedProtocols: ['chat', 'responses', 'messages'],
        });
        return;
      }
      const dto = (await res.json()) as IntelligenceStatusDTO;
      setStatus(dto);
      if (dto.available) {
        const mRes = await fetch('/api/intelligence/models', { headers });
        if (mRes.ok) {
          const mJson = (await mRes.json()) as { models?: Array<{ id: string }> };
          const ids = (mJson.models || []).map((m) => m.id);
          const merged = Array.from(new Set([dto.defaultModel, dto.fastModel, ...ids]));
          setModels(merged.slice(0, 60));
        }
      }
    } catch {
      setStatus({
        configured: false,
        available: false,
        isLoopback: false,
        isProduction: false,
        reason: 'backend_unreachable',
        defaultModel: 'auto',
        fastModel: 'auto:fast',
        embeddingModel: 'auto',
        supportedProtocols: ['chat', 'responses', 'messages'],
      });
    } finally {
      setStatusLoading(false);
    }
  }, []);

  useEffect(() => {
    void checkStatus();
  }, [checkStatus]);

  useEffect(() => {
    return () => {
      abortRef.current?.abort();
    };
  }, []);

  const activeModeSpec = useMemo(
    () => INTELLIGENCE_MODES.find((m) => m.id === mode) ?? INTELLIGENCE_MODES[0],
    [mode]
  );

  const sendPrompt = useCallback(
    async (promptText: string, baseHistory?: IntelligenceMessage[]) => {
      const trimmed = promptText.trim();
      if (!trimmed || generating) return;

      const userMsg: IntelligenceMessage = {
        id: `u_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        role: 'user',
        content: trimmed,
        mode,
        createdAt: new Date().toISOString(),
      };
      const assistantId = `a_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const historySource = baseHistory ?? messages;
      const nextHistory = [...historySource, userMsg];
      setMessages([
        ...nextHistory,
        {
          id: assistantId,
          role: 'assistant',
          content: '',
          mode,
          model: fastMode ? status?.fastModel || 'auto:fast' : selectedModel,
          protocol,
          createdAt: new Date().toISOString(),
        },
      ]);
      setInput('');
      setGenerating(true);

      const controller = new AbortController();
      abortRef.current = controller;

      let acc = '';
      let fallbackAttempted = false;
      let usedLocalBridge = localAiStatus.status === 'connected';

      try {
        const headers = await buildRequestHeaders();
        const effectiveModel = fastMode ? status?.fastModel || 'auto:fast' : selectedModel;
        const contextSummary = buildCompactIntelligenceContext({
          uid,
          mode,
          todayStr,
          timezone,
        });
        const useStream = protocol === 'chat';

        const callCloud = () =>
          fetch('/api/intelligence/chat', {
            method: 'POST',
            headers,
            signal: controller.signal,
            body: JSON.stringify({
              protocol,
              mode,
              model: effectiveModel,
              fastMode,
              stream: useStream,
              contextSummary,
              messages: nextHistory.slice(-16).map((m) => ({ role: m.role, content: m.content })),
            }),
          });

        const callLocal = () =>
          sendLocalAiRequest({
            protocol,
            model: effectiveModel,
            stream: useStream,
            signal: controller.signal,
            messages: [
              {
                role: 'system',
                content: `FocusFlow Intelligence (${mode}). Compact read-only context:\n${contextSummary}`,
              },
              ...nextHistory.slice(-16).map((m) => ({ role: m.role, content: m.content })),
            ],
          });

        let res: Response;
        let receivedHttpResponse = false;
        if (usedLocalBridge) {
          try {
            res = await callLocal();
            // Any HTTP Response from the reachable bridge (including 401/403/400/404/422/502/503/504)
            // MUST NEVER trigger an automatic Cloud retry (avoids duplicate upstream work/quota).
            receivedHttpResponse = true;
          } catch (localErr) {
            const isAbort = localErr instanceof Error && localErr.name === 'AbortError';
            if (
              shouldFallbackLocalToCloud({
                usedLocalBridge: true,
                fallbackAttempted,
                aborted: isAbort || controller.signal.aborted,
                hasPartialContent: acc.length > 0,
                receivedHttpResponse,
                isConnectionError: isLocalBridgeConnectionError(localErr),
              })
            ) {
              fallbackAttempted = true;
              usedLocalBridge = false;
              setLocalAiStatus({
                status: 'companion_not_connected',
                label: 'COMPANION NOT CONNECTED',
              });
              res = await callCloud();
            } else {
              throw localErr;
            }
          }
        } else {
          res = await callCloud();
        }

        if (!res.ok) {
          const errBody = (await res.json().catch(() => ({}))) as { error?: string };
          throw new Error(errBody.error || `Request failed (HTTP ${res.status})`);
        }

        if (useStream && res.headers.get('content-type')?.includes('text/event-stream') && res.body) {
          const reader = res.body.getReader();
          const decoder = new TextDecoder();
          let buffer = '';

          while (true) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            const lines = buffer.split('\n');
            buffer = lines.pop() ?? '';
            for (const line of lines) {
              const t = line.trim();
              if (!t.startsWith('data:')) continue;
              const dataStr = t.slice(5).trim();
              if (dataStr === '[DONE]') continue;
              try {
                const parsed = JSON.parse(dataStr) as {
                  delta?: string;
                  model?: string;
                  choices?: Array<{ delta?: { content?: string } }>;
                };
                const chunk =
                  typeof parsed.delta === 'string'
                    ? parsed.delta
                    : parsed.choices?.[0]?.delta?.content;
                if (typeof chunk === 'string') {
                  acc += chunk;
                  setMessages((prev) =>
                    prev.map((m) =>
                      m.id === assistantId
                        ? { ...m, content: acc, model: parsed.model || m.model }
                        : m
                    )
                  );
                }
              } catch {
                // ignore malformed SSE keep-alive chunk
              }
            }
          }
          if (!acc) {
            throw new Error('Gateway returned an empty stream.');
          }
        } else {
          const data = (await res.json()) as {
            text?: string;
            model?: string;
            choices?: Array<{ message?: { content?: string } }>;
            output_text?: string;
            content?: Array<{ type?: string; text?: string }>;
          };
          const resolvedText =
            data.text ||
            data.choices?.[0]?.message?.content ||
            data.output_text ||
            data.content?.filter((b) => b.type === 'text' && b.text).map((b) => b.text).join('\n') ||
            '';
          if (!resolvedText) throw new Error('Gateway returned an empty response.');
          setMessages((prev) =>
            prev.map((m) =>
              m.id === assistantId
                ? { ...m, content: resolvedText, model: data.model || m.model }
                : m
            )
          );
        }
      } catch (err) {
        const isAbort = err instanceof Error && err.name === 'AbortError';
        const message = isAbort
          ? 'Generation stopped by user.'
          : err instanceof Error
            ? err.message
            : 'Unable to reach FocusFlow Intelligence.';
        setMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId
              ? {
                  ...m,
                  content: m.content ? `${m.content}\n\n[${message}]` : message,
                  error: !isAbort,
                }
              : m
          )
        );
      } finally {
        abortRef.current = null;
        setGenerating(false);
      }
    },
    [fastMode, generating, localAiStatus.status, messages, mode, protocol, selectedModel, status?.fastModel, todayStr, timezone, uid]
  );

  const handleStop = () => {
    abortRef.current?.abort();
  };

  const handleRegenerate = () => {
    if (generating) return;
    const lastUserIdx = [...messages].reverse().findIndex((m) => m.role === 'user');
    if (lastUserIdx < 0) return;
    const actualIdx = messages.length - 1 - lastUserIdx;
    const prompt = messages[actualIdx].content;
    void sendPrompt(prompt, messages.slice(0, actualIdx));
  };

  const handleCopy = async (id: string, text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId((prev) => (prev === id ? null : prev)), 1500);
    } catch {
      showToast('Copy failed', 'error');
    }
  };

  const handleSpeak = (text: string) => {
    const prefs = loadSystemAudioPrefs(uid);
    const attempt = speakSystemVoiceFromUserGesture(text.slice(0, 800), {
      ...prefs,
      muted: false,
      voiceEnabled: true,
    });
    if (!attempt.accepted) {
      showToast('Browser voice playback unavailable.', 'info');
    }
  };

  const handleClear = () => {
    stopAllSystemVoice();
    clearIntelligenceMessages(uid);
    setMessages([]);
    setConfirmClear(false);
  };

  return (
    <div className="space-y-4 pb-6" data-testid="ai-command-center">
      {/* Header */}
      <ThemeCard className="p-4 sm:p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <div className="grid h-9 w-9 shrink-0 place-items-center rounded-xl border border-cyan-400/35 bg-cyan-500/15 text-cyan-300">
                <Bot className="h-5 w-5" />
              </div>
              <div>
                <h1 className="text-lg sm:text-xl font-black tracking-tight text-[var(--ff-text-primary)]">
                  FocusFlow Intelligence
                </h1>
                <p className="text-xs text-[var(--ff-text-muted)]">
                  Your Personal AI Command Assistant · Read-Only Context · Zero Auto-Mutations
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <ThemeBadge
              tone={statusLoading ? 'neutral' : status?.available ? 'success' : 'warning'}
            >
              {statusLoading
                ? 'Checking Gateway…'
                : status?.available
                  ? `Online · ${status.modelsCount ?? '?'} models`
                  : status?.reason === 'local_gateway_not_reachable_in_production'
                    ? 'Local Gateway Offline (Prod)'
                    : `Unavailable (${status?.reason || 'offline'})`}
            </ThemeBadge>
            <ThemeButton size="sm" variant="secondary" onClick={() => void checkStatus()}>
              <RefreshCw className="h-3.5 w-3.5 mr-1 inline" />
              Recheck
            </ThemeButton>
          </div>
        </div>

        {/* Local AI Companion Mode Bar (strictly user-initiated — zero startup localhost probes) */}
        <div
          data-testid="local-ai-companion-bar"
          className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-xl border border-white/10 bg-black/25 px-3 py-2 text-xs"
        >
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-slate-300">
              Local AI Companion (127.0.0.1:31416)
            </span>
            <ThemeBadge
              tone={
                localAiStatus.status === 'connected'
                  ? 'success'
                  : localAiStatus.status === 'local_ai_offline'
                    ? 'warning'
                    : 'neutral'
              }
            >
              {localAiStatus.label}
            </ThemeBadge>
            {localAiStatus.error && (
              <span className="text-[11px] text-rose-300">{localAiStatus.error}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-1.5">
            {localAiStatus.status !== 'connected' ? (
              <>
                <input
                  id="local-ai-pairing-code"
                  name="localAiPairingCode"
                  type="text"
                  inputMode="numeric"
                  maxLength={6}
                  placeholder="6-digit code"
                  value={pairingCodeInput}
                  onChange={(e) => setPairingCodeInput(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  aria-label="Local AI 6-digit pairing code"
                  className="ff-input !py-1 !px-2 text-xs w-28 font-mono tracking-widest"
                />
                <ThemeButton
                  size="xs"
                  variant="primary"
                  disabled={localAiBusy}
                  onClick={async () => {
                    setLocalAiBusy(true);
                    try {
                      const next = await connectLocalAi(pairingCodeInput);
                      setLocalAiStatus(next);
                      if (next.status === 'connected') {
                        setPairingCodeInput('');
                        showToast('Local AI Companion connected.', 'success');
                      } else if (next.error) {
                        showToast(next.error, 'error');
                      }
                    } finally {
                      setLocalAiBusy(false);
                    }
                  }}
                >
                  CONNECT LOCAL AI
                </ThemeButton>
              </>
            ) : (
              <ThemeButton
                size="xs"
                variant="secondary"
                disabled={localAiBusy}
                onClick={async () => {
                  setLocalAiBusy(true);
                  try {
                    const next = await disconnectLocalAi();
                    setLocalAiStatus(next);
                    showToast('Local AI Companion disconnected.', 'info');
                  } finally {
                    setLocalAiBusy(false);
                  }
                }}
              >
                DISCONNECT LOCAL AI
              </ThemeButton>
            )}
            <ThemeButton
              size="xs"
              variant="secondary"
              disabled={localAiBusy}
              onClick={async () => {
                setLocalAiBusy(true);
                try {
                  const next = await testLocalAiConnection();
                  setLocalAiStatus(next);
                } finally {
                  setLocalAiBusy(false);
                }
              }}
            >
              TEST CONNECTION
            </ThemeButton>
          </div>
        </div>

        {/* Mode Selector */}
        <div
          role="tablist"
          aria-label="AI Command Modes"
          className="mt-4 flex flex-wrap gap-1.5"
        >
          {INTELLIGENCE_MODES.map((m) => {
            const Icon = MODE_ICONS[m.id];
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setMode(m.id)}
                className={`cursor-pointer inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'border-cyan-400/60 bg-cyan-500/20 text-cyan-200'
                    : 'border-[var(--ff-border-color)] bg-transparent text-[var(--ff-text-secondary)] hover:bg-white/5'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                {m.shortLabel}
              </button>
            );
          })}
        </div>

        {/* Controls Bar */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <label htmlFor="ai-model-select" className="text-[var(--ff-text-muted)]">
              Model
            </label>
            <select
              id="ai-model-select"
              value={selectedModel}
              disabled={fastMode}
              onChange={(e) => setSelectedModel(e.target.value)}
              className="ff-input !py-1 !px-2 text-xs max-w-[180px]"
            >
              {models.map((id) => (
                <option key={id} value={id}>
                  {id}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() => setFastMode((v) => !v)}
              className={`cursor-pointer inline-flex items-center gap-1 rounded-lg border px-2.5 py-1 font-semibold transition-colors ${
                fastMode
                  ? 'border-amber-400/60 bg-amber-500/20 text-amber-200'
                  : 'border-[var(--ff-border-color)] text-[var(--ff-text-secondary)]'
              }`}
            >
              <Zap className="h-3 w-3" />
              Fast ({status?.fastModel || 'auto:fast'})
            </button>

            <select
              id="ai-protocol-select"
              aria-label="Endpoint protocol"
              value={protocol}
              onChange={(e) => setProtocol(e.target.value as IntelligenceProtocol)}
              className="ff-input !py-1 !px-2 text-xs"
            >
              <option value="chat">/v1/chat/completions</option>
              <option value="responses">/v1/responses</option>
              <option value="messages">/v1/messages</option>
            </select>
          </div>

          <div className="flex items-center gap-2">
            <span className="inline-flex items-center gap-1 text-[10px] text-[var(--ff-text-muted)]">
              <Shield className="h-3 w-3 text-emerald-400" />
              Permission: {activeModeSpec.permission}
            </span>
            {messages.length > 0 && !confirmClear && (
              <ThemeButton size="xs" variant="secondary" onClick={() => setConfirmClear(true)}>
                <Trash2 className="h-3 w-3 mr-1 inline" />
                Clear
              </ThemeButton>
            )}
            {confirmClear && (
              <div className="flex items-center gap-1">
                <ThemeButton size="xs" variant="primary" onClick={handleClear}>
                  Confirm Clear
                </ThemeButton>
                <ThemeButton size="xs" variant="secondary" onClick={() => setConfirmClear(false)}>
                  Cancel
                </ThemeButton>
              </div>
            )}
          </div>
        </div>
      </ThemeCard>

      {/* Messages Panel */}
      <ThemeCard className="p-4 space-y-3 min-h-[340px] max-h-[58dvh] overflow-y-auto">
        {messages.length === 0 ? (
          <div className="py-10 text-center space-y-3">
            <Sparkles className="mx-auto h-7 w-7 text-cyan-400 opacity-80" />
            <div className="space-y-1">
              <h2 className="text-sm font-bold text-[var(--ff-text-primary)]">
                {activeModeSpec.label}
              </h2>
              <p className="text-xs text-[var(--ff-text-muted)] max-w-md mx-auto">
                {activeModeSpec.description}
              </p>
            </div>
            <ThemeButton
              size="sm"
              variant="secondary"
              onClick={() => void sendPrompt(activeModeSpec.suggestedPrompt)}
            >
              Try: &ldquo;{activeModeSpec.suggestedPrompt}&rdquo;
            </ThemeButton>
          </div>
        ) : (
          messages.map((m) => (
            <div
              key={m.id}
              className={`rounded-2xl border p-3.5 text-xs sm:text-sm space-y-2 ${
                m.role === 'user'
                  ? 'ml-auto max-w-[88%] border-cyan-400/30 bg-cyan-500/10 text-[var(--ff-text-primary)]'
                  : m.error
                    ? 'mr-auto max-w-[92%] border-rose-400/35 bg-rose-500/10 text-rose-100'
                    : 'mr-auto max-w-[92%] border-[var(--ff-border-color)] bg-[var(--ff-surface-subtle)] text-[var(--ff-text-primary)]'
              }`}
            >
              <div className="flex flex-wrap items-center justify-between gap-2 text-[10px] font-mono opacity-70">
                <span>
                  {m.role === 'user' ? 'You' : `FocusFlow Intelligence${m.model ? ` · ${m.model}` : ''}`}
                </span>
                {m.role === 'assistant' && m.content && (
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleSpeak(m.content)}
                      className="cursor-pointer inline-flex items-center gap-1 hover:opacity-100"
                      title="Speak response"
                    >
                      <Volume2 className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => void handleCopy(m.id, m.content)}
                      className="cursor-pointer inline-flex items-center gap-1 hover:opacity-100"
                      title="Copy response"
                    >
                      {copiedId === m.id ? <Check className="h-3 w-3 text-emerald-400" /> : <Copy className="h-3 w-3" />}
                    </button>
                  </div>
                )}
              </div>
              {m.content ? (
                renderSafeContent(m.content)
              ) : (
                <div className="inline-flex items-center gap-2 text-xs opacity-75">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Thinking…
                </div>
              )}
            </div>
          ))
        )}
        <div ref={bottomRef} />
      </ThemeCard>

      {/* Composer */}
      <ThemeCard className="p-3 sm:p-4">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            void sendPrompt(input);
          }}
          className="flex flex-col sm:flex-row gap-2"
        >
          <textarea
            id="ai-command-input"
            name="aiCommandInput"
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                void sendPrompt(input);
              }
            }}
            placeholder={`Ask ${activeModeSpec.label} (English or Bengali)…`}
            className="ff-input flex-1 resize-none text-xs sm:text-sm min-w-0"
          />
          <div className="flex sm:flex-col justify-end gap-1.5 shrink-0">
            {generating ? (
              <ThemeButton type="button" size="sm" variant="secondary" onClick={handleStop}>
                <Square className="h-3.5 w-3.5 mr-1 inline" />
                Stop
              </ThemeButton>
            ) : (
              <ThemeButton
                type="submit"
                size="sm"
                variant="primary"
                disabled={!input.trim()}
              >
                <Send className="h-3.5 w-3.5 mr-1 inline" />
                Send
              </ThemeButton>
            )}
            {messages.some((m) => m.role === 'user') && !generating && (
              <ThemeButton
                type="button"
                size="xs"
                variant="secondary"
                onClick={handleRegenerate}
              >
                <RefreshCw className="h-3 w-3 mr-1 inline" />
                Regen
              </ThemeButton>
            )}
          </div>
        </form>
        <p className="mt-2 text-[10px] text-[var(--ff-text-muted)]">
          API keys stay strictly server-side (never bundled or stored in browser/Firestore). Local history is UID-scoped and Spark-safe. AI cannot award XP, spend Coins, or modify records autonomously.
        </p>
      </ThemeCard>
    </div>
  );
};

export default AiCommandCenter;
