import 'server-only';

export type RtcSignalType = 'HELLO' | 'BYE' | 'OFFER' | 'ANSWER' | 'ICE' | 'MODERATE';

export interface RtcSignalInput {
  sigId?: string;
  type: RtcSignalType;
  roomId: string;
  from: string;
  to?: string;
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
  alias: string;
  hasVideo: boolean;
  hasAudio: boolean;
  isScreenSharing?: boolean;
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
  bucket.seq += 1;

  if (input.type === 'HELLO') {
    bucket.peers[input.from] = {
      peerId: input.from,
      roomId: input.roomId,
      alias: input.alias?.trim() || 'Scholar',
      hasVideo: Boolean(input.hasVideo),
      hasAudio: Boolean(input.hasAudio),
      isScreenSharing: Boolean(input.isScreenSharing),
      updatedAt: now,
    };
  } else if (input.type === 'BYE') {
    delete bucket.peers[input.from];
  } else if (bucket.peers[input.from]) {
    bucket.peers[input.from].updatedAt = now;
  }

  const saved: RtcSignalMessage = {
    ...input,
    seq: bucket.seq,
    createdAt: now,
  };

  bucket.events.push(saved);
  if (bucket.events.length > MAX_EVENTS_PER_ROOM) {
    bucket.events = bucket.events.slice(-MAX_EVENTS_PER_ROOM);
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
    return {
      latestSeq: bucket.seq,
      events: [],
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
