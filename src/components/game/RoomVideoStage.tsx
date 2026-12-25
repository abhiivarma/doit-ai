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
} from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { StaticMiko } from '@/components/miko/StaticMiko';
import { detectWakePhrase } from '@/features/miko/wakeWord';
import { toSpeechRecognitionLang } from '@/lib/i18n/languages';
import { sfx } from '@/features/miko/sfx';
import { speechQueue } from '@/features/miko/speechQueue';
import type { MikoAnimationState } from '@/lib/contracts/entities';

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
  | { type: 'HELLO'; roomId: string; from: string; alias: string; hasVideo: boolean; hasAudio: boolean }
  | { type: 'BYE'; roomId: string; from: string }
  | { type: 'OFFER'; roomId: string; from: string; to: string; alias: string; sdp: RTCSessionDescriptionInit }
  | { type: 'ANSWER'; roomId: string; from: string; to: string; sdp: RTCSessionDescriptionInit }
  | { type: 'ICE'; roomId: string; from: string; to: string; candidate: RTCIceCandidateInit };

function RemoteVideoCard({ peer }: { peer: RemotePeerTile }) {
  const videoRef = useRef<HTMLVideoElement | null>(null);

  useEffect(() => {
    const el = videoRef.current;
    if (!el) return;
    if (peer.stream) {
      el.srcObject = peer.stream;
      el.play().catch(() => undefined);
    } else {
      el.srcObject = null;
    }
  }, [peer.stream]);

  const showVideo = Boolean(peer.stream && peer.stream.getVideoTracks().length > 0 && peer.hasVideo);

  return (
    <div className="relative rounded-[10px] bg-[#08090A] border border-[#23252A] overflow-hidden aspect-video flex items-center justify-center">
      {peer.stream && (
        <video
          ref={videoRef}
          autoPlay
          playsInline
          className={`w-full h-full object-cover ${showVideo ? 'block' : 'hidden'}`}
        />
      )}
      {!showVideo && (
        <div className="flex flex-col items-center gap-1.5 text-xs text-[#8A8F98]">
          <div className="w-11 h-11 rounded-full bg-[#141516] border border-[#23252A] flex items-center justify-center text-base font-heading font-semibold text-[#D0D6E0]">
            {peer.alias.slice(0, 1).toUpperCase()}
          </div>
          <span>{peer.alias}</span>
        </div>
      )}
      <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
        <span className="px-2 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[11px] font-medium text-[#F7F8F8] truncate">
          {peer.alias}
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
  const [aiDiscussOn, setAiDiscussOn] = useState(false);
  const [mediaNote, setMediaNote] = useState<string>('Opt-in Discord Stage: click Live Cam or Live Audio to stream across tabs & discuss with MIKO.');
  const [overheardText, setOverheardText] = useState<string | null>(null);
  const [remotePeers, setRemotePeers] = useState<RemotePeerTile[]>([]);

  const localVideoRef = useRef<HTMLVideoElement | null>(null);
  const localStreamRef = useRef<MediaStream | null>(null);
  const peerIdRef = useRef<string>('');
  const pcsRef = useRef<Map<string, RTCPeerConnection>>(new Map());
  const bcRef = useRef<BroadcastChannel | null>(null);
  const onUtteranceRef = useRef(onDiscussionUtterance);
  const echoCooldownUntilRef = useRef<number>(0);

  useEffect(() => {
    onUtteranceRef.current = onDiscussionUtterance;
  }, [onDiscussionUtterance]);

  useEffect(() => {
    if (!mikoSpeaking) {
      // Brief acoustic cooldown after speaker playback ends so speakers don't self-trigger SpeechRecognition
      echoCooldownUntilRef.current = Date.now() + 650;
    }
  }, [mikoSpeaking]);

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
    if (localVideoRef.current) {
      localVideoRef.current.srcObject = null;
    }
  }, []);

  const closeAllPcs = useCallback(() => {
    pcsRef.current.forEach((pc) => {
      try {
        pc.close();
      } catch {
        // ignore
      }
    });
    pcsRef.current.clear();
    setRemotePeers([]);
  }, []);

  const createPeerConn = useCallback(
    (remoteId: string, remoteAlias: string, hasVideo: boolean, hasAudio: boolean) => {
      const existing = pcsRef.current.get(remoteId);
      if (existing) return existing;

      const pc = new RTCPeerConnection({
        iceServers: [{ urls: 'stun:stun.l.google.com:19302' }],
      });

      if (localStreamRef.current) {
        localStreamRef.current.getTracks().forEach((track) => {
          pc.addTrack(track, localStreamRef.current!);
        });
      }

      pc.onicecandidate = (ev) => {
        if (ev.candidate && bcRef.current) {
          bcRef.current.postMessage({
            type: 'ICE',
            roomId,
            from: peerIdRef.current,
            to: remoteId,
            candidate: ev.candidate.toJSON(),
          } satisfies RtcSignalPayload);
        }
      };

      pc.ontrack = (ev) => {
        const stream = ev.streams[0] ?? new MediaStream([ev.track]);
        setRemotePeers((prev) => {
          const idx = prev.findIndex((p) => p.peerId === remoteId);
          const item: RemotePeerTile = { peerId: remoteId, alias: remoteAlias, stream, hasVideo, hasAudio };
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
    [roomId]
  );

  // Sync local MediaStream tracks cleanly when Cam / Mic toggles change
  useEffect(() => {
    if (!camOn && !micOn) {
      stopLocalMedia();
      if (bcRef.current) {
        bcRef.current.postMessage({ type: 'BYE', roomId, from: peerIdRef.current } satisfies RtcSignalPayload);
      }
      return;
    }

    let cancelled = false;
    async function acquire() {
      if (!navigator.mediaDevices?.getUserMedia) {
        setMediaNote('Webcam/microphone API unavailable in this browser context.');
        setCamOn(false);
        setMicOn(false);
        return;
      }

      stopLocalMedia();

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          video: camOn ? { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } : false,
          audio: micOn ? { echoCancellation: true, noiseSuppression: true, autoGainControl: true } : false,
        });
        if (cancelled) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        localStreamRef.current = stream;
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream;
          localVideoRef.current.play().catch(() => undefined);
        }

        // Attach tracks to active RTCPeerConnections cleanly
        pcsRef.current.forEach((pc) => {
          const senders = pc.getSenders();
          stream.getTracks().forEach((track) => {
            const match = senders.find((s) => s.track?.kind === track.kind);
            if (match) {
              match.replaceTrack(track).catch(() => undefined);
            } else {
              pc.addTrack(track, stream);
            }
          });
        });

        setMediaNote(
          camOn && micOn
            ? 'Live Cam + Audio active — broadcasting cleanly across joined tabs.'
            : camOn
              ? 'Live Cam active on stage.'
              : 'Live Audio Mic active on stage.'
        );

        bcRef.current?.postMessage({
          type: 'HELLO',
          roomId,
          from: peerIdRef.current,
          alias: selfAlias,
          hasVideo: camOn,
          hasAudio: micOn,
        } satisfies RtcSignalPayload);
      } catch {
        setMediaNote('Camera or microphone unavailable or permission denied — AI chat & sprint timer stay live.');
        if (camOn) setCamOn(false);
        if (micOn) setMicOn(false);
      }
    }

    acquire();

    return () => {
      cancelled = true;
    };
  }, [camOn, micOn, roomId, selfAlias, stopLocalMedia]);

  // WebRTC BroadcastChannel signaling for real multi-tab "all cams" live video + audio
  useEffect(() => {
    if (!peerIdRef.current) {
      peerIdRef.current = `peer-${Math.random().toString(36).slice(2, 9)}`;
    }
    let bc: BroadcastChannel | null = null;
    try {
      bc = new BroadcastChannel(`doit-ai-rtc-${roomId}`);
      bcRef.current = bc;
      bc.onmessage = async (ev) => {
        const msg = ev.data as RtcSignalPayload;
        if (!msg || msg.roomId !== roomId || msg.from === peerIdRef.current) return;

        if (msg.type === 'BYE') {
          const pc = pcsRef.current.get(msg.from);
          pc?.close();
          pcsRef.current.delete(msg.from);
          setRemotePeers((prev) => prev.filter((p) => p.peerId !== msg.from));
          return;
        }

        if (msg.type === 'HELLO') {
          setRemotePeers((prev) => {
            if (prev.some((p) => p.peerId === msg.from)) {
              return prev.map((p) =>
                p.peerId === msg.from ? { ...p, hasVideo: msg.hasVideo, hasAudio: msg.hasAudio, alias: msg.alias } : p
              );
            }
            return [
              ...prev,
              { peerId: msg.from, alias: msg.alias, stream: null, hasVideo: msg.hasVideo, hasAudio: msg.hasAudio },
            ];
          });

          // Higher peerId initiates WebRTC offer cleanly to avoid glare
          if (peerIdRef.current > msg.from && localStreamRef.current) {
            const pc = createPeerConn(msg.from, msg.alias, msg.hasVideo, msg.hasAudio);
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
            bc?.postMessage({
              type: 'OFFER',
              roomId,
              from: peerIdRef.current,
              to: msg.from,
              alias: selfAlias,
              sdp: offer,
            } satisfies RtcSignalPayload);
          }
          return;
        }

        if (msg.to !== peerIdRef.current) return;

        if (msg.type === 'OFFER') {
          const pc = createPeerConn(msg.from, msg.alias, true, true);
          await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          const answer = await pc.createAnswer();
          await pc.setLocalDescription(answer);
          bc?.postMessage({
            type: 'ANSWER',
            roomId,
            from: peerIdRef.current,
            to: msg.from,
            sdp: answer,
          } satisfies RtcSignalPayload);
        } else if (msg.type === 'ANSWER') {
          const pc = pcsRef.current.get(msg.from);
          if (pc) {
            await pc.setRemoteDescription(new RTCSessionDescription(msg.sdp));
          }
        } else if (msg.type === 'ICE') {
          const pc = pcsRef.current.get(msg.from);
          if (pc) {
            pc.addIceCandidate(new RTCIceCandidate(msg.candidate)).catch(() => undefined);
          }
        }
      };

      bc.postMessage({
        type: 'HELLO',
        roomId,
        from: peerIdRef.current,
        alias: selfAlias,
        hasVideo: camOn,
        hasAudio: micOn,
      } satisfies RtcSignalPayload);
    } catch {
      bc = null;
    }

    const peerId = peerIdRef.current;
    return () => {
      try {
        bc?.postMessage({ type: 'BYE', roomId, from: peerId } satisfies RtcSignalPayload);
        bc?.close();
      } catch {
        // ignore
      }
      bcRef.current = null;
      closeAllPcs();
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

  return (
    <div className="rounded-[12px] bg-[#0F1011] border border-[#23252A] p-3.5 space-y-3">
      {/* Stage Header & Controls */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-xs">
          <Radio className={`w-3.5 h-3.5 ${camOn || micOn ? 'text-[#27A644] animate-pulse' : 'text-[#D0D6E0]'}`} />
          <span className="font-semibold text-[#F7F8F8]">Live Study Room Cams &amp; AI Voice Stage</span>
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

          {(camOn || micOn) && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => {
                sfx.play('click');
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

      {/* All Cams Video Grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
        {/* 1. Local Learner Cam Tile */}
        <div
          className={`relative rounded-[10px] bg-[#08090A] border overflow-hidden aspect-video flex items-center justify-center ${
            camOn ? 'border-[#27A644]/55' : 'border-[#23252A]'
          }`}
        >
          <video
            ref={localVideoRef}
            muted
            autoPlay
            playsInline
            className={`w-full h-full object-cover scale-x-[-1] ${camOn ? 'block' : 'hidden'}`}
          />
          {!camOn && (
            <div className="flex flex-col items-center gap-1.5 text-xs text-[#8A8F98] px-3 text-center">
              <div className="w-11 h-11 rounded-full bg-[#141516] border border-[#23252A] flex items-center justify-center text-base font-heading font-semibold text-[#27A644]">
                {selfAlias.slice(0, 1).toUpperCase()}
              </div>
              <span>{selfAlias} (You)</span>
              <span className="text-[10px] text-[#62666D]">Click &ldquo;Turn Live Cam On&rdquo; to show cam</span>
            </div>
          )}
          <div className="absolute bottom-2 left-2 right-2 flex items-center justify-between gap-2 pointer-events-none">
            <span className="px-2 py-0.5 rounded bg-[#08090A]/80 border border-[#23252A] text-[11px] font-medium text-[#F7F8F8] truncate">
              {selfAlias} (You)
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
          <RemoteVideoCard key={peer.peerId} peer={peer} />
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
