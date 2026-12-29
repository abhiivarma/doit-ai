import 'server-only';

export type RtcSignalType = 'HELLO' | 'BYE' | 'OFFER' | 'ANSWER' | 'ICE' | 'MODERATE';

export interface RtcSignalInput {
  sigId?: string;
  type: RtcSignalType;
  roomId: string;
  from: string;
  to?: string;
  peerjsId?: string;
  alias?: string;
  hasVideo?: boolean;
  hasAudio?: boolean;
  isScreenSharing?: boolean;
  targetKind?: 'video' | 'audio' | 'both';
  sdp?: unknown;
  candidate?: unknown;
}

export interface RtcSignalMessage extends RtcSignalInput {
  seq: number;
  createdAt: number;
}

export interface RtcPeerPresence {
  peerId: string;
  roomId: string;
  peerjsId?: string;
  alias: string;
  hasVideo: boolean;
  hasAudio: boolean;
  updatedAt: number;
}

interface RoomRtcBucket {
  seq: number;
  events: RtcSignalMessage[];
  peers: Record<string, RtcPeerPresence>;
  lastActivityAt: number;
}

interface RtcStoreState {
  rooms: Record<string, RoomRtcBucket>;
}

const PEER_TTL_MS = 18_000;
const ROOM_IDLE_TTL_MS = 2 * 60 * 60 * 1000;
const MAX_EVENTS_PER_ROOM = 300;

function getRtcStore(): RtcStoreState {
  const g = globalThis as unknown as { __doitRtcSignalStore?: RtcStoreState };
  if (!g.__doitRtcSignalStore) {
    g.__doitRtcSignalStore = { rooms: {} };
  }
  return g.__doitRtcSignalStore;
}

function getOrCreateBucket(roomId: string): RoomRtcBucket {
  const store = getRtcStore();
  const now = Date.now();

  // Opportunistic cleanup of expired idle rooms
  for (const [id, bucket] of Object.entries(store.rooms)) {
    if (now - bucket.lastActivityAt > ROOM_IDLE_TTL_MS) {
      delete store.rooms[id];
    }
  }

  if (!store.rooms[roomId]) {
    store.rooms[roomId] = {
      seq: 0,
      events: [],
      peers: {},
      lastActivityAt: now,
    };
  }
  return store.rooms[roomId];
}

function prunePeers(bucket: RoomRtcBucket, now: number): void {
  for (const [pid, peer] of Object.entries(bucket.peers)) {
    if (now - peer.updatedAt > PEER_TTL_MS) {
      delete bucket.peers[pid];
    }
  }
}

export function postRtcSignal(input: RtcSignalInput): RtcSignalMessage {
  const bucket = getOrCreateBucket(input.roomId);
  const now = Date.now();
  bucket.lastActivityAt = now;

  let shouldPushEvent = true;
  if (input.type === 'HELLO') {
    const prev = bucket.peers[input.from];
    const nextAlias = input.alias?.trim() || 'Scholar';
    const nextHasVideo = Boolean(input.hasVideo);
    const nextHasAudio = Boolean(input.hasAudio);
    const nextPeerJsId = input.peerjsId?.trim() || prev?.peerjsId;
    // Avoid filling event ring buffer with unchanged 6s HELLO heartbeats
    if (
      prev &&
      prev.alias === nextAlias &&
      prev.hasVideo === nextHasVideo &&
      prev.hasAudio === nextHasAudio &&
      prev.peerjsId === nextPeerJsId
    ) {
      shouldPushEvent = false;
    }
    bucket.peers[input.from] = {
      peerId: input.from,
      roomId: input.roomId,
      ...(nextPeerJsId ? { peerjsId: nextPeerJsId } : {}),
      alias: nextAlias,
      hasVideo: nextHasVideo,
      hasAudio: nextHasAudio,
      updatedAt: now,
    };
  } else if (input.type === 'BYE') {
    delete bucket.peers[input.from];
  } else if (bucket.peers[input.from]) {
    bucket.peers[input.from].updatedAt = now;
  }

  if (shouldPushEvent) {
    bucket.seq += 1;
  }

  const saved: RtcSignalMessage = {
    ...input,
    sigId: input.sigId ?? `sig-${now}-${bucket.seq}`,
    seq: bucket.seq,
    createdAt: now,
  };

  if (shouldPushEvent) {
    bucket.events.push(saved);
    if (bucket.events.length > MAX_EVENTS_PER_ROOM) {
      bucket.events = bucket.events.slice(-MAX_EVENTS_PER_ROOM);
    }
  }

  prunePeers(bucket, now);
  return saved;
}

export function pollRtcSignals(
  roomId: string,
  peerId: string,
  sinceSeq: number
): {
  latestSeq: number;
  events: RtcSignalMessage[];
  peers: RtcPeerPresence[];
} {
  const bucket = getOrCreateBucket(roomId);
  const now = Date.now();
  bucket.lastActivityAt = now;
  prunePeers(bucket, now);

  if (peerId && bucket.peers[peerId]) {
    bucket.peers[peerId].updatedAt = now;
  }

  const peers = Object.values(bucket.peers).filter((p) => p.peerId !== peerId);
  if (sinceSeq <= 0) {
    // Still deliver any targeted OFFER/ANSWER/ICE events waiting for this peer before its first poll
    const initialEvents = bucket.events.filter(
      (e) => e.from !== peerId && e.to === peerId
    );
    return {
      latestSeq: bucket.seq,
      events: initialEvents,
      peers,
    };
  }

  const events = bucket.events.filter(
    (e) => e.seq > sinceSeq && e.from !== peerId && (!e.to || e.to === peerId)
  );

  return {
    latestSeq: bucket.seq,
    events,
    peers,
  };
}
