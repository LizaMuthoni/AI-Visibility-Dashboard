"use client";

// "Your own LLM" connect form: pick the provider, paste a key, optionally name
// a model. Used by Connect Tools and by "Put an agent on it" on a fix. The
// server checks the key with the provider before saving (/api/fixes/own-llm).
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { OWN_LLM_PROVIDERS, OWN_LLM_PROVIDER_IDS, type OwnLlmProvider } from "@/lib/ownLlmProviders";

export default function OwnLlmForm({
  category,
  submitLabel,
  onConnected,
  onCancel,
}: {
  category: string;
  submitLabel: string;
  onConnected: (label: string) => void;
  onCancel?: () => void;
}) {
  const [provider, setProvider] = useState<OwnLlmProvider>("openrouter");
  const [apiKey, setApiKey] = useState("");
  const [model, setModel] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const info = OWN_LLM_PROVIDERS[provider];
  const needsModel = info.defaultModel === null;
  const field = "w-full rounded-md border border-border bg-surface px-2 py-1 text-[11px] text-ink outline-none focus:border-accent";

  async function handleSave() {
    if (!apiKey.trim() || (needsModel && !model.trim()) || saving) return;
    setSaving(true);
    setError(null);
    try {
      const res = await fetch("/api/fixes/own-llm", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ category, provider, apiKey: apiKey.trim(), model: model.trim() }),
      });
      const json = await res.json().catch(() => ({}));
      if (!res.ok || !json.ok) {
        setError(json?.error || "Couldn't connect this key.");
        return;
      }
      setApiKey("");
      setModel("");
      onConnected(info.label);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setSaving(false);
    }
  }

  return (
    <div className="space-y-1.5">
      <select
        value={provider}
        onChange={(e) => {
          setProvider(e.target.value as OwnLlmProvider);
          setError(null);
        }}
        aria-label="LLM provider"
        className={field}
      >
        {OWN_LLM_PROVIDER_IDS.map((id) => (
          <option key={id} value={id}>
            {OWN_LLM_PROVIDERS[id].label}
          </option>
        ))}
      </select>
      <input
        type="password"
        value={apiKey}
        onChange={(e) => setApiKey(e.target.value)}
        placeholder={info.keyPlaceholder}
        aria-label={`${info.label} API key`}
        className={field}
      />
      <input
        type="text"
        value={model}
        onChange={(e) => setModel(e.target.value)}
        placeholder={info.modelPlaceholder}
        aria-label="Model"
        className={field}
      />
      <p className="text-[10px] text-muted">Get a key at {info.keyUrl}. We check it with {info.label} before saving.</p>
      {error && <p className="text-[10px] text-warning">{error}</p>}
      <div className="flex gap-1.5">
        <button
          type="button"
          onClick={handleSave}
          disabled={!apiKey.trim() || (needsModel && !model.trim()) || saving}
          className="flex items-center gap-1 rounded-full bg-accent px-2.5 py-1 text-[11px] font-medium text-accent-ink hover:bg-accent/90 disabled:opacity-50"
        >
          {saving && <Loader2 className="h-3 w-3 animate-spin" />}
          {saving ? "Checking…" : submitLabel}
        </button>
        {onCancel && (
          <button
            type="button"
            onClick={onCancel}
            className="rounded-full border border-border px-2.5 py-1 text-[11px] text-muted hover:text-ink"
          >
            Cancel
          </button>
        )}
      </div>
    </div>
  );
}
