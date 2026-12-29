'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  Bot,
  PhoneOff,
  Radio,
  Sparkles,
  Volume2,
  Shield,
  MonitorUp,
  MonitorOff,
  Pin,
  PinOff,
  Activity,
  AlertTriangle,
  X,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { StaticMiko } from '@/components/miko/StaticMiko';
import { detectWakePhrase } from '@/features/miko/wakeWord';
import { toSpeechRecognitionLang } from '@/lib/i18n/languages';
import { sfx } from '@/features/miko/sfx';
import { speechQueue } from '@/features/miko/speechQueue';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';
import {
  formatMediaError,
  queryMediaPermissions,
  useSpeakingDetector,
  type MediaPermissionSnapshot,
} from './roomAvUtils';
import type { MikoAnimationState } from '@/lib/contracts/entities';

function buildIceServers(): RTCIceServer[] {
  const servers: RTCIceServer[] = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun2.l.google.com:19302' },
    { urls: 'stun:global.stun.twilio.com:3478' },
  ];
  const turnUrl = process.env.NEXT_PUBLIC_TURN_URL?.trim();
  const turnUser = process.env.NEXT_PUBLIC_TURN_USERNAME?.trim();
  const turnCred = process.env.NEXT_PUBLIC_TURN_CREDENTIAL?.trim();
  if (turnUrl) {
    servers.push({
      urls: turnUrl.split(',').map((u) => u.trim()).filter(Boolean),
      ...(turnUser ? { username: turnUser } : {}),
      ...(turnCred ? { credential: turnCred } : {}),
    });
  } else {
    // Public OpenRelay TURN fallback so Wi-Fi <-> Mobile Hotspot (CGNAT / symmetric NAT) connects out of the box!
    servers.push(
      {
        urls: 'turn:openrelay.metered.ca:80',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turn:openrelay.metered.ca:443',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      },
      {
        urls: 'turn:openrelay.metered.ca:443?transport=tcp',
        username: 'openrelayproject',
        credential: 'openrelayproject',
      }
    );
  }
  return servers;
}

export const SARVAM_ROOM_VOICES = [
  { id: 'priya', label: 'Priya • Warm EN (v3)' },
  { id: 'simran_en_edtech_bot', label: 'Simran • Tutor (v4)' },
  { id: 'kavya', label: 'Kavya • Telugu/EN (v3)' },
  { id: 'ritu', label: 'Ritu • Crisp EN (v3)' },
  { id: 'shubh', label: 'Shubh • Studio Male (v3)' },
] as const;

interface RemotePeerTile {
  peerId: string;
  alias: string;
  stream: MediaStream | null;
  hasVideo: boolean;
  hasAudio: boolean;
  isScreenSharing?: boolean;
  connState?: RTCPeerConnectionState;
  iceState?: RTCIceConnectionState;
}

interface SpeechRecEventLike {
  resultIndex: number;
  results: ArrayLike<{
    isFinal: boolean;
    0: { transcript: string };
  }>;
}

interface SpeechRecLike {
  lang: string;
  continuous: boolean;
  interimResults: boolean;
  onresult: ((ev: SpeechRecEventLike) => void) | null;
  onerror: ((ev: { error?: string }) => void) | null;
  onend: (() => void) | null;
  start: () => void;
  stop: () => void;
}

type RtcSignalPayload =
  | {
      sigId?: string;
      type: 'HELLO';
      roomId: string;
      from: string;
      alias: string;
      hasVideo: boolean;
      hasAudio: boolean;
      isScreenSharing?: boolean;
    }
  | { sigId?: string; type: 'BYE'; roomId: string; from: string }
  | {
      sigId?: string;
      type: 'OFFER';
      roomId: string;
      from: string;
      to: string;
      alias: string;
      hasVideo?: boolean;
      hasAudio?: boolean;
      isScreenSharing?: boolean;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      sigId?: string;
      type: 'ANSWER';
      roomId: string;
      from: string;
      to: string;
      alias?: string;
      hasVideo?: boolean;
      hasAudio?: boolean;
      isScreenSharing?: boolean;
      sdp: RTCSessionDescriptionInit;
    }
  | {
      sigId?: string;
      type: 'ICE';
      roomId: string;
      from: string;
      to: string;
      candidate: RTCIceCandidateInit;
    }
  | {
      sigId?: string;
      type: 'MODERATE';
      roomId: string;
      from: string;
      to: string;
      targetKind: 'video' | 'audio' | 'both';
    };

function RemoteVideoCard({
  peer,
  isHost,
  isPinned,
  onTogglePin,
  onModerate,
}: {
  peer: RemotePeerTile;
  isHost: boolean;
  isPinned: boolean;
  onTogglePin: () => void;
  onModerate: (peerId: string, alias: string, kind: 'video' | 'audio') => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [liveVideoReady, setLiveVideoReady] = useState(false);
  const isSpeaking = useSpeakingDetector(peer.stream, peer.hasAudio);

  useEffect(() => {
    const vEl = videoRef.current;
    const aEl = audioRef.current;
    const stream = peer.stream;

    if (!stream) {
      if (vEl) vEl.srcObject = null;
      if (aEl) aEl.srcObject = null;
      queueMicrotask(() => setLiveVideoReady(false));
      return;
    }

    // Separate video-only and audio-only streams so muted/hidden video never blocks remote audio!
    const videoTracks = stream.getVideoTracks().filter((t) => t.readyState === 'live');
    const audioTracks = stream.getAudioTracks().filter((t) => t.readyState === 'live');

    if (vEl) {
      vEl.srcObject = videoTracks.length > 0 ? new MediaStream(videoTracks) : null;
      if (videoTracks.length > 0) {
        vEl.play().catch(() => undefined);
      }
    }

    if (aEl) {
      aEl.srcObject = audioTracks.length > 0 ? new MediaStream(audioTracks) : null;
      if (audioTracks.length > 0) {
        aEl.muted = false;
        aEl.volume = 1;
        aEl.play().catch(() => undefined);
      }
    }

    const checkVideo = () => {
      const hasLive = videoTracks.some((t) => t.readyState === 'live' && !t.muted);
      setLiveVideoReady(hasLive);
    };
    checkVideo();
    videoTracks.forEach((t) => {
      t.addEventListener('unmute', checkVideo);
      t.addEventListener('mute', checkVideo);
      t.addEventListener('ended', checkVideo);
    });

    return () => {
      videoTracks.forEach((t) => {
        t.removeEventListener('unmute', checkVideo);
        t.removeEventListener('mute', checkVideo);
        t.removeEventListener('ended', checkVideo);
      });
    };
  }, [peer.stream, peer.hasVideo, peer.hasAudio, peer.isScreenSharing]);

  const showVideo = Boolean(
    (peer.hasVideo || peer.isScreenSharing) &&
      (liveVideoReady || (peer.stream?.getVideoTracks().some((t) => t.readyState === 'live') ?? false))
  );

  const audioCount = peer.stream?.getAudioTracks().filter((t) => t.readyState === 'live').length ?? 0;
  const videoCount = peer.stream?.getVideoTracks().filter((t) => t.readyState === 'live').length ?? 0;

  return (
    <div
      className={`relative rounded-[10px] bg-[#08090A] border overflow-hidden aspect-video flex items-center justify-center transition-shadow ${
        isSpeaking
          ? 'border-[#3FB950] shadow-[0_0_0_2px_rgba(63,185,80,0.45)]'
          : showVideo
            ? 'border-[#27A644]/45'
            : 'border-[#23252A]'
      } ${isPinned ? 'col-span-full max-h-[420px]' : ''}`}
    >
      {/* Dedicated always-mounted audio element so remote mic ALWAYS plays cleanly */}
      <audio ref={audioRef} autoPlay playsInline className="sr-only" />

      <video
        ref={videoRef}
        muted
        autoPlay
        playsInline
        className={`absolute inset-0 w-full h-full transition-opacity duration-200 ${
          peer.isScreenSharing ? 'object-contain scale-x-100 bg-[#050608]' : 'object-cover scale-x-[-1]'
        } ${showVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
      />

      {!showVideo && (
        <div className="relative z-10 flex flex-col items-center gap-1.5 text-xs text-[#8A8F98]">
          <div
            className={`w-11 h-11 rounded-full bg-[#141516] border flex items-center justify-center text-base font-heading font-semibold text-[#D0D6E0] ${
              isSpeaking ? 'border-[#3FB950] ring-2 ring-[#3FB950]/40' : 'border-[#23252A]'
            }`}
          >
            {peer.alias.slice(0, 1).toUpperCase()}
          </div>
          <span>{peer.alias}</span>
        </div>
      )}

      {/* Top-Left: Visible ICE state + live A/V track count badge (plus Screen badge if sharing) */}
      <div className="absolute top-2 left-2 z-20 flex flex-wrap items-center gap-1 pointer-events-none">
        {peer.isScreenSharing && (
          <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#5865F2]/85 text-[10px] font-medium text-white">
            <MonitorUp className="w-3 h-3" />
            Screen
          </span>
        )}
        <span
          className={`px-1.5 py-0.5 rounded bg-[#08090A]/85 border border-[#23252A] font-mono text-[9px] ${
            peer.iceState === 'connected' || peer.iceState === 'completed'
              ? 'text-[#3FB950]'
              : peer.iceState === 'failed' || peer.iceState === 'disconnected'
                ? 'text-[#FF7B72]'
                : 'text-[#E3B341]'
          }`}
        >
          ICE: {peer.iceState ?? 'new'} | Tracks: {audioCount}A/{videoCount}V
        </span>
      </div>

      {/* Top-Right: Pin / Spotlight + Host Moderation Controls */}
      <div className="absolute top-2 right-2 z-20 flex items-center gap-1">
        <button
          type="button"
          onClick={onTogglePin}
          title={isPinned ? 'Unpin tile' : `Spotlight ${peer.alias}`}
          className="px-1.5 py-1 rounded bg-[#08090A]/85 hover:bg-[#1E2025] border border-[#23252A] text-[10px] text-[#D0D6E0] inline-flex items-center cursor-pointer transition"
        >
          {isPinned ? <PinOff className="w-3 h-3 text-[#3FB950]" /> : <Pin className="w-3 h-3" />}
        </button>
        {isHost && peer.hasVideo && (
          <button
            type="button"
            onClick={() => onModerate(peer.peerId, peer.alias, 'video')}
            title={`Turn off ${peer.alias}'s camera`}
            className="px-1.5 py-1 rounded bg-[#08090A]/85 hover:bg-[#FF7B72]/25 border border-[#23252A] hover:border-[#FF7B72]/60 text-[10px] text-[#F7F8F8] inline-flex items-center gap-1 cursor-pointer transition"
          >
            <VideoOff className="w-3 h-3 text-[#FF7B72]" />
          </button>
        )}
        {isHost && peer.hasAudio && (
          <button
            type="button"
            onClick={() => onModerate(peer.peerId, peer.alias, 'audio')}
            title={`Mute ${peer.alias}'s microphone`}
            className="px-1.5 py-1 rounded bg-[#08090A]/85 hover:bg-[#FF7B72]/25 border border-[#23252A] hover:border-[#FF7B72]/60 text-[10px] text-[#F7F8F8] inline-flex items-center gap-1 cursor-pointer transition"
          >
            <MicOff className="w-3 h-3 text-[#FF7B72]" />
          </button>
        )}
      </div>

      <div className="absolute bottom-2 left-2 right-2 z-20 flex items-center justify-between gap-2 pointer-events-none">
        <span className="px-2 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[11px] font-medium text-[#F7F8F8] truncate inline-flex items-center gap-1.5">
          {isSpeaking && <span className="w-1.5 h-1.5 rounded-full bg-[#3FB950] animate-pulse shrink-0" />}
          {peer.alias}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[10px] text-[#27A644] inline-flex items-center gap-1">
          {peer.hasAudio ? (
            <Mic className={`w-3 h-3 ${isSpeaking ? 'text-[#3FB950]' : 'text-[#27A644]'}`} />
          ) : (
            <MicOff className="w-3 h-3 text-[#8A8F98]" />
          )}
        </span>
      </div>
    </div>
  );
}

export function RoomVideoStage({
  roomId,
  selfAlias,
  isHost = false,
  onModerationNotice,
  mikoName = 'MIKO',
  language = 'en-IN',
  mikoSpeaking,
  mikoThinking,
  mikoLastLine,
  selectedVoice = 'priya',
  onSelectVoice,
  members,
  onDiscussionUtterance,
  onAskMikoTrigger,
}: {
  roomId: string;
  selfAlias: string;
  isHost?: boolean;
  onModerationNotice?: (message: string) => void;
  mikoName?: string;
  language?: string;
  mikoSpeaking: boolean;
  mikoThinking: boolean;
  mikoLastLine?: string | null;
  selectedVoice?: string;
  onSelectVoice?: (voiceId: string) => void;
  members: Array<{ id: string; alias: string; isSelf: boolean; status?: string }>;
  onDiscussionUtterance: (utterance: string, directOrQuestion: boolean) => void;
  onAskMikoTrigger: (promptText: string) => void;
}) {
  const [camOn, setCamOn] = useState(false);
  const [micOn, setMicOn] = useState(false);
  const [screenSharing, setScreenSharing] = useState(false);
  const [aiDiscussOn, setAiDiscussOn] = useState(false);
  const [mediaNote, setMediaNote] = useState<string>('Opt-in Discord Stage: click Live Cam, Audio, or Share Screen to connect across browsers.');
  const [mediaError, setMediaError] = useState<string | null>(null);
  const [overheardText, setOverheardText] = useState<string | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerTile[]>([]);
  const [pinnedTileId, setPinnedTileId] = useState<string | null>(null);
  const [diagnosticsOpen, setDiagnosticsOpen] = useState(false);
  const [permSnap, setPermSnap] = useState<MediaPermissionSnapshot | null>(null);
  const [realtimeStatus, setRealtimeStatus] = useState<'connecting' | 'connected' | 'offline'>('connecting');
  const [turnActive, setTurnActive] = useState(true);
  const [localStreamState, setLocalStreamState] = useState<MediaStream | null>(null);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peerIdRef = useRef<string>('');
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const iceServersRef = useRef<RTCIceServer[]>(buildIceServers());
  const iceRetryTimersRef = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const remoteStreamsRef = useRef<Map<string, MediaStream>>(new Map());
  const remoteMetaRef = useRef<Map<string, { alias: string; hasVideo: boolean; hasAudio: boolean; isScreenSharing?: boolean }>>(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const makingOfferRef = useRef<Set<string>>(new Set());
  const seenSignalIdsRef = useRef<Set<string>>(new Set());
  const sinceSeqRef = useRef<number>(0);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const supaChannelRef = useRef<{ send: (msg: { type: 'broadcast'; event: string; payload: RtcSignalPayload }) => Promise<unknown> } | null>(null);
  const camOnRef = useRef(camOn);
  const micOnRef = useRef(micOn);
  const screenSharingRef = useRef(screenSharing);
  const selfAliasRef = useRef(selfAlias);
  const onUtteranceRef = useRef(onDiscussionUtterance);
  const onModerationNoticeRef = useRef(onModerationNotice);
  const echoCooldownUntilRef = useRef<number>(0);
  const localSpeaking = useSpeakingDetector(localStreamState, micOn);

  useEffect(() => {
    camOnRef.current = camOn;
    micOnRef.current = micOn;
    screenSharingRef.current = screenSharing;
    selfAliasRef.current = selfAlias;
  }, [camOn, micOn, screenSharing, selfAlias]);

  useEffect(() => {
    onUtteranceRef.current = onDiscussionUtterance;
  }, [onDiscussionUtterance]);

  useEffect(() => {
    onModerationNoticeRef.current = onModerationNotice;
  }, [onModerationNotice]);

  useEffect(() => {
    if (!mikoSpeaking) {
      // Brief acoustic cooldown after speaker playback ends so speakers don't self-trigger SpeechRecognition
      echoCooldownUntilRef.current = Date.now() + 650;
    }
  }, [mikoSpeaking]);

  const sendSignal = useCallback((payload: RtcSignalPayload) => {
    if (!payload.from) return;
    const full: RtcSignalPayload = {
      ...payload,
      sigId: payload.sigId ?? `sig-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    };
    try {
      bcRef.current?.postMessage(full);
    } catch {
      // ignore BroadcastChannel error
    }
    try {
      if (supaChannelRef.current) {
        void supaChannelRef.current.send({
          type: 'broadcast',
          event: 'rtc',
          payload: full,
        });
      }
    } catch {
      // ignore Realtime error
    }
    void fetch('/api/rooms/rtc', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(full),
      keepalive: full.type === 'BYE',
    }).catch(() => undefined);
  }, []);

  const stopLocalMedia = useCallback(() => {
    if (localStreamRef.current) {
      localStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      localStreamRef.current = null;
    }
    setLocalStreamState(null);
    if (!screenStreamRef.current && localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
  }, []);

  const stopScreenShareTracks = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => {
        try {
          t.onended = null;
          t.stop();
        } catch {
          // ignore
        }
      });
      screenStreamRef.current = null;
    }
  }, []);

  const getComposedOutgoingStream = useCallback((): MediaStream | null => {
    const tracks: MediaStreamTrack[] = [];
    const screenVideo = screenStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live');
    const camVideo = localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live');
    const micAudio = localStreamRef.current?.getAudioTracks().find((t) => t.readyState === 'live');
    if (screenVideo) tracks.push(screenVideo);
    else if (camVideo) tracks.push(camVideo);
    if (micAudio) tracks.push(micAudio);
    return tracks.length > 0 ? new MediaStream(tracks) : null;
  }, []);

  const closeAllPcs = useCallback(() => {
    iceRetryTimersRef.current.forEach((t) => clearTimeout(t));
    iceRetryTimersRef.current.clear();
    pcsRef.current.forEach((pc) => {
      try {
        pc.close();
      } catch {
        // ignore
      }
    });
    pcsRef.current.clear();
    remoteStreamsRef.current.clear();
    remoteMetaRef.current.clear();
    pendingIceRef.current.clear();
    makingOfferRef.current.clear();
    setRemotePeers([]);
  }, []);

  const attachLocalTracksToPc = useCallback(
    async (pc: RTCPeerConnection, stream: MediaStream | null, ensureRecvTransceivers: boolean) => {
      for (const kind of ['video', 'audio'] as const) {
        const track = stream?.getTracks().find((t) => t.kind === kind && t.readyState === 'live') ?? null;
        const sender = pc.getSenders().find((s) => s.track?.kind === kind);
        const transceiver = pc
          .getTransceivers()
          .find((t) => t.receiver.track?.kind === kind || t.sender.track?.kind === kind);

        if (transceiver) {
          try {
            await transceiver.sender.replaceTrack(track);
            transceiver.direction = track ? 'sendrecv' : 'recvonly';
          } catch (err) {
            console.error(`[RTC] replaceTrack(${kind}) failed:`, err);
            if (track && stream && !sender) {
              try {
                pc.addTrack(track, stream);
              } catch (addErr) {
                console.error(`[RTC] addTrack(${kind}) fallback failed:`, addErr);
              }
            }
          }
        } else if (track && stream) {
          try {
            pc.addTrack(track, stream);
          } catch (err) {
            console.error(`[RTC] addTrack(${kind}) failed:`, err);
          }
        } else if (ensureRecvTransceivers) {
          pc.addTransceiver(kind, { direction: 'recvonly' });
        }
      }
    },
    []
  );

  const flushPendingIce = useCallback(async (remoteId: string, pc: RTCPeerConnection) => {
    const queued = pendingIceRef.current.get(remoteId);
    if (!queued?.length) return;
    pendingIceRef.current.delete(remoteId);
    for (const candidate of queued) {
      try {
        await pc.addIceCandidate(new RTCIceCandidate(candidate));
      } catch (err) {
        console.error(`[RTC] addIceCandidate (flushed) failed for ${remoteId}:`, err);
      }
    }
  }, []);

  const createPeerConn = useCallback(
    (remoteId: string, remoteAlias: string, hasVideo: boolean, hasAudio: boolean) => {
      const existing = pcsRef.current.get(remoteId);
      if (existing) return existing;

      remoteMetaRef.current.set(remoteId, { alias: remoteAlias, hasVideo, hasAudio });

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 6,
        bundlePolicy: 'max-bundle',
        rtcpMuxPolicy: 'require',
      });

      const scheduleIceRecovery = (reason: string) => {
        if (iceRetryTimersRef.current.has(remoteId)) return;
        const timer = setTimeout(() => {
          iceRetryTimersRef.current.delete(remoteId);
          const curPc = pcsRef.current.get(remoteId);
          if (!curPc || curPc.connectionState === 'connected' || curPc.connectionState === 'closed') return;
          if (curPc.iceConnectionState === 'connected' || curPc.iceConnectionState === 'completed') return;
          console.warn(`[RTC] Auto-recovering ICE for ${remoteId} (${reason})`);
          try {
            curPc.restartIce();
            if (curPc.signalingState === 'stable') {
              void curPc
                .createOffer({ iceRestart: true })
                .then(async (offer) => {
                  await curPc.setLocalDescription(offer);
                  sendSignal({
                    type: 'OFFER',
                    roomId,
                    from: peerIdRef.current,
                    to: remoteId,
                    alias: selfAliasRef.current,
                    hasVideo: camOnRef.current,
                    hasAudio: micOnRef.current,
                    isScreenSharing: screenSharingRef.current,
                    sdp: offer,
                  });
                })
                .catch((err) => console.error(`[RTC] ICE restart offer failed for ${remoteId}:`, err));
            }
          } catch (err) {
            console.error(`[RTC] restartIce failed for ${remoteId}:`, err);
          }
        }, reason === 'failed' ? 600 : 2800);
        iceRetryTimersRef.current.set(remoteId, timer);
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        const iceSt = pc.iceConnectionState;
        setRemotePeers((prev) =>
          prev.map((p) => (p.peerId === remoteId ? { ...p, connState: st, iceState: iceSt } : p))
        );
        if (st === 'connected') {
          const t = iceRetryTimersRef.current.get(remoteId);
          if (t) {
            clearTimeout(t);
            iceRetryTimersRef.current.delete(remoteId);
          }
        } else if (st === 'failed' || st === 'disconnected') {
          scheduleIceRecovery(st);
        }
      };

      pc.oniceconnectionstatechange = () => {
        const iceSt = pc.iceConnectionState;
        setRemotePeers((prev) =>
          prev.map((p) => (p.peerId === remoteId ? { ...p, iceState: iceSt } : p))
        );
        if (iceSt === 'failed' || iceSt === 'disconnected') {
          scheduleIceRecovery(iceSt);
        }
      };

      pc.onicecandidate = (ev) => {
        if (ev.candidate) {
          sendSignal({
            type: 'ICE',
            roomId,
            from: peerIdRef.current,
            to: remoteId,
            candidate: ev.candidate.toJSON(),
          });
        }
      };

      pc.ontrack = (ev) => {
        const incomingStream = ev.streams[0] ?? new MediaStream([ev.track]);
        const existingStream = remoteStreamsRef.current.get(remoteId);
        const mergedTracks: MediaStreamTrack[] = [];
        const seenIds = new Set<string>();
        const pushUnique = (t: MediaStreamTrack) => {
          if (t.readyState === 'live' && !seenIds.has(t.id)) {
            seenIds.add(t.id);
            mergedTracks.push(t);
          }
        };
        existingStream?.getTracks().forEach(pushUnique);
        incomingStream.getTracks().forEach(pushUnique);
        pushUnique(ev.track);

        const boundStream = new MediaStream(mergedTracks);
        remoteStreamsRef.current.set(remoteId, boundStream);

        const meta = remoteMetaRef.current.get(remoteId);
        const itemAlias = meta?.alias || remoteAlias;
        const itemHasVideo = meta?.hasVideo ?? (ev.track.kind === 'video' ? true : hasVideo);
        const itemHasAudio = meta?.hasAudio ?? (ev.track.kind === 'audio' ? true : hasAudio);

        setRemotePeers((prev) => {
          const idx = prev.findIndex((p) => p.peerId === remoteId);
          const prevItem = idx >= 0 ? prev[idx] : null;
          const item: RemotePeerTile = {
            peerId: remoteId,
            alias: itemAlias,
            stream: boundStream,
            hasVideo: ev.track.kind === 'video' ? (meta?.hasVideo ?? true) : (prevItem?.hasVideo ?? itemHasVideo),
            hasAudio: ev.track.kind === 'audio' ? (meta?.hasAudio ?? true) : (prevItem?.hasAudio ?? itemHasAudio),
            isScreenSharing: meta?.isScreenSharing ?? prevItem?.isScreenSharing,
            connState: pc.connectionState,
            iceState: pc.iceConnectionState,
          };
          if (idx >= 0) {
            const next = [...prev];
            next[idx] = item;
            return next;
          }
          return [...prev, item];
        });
      };

      pcsRef.current.set(remoteId, pc);
      return pc;
    },
    [roomId, sendSignal]
  );

  const sendOfferToPeer = useCallback(
    async (remoteId: string) => {
      const meta = remoteMetaRef.current.get(remoteId) ?? {
        alias: 'Scholar',
        hasVideo: false,
        hasAudio: false,
      };
      const pc = createPeerConn(remoteId, meta.alias, meta.hasVideo, meta.hasAudio);
      if (pc.signalingState !== 'stable' || makingOfferRef.current.has(remoteId)) return;

      makingOfferRef.current.add(remoteId);
      try {
        await attachLocalTracksToPc(pc, getComposedOutgoingStream(), true);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSignal({
          type: 'OFFER',
          roomId,
          from: peerIdRef.current,
          to: remoteId,
          alias: selfAliasRef.current,
          hasVideo: camOnRef.current,
          hasAudio: micOnRef.current,
          isScreenSharing: screenSharingRef.current,
          sdp: offer,
        });
      } catch (err) {
        console.error(`[RTC] sendOfferToPeer / setLocalDescription failed for ${remoteId}:`, err);
      } finally {
        makingOfferRef.current.delete(remoteId);
      }
    },
    [attachLocalTracksToPc, createPeerConn, getComposedOutgoingStream, roomId, sendSignal]
  );

  const stopScreenShare = useCallback(async () => {
    stopScreenShareTracks();
    screenSharingRef.current = false;
    setScreenSharing(false);
    const composed = getComposedOutgoingStream();
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = localStreamRef.current?.getVideoTracks().length
        ? new MediaStream(localStreamRef.current.getVideoTracks())
        : null;
      if (localVideoRef.current.srcObject) {
        localVideoRef.current.play().catch(() => undefined);
      }
    }
    for (const [remoteId, pc] of pcsRef.current.entries()) {
      await attachLocalTracksToPc(pc, composed, false);
      await sendOfferToPeer(remoteId);
    }
    sendSignal({
      type: 'HELLO',
      roomId,
      from: peerIdRef.current,
      alias: selfAliasRef.current,
      hasVideo: camOnRef.current,
      hasAudio: micOnRef.current,
      isScreenSharing: false,
    });
    setMediaNote(camOnRef.current ? 'Stopped screen share — camera restored.' : 'Stopped screen share.');
  }, [attachLocalTracksToPc, getComposedOutgoingStream, roomId, sendOfferToPeer, sendSignal, stopScreenShareTracks]);

  const toggleScreenShare = useCallback(async () => {
    setMediaError(null);
    if (screenSharingRef.current) {
      await stopScreenShare();
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaError('Screen sharing is not supported in this browser. Try Chrome, Edge, or Firefox on desktop.');
      return;
    }

    try {
      const displayStream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: true,
      });
      const screenTrack = displayStream.getVideoTracks()[0];
      if (!screenTrack) {
        displayStream.getTracks().forEach((t) => t.stop());
        return;
      }

      screenStreamRef.current = displayStream;
      screenSharingRef.current = true;
      setScreenSharing(true);

      // Update local preview immediately (un-mirrored!)
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = new MediaStream([screenTrack]);
        localVideoRef.current.play().catch(() => undefined);
      }

      // Handle browser's built-in "Stop sharing" button cleanly
      screenTrack.onended = () => {
        if (screenSharingRef.current) {
          void stopScreenShare();
        }
      };

      const composed = getComposedOutgoingStream();
      for (const [remoteId, pc] of pcsRef.current.entries()) {
        await attachLocalTracksToPc(pc, composed, false);
        await sendOfferToPeer(remoteId);
      }

      sendSignal({
        type: 'HELLO',
        roomId,
        from: peerIdRef.current,
        alias: selfAliasRef.current,
        hasVideo: camOnRef.current,
        hasAudio: micOnRef.current,
        isScreenSharing: true,
      });
      setMediaNote('Sharing your screen with everyone in the room.');
    } catch (err) {
      setMediaError(formatMediaError(err, 'screen'));
    }
  }, [attachLocalTracksToPc, getComposedOutgoingStream, roomId, sendOfferToPeer, sendSignal, stopScreenShare]);

  // Hydrate server-provided STUN + TURN credentials once on mount (works over mobile hotspots & strict NATs)
  useEffect(() => {
    let active = true;
    void fetch('/api/rooms/ice')
      .then((res) => (res.ok ? res.json() : null))
      .then((json: { ok?: boolean; data?: { iceServers?: RTCIceServer[] } } | null) => {
        if (active && json?.ok && Array.isArray(json.data?.iceServers) && json.data.iceServers.length > 0) {
          iceServersRef.current = json.data.iceServers;
          setTurnActive(
            json.data.iceServers.some((s) =>
              (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => u.startsWith('turn'))
            )
          );
        }
      })
      .catch(() => undefined);
    return () => {
      active = false;
    };
  }, []);

  // Refresh AV diagnostics permissions when drawer opens
  useEffect(() => {
    if (!diagnosticsOpen) return;
    let active = true;
    const load = () => {
      void queryMediaPermissions().then((snap) => {
        if (active) setPermSnap(snap);
      });
    };
    load();
    const id = setInterval(load, 2500);
    return () => {
      active = false;
      clearInterval(id);
    };
  }, [diagnosticsOpen]);

  // Sync local MediaStream tracks cleanly when Cam / Mic toggles change (never re-runs on alias changes!)
  useEffect(() => {
    let cancelled = false;
    async function acquire() {
      setMediaError(null);
      if (!camOn && !micOn) {
        stopLocalMedia();
        const composed = getComposedOutgoingStream();
        for (const [remoteId, pc] of pcsRef.current.entries()) {
          await attachLocalTracksToPc(pc, composed, false);
          if (pc.signalingState === 'stable') {
            void sendOfferToPeer(remoteId);
          }
        }
        if (peerIdRef.current) {
          sendSignal({
            type: 'HELLO',
            roomId,
            from: peerIdRef.current,
            alias: selfAliasRef.current,
            hasVideo: false,
            hasAudio: false,
            isScreenSharing: screenSharingRef.current,
          });
        }
        if (!screenSharingRef.current) {
          setMediaNote('Opt-in Discord Stage: click Live Cam, Audio, or Share Screen to connect across browsers.');
        }
        return;
      }

      if (typeof window !== 'undefined' && !window.isSecureContext) {
        setMediaError(formatMediaError(new Error('Insecure'), camOn && micOn ? 'both' : camOn ? 'cam' : 'mic'));
        if (camOn) setCamOn(false);
        if (micOn) setMicOn(false);
        return;
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaError('Webcam/microphone API unavailable in this browser context. Use HTTPS or localhost in Chrome/Edge/Firefox.');
        setCamOn(false);
        setMicOn(false);
        return;
      }

      stopLocalMedia();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: camOn
            ? {
                width: { ideal: 640, max: 960 },
                height: { ideal: 480, max: 720 },
                frameRate: { ideal: 24, max: 30 },
                facingMode: 'user',
              }
            : false,
          audio: micOn ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        setLocalStreamState(stream);
        if (localVideoRef.current && !screenSharingRef.current) {
          const videoTracks = stream.getVideoTracks();
          localVideoRef.current.srcObject = videoTracks.length > 0 ? new MediaStream(videoTracks) : null;
          if (videoTracks.length > 0) {
            localVideoRef.current.play().catch(() => undefined);
          }
        }

        // Attach composed tracks (preserving screen share if active!) to active RTCPeerConnections
        const composed = getComposedOutgoingStream();
        for (const [remoteId, pc] of pcsRef.current.entries()) {
          await attachLocalTracksToPc(pc, composed, false);
          await sendOfferToPeer(remoteId);
        }

        setMediaNote(
          camOn && micOn
            ? 'Live Cam + Audio active — streaming across joined browsers.'
            : camOn
              ? 'Live Cam active on stage.'
              : 'Live Audio Mic active on stage.'
        );

        sendSignal({
          type: 'HELLO',
          roomId,
          from: peerIdRef.current,
          alias: selfAliasRef.current,
          hasVideo: camOn,
          hasAudio: micOn,
          isScreenSharing: screenSharingRef.current,
        });
      } catch (err) {
        setMediaError(formatMediaError(err, camOn && micOn ? 'both' : camOn ? 'cam' : 'mic'));
        setMediaNote('Camera/mic could not start — see error banner above. AI chat & sprint timer stay live.');
        if (camOn) setCamOn(false);
        if (micOn) setMicOn(false);
      }
    }

    acquire();

    return () => {
      cancelled = true;
    };
  }, [attachLocalTracksToPc, camOn, getComposedOutgoingStream, micOn, roomId, sendOfferToPeer, sendSignal, stopLocalMedia]);

  // Triple WebRTC signaling: BroadcastChannel (same-browser) + Supabase Realtime (cross-device Vercel) + /api/rooms/rtc (fallback)
  useEffect(() => {
    sinceSeqRef.current = 0;
    if (!peerIdRef.current) {
      peerIdRef.current = `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    }
    const peerId = peerIdRef.current;
    let active = true;

    const handleSignal = async (msg: RtcSignalPayload) => {
      if (!active || !msg || msg.roomId !== roomId || msg.from === peerId) return;
      if (msg.sigId) {
        if (seenSignalIdsRef.current.has(msg.sigId)) return;
        seenSignalIdsRef.current.add(msg.sigId);
        if (seenSignalIdsRef.current.size > 500) {
          const oldest = seenSignalIdsRef.current.values().next().value;
          if (oldest) seenSignalIdsRef.current.delete(oldest);
        }
      }

      if (msg.type === 'BYE') {
        const pc = pcsRef.current.get(msg.from);
        pc?.close();
        pcsRef.current.delete(msg.from);
        remoteStreamsRef.current.delete(msg.from);
        remoteMetaRef.current.delete(msg.from);
        pendingIceRef.current.delete(msg.from);
        setRemotePeers((prev) => prev.filter((p) => p.peerId !== msg.from));
        return;
      }

      if (msg.type === 'HELLO') {
        remoteMetaRef.current.set(msg.from, {
          alias: msg.alias,
          hasVideo: msg.hasVideo,
          hasAudio: msg.hasAudio,
          isScreenSharing: Boolean(msg.isScreenSharing),
        });

        setRemotePeers((prev) => {
          if (prev.some((p) => p.peerId === msg.from)) {
            return prev.map((p) =>
              p.peerId === msg.from
                ? {
                    ...p,
                    hasVideo: msg.hasVideo,
                    hasAudio: msg.hasAudio,
                    isScreenSharing: Boolean(msg.isScreenSharing),
                    alias: msg.alias,
                  }
                : p
            );
          }
          return [
            ...prev,
            {
              peerId: msg.from,
              alias: msg.alias,
              stream: null,
              hasVideo: msg.hasVideo,
              hasAudio: msg.hasAudio,
              isScreenSharing: Boolean(msg.isScreenSharing),
            },
          ];
        });

        // Higher peerId always initiates (even when local cam/mic is off, using recvonly transceivers!)
        if (peerId > msg.from && !pcsRef.current.has(msg.from)) {
          await sendOfferToPeer(msg.from);
        }
        return;
      }

      if (msg.to !== peerId) return;

      if (msg.type === 'MODERATE') {
        const turnOffCam = msg.targetKind === 'video' || msg.targetKind === 'both';
        const turnOffMic = msg.targetKind === 'audio' || msg.targetKind === 'both';
        if (turnOffCam && camOnRef.current) {
          setCamOn(false);
        }
        if (turnOffMic && micOnRef.current) {
          setMicOn(false);
          setAiDiscussOn(false);
        }
        const notice =
          msg.targetKind === 'video'
            ? 'The room host turned off your camera.'
            : msg.targetKind === 'audio'
              ? 'The room host muted your microphone.'
              : 'The room host turned off your camera and microphone.';
        setMediaNote(notice);
        onModerationNoticeRef.current?.(notice);
        return;
      }

      if (msg.type === 'OFFER') {
        const prevMeta = remoteMetaRef.current.get(msg.from);
        const nextMeta = {
          alias: msg.alias || prevMeta?.alias || 'Scholar',
          hasVideo: msg.hasVideo ?? prevMeta?.hasVideo ?? false,
          hasAudio: msg.hasAudio ?? prevMeta?.hasAudio ?? false,
          isScreenSharing: msg.isScreenSharing ?? prevMeta?.isScreenSharing ?? false,
        };
        remoteMetaRef.current.set(msg.from, nextMeta);
        setRemotePeers((prev) => {
          if (prev.some((p) => p.peerId === msg.from)) {
            return prev.map((p) =>
              p.peerId === msg.from
                ? { ...p, alias: nextMeta.alias, hasVideo: nextMeta.hasVideo, hasAudio: nextMeta.hasAudio, isScreenSharing: nextMeta.isScreenSharing }
                : p
            );
          }
          return [
            ...prev,
            { peerId: msg.from, alias: nextMeta.alias, stream: null, hasVideo: nextMeta.hasVideo, hasAudio: nextMeta.hasAudio, isScreenSharing: nextMeta.isScreenSharing },
          ];
        });

        const pc = createPeerConn(msg.from, nextMeta.alias, nextMeta.hasVideo, nextMeta.hasAudio);
        const polite = peerId < msg.from;
        const collision = makingOfferRef.current.has(msg.from) || pc.signalingState !== 'stable';
        if (collision) {
          if (!polite) return;
          try {
            await pc.setLocalDescription({ type: 'rollback' });
          } catch (err) {
            console.error(`[RTC] rollback failed for ${msg.from}:`, err);
          }
        }

        try {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        } catch (err) {
          console.error(`[RTC] setRemoteDescription(OFFER) failed for ${msg.from}:`, err);
          return;
        }
        await flushPendingIce(msg.from, pc);
        await attachLocalTracksToPc(pc, getComposedOutgoingStream(), false);
        try {
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          sendSignal({
            type: 'ANSWER',
            roomId,
            from: peerId,
            to: msg.from,
            alias: selfAliasRef.current,
            hasVideo: camOnRef.current,
            hasAudio: micOnRef.current,
            isScreenSharing: screenSharingRef.current,
            sdp: answer,
          });
        } catch (err) {
          console.error(`[RTC] createAnswer/setLocalDescription failed for ${msg.from}:`, err);
        }
      } else if (msg.type === 'ANSWER') {
        const prevMeta = remoteMetaRef.current.get(msg.from);
        if (prevMeta || msg.alias) {
          const nextMeta = {
            alias: msg.alias || prevMeta?.alias || 'Scholar',
            hasVideo: msg.hasVideo ?? prevMeta?.hasVideo ?? false,
            hasAudio: msg.hasAudio ?? prevMeta?.hasAudio ?? false,
          };
          remoteMetaRef.current.set(msg.from, nextMeta);
          setRemotePeers((prev) =>
            prev.map((p) =>
              p.peerId === msg.from
                ? { ...p, alias: nextMeta.alias, hasVideo: nextMeta.hasVideo, hasAudio: nextMeta.hasAudio }
                : p
            )
          );
        }
        const pc = pcsRef.current.get(msg.from);
        if (pc && pc.signalingState === 'have-local-offer') {
          try {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
            await flushPendingIce(msg.from, pc);
          } catch (err) {
            console.error(`[RTC] setRemoteDescription(ANSWER) failed for ${msg.from}:`, err);
          }
        }
      } else if (msg.type === 'ICE') {
        const pc = pcsRef.current.get(msg.from);
        if (!pc || !pc.remoteDescription) {
          const list = pendingIceRef.current.get(msg.from) ?? [];
          list.push(msg.candidate);
          pendingIceRef.current.set(msg.from, list);
        } else {
          try {
            await pc.addIceCandidate(new RTCIceCandidate(msg.candidate));
          } catch (err) {
            console.error(`[RTC] addIceCandidate failed for ${msg.from}:`, err);
          }
        }
      }
    };

    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(`doit-ai-rtc-${roomId}`);
      bcRef.current = bc;
      bc.onmessage = (ev) => {
        void handleSignal(ev.data as RtcSignalPayload);
      };
    } catch {
      bc = null;
    }

    // Supabase Realtime Broadcast: <150ms cross-device WebRTC signaling across all Vercel serverless instances!
    const supa = createSupabaseBrowserClient();
    const supaChannel = supa
      ? supa.channel(`doit-ai-rtc:${roomId}`, {
          config: { broadcast: { self: false } },
        })
      : null;

    if (supaChannel) {
      supaChannelRef.current = supaChannel;
      supaChannel
        .on('broadcast', { event: 'rtc' }, (ev) => {
          if (ev?.payload) {
            void handleSignal(ev.payload as RtcSignalPayload);
          }
        })
        .subscribe((status) => {
          if (status === 'SUBSCRIBED' && active) {
            setRealtimeStatus('connected');
            void supaChannel.send({
              type: 'broadcast',
              event: 'rtc',
              payload: {
                type: 'HELLO',
                roomId,
                from: peerId,
                alias: selfAliasRef.current,
                hasVideo: camOnRef.current,
                hasAudio: micOnRef.current,
                isScreenSharing: screenSharingRef.current,
                sigId: `hello-sub-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              },
            });
          } else if (status === 'CHANNEL_ERROR' || status === 'TIMED_OUT' || status === 'CLOSED') {
            setRealtimeStatus('offline');
          }
        });
    } else {
      queueMicrotask(() => setRealtimeStatus('offline'));
    }

    // Announce presence immediately on both BroadcastChannel and HTTP relay
    sendSignal({
      type: 'HELLO',
      roomId,
      from: peerId,
      alias: selfAliasRef.current,
      hasVideo: camOnRef.current,
      hasAudio: micOnRef.current,
      isScreenSharing: screenSharingRef.current,
    });

    const pollHttpSignals = async () => {
      try {
        const res = await fetch(
          `/api/rooms/rtc?roomId=${encodeURIComponent(roomId)}&peerId=${encodeURIComponent(peerId)}&since=${sinceSeqRef.current}`
        );
        if (!res.ok) return;
        const json = (await res.json()) as {
          ok: boolean;
          data?: {
            latestSeq: number;
            events: RtcSignalPayload[];
            peers: Array<{ peerId: string; alias: string; hasVideo: boolean; hasAudio: boolean }>;
          };
        };
        if (!active || !json.ok || !json.data) return;

        // Discover active peers currently live in this room (even before a fresh HELLO)
        for (const p of json.data.peers) {
          await handleSignal({
            type: 'HELLO',
            roomId,
            from: p.peerId,
            alias: p.alias,
            hasVideo: p.hasVideo,
            hasAudio: p.hasAudio,
          });
        }

        sinceSeqRef.current = Math.max(sinceSeqRef.current, json.data.latestSeq);
        for (const ev of json.data.events) {
          await handleSignal(ev);
        }
      } catch {
        // ignore transient poll failure
      }
    };

    void pollHttpSignals();
    const pollTimer = setInterval(() => void pollHttpSignals(), 650);
    const heartbeatTimer = setInterval(() => {
      sendSignal({
        type: 'HELLO',
        roomId,
        from: peerId,
        alias: selfAliasRef.current,
        hasVideo: camOnRef.current,
        hasAudio: micOnRef.current,
      });
    }, 6000);

    return () => {
      active = false;
      clearInterval(pollTimer);
      clearInterval(heartbeatTimer);
      sendSignal({ type: 'BYE', roomId, from: peerId });
      try {
        bc?.close();
      } catch {
        // ignore
      }
      bcRef.current = null;
      if (supa && supaChannel) {
        try {
          void supa.removeChannel(supaChannel);
        } catch {
          // ignore
        }
      }
      supaChannelRef.current = null;
      closeAllPcs();
      stopScreenShareTracks();
      stopLocalMedia();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // Continuous live group discussion listener -> MIKO listens, answers questions & chimes in
  useEffect(() => {
    if (!aiDiscussOn || mikoSpeaking) {
      return;
    }

    const SpeechCtor =
      (window as unknown as { SpeechRecognition?: new () => SpeechRecLike }).SpeechRecognition ||
      (window as unknown as { webkitSpeechRecognition?: new () => SpeechRecLike }).webkitSpeechRecognition;

    if (!SpeechCtor) {
      queueMicrotask(() => {
        setAiDiscussOn(false);
        setMediaNote('Live discussion SpeechRecognition requires Chrome or Edge — you can still type or click Ask MIKO.');
      });
      return;
    }

    let cancelled = false;
    let rec: SpeechRecLike | null = null;
    let restartTimer: ReturnType<typeof setTimeout> | null = null;

    const start = () => {
      if (cancelled) return;
      try {
        rec = new SpeechCtor();
        rec.lang = toSpeechRecognitionLang(language);
        rec.continuous = true;
        rec.interimResults = true;

        rec.onresult = (ev) => {
          if (cancelled) return;
          if (speechQueue.isSpeakingOrCoolingDown() || Date.now() < echoCooldownUntilRef.current) return;
          for (let i = ev.resultIndex; i < ev.results.length; i += 1) {
            const res = ev.results[i];
            const text = res[0]?.transcript?.trim() ?? '';
            if (!text) continue;
            setOverheardText(text);
            const wordCount = text.split(/\s+/).filter(Boolean).length;
            const wake = detectWakePhrase(text, mikoName);
            const singleWordPrompt = /^(hello|hi|miko|explain|repeat|why|how|what)$/i.test(text);
            if (res.isFinal && (wordCount >= 2 || wake.matched || singleWordPrompt)) {
              const cleanQuery = wake.matched && wake.trailingQuery ? wake.trailingQuery : text;
              // Always treat natural spoken statements, answers, and questions while Listening Live is active as direct triggers so MIKO answers & speaks right away.
              onUtteranceRef.current(cleanQuery, true);
            }
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            cancelled = true;
            setAiDiscussOn(false);
            setMediaNote('Microphone blocked — allow mic access to let MIKO listen to your discussion.');
          }
        };

        rec.onend = () => {
          if (!cancelled) {
            restartTimer = setTimeout(start, 350);
          }
        };

        rec.start();
      } catch {
        setAiDiscussOn(false);
      }
    };

    start();

    return () => {
      cancelled = true;
      if (restartTimer) clearTimeout(restartTimer);
      if (rec) {
        try {
          rec.onend = null;
          rec.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [aiDiscussOn, language, mikoName, mikoSpeaking]);

  const mikoAnim: MikoAnimationState = mikoSpeaking
    ? 'speaking'
    : mikoThinking
      ? 'thinking'
      : aiDiscussOn
        ? 'listening'
        : 'idle';

  const nonPeerMembers = members.filter(
    (m) => !m.isSelf && !remotePeers.some((p) => p.alias.toLowerCase() === m.alias.toLowerCase())
  );

  const handleModeratePeer = useCallback(
    (targetPeerId: string, targetAlias: string, kind: 'video' | 'audio') => {
      if (!isHost || !peerIdRef.current) return;
      sfx.play('click');
      sendSignal({
        type: 'MODERATE',
        roomId,
        from: peerIdRef.current,
        to: targetPeerId,
        targetKind: kind,
      });
      setRemotePeers((prev) =>
        prev.map((p) =>
          p.peerId === targetPeerId
            ? {
                ...p,
                hasVideo: kind === 'video' ? false : p.hasVideo,
                hasAudio: kind === 'audio' ? false : p.hasAudio,
              }
            : p
        )
      );
      setMediaNote(
        kind === 'video'
          ? `Turned off ${targetAlias}'s camera.`
          : `Muted ${targetAlias}'s microphone.`
      );
    },
    [isHost, roomId, sendSignal]
  );

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-3.5 space-y-3">
      {/* Stage Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <Radio className={`w-3.5 h-3.5 ${camOn || micOn ? 'text-[#27A644] animate-pulse' : 'text-[#D0D6E0]'}`} />
          <span className="font-semibold text-[#F7F8F8]">Live Study Room Cams &amp; AI Voice Stage</span>
          {isHost && (
            <span className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#5865F2]/20 border border-[#5865F2]/40 text-[10px] text-[#B4BCFA]">
              <Shield className="w-2.5 h-2.5" />
              Host
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onSelectVoice && (
            <label className="inline-flex items-center gap-1.5 text-[11px] text-[#8A8F98]">
              <Volume2 className="w-3.5 h-3.5 text-[#D0D6E0]" />
              <select
                aria-label="Select Sarvam voice"
                value={selectedVoice}
                onChange={(e) => {
                  speechQueue.unlockAudio();
                  sfx.play('click');
                  onSelectVoice(e.target.value);
                }}
                className="rounded-[7px] bg-[#141516] border border-[#23252A] px-2 py-1 text-[11px] text-[#F7F8F8] hover:border-[#D0D6E0] focus:outline-none"
              >
                {SARVAM_ROOM_VOICES.map((v) => (
                  <option key={v.id} value={v.id}>
                    {v.label}
                  </option>
                ))}
              </select>
            </label>
          )}

          <Button
            size="sm"
            variant={camOn ? 'mint' : 'secondary'}
            onClick={() => {
              speechQueue.unlockAudio();
              sfx.play('click');
              setCamOn((v) => !v);
            }}
          >
            {camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
            {camOn ? 'Cam On' : 'Turn Live Cam On'}
          </Button>

          <Button
            size="sm"
            variant={micOn ? 'mint' : 'secondary'}
            onClick={() => {
              speechQueue.unlockAudio();
              sfx.play('click');
              setMicOn((v) => !v);
            }}
          >
            {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            {micOn ? 'Audio On' : 'Turn Live Audio On'}
          </Button>

          <Button
            size="sm"
            variant={screenSharing ? 'mint' : 'secondary'}
            onClick={() => {
              speechQueue.unlockAudio();
              sfx.play('click');
              void toggleScreenShare();
            }}
          >
            {screenSharing ? <MonitorOff className="w-3.5 h-3.5" /> : <MonitorUp className="w-3.5 h-3.5" />}
            {screenSharing ? 'Stop Share' : 'Share Screen'}
          </Button>

          <Button
            size="sm"
            variant={diagnosticsOpen ? 'violet' : 'secondary'}
            onClick={() => {
              sfx.play('click');
              setDiagnosticsOpen((v) => !v);
            }}
            title="Open AV Diagnostics"
          >
            <Activity className="w-3.5 h-3.5" />
            AV Diagnostics
          </Button>

          <Button
            size="sm"
            variant={aiDiscussOn ? 'violet' : 'secondary'}
            onClick={() => {
              speechQueue.unlockAudio();
              sfx.play('click');
              const next = !aiDiscussOn;
              setAiDiscussOn(next);
              if (next && !micOn) setMicOn(true);
            }}
          >
            <Bot className="w-3.5 h-3.5" />
            {aiDiscussOn ? `${mikoName} Listening Live` : 'AI Listen & Discuss'}
          </Button>

          {(camOn || micOn || screenSharing) && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                sfx.play('click');
                stopScreenShareTracks();
                setScreenSharing(false);
                setCamOn(false);
                setMicOn(false);
                setAiDiscussOn(false);
              }}
            >
              <PhoneOff className="w-3.5 h-3.5" />
              Leave Call
            </Button>
          )}
        </div>
      </div>

      {/* Actionable Media Permission / Device Error Banner */}
      {mediaError && (
        <div
          role="alert"
          className="rounded-[8px] bg-[#FF7B72]/10 border border-[#FF7B72]/40 px-3 py-2 flex items-start justify-between gap-2 text-xs text-[#FFB4AE]"
        >
          <span className="inline-flex items-start gap-2">
            <AlertTriangle className="w-4 h-4 text-[#FF7B72] shrink-0 mt-0.5" />
            <span>{mediaError}</span>
          </span>
          <button
            type="button"
            onClick={() => setMediaError(null)}
            aria-label="Dismiss media error"
            className="text-[#FFB4AE] hover:text-white cursor-pointer"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Lightweight AV Diagnostics Drawer */}
      {diagnosticsOpen && (
        <div className="rounded-[10px] bg-[#08090A] border border-[#23252A] p-3 text-[11px] space-y-2">
          <div className="flex items-center justify-between">
            <span className="font-semibold text-[#F7F8F8] inline-flex items-center gap-1.5">
              <Activity className="w-3.5 h-3.5 text-[#3FB950]" />
              AV Diagnostics
            </span>
            <button
              type="button"
              onClick={() => setDiagnosticsOpen(false)}
              className="text-[#8A8F98] hover:text-white cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-2 text-[#94A3B8]">
            <div className="rounded bg-[#0F1011] border border-[#23252A] p-2">
              <p className="text-[10px] uppercase text-[#62666D]">Context</p>
              <p className={`font-mono font-medium ${permSnap?.secureContext ? 'text-[#3FB950]' : 'text-[#FF7B72]'}`}>
                {permSnap?.secureContext ? 'HTTPS / Secure' : 'Insecure HTTP'}
              </p>
            </div>
            <div className="rounded bg-[#0F1011] border border-[#23252A] p-2">
              <p className="text-[10px] uppercase text-[#62666D]">Permissions</p>
              <p className="font-mono text-[#D0D6E0]">
                Cam: {permSnap?.camera ?? '…'} • Mic: {permSnap?.microphone ?? '…'}
              </p>
            </div>
            <div className="rounded bg-[#0F1011] border border-[#23252A] p-2">
              <p className="text-[10px] uppercase text-[#62666D]">Local Tracks</p>
              <p className="font-mono text-[#D0D6E0]">
                V:{localStreamState?.getVideoTracks().length ?? 0} • A:{localStreamState?.getAudioTracks().length ?? 0} • Scr:{screenSharing ? 1 : 0}
              </p>
            </div>
            <div className="rounded bg-[#0F1011] border border-[#23252A] p-2">
              <p className="text-[10px] uppercase text-[#62666D]">Signaling &amp; TURN</p>
              <p className={`font-mono ${realtimeStatus === 'connected' ? 'text-[#3FB950]' : 'text-[#E3B341]'}`}>
                RT: {realtimeStatus} • TURN: {turnActive ? 'ON' : 'OFF'}
              </p>
            </div>
          </div>
          {remotePeers.length > 0 && (
            <div className="pt-1 space-y-1">
              {remotePeers.map((p) => (
                <p key={p.peerId} className="font-mono text-[10px] text-[#94A3B8]">
                  {p.alias}: conn={p.connState ?? 'new'} • ice={p.iceState ?? 'new'} • V:{p.stream?.getVideoTracks().length ?? 0} • A:{p.stream?.getAudioTracks().length ?? 0}
                </p>
              ))}
            </div>
          )}
        </div>
      )}

      {/* All Cams Video Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {/* 1. Local Learner Cam Tile */}
        <div
          className={`relative rounded-[10px] bg-[#08090A] border overflow-hidden aspect-video flex items-center justify-center transition-shadow ${
            localSpeaking
              ? 'border-[#3FB950] shadow-[0_0_0_2px_rgba(63,185,80,0.45)]'
              : camOn || screenSharing
                ? 'border-[#27A644]/55'
                : 'border-[#23252A]'
          } ${pinnedTileId === 'local' ? 'col-span-full max-h-[420px]' : ''}`}
        >
          <video
            ref={localVideoRef}
            muted
            autoPlay
            playsInline
            className={`absolute inset-0 w-full h-full transition-opacity duration-200 ${
              screenSharing ? 'object-contain scale-x-100 bg-[#050608]' : 'object-cover scale-x-[-1]'
            } ${camOn || screenSharing ? 'opacity-100' : 'opacity-0 pointer-events-none'}`}
          />
          {!camOn && !screenSharing && (
            <div className="relative z-10 flex flex-col items-center gap-1.5 text-xs text-[#8A8F98] px-3 text-center">
              <div
                className={`w-11 h-11 rounded-full bg-[#141516] border flex items-center justify-center text-base font-heading font-semibold text-[#27A644] ${
                  localSpeaking ? 'border-[#3FB950] ring-2 ring-[#3FB950]/40' : 'border-[#23252A]'
                }`}
              >
                {selfAlias.slice(0, 1).toUpperCase()}
              </div>
              <span>{selfAlias} (You)</span>
              <span className="text-[10px] text-[#62666D]">Click &ldquo;Turn Live Cam On&rdquo; or &ldquo;Share Screen&rdquo;</span>
            </div>
          )}
          {screenSharing && (
            <span className="absolute top-2 left-2 z-20 inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[#5865F2]/85 text-[10px] font-medium text-white">
              <MonitorUp className="w-3 h-3" />
              Sharing Screen
            </span>
          )}
          <button
            type="button"
            onClick={() => setPinnedTileId((prev) => (prev === 'local' ? null : 'local'))}
            title={pinnedTileId === 'local' ? 'Unpin your tile' : 'Spotlight your tile'}
            className="absolute top-2 right-2 z-20 px-1.5 py-1 rounded bg-[#08090A]/85 hover:bg-[#1E2025] border border-[#23252A] text-[10px] text-[#D0D6E0] cursor-pointer transition"
          >
            {pinnedTileId === 'local' ? <PinOff className="w-3 h-3 text-[#3FB950]" /> : <Pin className="w-3 h-3" />}
          </button>
          <div className="absolute bottom-2 left-2 right-2 z-20 flex items-center justify-between gap-2 pointer-events-none">
            <span className="px-2 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[11px] font-medium text-[#F7F8F8] truncate inline-flex items-center gap-1.5">
              {localSpeaking && <span className="w-1.5 h-1.5 rounded-full bg-[#3FB950] animate-pulse shrink-0" />}
              {selfAlias} (You)
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[10px]">
              {micOn ? (
                <Mic className={`w-3 h-3 ${localSpeaking ? 'text-[#3FB950]' : 'text-[#27A644]'}`} />
              ) : (
                <MicOff className="w-3 h-3 text-[#8A8F98]" />
              )}
            </span>
          </div>
        </div>

        {/* 2. MIKO AI Co-Host Live Talking Tile */}
        <div
          className={`relative rounded-[10px] bg-gradient-to-b from-[#0F1011] to-[#08090A] border overflow-hidden aspect-video flex flex-col items-center justify-center p-2 ${
            mikoSpeaking
              ? 'border-[#27A644] shadow-[0_0_0_1px_rgba(63,185,80,0.45)]'
              : aiDiscussOn
                ? 'border-[#D0D6E0]/60'
                : 'border-[#23252A]'
          }`}
        >
          <StaticMiko state={mikoAnim} size={92} />
          {mikoLastLine && (
            <p className="text-[10px] text-[#D0D6E0] text-center line-clamp-2 px-2 mt-0.5">
              {mikoLastLine}
            </p>
          )}
          <div className="absolute top-2 right-2 flex items-center gap-1">
            <button
              type="button"
              onClick={() => {
                speechQueue.unlockAudio();
                onAskMikoTrigger('Ask our study group a quick discussion question from our syllabus!');
              }}
              className="px-2 py-0.5 rounded bg-[#141516]/90 border border-[#23252A] hover:border-[#D0D6E0] text-[10px] text-[#D0D6E0] inline-flex items-center gap-1"
            >
              <Sparkles className="w-2.5 h-2.5" />
              Quiz Us
            </button>
          </div>
          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
            <span className="px-2 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[11px] font-medium text-[#D0D6E0] inline-flex items-center gap-1">
              <Bot className="w-3 h-3 text-[#27A644]" />
              {mikoName} AI Co-Host
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[10px] text-[#27A644] inline-flex items-center gap-1">
              {mikoSpeaking ? (
                <>
                  <Volume2 className="w-3 h-3 animate-pulse" />
                  Talking
                </>
              ) : mikoThinking ? (
                'Thinking...'
              ) : aiDiscussOn ? (
                'Listening'
              ) : (
                'Ready'
              )}
            </span>
          </div>
        </div>

        {/* 3. Connected Remote Peer Cams & Other Room Members */}
        {remotePeers.map((peer) => (
          <RemoteVideoCard
            key={peer.peerId}
            peer={peer}
            isHost={isHost}
            isPinned={pinnedTileId === peer.peerId}
            onTogglePin={() => setPinnedTileId((prev) => (prev === peer.peerId ? null : peer.peerId))}
            onModerate={handleModeratePeer}
          />
        ))}

        {nonPeerMembers.map((m) => (
          <div
            key={m.id}
            className="relative rounded-[10px] bg-[#08090A] border border-[#23252A] overflow-hidden aspect-video flex flex-col items-center justify-center text-xs text-[#8A8F98]"
          >
            <div className="w-10 h-10 rounded-full bg-[#141516] border border-[#23252A] flex items-center justify-center text-sm font-heading font-semibold text-[#D0D6E0] mb-1">
              {m.alias.slice(0, 1).toUpperCase()}
            </div>
            <span>{m.alias}</span>
            <span className="text-[10px] text-[#62666D] mt-0.5 capitalize">{m.status ?? 'Joined'} • Cam Off</span>
          </div>
        ))}
      </div>

      {/* Live Status & Discussion Overheard Ticker */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8A8F98]">
        <span>{mediaNote}</span>
        {aiDiscussOn && overheardText && (
          <span className="text-[#D0D6E0] truncate max-w-md">
            Discussion heard: &ldquo;{overheardText}&rdquo;
          </span>
        )}
      </div>
    </div>
  );
}
