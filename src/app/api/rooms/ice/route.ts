import { apiSuccess, getRequestId } from '@/lib/server/limits';

export interface IceServerEntry {
  urls: string | string[];
  username?: string;
  credential?: string;
}

const DEFAULT_STUN_SERVERS: IceServerEntry[] = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' },
  { urls: 'stun:global.stun.twilio.com:3478' },
];

// Public OpenRelay TURN fallback so Wi-Fi <-> Mobile Hotspot (CGNAT / symmetric NAT)
// works out-of-the-box over UDP/TCP port 80 and 443 even without custom TURN env vars.
const DEFAULT_OPEN_RELAY_TURN: IceServerEntry[] = [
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
  },
];

export async function GET() {
  const requestId = getRequestId();
  const iceServers: IceServerEntry[] = [...DEFAULT_STUN_SERVERS];
  let turnSource: 'env' | 'metered' | 'openrelay' = 'openrelay';

  // 1. Custom TURN server from env (highest priority for production reliability)
  const customTurnUrl = (process.env.TURN_URL || process.env.NEXT_PUBLIC_TURN_URL || '').trim();
  const customTurnUser = (process.env.TURN_USERNAME || process.env.NEXT_PUBLIC_TURN_USERNAME || '').trim();
  const customTurnCred = (process.env.TURN_CREDENTIAL || process.env.NEXT_PUBLIC_TURN_CREDENTIAL || '').trim();

  if (customTurnUrl) {
    iceServers.push({
      urls: customTurnUrl
        .split(',')
        .map((u) => u.trim())
        .filter(Boolean),
      ...(customTurnUser ? { username: customTurnUser } : {}),
      ...(customTurnCred ? { credential: customTurnCred } : {}),
    });
    turnSource = 'env';
  }

  // 2. Optional Metered.ca API credentials for dynamic ephemeral TURN keys
  const meteredDomain = (process.env.METERED_DOMAIN || '').trim();
  const meteredApiKey = (process.env.METERED_API_KEY || '').trim();
  if (turnSource === 'openrelay' && meteredDomain && meteredApiKey) {
    try {
      const res = await fetch(
        `https://${meteredDomain}/api/v1/turn/credentials?apiKey=${encodeURIComponent(meteredApiKey)}`,
        { signal: AbortSignal.timeout(3500) }
      );
      if (res.ok) {
        const dynamicServers = (await res.json()) as IceServerEntry[];
        if (Array.isArray(dynamicServers) && dynamicServers.length > 0) {
          iceServers.push(...dynamicServers);
          turnSource = 'metered';
        }
      }
    } catch {
      // Fall through cleanly to OpenRelay TURN
    }
  }

  // 3. Always ensure TURN fallback exists for mobile hotspots & strict carrier NATs
  if (turnSource === 'openrelay') {
    iceServers.push(...DEFAULT_OPEN_RELAY_TURN);
  }

  return apiSuccess(
    {
      iceServers,
      turnSource,
      turnCount: iceServers.filter((s) =>
        (Array.isArray(s.urls) ? s.urls : [s.urls]).some((u) => u.startsWith('turn'))
      ).length,
    },
    requestId
  );
}
