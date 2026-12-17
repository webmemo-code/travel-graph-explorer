import type { ReactNode } from 'react';

/**
 * A panel's title as a real heading: mono label with a short underline in the panel's
 * colour (#170). Dots stay with controls (Live), so a heading no longer looks like one.
 * `right` is an optional right-aligned note or control beside it.
 */
export function PanelHead({ tone, label, right }: { tone: 'orange' | 'jade'; label: string; right?: ReactNode }) {
  return (
    <div className="ph">
      <h2 className={`ph-title ${tone}`}>{label}</h2>
      {right !== undefined && <span className="right">{right}</span>}
    </div>
  );
}
