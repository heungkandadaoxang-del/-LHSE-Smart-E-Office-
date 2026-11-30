-- Rollback for 0004_v31_security_hardening.sql (use only during controlled staging rollback)
DROP TABLE IF EXISTS public.zkteco_agent_nonces;
DROP TABLE IF EXISTS public.zkteco_agents;
