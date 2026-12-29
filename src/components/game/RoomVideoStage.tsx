'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import type Peer from 'peerjs';
import type { DataConnection, MediaConnection } from 'peerjs';
import {
  Video,
  VideoOff,
  Mic,
  MicOff,
  MonitorUp,
  MonitorOff,
  Bot,
  PhoneOff,
  LogOut,
  Radio,
  Sparkles,
  Volume2,
  Shield,
  Wifi,
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { StaticMiko } from '@/components/miko/StaticMiko';
import { detectWakePhrase } from '@/features/miko/wakeWord';
import { toSpeechRecognitionLang } from '@/lib/i18n/languages';
import { sfx } from '@/features/miko/sfx';
import { speechQueue } from '@/features/miko/speechQueue';
import { createSupabaseBrowserClient } from '@/lib/supabase/browser';
import { toPeerJsSafeId, type PeerSyncPacket } from '@/lib/p2p/peerRoom';
import type { RoomChatMessage } from '@/lib/local/db';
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
  }
  return servers;
}

async function fetchIceServersFromApi(): Promise<RTCIceServer[]> {
  const fallback = buildIceServers();
  try {
    const res = await fetch('/api/rooms/ice', { signal: AbortSignal.timeout(2500) });
    if (!res.ok) return fallback;
    const json = (await res.json()) as {
      ok?: boolean;
      data?: { iceServers?: RTCIceServer[] };
    };
    if (json.ok && Array.isArray(json.data?.iceServers) && json.data.iceServers.length > 0) {
      return json.data.iceServers;
    }
  } catch {
    // Fall back cleanly to static STUN/TURN list
  }
  return fallback;
}

export const SARVAM_ROOM_VOICES = [
  { id: 'priya', label: 'Priya • Warm EN (v3)' },
  { id: 'simran', label: 'Simran • Tutor (v3)' },
  { id: 'kavya', label: 'Kavya • Telugu/EN (v3)' },
  { id: 'ritu', label: 'Ritu • Crisp EN (v3)' },
  { id: 'shubh', label: 'Shubh • Studio Male (v3)' },
] as const;

interface RemotePeerTile {
  peerId: string;
  peerjsId?: string;
  alias: string;
  stream: MediaStream | null;
  hasVideo: boolean;
  hasAudio: boolean;
  screenSharing?: boolean;
  connState?: RTCPeerConnectionState;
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
      peerjsId?: string;
      alias: string;
      hasVideo: boolean;
      hasAudio: boolean;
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
  onModerate,
}: {
  peer: RemotePeerTile;
  isHost: boolean;
  onModerate: (peerId: string, alias: string, kind: 'video' | 'audio') => void;
}) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const [liveVideoReady, setLiveVideoReady] = useState(false);

  useEffect(() => {
    const vEl = videoRef.current;
    const stream = peer.stream;

    if (!stream) {
      if (vEl) vEl.srcObject = null;
      queueMicrotask(() => setLiveVideoReady(false));
      return;
    }

    // Attach full remote MediaStream to unmuted <video> (autoPlay + playsInline) so live audio + video stream together
    if (vEl) {
      vEl.srcObject = stream;
      vEl.muted = false;
      vEl.volume = 1;
      vEl.play().catch(() => undefined);
    }

    const checkVideo = () => {
      const tracks = stream.getVideoTracks().filter((t) => t.readyState === 'live');
      const hasLive = tracks.some((t) => t.readyState === 'live' && !t.muted);
      setLiveVideoReady(hasLive);
    };
    checkVideo();

    const bindTrack = (t: MediaStreamTrack) => {
      t.addEventListener('unmute', checkVideo);
      t.addEventListener('mute', checkVideo);
      t.addEventListener('ended', checkVideo);
    };
    const unbindTrack = (t: MediaStreamTrack) => {
      t.removeEventListener('unmute', checkVideo);
      t.removeEventListener('mute', checkVideo);
      t.removeEventListener('ended', checkVideo);
    };

    const videoTracks = stream.getVideoTracks();
    videoTracks.forEach(bindTrack);

    const onAddTrack = (ev: MediaStreamTrackEvent) => {
      if (ev.track.kind === 'video') {
        bindTrack(ev.track);
        checkVideo();
        if (vEl) vEl.play().catch(() => undefined);
      }
    };
    stream.addEventListener('addtrack', onAddTrack);

    return () => {
      stream.removeEventListener('addtrack', onAddTrack);
      videoTracks.forEach(unbindTrack);
    };
  }, [peer.stream, peer.hasVideo, peer.hasAudio]);

  const showVideo = Boolean(
    peer.hasVideo &&
      (liveVideoReady ||
        (peer.stream?.getVideoTracks().some((t) => t.readyState === 'live') ?? false))
  );

  return (
    <div
      className={`relative rounded-[10px] bg-[#08090A] border overflow-hidden aspect-video flex items-center justify-center ${
        showVideo ? 'border-[#27A644]/45' : 'border-[#23252A]'
      }`}
    >
      {/* Remote <video> is unmuted (muted={false}) with autoPlay & playsInline so remote audio + video play cleanly */}
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={`absolute inset-0 w-full h-full object-cover ${peer.screenSharing ? '' : 'scale-x-[-1]'} transition-opacity duration-200 ${
          showVideo ? 'opacity-100' : 'opacity-0 pointer-events-none'
        }`}
      />
      {!showVideo && (
        <div className="relative z-10 flex flex-col items-center gap-1.5 text-xs text-[#8A8F98]">
          <div className="w-11 h-11 rounded-full bg-[#141516] border border-[#23252A] flex items-center justify-center text-base font-heading font-semibold text-[#D0D6E0]">
            {peer.alias.slice(0, 1).toUpperCase()}
          </div>
          <span>{peer.alias}</span>
          {peer.connState === 'connecting' && (
            <span className="text-[10px] text-[#E3B341]">Connecting…</span>
          )}
          {peer.connState === 'failed' && (
            <span className="text-[10px] text-[#FF7B72]">Reconnecting…</span>
          )}
        </div>
      )}

      {/* Host Moderation Controls */}
      {isHost && (peer.hasVideo || peer.hasAudio) && (
        <div className="absolute top-2 right-2 z-20 flex items-center gap-1">
          {peer.hasVideo && (
            <button
              type="button"
              onClick={() => onModerate(peer.peerId, peer.alias, 'video')}
              title={`Turn off ${peer.alias}'s camera`}
              className="px-1.5 py-1 rounded bg-[#08090A]/85 hover:bg-[#FF7B72]/25 border border-[#23252A] hover:border-[#FF7B72]/60 text-[10px] text-[#F7F8F8] inline-flex items-center gap-1 cursor-pointer transition"
            >
              <VideoOff className="w-3 h-3 text-[#FF7B72]" />
            </button>
          )}
          {peer.hasAudio && (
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
      )}

      <div className="absolute bottom-2 left-2 right-2 z-20 flex items-center justify-between gap-2 pointer-events-none">
        <span className="px-2 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[11px] font-medium text-[#F7F8F8] truncate">
          {peer.alias}
          {peer.screenSharing ? ' • Screen' : ''}
        </span>
        <span className="px-1.5 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[10px] text-[#27A644] inline-flex items-center gap-1">
          {peer.hasAudio ? <Mic className="w-3 h-3" /> : <MicOff className="w-3 h-3 text-[#8A8F98]" />}
        </span>
      </div>
    </div>
  );
}

export function RoomVideoStage({
  roomId,
  selfAlias,
  isHost = false,
  hostPeerHint = null,
  onPeerOpen,
  onPeerDataReady,
  onPeerConnected,
  onPeerTimerSync,
  onPeerChatMessage,
  onPeerRoomState,
  onLeaveRoom,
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
  hostPeerHint?: string | null;
  onPeerOpen?: (peerjsId: string) => void;
  onPeerDataReady?: (broadcastFn: (packet: PeerSyncPacket) => void) => void;
  onPeerConnected?: () => void;
  onPeerTimerSync?: (sync: {
    running: boolean;
    secondsLeft: number;
    updatedAtMs: number;
    senderAlias: string;
  }) => void;
  onPeerChatMessage?: (message: RoomChatMessage) => void;
  onPeerRoomState?: (room: import('@/lib/local/db').LocalRoomRecord) => void;
  onLeaveRoom?: () => void;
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
  // Start opted-in immediately upon entering the Study Room for instant cam & mic preview (falls back gracefully if denied/headless)
  const [camOn, setCamOn] = useState(true);
  const [micOn, setMicOn] = useState(true);
  const [screenOn, setScreenOn] = useState(false);
  const [callEnded, setCallEnded] = useState(false);
  const [aiDiscussOn, setAiDiscussOn] = useState(false);
  const [peerJsStatus, setPeerJsStatus] = useState<'connecting' | 'connected' | 'offline'>('connecting');
  const [peerDataCount, setPeerDataCount] = useState(0);
  const [mediaNote, setMediaNote] = useState<string>(
    'Connecting live PeerJS Cloud P2P video & audio…'
  );
  const [overheardText, setOverheardText] = useState<string | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerTile[]>([]);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const screenStreamRef = useRef<MediaStream | null>(null);
  const peerIdRef = useRef<string>('');
  const peerjsIdRef = useRef<string>('');
  const peerInstanceRef = useRef<Peer | null>(null);
  const peerMediaCallsRef = useRef<Map<string, MediaConnection>>(new Map());
  const peerDataConnsRef = useRef<Map<string, DataConnection>>(new Map());
  const peerJsToLocalIdRef = useRef<Map<string, string>>(new Map());
  const senderCacheRef = useRef<WeakMap<RTCPeerConnection, { video?: RTCRtpSender; audio?: RTCRtpSender }>>(
    new WeakMap()
  );
  const iceServersRef = useRef<RTCIceServer[]>(buildIceServers());
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const remoteMetaRef = useRef<
    Map<string, { alias: string; hasVideo: boolean; hasAudio: boolean; peerjsId?: string; screenSharing?: boolean }>
  >(new Map());
  const pendingIceRef = useRef<Map<string, RTCIceCandidateInit[]>>(new Map());
  const pendingRenegotiationRef = useRef<Set<string>>(new Set());
  const makingOfferRef = useRef<Set<string>>(new Set());
  const seenSignalIdsRef = useRef<Set<string>>(new Set());
  const sinceSeqRef = useRef<number>(0);
  const bcRef = useRef<BroadcastChannel | null>(null);
  const supaChannelRef = useRef<{
    send: (msg: { type: 'broadcast'; event: string; payload: RtcSignalPayload }) => Promise<unknown>;
  } | null>(null);

  const camOnRef = useRef(camOn);
  const micOnRef = useRef(micOn);
  const screenOnRef = useRef(screenOn);
  const callEndedRef = useRef(callEnded);
  const mikoSpeakingRef = useRef(mikoSpeaking);
  const selfAliasRef = useRef(selfAlias);
  const onUtteranceRef = useRef(onDiscussionUtterance);
  const onModerationNoticeRef = useRef(onModerationNotice);
  const onPeerOpenRef = useRef(onPeerOpen);
  const onPeerConnectedRef = useRef(onPeerConnected);
  const onPeerTimerSyncRef = useRef(onPeerTimerSync);
  const onPeerChatMessageRef = useRef(onPeerChatMessage);
  const onPeerRoomStateRef = useRef(onPeerRoomState);
  const echoCooldownUntilRef = useRef<number>(0);

  useEffect(() => {
    camOnRef.current = camOn;
    micOnRef.current = micOn;
    screenOnRef.current = screenOn;
    callEndedRef.current = callEnded;
    mikoSpeakingRef.current = mikoSpeaking;
    selfAliasRef.current = selfAlias;
  }, [camOn, micOn, screenOn, callEnded, mikoSpeaking, selfAlias]);

  useEffect(() => {
    onUtteranceRef.current = onDiscussionUtterance;
  }, [onDiscussionUtterance]);

  useEffect(() => {
    onModerationNoticeRef.current = onModerationNotice;
  }, [onModerationNotice]);

  useEffect(() => {
    onPeerOpenRef.current = onPeerOpen;
    onPeerConnectedRef.current = onPeerConnected;
    onPeerTimerSyncRef.current = onPeerTimerSync;
    onPeerChatMessageRef.current = onPeerChatMessage;
    onPeerRoomStateRef.current = onPeerRoomState;
  }, [onPeerOpen, onPeerConnected, onPeerTimerSync, onPeerChatMessage, onPeerRoomState]);

  useEffect(() => {
    if (!mikoSpeaking) {
      echoCooldownUntilRef.current = Date.now() + 950;
    }
  }, [mikoSpeaking]);

  const getOrCreatePeerId = useCallback(() => {
    if (!peerIdRef.current) {
      peerIdRef.current = `peer-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    }
    return peerIdRef.current;
  }, []);

  const getOrCreatePeerJsId = useCallback(() => {
    if (!peerjsIdRef.current) {
      peerjsIdRef.current = toPeerJsSafeId(roomId, getOrCreatePeerId());
    }
    return peerjsIdRef.current;
  }, [getOrCreatePeerId, roomId]);

  const broadcastPeerData = useCallback((packet: PeerSyncPacket) => {
    peerDataConnsRef.current.forEach((conn) => {
      if (conn.open) {
        try {
          conn.send(packet);
        } catch {
          // ignore closed data channel
        }
      }
    });
  }, []);

  useEffect(() => {
    onPeerDataReady?.(broadcastPeerData);
  }, [broadcastPeerData, onPeerDataReady]);

  const sendSignal = useCallback(
    (payload: RtcSignalPayload) => {
      const resolvedFrom = payload.from || getOrCreatePeerId();
      const full: RtcSignalPayload = {
        ...payload,
        from: resolvedFrom,
        ...(payload.type === 'HELLO' && peerjsIdRef.current ? { peerjsId: peerjsIdRef.current } : {}),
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
    },
    [getOrCreatePeerId]
  );

  const stopScreenStream = useCallback(() => {
    if (screenStreamRef.current) {
      screenStreamRef.current.getTracks().forEach((t) => {
        try {
          t.stop();
        } catch {
          // ignore
        }
      });
      screenStreamRef.current = null;
    }
  }, []);

  const stopLocalMedia = useCallback(() => {
    stopScreenStream();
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
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
  }, [stopScreenStream]);

  const replaceOutgoingTrackAcrossAllPeers = useCallback(
    async (kind: 'video' | 'audio', nextTrack: MediaStreamTrack | null) => {
      // 1. PeerJS MediaConnections (replaceTrack for smooth cam <-> screen swap without reconnecting)
      for (const call of peerMediaCallsRef.current.values()) {
        const pc = call.peerConnection;
        if (!pc) continue;
        const cached = senderCacheRef.current.get(pc) ?? {};
        const sender =
          pc.getSenders().find((s) => s.track?.kind === kind) ??
          pc.getTransceivers().find((t) => t.receiver.track?.kind === kind || t.sender.track?.kind === kind)?.sender ??
          cached[kind];
        if (sender) {
          cached[kind] = sender;
          senderCacheRef.current.set(pc, cached);
          await sender.replaceTrack(nextTrack).catch(() => undefined);
        }
      }
      // 2. Fallback raw RTCPeerConnections
      for (const pc of pcsRef.current.values()) {
        const transceiver = pc
          .getTransceivers()
          .find((t) => t.receiver.track?.kind === kind || t.sender.track?.kind === kind);
        if (transceiver) {
          await transceiver.sender.replaceTrack(nextTrack).catch(() => undefined);
          try {
            transceiver.direction = nextTrack ? 'sendrecv' : 'recvonly';
          } catch {
            // ignore
          }
        }
      }
    },
    []
  );

  const callRemoteOverPeerJs = useCallback(
    (remotePeerJsId: string, remoteLocalId?: string, remoteAlias?: string) => {
      const peer = peerInstanceRef.current;
      const stream = localStreamRef.current;
      if (!peer || !peer.open || !stream || !remotePeerJsId || remotePeerJsId === peer.id) return;
      if (peerMediaCallsRef.current.has(remotePeerJsId)) return;

      const resolvedId = remoteLocalId || peerJsToLocalIdRef.current.get(remotePeerJsId) || remotePeerJsId;
      try {
        const call = peer.call(remotePeerJsId, stream, {
          metadata: {
            peerId: getOrCreatePeerId(),
            peerjsId: peer.id,
            alias: selfAliasRef.current,
            hasVideo: camOnRef.current || screenOnRef.current,
            hasAudio: micOnRef.current,
            screenSharing: screenOnRef.current,
          },
        });
        if (!call) return;
        peerMediaCallsRef.current.set(remotePeerJsId, call);
        const pc = call.peerConnection;
        if (pc) {
          senderCacheRef.current.set(pc, {
            video: pc.getSenders().find((s) => s.track?.kind === 'video'),
            audio: pc.getSenders().find((s) => s.track?.kind === 'audio'),
          });
        }

        call.on('stream', (remoteStream) => {
          const meta = remoteMetaRef.current.get(resolvedId);
          setRemotePeers((prev) => {
            const tile: RemotePeerTile = {
              peerId: resolvedId,
              peerjsId: remotePeerJsId,
              alias: meta?.alias || remoteAlias || 'Scholar',
              stream: remoteStream,
              hasVideo: remoteStream.getVideoTracks().length > 0 && (meta?.hasVideo ?? true),
              hasAudio: remoteStream.getAudioTracks().length > 0 && (meta?.hasAudio ?? true),
              screenSharing: meta?.screenSharing,
            };
            const idx = prev.findIndex((p) => p.peerId === resolvedId || p.peerjsId === remotePeerJsId);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = { ...next[idx], ...tile };
              return next;
            }
            return [...prev, tile];
          });
        });

        call.on('close', () => {
          peerMediaCallsRef.current.delete(remotePeerJsId);
        });
        call.on('error', () => {
          peerMediaCallsRef.current.delete(remotePeerJsId);
        });
      } catch {
        // ignore transient call error
      }
    },
    [getOrCreatePeerId]
  );

  const wirePeerDataConnRef = useRef<
    (conn: DataConnection, remoteLocalId?: string, remoteAlias?: string) => void
  >(() => undefined);

  const wirePeerDataConn = useCallback(
    (conn: DataConnection, remoteLocalId?: string, remoteAlias?: string) => {
      if (!conn || !conn.peer) return;
      const existing = peerDataConnsRef.current.get(conn.peer);
      if (existing && existing.open && existing !== conn) return;

      peerDataConnsRef.current.set(conn.peer, conn);
      if (remoteLocalId) {
        peerJsToLocalIdRef.current.set(conn.peer, remoteLocalId);
      }

      const handleOpen = () => {
        setPeerDataCount(peerDataConnsRef.current.size);
        onPeerConnectedRef.current?.();
        try {
          conn.send({
            kind: 'MEDIA_STATE',
            roomId,
            peerId: getOrCreatePeerId(),
            peerjsId: peerjsIdRef.current,
            alias: selfAliasRef.current,
            hasVideo: (camOnRef.current || screenOnRef.current) && !callEndedRef.current,
            hasAudio: micOnRef.current && !callEndedRef.current,
            screenSharing: screenOnRef.current,
          } satisfies PeerSyncPacket);

          // Mesh discovery: share known PeerJS peers so multi-student rooms connect automatically
          const knownPeers: Array<{ peerId: string; peerjsId: string; alias: string }> = [];
          remoteMetaRef.current.forEach((meta, lid) => {
            if (meta.peerjsId && meta.peerjsId !== conn.peer) {
              knownPeers.push({ peerId: lid, peerjsId: meta.peerjsId, alias: meta.alias });
            }
          });
          if (knownPeers.length > 0) {
            conn.send({
              kind: 'PEERS_LIST',
              roomId,
              peers: knownPeers,
            } satisfies PeerSyncPacket);
          }
        } catch {
          // ignore
        }

        // Glare-free two-way PeerJS call initiation: lower PeerJS ID initiates, or fallback if stream ready
        const myJsId = peerjsIdRef.current;
        if (localStreamRef.current && myJsId && myJsId < conn.peer) {
          callRemoteOverPeerJs(conn.peer, remoteLocalId, remoteAlias);
        } else if (localStreamRef.current) {
          window.setTimeout(() => {
            if (
              localStreamRef.current &&
              !peerMediaCallsRef.current.has(conn.peer) &&
              peerInstanceRef.current?.open
            ) {
              callRemoteOverPeerJs(conn.peer, remoteLocalId, remoteAlias);
            }
          }, 1200);
        }
      };

      if (conn.open) handleOpen();
      conn.on('open', handleOpen);

      conn.on('data', (raw) => {
        const pkt = raw as PeerSyncPacket | null;
        if (!pkt || typeof pkt !== 'object' || pkt.roomId !== roomId) return;

        if (pkt.kind === 'TIMER_SYNC') {
          onPeerTimerSyncRef.current?.({
            running: pkt.running,
            secondsLeft: pkt.secondsLeft,
            updatedAtMs: pkt.updatedAtMs,
            senderAlias: pkt.senderAlias,
          });
        } else if (pkt.kind === 'CHAT_MSG') {
          onPeerChatMessageRef.current?.(pkt.message);
        } else if (pkt.kind === 'ROOM_STATE') {
          onPeerRoomStateRef.current?.(pkt.room);
        } else if (pkt.kind === 'MEDIA_STATE') {
          peerJsToLocalIdRef.current.set(pkt.peerjsId, pkt.peerId);
          remoteMetaRef.current.set(pkt.peerId, {
            alias: pkt.alias,
            hasVideo: pkt.hasVideo,
            hasAudio: pkt.hasAudio,
            peerjsId: pkt.peerjsId,
            screenSharing: pkt.screenSharing,
          });
          setRemotePeers((prev) => {
            const idx = prev.findIndex((p) => p.peerId === pkt.peerId || p.peerjsId === pkt.peerjsId);
            if (idx >= 0) {
              const next = [...prev];
              next[idx] = {
                ...next[idx],
                peerjsId: pkt.peerjsId,
                alias: pkt.alias,
                hasVideo: pkt.hasVideo,
                hasAudio: pkt.hasAudio,
                screenSharing: pkt.screenSharing,
              };
              return next;
            }
            return [
              ...prev,
              {
                peerId: pkt.peerId,
                peerjsId: pkt.peerjsId,
                alias: pkt.alias,
                stream: null,
                hasVideo: pkt.hasVideo,
                hasAudio: pkt.hasAudio,
                screenSharing: pkt.screenSharing,
              },
            ];
          });
        } else if (pkt.kind === 'PEERS_LIST') {
          const peer = peerInstanceRef.current;
          if (!peer || !peer.open) return;
          for (const entry of pkt.peers) {
            if (!entry.peerjsId || entry.peerjsId === peer.id) continue;
            if (!peerDataConnsRef.current.has(entry.peerjsId)) {
              try {
                const outgoing = peer.connect(entry.peerjsId, {
                  reliable: true,
                  metadata: { peerId: getOrCreatePeerId(), alias: selfAliasRef.current },
                });
                wirePeerDataConnRef.current(outgoing, entry.peerId, entry.alias);
              } catch {
                // ignore
              }
            }
          }
        } else if (pkt.kind === 'MODERATE') {
          const turnOffCam = pkt.targetKind === 'video' || pkt.targetKind === 'both';
          const turnOffMic = pkt.targetKind === 'audio' || pkt.targetKind === 'both';
          if (turnOffCam && camOnRef.current) setCamOn(false);
          if (turnOffMic && micOnRef.current) {
            setMicOn(false);
            setAiDiscussOn(false);
          }
          const notice =
            pkt.targetKind === 'video'
              ? 'The room host turned off your camera.'
              : 'The room host muted your microphone.';
          setMediaNote(notice);
          onModerationNoticeRef.current?.(notice);
        }
      });

      conn.on('close', () => {
        peerDataConnsRef.current.delete(conn.peer);
        setPeerDataCount(peerDataConnsRef.current.size);
      });
      conn.on('error', () => {
        peerDataConnsRef.current.delete(conn.peer);
        setPeerDataCount(peerDataConnsRef.current.size);
      });
    },
    [callRemoteOverPeerJs, getOrCreatePeerId, roomId]
  );

  useEffect(() => {
    wirePeerDataConnRef.current = wirePeerDataConn;
  }, [wirePeerDataConn]);

  const connectToPeerJsTarget = useCallback(
    (remotePeerJsId?: string, remoteLocalId?: string, remoteAlias?: string) => {
      const peer = peerInstanceRef.current;
      if (!peer || !peer.open || !remotePeerJsId || remotePeerJsId === peer.id) return;
      if (!peerDataConnsRef.current.has(remotePeerJsId)) {
        try {
          const conn = peer.connect(remotePeerJsId, {
            reliable: true,
            metadata: { peerId: getOrCreatePeerId(), alias: selfAliasRef.current },
          });
          wirePeerDataConn(conn, remoteLocalId, remoteAlias);
        } catch {
          // ignore
        }
      }
      if (localStreamRef.current && peer.id < remotePeerJsId && !peerMediaCallsRef.current.has(remotePeerJsId)) {
        callRemoteOverPeerJs(remotePeerJsId, remoteLocalId, remoteAlias);
      }
    },
    [callRemoteOverPeerJs, getOrCreatePeerId, wirePeerDataConn]
  );

  const closeAllConnections = useCallback(() => {
    peerMediaCallsRef.current.forEach((call) => {
      try {
        call.close();
      } catch {
        // ignore
      }
    });
    peerMediaCallsRef.current.clear();

    peerDataConnsRef.current.forEach((conn) => {
      try {
        conn.close();
      } catch {
        // ignore
      }
    });
    peerDataConnsRef.current.clear();
    setPeerDataCount(0);

    pcsRef.current.forEach((pc) => {
      try {
        pc.onicecandidate = null;
        pc.ontrack = null;
        pc.onsignalingstatechange = null;
        pc.oniceconnectionstatechange = null;
        pc.onconnectionstatechange = null;
        pc.close();
      } catch {
        // ignore
      }
    });
    pcsRef.current.clear();
    remoteMetaRef.current.clear();
    pendingIceRef.current.clear();
    pendingRenegotiationRef.current.clear();
    makingOfferRef.current.clear();
    setRemotePeers([]);
  }, []);

  const attachLocalTracksToPc = useCallback(
    async (pc: RTCPeerConnection, stream: MediaStream | null, ensureRecvTransceivers: boolean) => {
      for (const kind of ['video', 'audio'] as const) {
        const track = stream?.getTracks().find((t) => t.kind === kind) ?? null;
        const transceiver = pc
          .getTransceivers()
          .find((t) => t.receiver.track?.kind === kind || t.sender.track?.kind === kind);
        if (transceiver) {
          await transceiver.sender.replaceTrack(track).catch(() => undefined);
          try {
            transceiver.direction = track ? 'sendrecv' : 'recvonly';
          } catch {
            // ignore
          }
        } else if (track && stream) {
          pc.addTrack(track, stream);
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
      await pc.addIceCandidate(new RTCIceCandidate(candidate)).catch(() => undefined);
    }
  }, []);

  const sendOfferRef = useRef<(remoteId: string) => Promise<void>>(async () => undefined);

  const createPeerConn = useCallback(
    (remoteId: string, remoteAlias: string, hasVideo: boolean, hasAudio: boolean) => {
      const existing = pcsRef.current.get(remoteId);
      if (existing) return existing;

      remoteMetaRef.current.set(remoteId, { alias: remoteAlias, hasVideo, hasAudio });

      const pc = new RTCPeerConnection({
        iceServers: iceServersRef.current,
        iceCandidatePoolSize: 4,
      });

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

      pc.onsignalingstatechange = () => {
        if (pc.signalingState === 'stable' && pendingRenegotiationRef.current.has(remoteId)) {
          pendingRenegotiationRef.current.delete(remoteId);
          void sendOfferRef.current(remoteId);
        }
      };

      pc.oniceconnectionstatechange = () => {
        if (pc.iceConnectionState === 'failed') {
          try {
            pc.restartIce?.();
            void sendOfferRef.current(remoteId);
          } catch {
            // ignore
          }
        }
      };

      pc.onconnectionstatechange = () => {
        const st = pc.connectionState;
        if (st === 'closed') {
          pcsRef.current.delete(remoteId);
          pendingRenegotiationRef.current.delete(remoteId);
          remoteMetaRef.current.delete(remoteId);
          setRemotePeers((prev) => prev.filter((p) => p.peerId !== remoteId));
          return;
        }
        setRemotePeers((prev) =>
          prev.map((p) => (p.peerId === remoteId ? { ...p, connState: st } : p))
        );
        if (st === 'failed') {
          try {
            pc.restartIce();
          } catch {
            // ignore
          }
        }
      };

      pc.ontrack = (ev) => {
        const baseStream = ev.streams[0];
        const freshStream = baseStream ? new MediaStream(baseStream.getTracks()) : new MediaStream([ev.track]);
        const meta = remoteMetaRef.current.get(remoteId);
        const itemAlias = meta?.alias || remoteAlias;
        const itemHasVideo = meta?.hasVideo ?? (ev.track.kind === 'video' ? true : hasVideo);
        const itemHasAudio = meta?.hasAudio ?? (ev.track.kind === 'audio' ? true : hasAudio);

        setRemotePeers((prev) => {
          const idx = prev.findIndex((p) => p.peerId === remoteId);
          const prevItem = idx >= 0 ? prev[idx] : null;
          if (prevItem?.peerjsId && peerMediaCallsRef.current.has(prevItem.peerjsId)) {
            return prev; // Prefer active PeerJS MediaConnection stream when connected
          }
          const combinedTracks = prevItem?.stream
            ? new MediaStream([
                ...prevItem.stream.getTracks().filter((t) => t.id !== ev.track.id && t.readyState === 'live'),
                ...(baseStream ? baseStream.getTracks() : [ev.track]),
              ])
            : freshStream;
          const uniqueTracks: MediaStreamTrack[] = [];
          const seenTrackIds = new Set<string>();
          combinedTracks.getTracks().forEach((t) => {
            if (!seenTrackIds.has(t.id)) {
              seenTrackIds.add(t.id);
              uniqueTracks.push(t);
            }
          });
          const item: RemotePeerTile = {
            peerId: remoteId,
            peerjsId: meta?.peerjsId,
            alias: itemAlias,
            stream: new MediaStream(uniqueTracks),
            hasVideo: ev.track.kind === 'video' ? (meta?.hasVideo ?? true) : (prevItem?.hasVideo ?? itemHasVideo),
            hasAudio: ev.track.kind === 'audio' ? (meta?.hasAudio ?? true) : (prevItem?.hasAudio ?? itemHasAudio),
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
      const meta = remoteMetaRef.current.get(remoteId);
      if (meta?.peerjsId && peerMediaCallsRef.current.has(meta.peerjsId)) {
        return; // Already connected via PeerJS MediaConnection
      }
      const pc = createPeerConn(
        remoteId,
        meta?.alias ?? 'Scholar',
        meta?.hasVideo ?? false,
        meta?.hasAudio ?? false
      );
      if (pc.signalingState !== 'stable' || makingOfferRef.current.has(remoteId)) {
        pendingRenegotiationRef.current.add(remoteId);
        return;
      }

      makingOfferRef.current.add(remoteId);
      try {
        await attachLocalTracksToPc(pc, localStreamRef.current, true);
        const offer = await pc.createOffer();
        await pc.setLocalDescription(offer);
        sendSignal({
          type: 'OFFER',
          roomId,
          from: peerIdRef.current,
          to: remoteId,
          alias: selfAliasRef.current,
          hasVideo: camOnRef.current || screenOnRef.current,
          hasAudio: micOnRef.current,
          sdp: offer,
        });
      } catch {
        // ignore transient signaling error
      } finally {
        makingOfferRef.current.delete(remoteId);
      }
    },
    [attachLocalTracksToPc, createPeerConn, roomId, sendSignal]
  );

  useEffect(() => {
    sendOfferRef.current = sendOfferToPeer;
  }, [sendOfferToPeer]);

  // 1. Strictly client-side PeerJS Cloud initialization inside useEffect (zero SSR window errors)
  useEffect(() => {
    let active = true;
    const localPeerId = getOrCreatePeerId();
    const myPeerJsId = getOrCreatePeerJsId();

    async function initPeerJs() {
      try {
        const [iceServers, { default: PeerCtor }] = await Promise.all([
          fetchIceServersFromApi(),
          import('peerjs'),
        ]);
        if (!active) return;
        iceServersRef.current = iceServers;

        // Default free PeerJS Cloud server (0.peerjs.com) — zero API keys
        const peer = new PeerCtor(myPeerJsId, {
          debug: 0,
          config: { iceServers },
        });
        peerInstanceRef.current = peer;

        peer.on('open', (id) => {
          if (!active) return;
          peerjsIdRef.current = id;
          setPeerJsStatus('connected');
          onPeerOpenRef.current?.(id);

          sendSignal({
            type: 'HELLO',
            roomId,
            from: localPeerId,
            peerjsId: id,
            alias: selfAliasRef.current,
            hasVideo: (camOnRef.current || screenOnRef.current) && !callEndedRef.current,
            hasAudio: micOnRef.current && !callEndedRef.current,
          });

          if (hostPeerHint && hostPeerHint !== id) {
            connectToPeerJsTarget(hostPeerHint, hostPeerHint, 'Host');
          }

          // Connect to any peers already discovered before PeerJS opened
          remoteMetaRef.current.forEach((meta, rId) => {
            if (meta.peerjsId && meta.peerjsId !== id) {
              connectToPeerJsTarget(meta.peerjsId, rId, meta.alias);
            }
          });
        });

        peer.on('connection', (conn) => {
          if (!active) return;
          const meta = (conn.metadata ?? {}) as { peerId?: string; alias?: string };
          wirePeerDataConn(conn, meta.peerId, meta.alias);
        });

        peer.on('call', (call) => {
          if (!active) return;
          const meta = (call.metadata ?? {}) as {
            peerId?: string;
            peerjsId?: string;
            alias?: string;
            hasVideo?: boolean;
            hasAudio?: boolean;
            screenSharing?: boolean;
          };
          const resolvedId = meta.peerId || peerJsToLocalIdRef.current.get(call.peer) || call.peer;
          if (meta.peerId) {
            peerJsToLocalIdRef.current.set(call.peer, meta.peerId);
            remoteMetaRef.current.set(meta.peerId, {
              alias: meta.alias || 'Scholar',
              hasVideo: meta.hasVideo ?? true,
              hasAudio: meta.hasAudio ?? true,
              peerjsId: call.peer,
              screenSharing: meta.screenSharing,
            });
          }
          peerMediaCallsRef.current.set(call.peer, call);

          try {
            // Two-way simultaneous video/audio stream response
            call.answer(localStreamRef.current ?? undefined);
            const pc = call.peerConnection;
            if (pc) {
              senderCacheRef.current.set(pc, {
                video: pc.getSenders().find((s) => s.track?.kind === 'video'),
                audio: pc.getSenders().find((s) => s.track?.kind === 'audio'),
              });
            }
          } catch {
            // ignore answer failure
          }

          call.on('stream', (remoteStream) => {
            const knownMeta = remoteMetaRef.current.get(resolvedId);
            setRemotePeers((prev) => {
              const tile: RemotePeerTile = {
                peerId: resolvedId,
                peerjsId: call.peer,
                alias: knownMeta?.alias || meta.alias || 'Scholar',
                stream: remoteStream,
                hasVideo: remoteStream.getVideoTracks().length > 0 && (knownMeta?.hasVideo ?? meta.hasVideo ?? true),
                hasAudio: remoteStream.getAudioTracks().length > 0 && (knownMeta?.hasAudio ?? meta.hasAudio ?? true),
                screenSharing: knownMeta?.screenSharing ?? meta.screenSharing,
              };
              const idx = prev.findIndex((p) => p.peerId === resolvedId || p.peerjsId === call.peer);
              if (idx >= 0) {
                const next = [...prev];
                next[idx] = { ...next[idx], ...tile };
                return next;
              }
              return [...prev, tile];
            });
          });

          call.on('close', () => {
            peerMediaCallsRef.current.delete(call.peer);
          });
          call.on('error', () => {
            peerMediaCallsRef.current.delete(call.peer);
          });
        });

        peer.on('error', () => {
          if (!active) return;
          setPeerJsStatus('offline');
        });

        peer.on('disconnected', () => {
          if (!active) return;
          setPeerJsStatus('connecting');
          try {
            if (!peer.destroyed) peer.reconnect();
          } catch {
            // ignore
          }
        });
      } catch {
        if (active) setPeerJsStatus('offline');
      }
    }

    void initPeerJs();

    return () => {
      active = false;
      const p = peerInstanceRef.current;
      peerInstanceRef.current = null;
      if (p) {
        try {
          p.destroy();
        } catch {
          // ignore
        }
      }
    };
  }, [connectToPeerJsTarget, getOrCreatePeerId, getOrCreatePeerJsId, hostPeerHint, roomId, sendSignal, wirePeerDataConn]);

  // 2. Instant Camera & Mic Preview on Room Entry (getUserMedia({ video: true, audio: true }))
  useEffect(() => {
    let active = true;
    const localPeerId = getOrCreatePeerId();

    async function initInstantMedia() {
      if (!navigator.mediaDevices?.getUserMedia) {
        if (!active) return;
        setCamOn(false);
        setMicOn(false);
        setMediaNote('Camera/microphone API unavailable — text chat, MIKO voice & sprint timer stay live.');
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({ video: true, audio: true });
        if (!active) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => undefined);
        }
        setCamOn(stream.getVideoTracks().length > 0);
        setMicOn(stream.getAudioTracks().length > 0);
        setCallEnded(false);
        setMediaNote('Live Camera & Mic streaming — ready for two-way PeerJS calls.');

        // Call any connected PeerJS peers & upgrade existing fallback RTCPeerConnections
        peerDataConnsRef.current.forEach((conn, rJsId) => {
          const rLocal = peerJsToLocalIdRef.current.get(rJsId);
          if (conn.open) callRemoteOverPeerJs(rJsId, rLocal);
        });
        for (const [remoteId, pc] of pcsRef.current.entries()) {
          await attachLocalTracksToPc(pc, stream, false);
          void sendOfferToPeer(remoteId);
        }
        sendSignal({
          type: 'HELLO',
          roomId,
          from: localPeerId,
          peerjsId: peerjsIdRef.current,
          alias: selfAliasRef.current,
          hasVideo: stream.getVideoTracks().length > 0,
          hasAudio: stream.getAudioTracks().length > 0,
        });
      } catch {
        // Fallback cleanly to audio-only if camera fails/missing, or cam-off if headless
        try {
          const audioOnly = await navigator.mediaDevices.getUserMedia({ video: false, audio: true });
          if (!active) {
            audioOnly.getTracks().forEach((t) => t.stop());
            return;
          }
          localStreamRef.current = audioOnly;
          setCamOn(false);
          setMicOn(true);
          setCallEnded(false);
          setMediaNote('Microphone active (no webcam detected) — live audio & PeerJS sync active.');
        } catch {
          if (!active) return;
          setCamOn(false);
          setMicOn(false);
          setMediaNote('Camera/microphone not attached or blocked — use controls to retry anytime.');
        }
      }
    }

    void initInstantMedia();

    return () => {
      active = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  const handleToggleMic = useCallback(async () => {
    speechQueue.unlockAudio();
    sfx.play('click');
    const nextMic = !micOnRef.current;

    const existingAudio = localStreamRef.current?.getAudioTracks() ?? [];
    if (existingAudio.length > 0) {
      existingAudio.forEach((t) => {
        t.enabled = nextMic;
      });
      setMicOn(nextMic);
      if (!nextMic && aiDiscussOn) setAiDiscussOn(false);
      setCallEnded(false);
    } else if (nextMic && navigator.mediaDevices?.getUserMedia) {
      try {
        const audioStream = await navigator.mediaDevices.getUserMedia({
          video: false,
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        const audioTrack = audioStream.getAudioTracks()[0];
        if (audioTrack) {
          if (!localStreamRef.current) {
            localStreamRef.current = new MediaStream([audioTrack]);
          } else {
            localStreamRef.current.addTrack(audioTrack);
          }
          await replaceOutgoingTrackAcrossAllPeers('audio', audioTrack);
          peerDataConnsRef.current.forEach((conn, rJsId) => {
            if (conn.open) callRemoteOverPeerJs(rJsId, peerJsToLocalIdRef.current.get(rJsId));
          });
          setMicOn(true);
          setCallEnded(false);
        }
      } catch {
        setMediaNote('Microphone unavailable or permission denied.');
        setMicOn(false);
        return;
      }
    } else {
      setMicOn(nextMic);
    }

    broadcastPeerData({
      kind: 'MEDIA_STATE',
      roomId,
      peerId: getOrCreatePeerId(),
      peerjsId: peerjsIdRef.current,
      alias: selfAliasRef.current,
      hasVideo: camOnRef.current || screenOnRef.current,
      hasAudio: nextMic,
      screenSharing: screenOnRef.current,
    });
    sendSignal({
      type: 'HELLO',
      roomId,
      from: getOrCreatePeerId(),
      peerjsId: peerjsIdRef.current,
      alias: selfAliasRef.current,
      hasVideo: camOnRef.current || screenOnRef.current,
      hasAudio: nextMic,
    });
  }, [
    aiDiscussOn,
    broadcastPeerData,
    callRemoteOverPeerJs,
    getOrCreatePeerId,
    replaceOutgoingTrackAcrossAllPeers,
    roomId,
    sendSignal,
  ]);

  const handleToggleCam = useCallback(async () => {
    speechQueue.unlockAudio();
    sfx.play('click');
    const nextCam = !camOnRef.current;

    if (screenOnRef.current) {
      stopScreenStream();
      setScreenOn(false);
    }

    const existingVideo = localStreamRef.current?.getVideoTracks() ?? [];
    if (!nextCam) {
      existingVideo.forEach((t) => {
        t.enabled = false;
      });
      setCamOn(false);
      await replaceOutgoingTrackAcrossAllPeers('video', null);
    } else if (existingVideo.some((t) => t.readyState === 'live')) {
      const liveTrack = existingVideo.find((t) => t.readyState === 'live')!;
      liveTrack.enabled = true;
      setCamOn(true);
      setCallEnded(false);
      if (localVideoRef.current && localStreamRef.current) {
        localVideoRef.current.srcObject = localStreamRef.current;
        localVideoRef.current.play().catch(() => undefined);
      }
      await replaceOutgoingTrackAcrossAllPeers('video', liveTrack);
    } else if (navigator.mediaDevices?.getUserMedia) {
      try {
        const camStream = await navigator.mediaDevices.getUserMedia({
          video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' },
          audio: false,
        });
        const camTrack = camStream.getVideoTracks()[0];
        if (camTrack) {
          if (!localStreamRef.current) {
            localStreamRef.current = new MediaStream([camTrack]);
          } else {
            localStreamRef.current.getVideoTracks().forEach((t) => {
              localStreamRef.current?.removeTrack(t);
              t.stop();
            });
            localStreamRef.current.addTrack(camTrack);
          }
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = localStreamRef.current;
            localVideoRef.current.play().catch(() => undefined);
          }
          await replaceOutgoingTrackAcrossAllPeers('video', camTrack);
          peerDataConnsRef.current.forEach((conn, rJsId) => {
            if (conn.open) callRemoteOverPeerJs(rJsId, peerJsToLocalIdRef.current.get(rJsId));
          });
          setCamOn(true);
          setCallEnded(false);
        }
      } catch {
        setMediaNote('Camera unavailable or permission denied.');
        setCamOn(false);
        return;
      }
    }

    broadcastPeerData({
      kind: 'MEDIA_STATE',
      roomId,
      peerId: getOrCreatePeerId(),
      peerjsId: peerjsIdRef.current,
      alias: selfAliasRef.current,
      hasVideo: nextCam,
      hasAudio: micOnRef.current,
      screenSharing: false,
    });
    sendSignal({
      type: 'HELLO',
      roomId,
      from: getOrCreatePeerId(),
      peerjsId: peerjsIdRef.current,
      alias: selfAliasRef.current,
      hasVideo: nextCam,
      hasAudio: micOnRef.current,
    });
  }, [
    broadcastPeerData,
    callRemoteOverPeerJs,
    getOrCreatePeerId,
    replaceOutgoingTrackAcrossAllPeers,
    roomId,
    sendSignal,
    stopScreenStream,
  ]);

  const stopScreenShareAndRestoreCam = useCallback(async () => {
    stopScreenStream();
    setScreenOn(false);
    const camTrack = localStreamRef.current?.getVideoTracks().find((t) => t.readyState === 'live') ?? null;
    if (camTrack) {
      camTrack.enabled = camOnRef.current;
    }
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = camOnRef.current ? localStreamRef.current : null;
      if (camOnRef.current && localStreamRef.current) {
        localVideoRef.current.play().catch(() => undefined);
      }
    }
    await replaceOutgoingTrackAcrossAllPeers('video', camOnRef.current ? camTrack : null);
    broadcastPeerData({
      kind: 'MEDIA_STATE',
      roomId,
      peerId: getOrCreatePeerId(),
      peerjsId: peerjsIdRef.current,
      alias: selfAliasRef.current,
      hasVideo: camOnRef.current,
      hasAudio: micOnRef.current,
      screenSharing: false,
    });
    sendSignal({
      type: 'HELLO',
      roomId,
      from: getOrCreatePeerId(),
      peerjsId: peerjsIdRef.current,
      alias: selfAliasRef.current,
      hasVideo: camOnRef.current,
      hasAudio: micOnRef.current,
    });
    setMediaNote(camOnRef.current ? 'Stopped screen share — back on live webcam.' : 'Stopped screen share.');
  }, [broadcastPeerData, getOrCreatePeerId, replaceOutgoingTrackAcrossAllPeers, roomId, sendSignal, stopScreenStream]);

  const handleToggleScreenShare = useCallback(async () => {
    speechQueue.unlockAudio();
    sfx.play('click');

    if (screenOnRef.current) {
      await stopScreenShareAndRestoreCam();
      return;
    }

    if (!navigator.mediaDevices?.getDisplayMedia) {
      setMediaNote('Screen sharing is not supported in this browser.');
      return;
    }

    try {
      const dispStream = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      const screenTrack = dispStream.getVideoTracks()[0];
      if (!screenTrack) return;

      screenStreamRef.current = dispStream;
      setScreenOn(true);
      setCallEnded(false);

      if (!localStreamRef.current) {
        localStreamRef.current = new MediaStream([screenTrack]);
      }

      if (localVideoRef.current) {
        localVideoRef.current.srcObject = dispStream;
        localVideoRef.current.play().catch(() => undefined);
      }

      // Live swap via replaceTrack across all PeerJS MediaConnections & WebRTC senders
      await replaceOutgoingTrackAcrossAllPeers('video', screenTrack);
      peerDataConnsRef.current.forEach((conn, rJsId) => {
        if (conn.open) callRemoteOverPeerJs(rJsId, peerJsToLocalIdRef.current.get(rJsId));
      });

      screenTrack.onended = () => {
        if (screenOnRef.current) {
          void stopScreenShareAndRestoreCam();
        }
      };

      broadcastPeerData({
        kind: 'MEDIA_STATE',
        roomId,
        peerId: getOrCreatePeerId(),
        peerjsId: peerjsIdRef.current,
        alias: selfAliasRef.current,
        hasVideo: true,
        hasAudio: micOnRef.current,
        screenSharing: true,
      });
      sendSignal({
        type: 'HELLO',
        roomId,
        from: getOrCreatePeerId(),
        peerjsId: peerjsIdRef.current,
        alias: selfAliasRef.current,
        hasVideo: true,
        hasAudio: micOnRef.current,
      });
      setMediaNote('Sharing your screen live via PeerJS replaceTrack.');
    } catch {
      setMediaNote('Screen share cancelled.');
    }
  }, [
    broadcastPeerData,
    callRemoteOverPeerJs,
    getOrCreatePeerId,
    replaceOutgoingTrackAcrossAllPeers,
    roomId,
    sendSignal,
    stopScreenShareAndRestoreCam,
  ]);

  const handleEndCall = useCallback(() => {
    sfx.play('click');
    setCamOn(false);
    setMicOn(false);
    setScreenOn(false);
    setAiDiscussOn(false);
    setCallEnded(true);
    stopLocalMedia();
    peerMediaCallsRef.current.forEach((c) => {
      try {
        c.close();
      } catch {
        // ignore
      }
    });
    peerMediaCallsRef.current.clear();
    broadcastPeerData({
      kind: 'MEDIA_STATE',
      roomId,
      peerId: getOrCreatePeerId(),
      peerjsId: peerjsIdRef.current,
      alias: selfAliasRef.current,
      hasVideo: false,
      hasAudio: false,
      screenSharing: false,
    });
    sendSignal({
      type: 'HELLO',
      roomId,
      from: getOrCreatePeerId(),
      peerjsId: peerjsIdRef.current,
      alias: selfAliasRef.current,
      hasVideo: false,
      hasAudio: false,
    });
    setMediaNote('Call ended — click Cam On, Mic On, or Share Screen to rejoin video.');
  }, [broadcastPeerData, getOrCreatePeerId, roomId, sendSignal, stopLocalMedia]);

  const handleLeaveRoom = useCallback(() => {
    sfx.play('click');
    setCamOn(false);
    setMicOn(false);
    setScreenOn(false);
    setAiDiscussOn(false);
    stopLocalMedia();
    sendSignal({
      type: 'BYE',
      roomId,
      from: getOrCreatePeerId(),
    });
    closeAllConnections();
    const p = peerInstanceRef.current;
    peerInstanceRef.current = null;
    if (p) {
      try {
        p.destroy();
      } catch {
        // ignore
      }
    }
    onLeaveRoom?.();
  }, [closeAllConnections, getOrCreatePeerId, onLeaveRoom, roomId, sendSignal, stopLocalMedia]);

  // Signaling relay (BroadcastChannel + Supabase Realtime + /api/rooms/rtc) for peer discovery & fallback WebRTC
  useEffect(() => {
    const peerId = getOrCreatePeerId();
    sinceSeqRef.current = 0;
    seenSignalIdsRef.current.clear();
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
        const meta = remoteMetaRef.current.get(msg.from);
        if (meta?.peerjsId) {
          peerMediaCallsRef.current.get(meta.peerjsId)?.close();
          peerMediaCallsRef.current.delete(meta.peerjsId);
          peerDataConnsRef.current.get(meta.peerjsId)?.close();
          peerDataConnsRef.current.delete(meta.peerjsId);
          setPeerDataCount(peerDataConnsRef.current.size);
        }
        const pc = pcsRef.current.get(msg.from);
        pc?.close();
        pcsRef.current.delete(msg.from);
        remoteMetaRef.current.delete(msg.from);
        pendingIceRef.current.delete(msg.from);
        pendingRenegotiationRef.current.delete(msg.from);
        setRemotePeers((prev) => prev.filter((p) => p.peerId !== msg.from));
        return;
      }

      if (msg.type === 'HELLO') {
        const prevMeta = remoteMetaRef.current.get(msg.from);
        const resolvedJsId = msg.peerjsId || prevMeta?.peerjsId;
        if (resolvedJsId) {
          peerJsToLocalIdRef.current.set(resolvedJsId, msg.from);
        }
        const metaChanged =
          !prevMeta ||
          prevMeta.alias !== msg.alias ||
          prevMeta.hasVideo !== msg.hasVideo ||
          prevMeta.hasAudio !== msg.hasAudio ||
          prevMeta.peerjsId !== resolvedJsId;

        remoteMetaRef.current.set(msg.from, {
          alias: msg.alias,
          hasVideo: msg.hasVideo,
          hasAudio: msg.hasAudio,
          peerjsId: resolvedJsId,
          screenSharing: prevMeta?.screenSharing,
        });

        if (metaChanged) {
          setRemotePeers((prev) => {
            if (prev.some((p) => p.peerId === msg.from)) {
              return prev.map((p) =>
                p.peerId === msg.from
                  ? {
                      ...p,
                      hasVideo: msg.hasVideo,
                      hasAudio: msg.hasAudio,
                      alias: msg.alias,
                      ...(resolvedJsId ? { peerjsId: resolvedJsId } : {}),
                    }
                  : p
              );
            }
            return [
              ...prev,
              {
                peerId: msg.from,
                peerjsId: resolvedJsId,
                alias: msg.alias,
                stream: null,
                hasVideo: msg.hasVideo,
                hasAudio: msg.hasAudio,
              },
            ];
          });
        }

        if (resolvedJsId) {
          connectToPeerJsTarget(resolvedJsId, msg.from, msg.alias);
        }

        if (peerId > msg.from && !pcsRef.current.has(msg.from) && !(resolvedJsId && peerMediaCallsRef.current.has(resolvedJsId))) {
          await sendOfferToPeer(msg.from);
        }
        return;
      }

      if (msg.to !== peerId) return;

      if (msg.type === 'MODERATE') {
        const turnOffCam = msg.targetKind === 'video' || msg.targetKind === 'both';
        const turnOffMic = msg.targetKind === 'audio' || msg.targetKind === 'both';
        if (turnOffCam && camOnRef.current) void handleToggleCam();
        if (turnOffMic && micOnRef.current) void handleToggleMic();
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
          peerjsId: prevMeta?.peerjsId,
        };
        remoteMetaRef.current.set(msg.from, nextMeta);

        const pc = createPeerConn(msg.from, nextMeta.alias, nextMeta.hasVideo, nextMeta.hasAudio);
        const polite = peerId < msg.from;
        const collision = makingOfferRef.current.has(msg.from) || pc.signalingState !== 'stable';
        if (collision) {
          if (!polite) return;
          await pc.setLocalDescription({ type: 'rollback' }).catch(() => undefined);
        }

        await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
        await flushPendingIce(msg.from, pc);
        await attachLocalTracksToPc(pc, localStreamRef.current, false);
        const answer = await pc.createAnswer();
        await pc.setLocalDescription(answer);
        sendSignal({
          type: 'ANSWER',
          roomId,
          from: peerId,
          to: msg.from,
          alias: selfAliasRef.current,
          hasVideo: camOnRef.current || screenOnRef.current,
          hasAudio: micOnRef.current,
          sdp: answer,
        });
      } else if (msg.type === 'ANSWER') {
        const pc = pcsRef.current.get(msg.from);
        if (pc && pc.signalingState === 'have-local-offer') {
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          await flushPendingIce(msg.from, pc);
        }
      } else if (msg.type === 'ICE') {
        const pc = pcsRef.current.get(msg.from);
        if (!pc || !pc.remoteDescription) {
          const list = pendingIceRef.current.get(msg.from) ?? [];
          list.push(msg.candidate);
          pendingIceRef.current.set(msg.from, list);
        } else {
          pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => undefined);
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
            void supaChannel.send({
              type: 'broadcast',
              event: 'rtc',
              payload: {
                type: 'HELLO',
                roomId,
                from: peerId,
                peerjsId: peerjsIdRef.current || undefined,
                alias: selfAliasRef.current,
                hasVideo: camOnRef.current || screenOnRef.current,
                hasAudio: micOnRef.current,
                sigId: `hello-sub-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
              },
            });
          }
        });
    }

    sendSignal({
      type: 'HELLO',
      roomId,
      from: peerId,
      peerjsId: peerjsIdRef.current || undefined,
      alias: selfAliasRef.current,
      hasVideo: camOnRef.current || screenOnRef.current,
      hasAudio: micOnRef.current,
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
            peers: Array<{ peerId: string; peerjsId?: string; alias: string; hasVideo: boolean; hasAudio: boolean }>;
          };
        };
        if (!active || !json.ok || !json.data) return;

        for (const p of json.data.peers) {
          const existing = remoteMetaRef.current.get(p.peerId);
          if (
            !existing ||
            existing.alias !== p.alias ||
            existing.hasVideo !== p.hasVideo ||
            existing.hasAudio !== p.hasAudio ||
            existing.peerjsId !== p.peerjsId
          ) {
            await handleSignal({
              type: 'HELLO',
              roomId,
              from: p.peerId,
              peerjsId: p.peerjsId,
              alias: p.alias,
              hasVideo: p.hasVideo,
              hasAudio: p.hasAudio,
            });
          }
        }

        sinceSeqRef.current = Math.max(sinceSeqRef.current, json.data.latestSeq);
        for (const ev of json.data.events) {
          await handleSignal(ev);
        }
      } catch {
        // ignore transient poll failure
      }
    };

    const sendByeBeacon = () => {
      const payload = {
        sigId: `bye-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        type: 'BYE' as const,
        roomId,
        from: peerId,
      };
      try {
        bc?.postMessage(payload);
      } catch {
        // ignore
      }
      if (typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
        const blob = new Blob([JSON.stringify(payload)], { type: 'application/json' });
        if (navigator.sendBeacon('/api/rooms/rtc', blob)) return;
      }
      void fetch('/api/rooms/rtc', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        keepalive: true,
      }).catch(() => undefined);
    };

    window.addEventListener('pagehide', sendByeBeacon);
    window.addEventListener('beforeunload', sendByeBeacon);

    void pollHttpSignals();
    const pollTimer = setInterval(() => void pollHttpSignals(), 650);
    const heartbeatTimer = setInterval(() => {
      sendSignal({
        type: 'HELLO',
        roomId,
        from: peerId,
        peerjsId: peerjsIdRef.current || undefined,
        alias: selfAliasRef.current,
        hasVideo: camOnRef.current || screenOnRef.current,
        hasAudio: micOnRef.current,
      });
    }, 6000);

    return () => {
      active = false;
      clearInterval(pollTimer);
      clearInterval(heartbeatTimer);
      window.removeEventListener('pagehide', sendByeBeacon);
      window.removeEventListener('beforeunload', sendByeBeacon);
      sendByeBeacon();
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
      closeAllConnections();
      stopLocalMedia();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [roomId]);

  // Continuous live group discussion listener
  useEffect(() => {
    if (!aiDiscussOn) {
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
    let errorRetries = 0;

    const start = () => {
      if (cancelled) return;
      try {
        rec = new SpeechCtor();
        rec.lang = toSpeechRecognitionLang(language);
        rec.continuous = true;
        rec.interimResults = true;

        rec.onresult = (ev) => {
          errorRetries = 0;
          if (cancelled) return;
          if (
            mikoSpeakingRef.current ||
            speechQueue.isSpeakingOrCoolingDown(1100) ||
            Date.now() < echoCooldownUntilRef.current
          ) {
            return;
          }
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
              onUtteranceRef.current(cleanQuery, true);
            }
          }
        };

        rec.onerror = (ev) => {
          if (ev.error === 'not-allowed' || ev.error === 'service-not-allowed') {
            cancelled = true;
            setAiDiscussOn(false);
            setMediaNote('Microphone blocked — allow mic access to let MIKO listen to your discussion.');
            return;
          }
          if (ev.error === 'audio-capture' || ev.error === 'network' || ev.error === 'aborted') {
            errorRetries += 1;
            if (errorRetries >= 3) {
              cancelled = true;
              setAiDiscussOn(false);
              setMediaNote('Live voice listener paused (microphone or speech service unavailable).');
            }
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
          rec.onerror = null;
          rec.stop();
        } catch {
          // ignore
        }
      }
    };
  }, [aiDiscussOn, language, mikoName]);

  const mikoAnim: MikoAnimationState = mikoSpeaking
    ? 'speaking'
    : mikoThinking
      ? 'thinking'
      : aiDiscussOn
        ? 'listening'
        : 'idle';

  const remainingPeerMatchesByAlias = new Map<string, number>();
  for (const p of remotePeers) {
    const k = p.alias.toLowerCase();
    remainingPeerMatchesByAlias.set(k, (remainingPeerMatchesByAlias.get(k) ?? 0) + 1);
  }
  const nonPeerMembers = members.filter((m) => {
    if (m.isSelf) return false;
    const k = m.alias.toLowerCase();
    const count = remainingPeerMatchesByAlias.get(k) ?? 0;
    if (count > 0) {
      remainingPeerMatchesByAlias.set(k, count - 1);
      return false;
    }
    return true;
  });

  const handleModeratePeer = useCallback(
    (targetPeerId: string, targetAlias: string, kind: 'video' | 'audio') => {
      if (!isHost || !peerIdRef.current) return;
      sfx.play('click');
      const targetMeta = remoteMetaRef.current.get(targetPeerId);
      if (targetMeta?.peerjsId) {
        const dc = peerDataConnsRef.current.get(targetMeta.peerjsId);
        if (dc?.open) {
          try {
            dc.send({ kind: 'MODERATE', roomId, targetKind: kind } satisfies PeerSyncPacket);
          } catch {
            // ignore
          }
        }
      }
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

  const localVideoVisible = (camOn || screenOn) && !callEnded;

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-3.5 space-y-3">
      {/* Stage Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-2 text-xs">
          <Radio className={`w-3.5 h-3.5 ${localVideoVisible || micOn ? 'text-[#27A644] animate-pulse' : 'text-[#D0D6E0]'}`} />
          <span className="font-semibold text-[#F7F8F8]">Live Study Room Cams &amp; AI Voice Stage</span>
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-medium ${
              peerJsStatus === 'connected'
                ? 'bg-[#27A644]/15 border-[#27A644]/40 text-[#27A644]'
                : peerJsStatus === 'connecting'
                  ? 'bg-[#E3B341]/15 border-[#E3B341]/40 text-[#E3B341]'
                  : 'bg-[#141516] border-[#23252A] text-[#8A8F98]'
            }`}
          >
            <Wifi className="w-2.5 h-2.5" />
            {peerJsStatus === 'connected'
              ? `PeerJS Cloud P2P${peerDataCount > 0 ? ` (${peerDataCount})` : ''}`
              : peerJsStatus === 'connecting'
                ? 'PeerJS Connecting…'
                : 'Local Relay'}
          </span>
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

          <Button size="sm" variant={camOn ? 'mint' : 'secondary'} onClick={() => void handleToggleCam()}>
            {camOn ? <Video className="w-3.5 h-3.5" /> : <VideoOff className="w-3.5 h-3.5" />}
            {camOn ? 'Cam On' : 'Turn Live Cam On'}
          </Button>

          <Button size="sm" variant={micOn ? 'mint' : 'secondary'} onClick={() => void handleToggleMic()}>
            {micOn ? <Mic className="w-3.5 h-3.5" /> : <MicOff className="w-3.5 h-3.5" />}
            {micOn ? 'Audio On' : 'Turn Live Audio On'}
          </Button>

          <Button size="sm" variant={screenOn ? 'violet' : 'secondary'} onClick={() => void handleToggleScreenShare()}>
            {screenOn ? <MonitorOff className="w-3.5 h-3.5" /> : <MonitorUp className="w-3.5 h-3.5" />}
            {screenOn ? 'Stop Sharing' : 'Share Screen'}
          </Button>

          <Button
            size="sm"
            variant={aiDiscussOn ? 'violet' : 'secondary'}
            onClick={() => {
              speechQueue.unlockAudio();
              sfx.play('click');
              const next = !aiDiscussOn;
              setAiDiscussOn(next);
              if (next && !micOn) void handleToggleMic();
            }}
          >
            <Bot className="w-3.5 h-3.5" />
            {aiDiscussOn ? `${mikoName} Listening Live` : 'AI Listen & Discuss'}
          </Button>

          {(camOn || micOn || screenOn) && (
            <Button size="sm" variant="danger" onClick={handleEndCall}>
              <PhoneOff className="w-3.5 h-3.5" />
              End Call
            </Button>
          )}

          {onLeaveRoom && (
            <Button size="sm" variant="secondary" onClick={handleLeaveRoom}>
              <LogOut className="w-3.5 h-3.5" />
              Leave Room
            </Button>
          )}
        </div>
      </div>

      {/* Multi-User Responsive Video Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {/* 1. Local Learner Video Tile (muted to prevent audio feedback/echo) */}
        <div
          className={`relative rounded-[10px] bg-[#08090A] border overflow-hidden aspect-video flex items-center justify-center ${
            localVideoVisible ? 'border-[#27A644]/55' : 'border-[#23252A]'
          }`}
        >
          <video
            ref={localVideoRef}
            muted
            autoPlay
            playsInline
            className={`w-full h-full object-cover ${screenOn ? '' : 'scale-x-[-1]'} ${localVideoVisible ? 'block' : 'hidden'}`}
          />
          {!localVideoVisible && (
            <div className="flex flex-col items-center gap-1.5 text-xs text-[#8A8F98] px-3 text-center">
              <div className="w-11 h-11 rounded-full bg-[#141516] border border-[#23252A] flex items-center justify-center text-base font-heading font-semibold text-[#27A644]">
                {selfAlias.slice(0, 1).toUpperCase()}
              </div>
              <span>{selfAlias} (You)</span>
              <span className="text-[10px] text-[#62666D]">Click &ldquo;Turn Live Cam On&rdquo; or &ldquo;Share Screen&rdquo; to turn video on</span>
            </div>
          )}
          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
            <span className="px-2 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[11px] font-medium text-[#F7F8F8] truncate">
              {selfAlias} (You){screenOn ? ' • Sharing Screen' : ''}
            </span>
            <span className="px-1.5 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[10px]">
              {micOn ? <Mic className="w-3 h-3 text-[#27A644]" /> : <MicOff className="w-3 h-3 text-[#8A8F98]" />}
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
                onAskMikoTrigger('__QUIZ_US__');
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

      {/* Live Status, Privacy Proof & Discussion Overheard Ticker */}
      <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#8A8F98]">
        <div className="flex flex-wrap items-center gap-2">
          <span>{mediaNote}</span>
          <span
            data-testid="privacy-proof-badge"
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-[#27A644]/10 border border-[#27A644]/35 text-[10px] font-mono text-[#3FB950]"
          >
            0 KB video stored • P2P + On-device
          </span>
        </div>
        {aiDiscussOn && overheardText && (
          <span className="text-[#D0D6E0] truncate max-w-md">
            Discussion heard: &ldquo;{overheardText}&rdquo;
          </span>
        )}
      </div>
    </div>
  );
}
