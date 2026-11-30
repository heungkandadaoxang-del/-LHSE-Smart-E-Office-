-- LHSE Smart E-Office Enterprise V3.1 — Office-Scoped ZKTeco Agent Identity, Persistent Nonce Replay Protection & Payroll Constraints
-- Non-destructive additive migration (expands schema from 51 to 53 tables).

CREATE TABLE IF NOT EXISTS public.zkteco_agents (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  office_id uuid NOT NULL REFERENCES public.offices(id),
  agent_code varchar(60) NOT NULL UNIQUE,
  agent_name varchar(160) NOT NULL,
  authorized_device_ids_json jsonb NOT NULL DEFAULT '[]'::jsonb,
  credential_key_id varchar(60) NOT NULL,
  secret_encrypted text NOT NULL,
  previous_credential_key_id varchar(60),
  previous_secret_encrypted text,
  previous_secret_expires_at timestamptz,
  allowed_cidr varchar(120) NOT NULL DEFAULT '',
  expires_at timestamptz NOT NULL,
  last_heartbeat_at timestamptz,
  last_sync_at timestamptz,
  revoked_at timestamptz,
  revocation_reason text NOT NULL DEFAULT '',
  created_by uuid,
  updated_by uuid,
  status varchar(30) NOT NULL DEFAULT 'ACTIVE',
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1
);

CREATE INDEX IF NOT EXISTS idx_zkteco_agents_org_office
  ON public.zkteco_agents (organization_id, office_id, status);

CREATE TABLE IF NOT EXISTS public.zkteco_agent_nonces (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  organization_id uuid NOT NULL REFERENCES public.organizations(id),
  agent_id uuid NOT NULL REFERENCES public.zkteco_agents(id) ON DELETE CASCADE,
  nonce varchar(128) NOT NULL,
  request_timestamp_sec integer NOT NULL,
  body_sha256 varchar(64) NOT NULL,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT uq_zkteco_agent_nonce UNIQUE (agent_id, nonce)
);

CREATE INDEX IF NOT EXISTS idx_zkteco_agent_nonces_expires_at
  ON public.zkteco_agent_nonces (expires_at);
