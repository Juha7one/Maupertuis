import React, { useEffect, useState } from 'react';
import {
  CheckCircle2,
  KeyRound,
  RefreshCw,
  Send,
  Settings2,
  Sparkles,
  X,
} from 'lucide-react';
import { api } from '../api';
import { harmonizeLayersWithTheme } from '../themes';
import type { MapProject } from '../types';

export type AiProviderId = 'builtin' | 'gemini' | 'ollama' | 'openai' | 'anthropic';

interface ChatItem {
  id: string;
  role: 'user' | 'assistant';
  text: string;
  steps?: string[];
  meta?: string;
  isError?: boolean;
}

interface AiAssistantProps {
  open: boolean;
  onClose: () => void;
  currentProject: MapProject;
  onApplyProject: (nextProject: MapProject) => Promise<void>;
  onNotify: (msg: string, isError?: boolean) => void;
}

const PROVIDER_LABELS: Record<AiProviderId, string> = {
  builtin: 'Pikamoodi (ilman avainta)',
  gemini: 'Google Gemini',
  ollama: 'Ollama (paikallinen)',
  openai: 'OpenAI',
  anthropic: 'Anthropic Claude',
};

const EXAMPLE_PROMPTS = [
  'Laske väestö 200 km säteellä Tampereesta',
  'Kahvin vienti ja tuonti 2024 maailmankartalla',
  'Suomen uimahallit, teema Skandinaavinen minimalisti',
  'Suomen panimot kuntakartalla',
  'Käännä kaaret ylöspäin, lisää suuntanuolet ja teema Metsä & Kanto',
];

const DEFAULT_MODELS: Record<AiProviderId, string> = {
  builtin: 'local-rules',
  gemini: 'gemini-2.5-flash',
  ollama: 'qwen2.5:7b',
  openai: 'gpt-4.1-mini',
  anthropic: 'claude-sonnet-4-20250514',
};

function loadStoredKey(provider: AiProviderId): string {
  return (
    sessionStorage.getItem(`maupertuis_ai_key_${provider}`) ||
    localStorage.getItem(`maupertuis_ai_key_${provider}`) ||
    ''
  );
}

export const AiAssistant: React.FC<AiAssistantProps> = ({
  open,
  onClose,
  currentProject,
  onApplyProject,
  onNotify,
}) => {
  const [provider, setProvider] = useState<AiProviderId>(() => {
    const saved = localStorage.getItem('maupertuis_ai_provider') as AiProviderId | null;
    return saved && saved in PROVIDER_LABELS ? saved : 'builtin';
  });
  const [model, setModel] = useState<string>(DEFAULT_MODELS[provider]);
  const [apiKey, setApiKey] = useState<string>(() => loadStoredKey(provider));
  const [rememberKey, setRememberKey] = useState<boolean>(
    () => Boolean(localStorage.getItem(`maupertuis_ai_key_${provider}`))
  );
  const [ollamaUrl, setOllamaUrl] = useState<string>(
    () => localStorage.getItem('maupertuis_ollama_url') || 'http://127.0.0.1:11434'
  );
  const [showSettings, setShowSettings] = useState<boolean>(false);
  const [status, setStatus] = useState<{
    serverKeys: Record<string, boolean>;
    ollama: { online: boolean; url: string; models: string[] };
  } | null>(null);

  const [prompt, setPrompt] = useState('');
  const [running, setRunning] = useState(false);
  const [messages, setMessages] = useState<ChatItem[]>([
    {
      id: 'welcome',
      role: 'assistant',
      text: 'Kerro millaisen kartan haluat luoda tai miten haluat muokata nykyistä karttaa. Haen virallisen datan suoraan avoimista rajapinnoista (Tilastokeskus, Luke, Tulli Uljas, LIPAS, PRH).',
    },
  ]);

  const refreshStatus = async (urlOverride?: string) => {
    try {
      const s = await api.getAiStatus(urlOverride || ollamaUrl);
      setStatus({ serverKeys: s.serverKeys, ollama: s.ollama });
      if (provider === 'ollama' && s.ollama.models.length > 0 && !s.ollama.models.includes(model)) {
        setModel(s.ollama.models[0]);
      }
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    if (open) {
      refreshStatus();
    }
  }, [open]);

  const handleProviderChange = (next: AiProviderId) => {
    setProvider(next);
    localStorage.setItem('maupertuis_ai_provider', next);
    setApiKey(loadStoredKey(next));
    setRememberKey(Boolean(localStorage.getItem(`maupertuis_ai_key_${next}`)));
    if (next === 'ollama' && status?.ollama.models.length) {
      setModel(status.ollama.models[0]);
    } else {
      setModel(DEFAULT_MODELS[next]);
    }
  };

  const handleSaveKey = (val: string, persist: boolean) => {
    setApiKey(val);
    setRememberKey(persist);
    sessionStorage.setItem(`maupertuis_ai_key_${provider}`, val);
    if (persist && val.trim()) {
      localStorage.setItem(`maupertuis_ai_key_${provider}`, val);
    } else {
      localStorage.removeItem(`maupertuis_ai_key_${provider}`);
    }
  };

  const handleSubmit = async (promptText?: string) => {
    const text = (promptText !== undefined ? promptText : prompt).trim();
    if (!text || running) return;

    setMessages((prev) => [...prev, { id: `u-${Date.now()}`, role: 'user', text }]);
    if (promptText === undefined) setPrompt('');
    setRunning(true);

    try {
      const res = await api.generateAiMap(
        {
          prompt: text,
          provider,
          model,
          ollamaUrl,
          currentProject,
        },
        provider === 'builtin' || provider === 'ollama' ? undefined : apiKey
      );

      if (res.project) {
        const nextProj =
          res.harmonizeLayers && res.project.theme
            ? {
                ...res.project,
                layers: harmonizeLayersWithTheme(res.project.layers, res.project.theme),
              }
            : res.project;
        await onApplyProject({
          ...nextProj,
          aspectRatio: nextProj.aspectRatio || currentProject.aspectRatio || '16:9',
        });
      }

      setMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: res.reply,
          steps: res.steps,
          meta: `${PROVIDER_LABELS[res.providerUsed as AiProviderId] || res.providerUsed} · ${res.modelUsed}`,
        },
      ]);
      onNotify(res.reply);
    } catch (err: any) {
      setMessages((prev) => [
        ...prev,
        {
          id: `e-${Date.now()}`,
          role: 'assistant',
          text: err.message || 'Pyynnön suoritus epäonnistui.',
          isError: true,
        },
      ]);
      onNotify(err.message, true);
    } finally {
      setRunning(false);
    }
  };

  if (!open) return null;

  const needsCloudKey = provider === 'gemini' || provider === 'openai' || provider === 'anthropic';
  const hasServerKey = Boolean(status?.serverKeys?.[provider]);

  return (
    <aside id="ai-assistant-panel" className="ai-drawer" aria-label="AI-kartturi">
      <div className="ai-drawer-head">
        <div className="ai-title-wrap">
          <Sparkles size={15} className="inline-icon" />
          <div>
            <h2>AI-kartturi</h2>
            <span className="ai-provider-pill">{PROVIDER_LABELS[provider]}</span>
          </div>
        </div>
        <div className="ai-head-actions">
          <button
            id="ai-settings-toggle"
            type="button"
            className={`icon-btn ${showSettings ? 'is-active' : ''}`}
            title="AI-moottori ja API-avain"
            onClick={() => setShowSettings((v) => !v)}
          >
            <Settings2 size={15} />
          </button>
          <button
            id="ai-close-btn"
            type="button"
            className="icon-btn"
            title="Sulje AI-kartturi"
            onClick={onClose}
          >
            <X size={15} />
          </button>
        </div>
      </div>

      {/* Collapsible Provider & BYOK Settings */}
      {showSettings && (
        <div className="ai-settings-box">
          <label className="field-label">
            Tekoälymoottori
            <select
              id="ai-provider-select"
              value={provider}
              onChange={(e) => handleProviderChange(e.target.value as AiProviderId)}
            >
              {(Object.keys(PROVIDER_LABELS) as AiProviderId[]).map((pid) => (
                <option key={pid} value={pid}>
                  {PROVIDER_LABELS[pid]}
                </option>
              ))}
            </select>
          </label>

          {provider !== 'builtin' && (
            <label className="field-label">
              Malli
              {provider === 'ollama' && status?.ollama.models.length ? (
                <select value={model} onChange={(e) => setModel(e.target.value)}>
                  {status.ollama.models.map((m) => (
                    <option key={m} value={m}>
                      {m}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  id="ai-model-input"
                  type="text"
                  value={model}
                  onChange={(e) => setModel(e.target.value)}
                  placeholder={DEFAULT_MODELS[provider]}
                />
              )}
            </label>
          )}

          {needsCloudKey && (
            <>
              <label className="field-label">
                <span className="key-label-row">
                  <KeyRound size={12} /> Oma API-avain (BYOK)
                  {hasServerKey && <em className="env-badge">.env käytössä</em>}
                </span>
                <input
                  id="ai-api-key-input"
                  type="password"
                  value={apiKey}
                  onChange={(e) => handleSaveKey(e.target.value, rememberKey)}
                  placeholder={hasServerKey ? 'Valinnainen (palvelimen .env löytyy)' : 'Liitä oma API-avain…'}
                  autoComplete="off"
                />
              </label>
              <label className="checkbox-row small">
                <input
                  type="checkbox"
                  checked={rememberKey}
                  onChange={(e) => handleSaveKey(apiKey, e.target.checked)}
                />
                <span>Muista avain tässä selaimessa (muuten vain istunnon ajan)</span>
              </label>
              <p className="ai-privacy-note">
                Avain pysyy vain selaimessasi ja välitetään pyyntöotsikossa — sitä ei tallenneta palvelimelle.
              </p>
            </>
          )}

          {provider === 'ollama' && (
            <>
              <div className="search-row">
                <input
                  type="text"
                  value={ollamaUrl}
                  onChange={(e) => {
                    setOllamaUrl(e.target.value);
                    localStorage.setItem('maupertuis_ollama_url', e.target.value);
                  }}
                  placeholder="http://127.0.0.1:11434"
                />
                <button
                  type="button"
                  className="btn-secondary"
                  title="Tarkista Ollama-yhteys"
                  onClick={() => refreshStatus(ollamaUrl)}
                >
                  <RefreshCw size={13} />
                </button>
              </div>
              <div className={`ollama-status ${status?.ollama.online ? 'is-online' : ''}`}>
                {status?.ollama.online
                  ? `Ollama yhdistetty (${status.ollama.models.length} paikallista mallia)`
                  : 'Ollama ei vastaa osoitteessa ' + ollamaUrl}
              </div>
            </>
          )}
        </div>
      )}

      {/* Quick Example Prompts */}
      <div className="ai-examples">
        <span className="ai-examples-label">Kokeile yhdellä klikkauksella:</span>
        <div className="ai-chip-list">
          {EXAMPLE_PROMPTS.map((ex, i) => (
            <button
              key={i}
              id={`ai-example-${i}`}
              type="button"
              className="ai-prompt-chip"
              disabled={running}
              onClick={() => handleSubmit(ex)}
            >
              {ex}
            </button>
          ))}
        </div>
      </div>

      {/* Message Feed */}
      <div className="ai-messages">
        {messages.map((m) => (
          <div key={m.id} className={`ai-msg ${m.role} ${m.isError ? 'is-error' : ''}`}>
            <div className="ai-msg-text">{m.text}</div>
            {m.steps && m.steps.length > 0 && (
              <div className="ai-steps">
                {m.steps.map((s, idx) => (
                  <span key={idx} className="ai-step-pill">
                    <CheckCircle2 size={11} /> {s}
                  </span>
                ))}
              </div>
            )}
            {m.meta && <div className="ai-msg-meta">{m.meta}</div>}
          </div>
        ))}
        {running && (
          <div className="ai-msg assistant">
            <div className="ai-msg-text">Haetaan dataa ja rakennetaan karttaa…</div>
          </div>
        )}
      </div>

      {/* Prompt Input */}
      <form
        className="ai-input-bar"
        onSubmit={(e) => {
          e.preventDefault();
          handleSubmit();
        }}
      >
        <textarea
          id="ai-prompt-input"
          rows={2}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault();
              handleSubmit();
            }
          }}
          placeholder="Esim. 'Näytä kahvin vienti ja tuonti 2024' tai 'Käännä kaaret ylöspäin ja lisää nuolet'"
          disabled={running}
        />
        <button id="ai-send-btn" type="submit" className="btn-primary ai-send-btn" disabled={running || !prompt.trim()}>
          <Send size={14} />
        </button>
      </form>
    </aside>
  );
};
