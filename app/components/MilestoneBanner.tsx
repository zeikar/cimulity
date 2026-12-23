'use client';

/**
 * One slot at top centre: the message for a milestone just reached, or, when there is
 * none, why the selected tool cannot be placed yet.
 */

import { useEffect } from 'react';
import { milestoneMessage } from '@/app/hooks/milestoneStatus';

const MESSAGE_MS = 10_000;

export interface MilestoneBannerProps {
  /** Tier just reached, or null when there is nothing to announce. */
  reached: number | null;
  /** Shown while a locked tool is selected. */
  lockedText: string | null;
  /** Must be stable: a new identity restarts the message's timer. */
  onDismiss: () => void;
}

const panelStyle: React.CSSProperties = {
  padding: '12px 16px',
  backgroundColor: 'rgba(0, 0, 0, 0.85)',
  borderRadius: '6px',
};

export function MilestoneBanner({ reached, lockedText, onDismiss }: MilestoneBannerProps) {
  useEffect(() => {
    if (reached === null) return;
    const timer = setTimeout(onDismiss, MESSAGE_MS);
    return () => clearTimeout(timer);
  }, [reached, onDismiss]);

  const message = reached === null ? null : milestoneMessage(reached);

  return (
    <div
      style={{
        position: 'fixed',
        top: '64px',
        // Centred, but pushed right of the 332px HUD, and never past the right edge on a narrow screen.
        left: 'min(max(348px, calc(50vw - 210px)), max(16px, calc(100vw - 436px)))',
        width: 'min(420px, calc(100vw - 32px))',
        color: 'white',
        fontFamily: 'monospace',
        fontSize: '13px',
        lineHeight: 1.5,
        // Only the Dismiss button takes clicks, so the map underneath stays usable.
        pointerEvents: 'none',
        userSelect: 'none',
        // Below the Data and Stats panels (1000), which open at the same height.
        zIndex: 999,
      }}
    >
      {/* Always mounted, because screen readers announce changes inside a live region, not its arrival.
          The locked line stays outside it: its live population would be read out at every change. */}
      <div role="status">
        {message && (
          <div style={{ ...panelStyle, border: '2px solid rgba(74, 158, 61, 1)' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '12px' }}>
              <strong style={{ fontSize: '14px' }}>{message.title}</strong>
              <button
                onClick={onDismiss}
                style={{
                  padding: '4px 10px',
                  backgroundColor: 'rgba(60, 60, 60, 0.8)',
                  borderRadius: '4px',
                  cursor: 'pointer',
                  pointerEvents: 'auto',
                }}
              >
                Dismiss
              </button>
            </div>
            <div style={{ marginTop: '6px' }}>{message.unlocked}</div>
            <div style={{ marginTop: '6px', opacity: 0.8 }}>{message.body}</div>
          </div>
        )}
      </div>
      {!message && lockedText && (
        <div style={{ ...panelStyle, border: '2px solid rgba(255, 179, 0, 1)' }}>{lockedText}</div>
      )}
    </div>
  );
}
