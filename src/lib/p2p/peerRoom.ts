import type { LocalRoomRecord, RoomChatMessage } from '@/lib/local/db';

export type PeerSyncPacket =
  | {
      kind: 'TIMER_SYNC';
      roomId: string;
      running: boolean;
      secondsLeft: number;
      updatedAtMs: number;
      senderAlias: string;
    }
  | {
      kind: 'CHAT_MSG';
      roomId: string;
      message: RoomChatMessage;
    }
  | {
      kind: 'ROOM_STATE';
      roomId: string;
      room: LocalRoomRecord;
    }
  | {
      kind: 'MEDIA_STATE';
      roomId: string;
      peerId: string;
      peerjsId: string;
      alias: string;
      hasVideo: boolean;
      hasAudio: boolean;
      screenSharing: boolean;
    }
  | {
      kind: 'PEERS_LIST';
      roomId: string;
      peers: Array<{ peerId: string; peerjsId: string; alias: string }>;
    }
  | {
      kind: 'MODERATE';
      roomId: string;
      targetKind: 'video' | 'audio' | 'both';
    };

/**
 * Generates a PeerJS-Cloud-compatible identifier ([A-Za-z0-9_-] only).
 */
export function toPeerJsSafeId(roomId: string, localPeerId: string): string {
  const safeRoom = roomId.replace(/[^A-Za-z0-9_-]/g, '').slice(-16) || 'room';
  const safePeer = localPeerId.replace(/[^A-Za-z0-9_-]/g, '').slice(-18) || 'peer';
  return `doit_${safeRoom}_${safePeer}`;
}
