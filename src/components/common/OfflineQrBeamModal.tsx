import React, { useEffect, useState } from 'react';
import QRCode from 'qrcode';
import { Check, Copy, QrCode, Smartphone } from 'lucide-react';
import {
  decodeQrBeamPayload,
  encodeQrBeamPayload,
  type QrBeamPayload,
  type QrBeamType,
} from '../../lib/qrBeamCodec.ts';
import { ThemeButton, ThemeInput, ThemeModal } from '../ui/ThemePrimitives.tsx';

interface OfflineQrBeamModalProps {
  isOpen: boolean;
  onClose: () => void;
  defaultType?: QrBeamType;
  defaultTitle?: string;
  defaultBody?: string;
  onApplyDecoded?: (payload: QrBeamPayload) => void;
}

export const OfflineQrBeamModal: React.FC<OfflineQrBeamModalProps> = ({
  isOpen,
  onClose,
  defaultType = 'timer_preset',
  defaultTitle = 'Focus Session Preset',
  defaultBody = '',
  onApplyDecoded,
}) => {
  const [mode, setMode] = useState<'send' | 'receive'>('send');
  const [beamType, setBeamType] = useState<QrBeamType>(defaultType);
  const [title, setTitle] = useState(defaultTitle);
  const [body, setBody] = useState(defaultBody);
  const [qrDataUrl, setQrDataUrl] = useState<string | null>(null);
  const [encodedStr, setEncodedStr] = useState<string>('');
  const [payloadBytes, setPayloadBytes] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);

  // Receive tab state
  const [rawInput, setRawInput] = useState('');
  const [decoded, setDecoded] = useState<QrBeamPayload | null>(null);
  const [decodeError, setDecodeError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setBeamType(defaultType);
    setTitle(defaultTitle);
    setBody(defaultBody);
    setError(null);
    setCopied(false);
  }, [isOpen, defaultType, defaultTitle, defaultBody]);

  useEffect(() => {
    if (!isOpen || mode !== 'send') return;
    if (!body.trim()) {
      setQrDataUrl(null);
      setEncodedStr('');
      setPayloadBytes(0);
      setError(null);
      return;
    }

    const res = encodeQrBeamPayload({ type: beamType, title, body });
    if (!res.ok) {
      setQrDataUrl(null);
      setEncodedStr('');
      setPayloadBytes(0);
      setError(res.error);
      return;
    }

    setError(null);
    setEncodedStr(res.encoded);
    setPayloadBytes(res.bytes);

    let active = true;
    QRCode.toDataURL(res.encoded, {
      width: 240,
      margin: 2,
      errorCorrectionLevel: 'M',
      color: { dark: '#0f172a', light: '#ffffff' },
    })
      .then((url) => {
        if (active) setQrDataUrl(url);
      })
      .catch(() => {
        if (active) setError('Could not render QR image.');
      });

    return () => {
      active = false;
    };
  }, [isOpen, mode, beamType, title, body]);

  const handleCopy = async () => {
    if (!encodedStr) return;
    try {
      await navigator.clipboard.writeText(encodedStr);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // ignore clipboard errors
    }
  };

  const handleDecode = () => {
    const res = decodeQrBeamPayload(rawInput);
    if (!res.ok) {
      setDecoded(null);
      setDecodeError(res.error);
      return;
    }
    setDecodeError(null);
    setDecoded(res.payload);
  };

  return (
    <ThemeModal
      isOpen={isOpen}
      onClose={onClose}
      title="Offline QR Beam (Laptop ↔ Phone)"
      maxWidthClass="max-w-lg"
    >
      <div className="space-y-4">
        <div className="flex items-center gap-2 p-1 rounded-xl bg-[var(--ff-surface-muted)] border border-[var(--ff-border-color)]">
          <button
            type="button"
            onClick={() => setMode('send')}
            className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'send'
                ? 'bg-[var(--ff-accent)] text-white'
                : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
            }`}
          >
            <QrCode className="w-3.5 h-3.5 inline mr-1.5" />
            Send via QR
          </button>
          <button
            type="button"
            onClick={() => setMode('receive')}
            className={`flex-1 py-1.5 rounded-lg text-xs font-semibold transition-colors ${
              mode === 'receive'
                ? 'bg-[var(--ff-accent)] text-white'
                : 'text-[var(--ff-text-secondary)] hover:text-[var(--ff-text-primary)]'
            }`}
          >
            <Smartphone className="w-3.5 h-3.5 inline mr-1.5" />
            Import Beam Code
          </button>
        </div>

        {mode === 'send' ? (
          <div className="space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              <select
                value={beamType}
                onChange={(e) => setBeamType(e.target.value as QrBeamType)}
                className="h-10 rounded-xl px-3 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)]"
                aria-label="Beam payload type"
              >
                <option value="timer_preset">Timer Preset</option>
                <option value="tasks">Quick Task List</option>
                <option value="study_note">Study Note</option>
              </select>
              <ThemeInput
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Beam title"
              />
            </div>

            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              placeholder="Paste task lines, timer preset JSON, or a short study note..."
              className="w-full rounded-xl p-3 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] font-mono"
            />

            {error && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                {error}
              </p>
            )}

            {qrDataUrl && (
              <div className="flex flex-col items-center gap-2.5 p-4 rounded-xl bg-[var(--ff-surface-muted)]/60 border border-[var(--ff-border-color)]">
                <img
                  src={qrDataUrl}
                  alt="Offline QR Beam Code"
                  className="w-52 h-52 rounded-lg bg-white p-2 shadow-sm"
                />
                <div className="text-[11px] text-[var(--ff-text-muted)] text-center">
                  Zero Firestore quota used · <span className="font-mono">{payloadBytes} bytes</span>
                </div>
                <ThemeButton variant="secondary" size="sm" onClick={handleCopy}>
                  {copied ? <Check className="w-3.5 h-3.5 text-emerald-700 dark:text-emerald-300" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{copied ? 'Copied Beam Code' : 'Copy ffbeam:// Code'}</span>
                </ThemeButton>
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <textarea
              value={rawInput}
              onChange={(e) => setRawInput(e.target.value)}
              rows={4}
              placeholder="Paste scanned ffbeam://v1:... payload here"
              className="w-full rounded-xl p-3 text-xs ff-input border border-[var(--ff-border-color)] text-[var(--ff-text-primary)] font-mono"
            />
            <ThemeButton variant="primary" size="sm" onClick={handleDecode}>
              Decode Beam Payload
            </ThemeButton>
            {decodeError && (
              <p className="text-xs text-rose-700 dark:text-rose-300 bg-rose-500/10 border border-rose-500/30 rounded-lg px-3 py-2">
                {decodeError}
              </p>
            )}
            {decoded && (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 space-y-2 text-xs">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-bold text-[var(--ff-text-primary)]">{decoded.title}</span>
                  <span className="font-mono text-[10px] uppercase text-emerald-700 dark:text-emerald-300">
                    {decoded.type}
                  </span>
                </div>
                <pre className="whitespace-pre-wrap font-mono text-[11px] text-[var(--ff-text-secondary)] max-h-40 overflow-y-auto">
                  {decoded.body}
                </pre>
                {onApplyDecoded && (
                  <ThemeButton
                    variant="primary"
                    size="sm"
                    onClick={() => {
                      onApplyDecoded(decoded);
                      onClose();
                    }}
                  >
                    Import Into Workspace
                  </ThemeButton>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </ThemeModal>
  );
};
