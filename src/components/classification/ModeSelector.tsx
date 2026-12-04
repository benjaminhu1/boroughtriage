import { useWorkspace } from "../../state/WorkspaceContext";
import { cn, inputClass } from "../ui/primitives";

export type ClassifierMode = "rule-based" | "claude-live";

/**
 * Choose between the offline rule-based classifier and the optional live
 * Claude endpoint. Live mode is only selectable when the server reports it is
 * configured, and it discloses that request text leaves the browser.
 */
export function ModeSelector({ mode, onChange, name }: { mode: ClassifierMode; onChange: (mode: ClassifierMode) => void; name: string }) {
  const { liveStatus, accessToken, setAccessToken } = useWorkspace();
  const liveAvailable = Boolean(liveStatus?.liveEnabled);
  const options: { value: ClassifierMode; title: string; body: string; disabled?: boolean }[] = [
    { value: "rule-based", title: "Rule-based", body: "Runs in your browser. No network request, no API key." },
    {
      value: "claude-live",
      title: "Live Claude",
      body: liveAvailable
        ? `Sends the request text to Anthropic's API via this app's server (${liveStatus?.model}).`
        : liveStatus
          ? liveStatus.message
          : "Checking whether live classification is configured…",
      disabled: !liveAvailable,
    },
  ];
  return (
    <fieldset>
      <legend className="mb-1.5 text-[13px] font-medium">Classifier</legend>
      <div className="grid gap-2 sm:grid-cols-2">
        {options.map((o) => (
          <label
            key={o.value}
            className={cn(
              "flex cursor-pointer gap-2.5 rounded-xl border px-3 py-2.5",
              mode === o.value ? "border-accent bg-accent-soft" : "border-line hover:border-line-strong",
              o.disabled && "cursor-not-allowed opacity-60",
            )}
          >
            <input
              type="radio"
              name={name}
              value={o.value}
              checked={mode === o.value}
              disabled={o.disabled}
              onChange={() => onChange(o.value)}
              className="mt-0.5"
            />
            <span>
              <span className="block text-[13px] font-medium">{o.title}</span>
              <span className="block text-xs text-muted">{o.body}</span>
            </span>
          </label>
        ))}
      </div>
      {mode === "claude-live" && liveAvailable && (
        <div className="mt-2 space-y-2">
          <p className="text-xs text-muted">
            Live mode transmits the description and selected context to the AI provider. Do not include personal details.
          </p>
          {liveStatus?.accessTokenRequired && (
            <div>
              <label htmlFor={`${name}-token`} className="mb-1 block text-[13px] font-medium">
                Access token
              </label>
              <input
                id={`${name}-token`}
                type="password"
                autoComplete="off"
                className={inputClass}
                value={accessToken}
                onChange={(e) => setAccessToken(e.target.value)}
                placeholder="Kept in memory for this tab only"
              />
            </div>
          )}
        </div>
      )}
    </fieldset>
  );
}
