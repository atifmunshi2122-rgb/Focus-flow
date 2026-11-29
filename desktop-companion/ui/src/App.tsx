import React, { useState } from 'react';

interface CompanionSnapshot {
  platform: string;
  app_name: string | null;
  bundle_id: string | null;
  idle_seconds: number | null;
  state: string;
  capability_note: string;
}

export const CompanionApp: React.FC = () => {
  const [pairedUid, setPairedUid] = useState<string | null>(null);
  const [pairingCode, setPairingCode] = useState('');
  const [snapshot, setSnapshot] = useState<CompanionSnapshot | null>(null);

  return (
    <main style={{ fontFamily: 'system-ui, sans-serif', padding: 20, background: '#0b0f17', color: '#f8fafc', minHeight: '100vh' }}>
      <h1 style={{ fontSize: 18, fontWeight: 700, marginBottom: 4 }}>FocusFlow Digital Wellbeing Companion</h1>
      <p style={{ fontSize: 12, color: '#94a3b8', marginBottom: 16 }}>
        Zero-AI, privacy-preserving foreground app &amp; idle companion (macOS &amp; Windows).
      </p>

      <section style={{ padding: 12, borderRadius: 12, background: '#111827', marginBottom: 14 }}>
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>
          Account Pairing: {pairedUid ? `Paired (${pairedUid})` : 'Not Paired (Local Only)'}
        </div>
        <div style={{ display: 'flex', gap: 8 }}>
          <input
            value={pairingCode}
            onChange={(e) => setPairingCode(e.target.value)}
            placeholder="Enter 8-char pairing code from FocusFlow"
            style={{ flex: 1, padding: '6px 10px', borderRadius: 8, border: '1px solid #334155', background: '#0f172a', color: '#fff', fontSize: 12 }}
          />
          <button
            type="button"
            onClick={() => {
              if (pairingCode.trim().length >= 6) setPairedUid('pending_verification');
            }}
            style={{ padding: '6px 12px', borderRadius: 8, background: '#6366f1', color: '#fff', border: 0, fontSize: 12, fontWeight: 600 }}
          >
            Pair
          </button>
        </div>
      </section>

      <section style={{ padding: 12, borderRadius: 12, background: '#111827' }}>
        <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 6 }}>Live Foreground Adapter</div>
        <div style={{ fontSize: 12, color: '#cbd5e1' }}>
          {snapshot ? `${snapshot.app_name || 'Unknown'} (${snapshot.state})` : 'Connect via Tauri runtime to sample foreground app.'}
        </div>
      </section>
    </main>
  );
};

