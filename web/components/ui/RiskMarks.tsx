import type { Band, ConformalLabel } from "@/lib/contracts";
import { Icon } from "./Icon";

const BAND_INDEX: Record<Band, number> = { low: 1, medium: 2, high: 3, critical: 4 };
export const BAND_COLOUR: Record<Band, string> = {
  low: "var(--ink-3)",
  medium: "var(--data)",
  high: "var(--signal)",
  critical: "var(--signal-ink)",
};
const BAND_LABEL: Record<Band, string> = { low: "Low", medium: "Medium", high: "High", critical: "Critical" };

/** Four-step meter plus the word. The fill count carries the meaning, so colour is never alone. */
export function BandMeter({ band, showLabel = true }: { band: Band; showLabel?: boolean }) {
  const filled = BAND_INDEX[band];
  return (
    <span className="inline-flex items-center gap-2" role="img" aria-label={`Risk band ${BAND_LABEL[band]}, ${filled} of 4`}>
      <span className="flex items-end gap-[2px]" aria-hidden="true">
        {[1, 2, 3, 4].map((step) => (
          <span
            key={step}
            style={{
              height: 4 + step * 2.5,
              background: step <= filled ? BAND_COLOUR[band] : "var(--rule)",
            }}
            className="block w-[5px]"
          />
        ))}
      </span>
      {showLabel ? <span className="text-sm font-medium text-ink">{BAND_LABEL[band]}</span> : null}
    </span>
  );
}

const CONFORMAL_COPY: Record<ConformalLabel, { text: string; detail: string }> = {
  flag: {
    text: "Flag",
    detail: "At 90 percent coverage the prediction set holds fraud only",
  },
  clear: {
    text: "Clear",
    detail: "At 90 percent coverage the prediction set holds honest only",
  },
  uncertain: {
    text: "Uncertain",
    detail: "The prediction set holds both outcomes, so the model cannot separate them with confidence",
  },
};

/** Conformal label as a tag: solid signal for flag, teal for clear, dashed for uncertain. */
export function ConformalTag({ label }: { label: ConformalLabel }) {
  const { text, detail } = CONFORMAL_COPY[label];
  if (label === "flag") {
    return (
      <span className="tag border-signal bg-signal-wash text-signal-ink" title={detail}>
        <Icon name="flag" size={12} />
        {text}
      </span>
    );
  }
  if (label === "clear") {
    return (
      <span className="tag border-ok bg-ok-wash text-ok" title={detail}>
        <Icon name="check" size={12} />
        {text}
      </span>
    );
  }
  return (
    <span className="tag border-dashed text-ink-2" title={detail}>
      <Icon name="help" size={12} />
      {text}
    </span>
  );
}
