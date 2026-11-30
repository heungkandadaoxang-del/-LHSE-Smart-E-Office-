import crypto from 'crypto';

/**
 * LHSE Smart E-Office Enterprise V3.1 — Office-Scoped ZKTeco Collector Agent Authentication & Validation.
 *
 * Replaces single org-wide shared secret with per-office, per-agent signed canonical requests:
 * - Headers required:
 *     X-LHSE-Agent-Id       : UUID or agentCode of registered office-local agent
 *     X-LHSE-Key-Id         : Credential key identifier (`credentialKeyId` or active rotated previous key)
 *     X-LHSE-Timestamp      : Unix epoch seconds (validated within ±maxSkewSeconds, default ±300s)
 *     X-LHSE-Nonce          : Unique cryptographically random nonce (persisted in `zkteco_agent_nonces` for replay protection)
 *     X-LHSE-Signature      : Hex HMAC-SHA256 over canonical payload:
 *                             `${METHOD}\n${PATH}\n${AGENT_ID}\n${KEY_ID}\n${TIMESTAMP}\n${NONCE}\n${SHA256(BODY)}`
 * - Enforces HTTPS in production (`APP_ENV=production` / `NODE_ENV=production`).
 * - Enforces office isolation: an agent registered to VTE-HQ CANNOT push events for HSA-OFFICE or unauthorized devices.
 * - Enforces batch size cap (`ZKTECO_AGENT_MAX_BATCH_SIZE`, default 500 events/request).
 */

export const DEFAULT_AGENT_MAX_SKEW_SECONDS = 300;
export const DEFAULT_AGENT_MAX_BATCH_SIZE = 500;

export interface ZktecoAgentCredentialView {
  id: string;
  organizationId: string;
  officeId: string;
  agentCode: string;
  authorizedDeviceIds: string[];
  credentialKeyId: string;
  primarySecret: string;
  previousCredentialKeyId?: string | null;
  previousSecret?: string | null;
  previousSecretExpiresAt?: Date | null;
  status: string;
  expiresAt: Date;
  revokedAt?: Date | null;
}

export interface AgentVerificationResult {
  allowed: boolean;
  statusCode: number;
  code: string;
  reason: string;
  matchedKeyId?: string;
  nonce?: string;
  timestampSec?: number;
  bodySha256?: string;
}

export function sha256Hex(body: Buffer | string): string {
  return crypto.createHash('sha256').update(body).digest('hex');
}

export function buildCanonicalAgentString(params: {
  method: string;
  path: string;
  agentId: string;
  keyId: string;
  timestampSec: number;
  nonce: string;
  bodySha256: string;
}): string {
  return [
    params.method.toUpperCase(),
    params.path,
    params.agentId.trim(),
    params.keyId.trim(),
    String(params.timestampSec),
    params.nonce.trim(),
    params.bodySha256.toLowerCase(),
  ].join('\n');
}

export function signAgentRequest(params: {
  method: string;
  path: string;
  agentId: string;
  keyId: string;
  secret: string;
  bodyBuffer: Buffer | string;
  timestampSec?: number;
  nonce?: string;
}): {
  headers: Record<string, string>;
  canonical: string;
  bodySha256: string;
  timestampSec: number;
  nonce: string;
} {
  const timestampSec = params.timestampSec ?? Math.floor(Date.now() / 1000);
  const nonce = params.nonce ?? crypto.randomBytes(16).toString('hex');
  const bodySha256 = sha256Hex(params.bodyBuffer);
  const canonical = buildCanonicalAgentString({
    method: params.method,
    path: params.path,
    agentId: params.agentId,
    keyId: params.keyId,
    timestampSec,
    nonce,
    bodySha256,
  });
  const signature = crypto.createHmac('sha256', params.secret).update(canonical, 'utf8').digest('hex');
  return {
    headers: {
      'X-LHSE-Agent-Id': params.agentId,
      'X-LHSE-Key-Id': params.keyId,
      'X-LHSE-Timestamp': String(timestampSec),
      'X-LHSE-Nonce': nonce,
      'X-LHSE-Signature': signature,
    },
    canonical,
    bodySha256,
    timestampSec,
    nonce,
  };
}

export function verifyAgentRequestSignature(params: {
  method: string;
  path: string;
  headers: Record<string, string | string[] | undefined>;
  bodyBuffer: Buffer | string;
  agent: ZktecoAgentCredentialView;
  isProduction: boolean;
  isHttps: boolean;
  maxSkewSeconds?: number;
  nowSec?: number;
}): AgentVerificationResult {
  const nowSec = params.nowSec ?? Math.floor(Date.now() / 1000);
  const maxSkewSeconds = params.maxSkewSeconds ?? DEFAULT_AGENT_MAX_SKEW_SECONDS;

  if (params.isProduction && !params.isHttps) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'AGENT_HTTPS_REQUIRED',
      reason: 'ZKTeco collector agent requests MUST use HTTPS in production.',
    };
  }

  const normalizedHeaders: Record<string, string | string[] | undefined> = {};
  for (const [k, v] of Object.entries(params.headers)) {
    normalizedHeaders[k.toLowerCase()] = v;
  }

  const getHeader = (name: string): string => {
    const val = normalizedHeaders[name.toLowerCase()];
    return Array.isArray(val) ? String(val[0] || '').trim() : String(val || '').trim();
  };

  const agentIdHeader = getHeader('x-lhse-agent-id');
  const keyIdHeader = getHeader('x-lhse-key-id');
  const tsHeader = getHeader('x-lhse-timestamp');
  const nonceHeader = getHeader('x-lhse-nonce');
  const sigHeader = getHeader('x-lhse-signature');

  if (!agentIdHeader || !keyIdHeader || !tsHeader || !nonceHeader || !sigHeader) {
    return {
      allowed: false,
      statusCode: 401,
      code: 'AGENT_AUTH_HEADERS_MISSING',
      reason: 'Missing required agent authentication headers (X-LHSE-Agent-Id, X-LHSE-Key-Id, X-LHSE-Timestamp, X-LHSE-Nonce, X-LHSE-Signature).',
    };
  }

  if (nonceHeader.length < 16 || nonceHeader.length > 128 || !/^[A-Za-z0-9._-]+$/.test(nonceHeader)) {
    return {
      allowed: false,
      statusCode: 400,
      code: 'AGENT_NONCE_INVALID',
      reason: 'X-LHSE-Nonce must be 16-128 URL-safe alphanumeric characters.',
    };
  }

  const timestampSec = Number(tsHeader);
  if (!Number.isInteger(timestampSec) || Math.abs(nowSec - timestampSec) > maxSkewSeconds) {
    return {
      allowed: false,
      statusCode: 401,
      code: 'AGENT_TIMESTAMP_SKEW',
      reason: `Agent request timestamp exceeds allowed ±${maxSkewSeconds}s window.`,
    };
  }

  if (params.agent.status === 'REVOKED' || params.agent.revokedAt) {
    return {
      allowed: false,
      statusCode: 401,
      code: 'AGENT_REVOKED',
      reason: 'Collector agent credential has been revoked.',
    };
  }

  if (params.agent.status !== 'ACTIVE' && params.agent.status !== 'ROTATING') {
    return {
      allowed: false,
      statusCode: 401,
      code: 'AGENT_INACTIVE',
      reason: `Collector agent is not active (status=${params.agent.status}).`,
    };
  }

  if (params.agent.expiresAt.getTime() <= nowSec * 1000) {
    return {
      allowed: false,
      statusCode: 401,
      code: 'AGENT_EXPIRED',
      reason: 'Collector agent credential has expired and requires rotation.',
    };
  }

  if (agentIdHeader !== params.agent.id && agentIdHeader !== params.agent.agentCode) {
    return {
      allowed: false,
      statusCode: 401,
      code: 'AGENT_IDENTITY_MISMATCH',
      reason: 'Agent header identity does not match registered agent record.',
    };
  }

  const candidateSecrets: Array<{ keyId: string; secret: string }> = [];
  if (keyIdHeader === params.agent.credentialKeyId && params.agent.primarySecret) {
    candidateSecrets.push({ keyId: params.agent.credentialKeyId, secret: params.agent.primarySecret });
  }
  if (
    params.agent.previousCredentialKeyId &&
    keyIdHeader === params.agent.previousCredentialKeyId &&
    params.agent.previousSecret &&
    (!params.agent.previousSecretExpiresAt || params.agent.previousSecretExpiresAt.getTime() > nowSec * 1000)
  ) {
    candidateSecrets.push({ keyId: params.agent.previousCredentialKeyId, secret: params.agent.previousSecret });
  }

  if (candidateSecrets.length === 0) {
    return {
      allowed: false,
      statusCode: 401,
      code: 'AGENT_KEY_ID_INVALID',
      reason: 'Provided X-LHSE-Key-Id is unknown or expired for this collector agent.',
    };
  }

  const bodySha256 = sha256Hex(params.bodyBuffer);
  const canonical = buildCanonicalAgentString({
    method: params.method,
    path: params.path,
    agentId: agentIdHeader,
    keyId: keyIdHeader,
    timestampSec,
    nonce: nonceHeader,
    bodySha256,
  });

  const providedSigBuf = Buffer.from(sigHeader.toLowerCase(), 'utf8');
  for (const candidate of candidateSecrets) {
    const expectedSig = crypto.createHmac('sha256', candidate.secret).update(canonical, 'utf8').digest('hex');
    const expectedSigBuf = Buffer.from(expectedSig, 'utf8');
    if (providedSigBuf.length === expectedSigBuf.length && crypto.timingSafeEqual(providedSigBuf, expectedSigBuf)) {
      return {
        allowed: true,
        statusCode: 200,
        code: 'AGENT_VERIFIED',
        reason: 'Agent canonical HMAC signature verified.',
        matchedKeyId: candidate.keyId,
        nonce: nonceHeader,
        timestampSec,
        bodySha256,
      };
    }
  }

  return {
    allowed: false,
    statusCode: 401,
    code: 'INVALID_AGENT_SIGNATURE',
    reason: 'Invalid ZKTeco agent canonical HMAC-SHA256 signature.',
  };
}

/**
 * Validates server-side office isolation, device ownership, and batch size limits.
 */
export function validateAgentPushScope(params: {
  agent: Pick<ZktecoAgentCredentialView, 'officeId' | 'authorizedDeviceIds'>;
  requestedOfficeId: string;
  requestedDeviceId?: string | null;
  deviceOfficeId?: string | null;
  eventCount: number;
  maxBatchSize?: number;
}): { allowed: boolean; statusCode: number; code: string; reason: string } {
  const maxBatchSize = params.maxBatchSize ?? DEFAULT_AGENT_MAX_BATCH_SIZE;

  if (params.eventCount <= 0) {
    return {
      allowed: false,
      statusCode: 400,
      code: 'AGENT_EMPTY_BATCH',
      reason: 'Attendance push batch must contain at least one event.',
    };
  }

  if (params.eventCount > maxBatchSize) {
    return {
      allowed: false,
      statusCode: 400,
      code: 'AGENT_BATCH_TOO_LARGE',
      reason: `Batch size (${params.eventCount}) exceeds maximum allowed (${maxBatchSize} events per push).`,
    };
  }

  if (params.requestedOfficeId !== params.agent.officeId) {
    return {
      allowed: false,
      statusCode: 403,
      code: 'DENY_AGENT_CROSS_OFFICE',
      reason: 'Office-scoped collector agent cannot push attendance events for a different office.',
    };
  }

  if (params.requestedDeviceId) {
    if (params.deviceOfficeId && params.deviceOfficeId !== params.agent.officeId) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'DENY_AGENT_DEVICE_OFFICE_MISMATCH',
        reason: 'Target ZKTeco device does not belong to this agent office.',
      };
    }
    if (
      params.agent.authorizedDeviceIds.length > 0 &&
      !params.agent.authorizedDeviceIds.includes(params.requestedDeviceId)
    ) {
      return {
        allowed: false,
        statusCode: 403,
        code: 'DENY_AGENT_UNAUTHORIZED_DEVICE',
        reason: 'Target ZKTeco device is not authorized for this collector agent identity.',
      };
    }
  }

  return {
    allowed: true,
    statusCode: 200,
    code: 'ALLOW_AGENT_SCOPE',
    reason: 'Agent office, device, and batch size validated.',
  };
}
