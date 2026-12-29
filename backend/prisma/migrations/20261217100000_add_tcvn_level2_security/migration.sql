-- TCVN 14423:2026 Level 2 security lifecycle, MFA, idle session & 5-field audit log schema
ALTER TABLE "users"
  ADD COLUMN IF NOT EXISTS "disabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "disabled_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "owner_manager" TEXT,
  ADD COLUMN IF NOT EXISTS "last_login_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "last_active_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "tracking_started_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "password_changed_at" TIMESTAMP(3),
  ADD COLUMN IF NOT EXISTS "must_change_password" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "password_history" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "mfa_enabled" BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS "mfa_secret_encrypted" TEXT,
  ADD COLUMN IF NOT EXISTS "mfa_recovery_hashes" JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS "mfa_last_step" INTEGER;

CREATE TABLE IF NOT EXISTS "security_audit_logs" (
  "id" TEXT NOT NULL,
  "event_type" TEXT NOT NULL DEFAULT 'ACCESS',
  "action" TEXT NOT NULL,
  "severity" TEXT NOT NULL DEFAULT 'info',
  "source_ip" TEXT NOT NULL,
  "target_host" TEXT NOT NULL,
  "target_account" TEXT NOT NULL,
  "actor_id" TEXT,
  "device" TEXT NOT NULL DEFAULT 'DauThauNXB',
  "alert_type" TEXT,
  "details" JSONB,
  "occurred_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "security_audit_logs_pkey" PRIMARY KEY ("id")
);

CREATE INDEX IF NOT EXISTS "security_audit_logs_occurred_at_idx" ON "security_audit_logs"("occurred_at" DESC);
CREATE INDEX IF NOT EXISTS "security_audit_logs_action_idx" ON "security_audit_logs"("action");
CREATE INDEX IF NOT EXISTS "security_audit_logs_target_account_idx" ON "security_audit_logs"("target_account");
