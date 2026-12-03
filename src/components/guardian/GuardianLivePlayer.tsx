import React, { useEffect, useRef, useState } from 'react';
import { Activity, Mic, MicOff, Monitor, ShieldAlert, Video, VideoOff } from 'lucide-react';
import {
  guardianLiveApi,
  type GuardianIceServerDto,
  type GuardianLiveSessionDto,
} from '../../lib/guardianLiveApi.ts';
import { ThemeBadge, ThemeButton, ThemeCard } from '../ui/ThemePrimitives.tsx';

interface GuardianLivePlayerProps {
  session: GuardianLiveSessionDto;
  iceServers: GuardianIceServerDto[];
  onSessionUpdated: (session: GuardianLiveSessionDto) => void;
  onEndSession: () => void;
}

function mapStatusLabel(status: GuardianLiveSessionDto['status'], isAudioMuted: boolean): string {
  switch (status) {
    case 'requested':
      return 'Waiting for Device Approval';
    case 'permission_required':
      return 'Permission Required';
    case 'rejected':
      return 'Rejected';
    case 'accepted':
    case 'connecting':
      return 'Connecting';
    case 'live':
      return isAudioMuted ? 'Muted' : 'Active';
    case 'capture_blocked':
      return 'Capture Blocked';
    case 'ended':
      return 'Ended';
    case 'expired':
      return 'Expired';
    case 'revoked':
      return 'Revoked';
    default:
      return 'Failed';
  }
}

export const GuardianLivePlayer: React.FC<GuardianLivePlayerProps> = ({
  session,
  iceServers,
  onSessionUpdated,
  onEndSession,
}) => {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const pcRef = useRef<RTCPeerConnection | null>(null);
  const seenSignalsRef = useRef<Set<string>>(new Set());
  const pendingIceRef = useRef<RTCIceCandidateInit[]>([]);
  const remoteDescSetRef = useRef(false);

  const isAudioSession = session.sessionType === 'microphone_audio';
  const [hasMediaTrack, setHasMediaTrack] = useState(false);
  const [viewerMuted, setViewerMuted] = useState(false);
  const [audioBlockedByBrowser, setAudioBlockedByBrowser] = useState(false);
  const [iceState, setIceState] = useState<string>('new');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (audioRef.current) {
      audioRef.current.muted = viewerMuted;
    }
  }, [viewerMuted]);

  const attemptAudioPlay = () => {
    const el = audioRef.current;
    if (!el) return;
    el.muted = viewerMuted;
    const playPromise = el.play();
    if (playPromise && typeof playPromise.then === 'function') {
      playPromise
        .then(() => setAudioBlockedByBrowser(false))
        .catch(() => setAudioBlockedByBrowser(true));
    }
  };

  useEffect(() => {
    if (session.status !== 'live' && session.status !== 'connecting') {
      setElapsedSec(0);
      return;
    }
    const startMs = Date.parse(session.connectedAt || session.acceptedAt || session.requestedAt) || Date.now();
    const timer = window.setInterval(() => {
      setElapsedSec(Math.max(0, Math.floor((Date.now() - startMs) / 1000)));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [session.status, session.connectedAt, session.acceptedAt, session.requestedAt]);

  useEffect(() => {
    let cancelled = false;
    seenSignalsRef.current = new Set();
    pendingIceRef.current = [];
    remoteDescSetRef.current = false;
    setHasMediaTrack(false);
    setErrorMsg(null);

    if (typeof RTCPeerConnection === 'undefined') {
      setErrorMsg('WebRTC is not supported in this browser.');
      return;
    }

    const pc = new RTCPeerConnection({ iceServers: iceServers as RTCIceServer[] });
    pcRef.current = pc;

    pc.ontrack = (ev) => {
      const stream = ev.streams?.[0] || new MediaStream([ev.track]);
      if (isAudioSession || ev.track.kind === 'audio') {
        if (audioRef.current) {
          audioRef.current.srcObject = stream;
          audioRef.current.muted = viewerMuted;
          attemptAudioPlay();
        }
      } else if (videoRef.current) {
        videoRef.current.srcObject = stream;
      }
      setHasMediaTrack(true);
    };

    pc.onicecandidate = (ev) => {
      if (ev.candidate && !cancelled) {
        void guardianLiveApi
          .sendSignal(session.sessionId, {
            kind: 'ice_candidate',
            payload: JSON.stringify({
              candidate: ev.candidate.candidate,
              sdpMid: ev.candidate.sdpMid ?? '0',
              sdpMLineIndex: ev.candidate.sdpMLineIndex ?? 0,
            }),
          })
          .catch(() => undefined);
      }
    };

    pc.onconnectionstatechange = () => {
      if (cancelled) return;
      setIceState(pc.connectionState);
      if (pc.connectionState === 'connected') {
        void guardianLiveApi.heartbeat(session.sessionId, true).catch(() => undefined);
      } else if (pc.connectionState === 'failed') {
        setErrorMsg('WebRTC connection failed. Check network/TURN availability.');
      }
    };

    const pollTimer = window.setInterval(async () => {
      if (cancelled) return;
      try {
        const res = await guardianLiveApi.getSession(session.sessionId);
        if (cancelled) return;
        onSessionUpdated(res.session);

        if (
          res.session.status === 'ended' ||
          res.session.status === 'rejected' ||
          res.session.status === 'expired' ||
          res.session.status === 'revoked' ||
          res.session.status === 'permission_required' ||
          res.session.status === 'capture_blocked' ||
          res.session.status === 'failed'
        ) {
          return;
        }

        for (const sig of res.session.signals) {
          if (sig.senderRole !== 'device' || seenSignalsRef.current.has(sig.id)) continue;
          seenSignalsRef.current.add(sig.id);

          const parsed = JSON.parse(sig.payload);
          if (sig.kind === 'offer' && parsed.sdp) {
            await pc.setRemoteDescription({ type: 'offer', sdp: parsed.sdp });
            remoteDescSetRef.current = true;
            for (const c of pendingIceRef.current) {
              await pc.addIceCandidate(c);
            }
            pendingIceRef.current = [];
            const answer = await pc.createAnswer();
            await pc.setLocalDescription(answer);
            await guardianLiveApi.sendSignal(session.sessionId, {
              kind: 'answer',
              payload: JSON.stringify({ type: 'answer', sdp: answer.sdp }),
            });
          } else if (sig.kind === 'ice_candidate' && parsed.candidate) {
            const candidateInit: RTCIceCandidateInit = {
              candidate: parsed.candidate,
              sdpMid: parsed.sdpMid ?? '0',
              sdpMLineIndex: parsed.sdpMLineIndex ?? 0,
            };
            if (remoteDescSetRef.current) {
              await pc.addIceCandidate(candidateInit);
            } else {
              pendingIceRef.current.push(candidateInit);
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          setErrorMsg(err instanceof Error ? err.message : 'Signaling error');
        }
      }
    }, 2000);

    return () => {
      cancelled = true;
      window.clearInterval(pollTimer);
      try {
        pc.close();
      } catch {}
      pcRef.current = null;
      if (videoRef.current) videoRef.current.srcObject = null;
      if (audioRef.current) audioRef.current.srcObject = null;
    };
  }, [session.sessionId]);

  const mins = Math.floor(elapsedSec / 60);
  const secs = elapsedSec % 60;
  const durationStr = `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;

  const isTerminated =
    session.status === 'ended' ||
    session.status === 'rejected' ||
    session.status === 'expired' ||
    session.status === 'revoked' ||
    session.status === 'permission_required' ||
    session.status === 'capture_blocked' ||
    session.status === 'failed';

  const statusText = mapStatusLabel(session.status, isAudioSession && viewerMuted);

  return (
    <ThemeCard variant="elevated" className="p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          {isAudioSession ? (
            viewerMuted ? <MicOff className="w-5 h-5 text-amber-400" /> : <Mic className="w-5 h-5 text-emerald-400" />
          ) : session.sessionType === 'screen_share' ? (
            <Monitor className="w-5 h-5 text-emerald-400" />
          ) : (
            <Video className="w-5 h-5 text-emerald-400" />
          )}
          <div>
            <h3 className="text-sm font-bold text-[var(--ff-text-primary)]">
              {isAudioSession
                ? 'Live Microphone'
                : session.sessionType === 'screen_share'
                  ? 'Live Screen Share'
                  : 'Live Camera View'}{' '}
              — {session.deviceNickname}
            </h3>
            <p className="text-[11px] text-[var(--ff-text-muted)]">
              Session {session.sessionId} · Duration {durationStr} · WebRTC {iceState}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          <ThemeBadge tone={session.status === 'live' ? (isAudioSession && viewerMuted ? 'warning' : 'success') : isTerminated ? 'danger' : 'warning'}>
            {statusText}
          </ThemeBadge>
          {isAudioSession && !isTerminated && (
            <ThemeButton size="sm" variant="secondary" onClick={() => setViewerMuted((m) => !m)}>
              {viewerMuted ? 'Unmute' : 'Mute'}
            </ThemeButton>
          )}
          {!isTerminated && (
            <ThemeButton size="sm" variant="danger" onClick={onEndSession}>
              {isAudioSession ? 'End Audio Session' : 'End Session'}
            </ThemeButton>
          )}
        </div>
      </div>

      {errorMsg && (
        <div className="rounded-xl border border-rose-500/40 bg-rose-500/10 p-3 text-xs text-rose-300 flex items-center gap-2">
          <ShieldAlert className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* Always keep audio element mounted so any incoming WebRTC audio track can play */}
      <audio ref={audioRef} autoPlay playsInline className="hidden" />

      {audioBlockedByBrowser && !viewerMuted && !isTerminated && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-3 text-xs text-amber-200 flex items-center justify-between gap-3">
          <span>Browser autoplay blocked audio playback. Click to start hearing live microphone audio.</span>
          <ThemeButton size="sm" variant="primary" onClick={attemptAudioPlay}>
            Enable Audio
          </ThemeButton>
        </div>
      )}

      {isAudioSession ? (
        <div className="rounded-xl border border-[var(--ff-border-subtle)] bg-black/50 p-5 text-center space-y-2">
          {hasMediaTrack && !isTerminated ? (
            <>
              <Mic className={`w-8 h-8 mx-auto ${viewerMuted ? 'text-amber-400' : 'text-emerald-400 animate-pulse'}`} />
              <p className="text-sm font-semibold text-[var(--ff-text-primary)]">
                {viewerMuted ? 'Microphone Stream Muted (Viewer)' : 'Live Microphone Audio Active'}
              </p>
              <p className="text-xs text-[var(--ff-text-muted)]">
                Encrypted WebRTC audio-only stream (DTLS-SRTP). Zero audio is recorded or stored.
              </p>
            </>
          ) : (
            <>
              <Activity className="w-8 h-8 mx-auto text-amber-400" />
              <p className="text-sm font-semibold text-[var(--ff-text-primary)]">{statusText}</p>
              <p className="text-xs text-[var(--ff-text-muted)]">
                {isTerminated
                  ? `Reason: ${session.terminationReason || 'closed'}`
                  : 'Waiting for explicit microphone approval and WebRTC audio track from Android device.'}
              </p>
            </>
          )}
        </div>
      ) : (
        <div className="relative overflow-hidden rounded-xl border border-[var(--ff-border-subtle)] bg-black/80 min-h-[260px] flex items-center justify-center">
          <video
            ref={videoRef}
            autoPlay
            playsInline
            muted
            className={`w-full max-h-[520px] object-contain ${hasMediaTrack ? 'block' : 'hidden'}`}
          />

          {!hasMediaTrack && (
            <div className="p-6 text-center space-y-2">
              {isTerminated ? (
                <>
                  <VideoOff className="w-8 h-8 mx-auto text-rose-400" />
                  <p className="text-sm font-semibold text-[var(--ff-text-primary)]">{statusText}</p>
                  <p className="text-xs text-[var(--ff-text-muted)]">
                    Reason: {session.terminationReason || 'closed'}
                  </p>
                </>
              ) : (
                <>
                  <Activity className="w-8 h-8 mx-auto text-amber-400 animate-pulse" />
                  <p className="text-sm font-semibold text-[var(--ff-text-primary)]">
                    {session.status === 'requested'
                      ? 'Waiting for explicit approval on Android device...'
                      : 'Negotiating encrypted WebRTC video stream...'}
                  </p>
                  <p className="text-xs text-[var(--ff-text-muted)]">
                    No video is displayed until the Android companion grants permission and sends a real WebRTC track.
                  </p>
                </>
              )}
            </div>
          )}
        </div>
      )}
    </ThemeCard>
  );
};
