-- Kết quả dò dữ liệu nhạy cảm bằng OpenDLP. Chỉ thêm bảng và một quyền mới, không đổi dữ liệu đang có.
CREATE TABLE "dlp_items" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "source" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "project_id" TEXT,
    "owner_id" TEXT,
    "refs" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
    "version" TEXT NOT NULL,
    "rules_version" TEXT NOT NULL,
    "size" INTEGER NOT NULL DEFAULT 0,
    "level" INTEGER NOT NULL DEFAULT 0,
    "findings" JSONB NOT NULL DEFAULT '[]',
    "note" TEXT,
    "status" TEXT NOT NULL DEFAULT 'NEW',
    "reviewed_by" TEXT,
    "reviewed_at" TIMESTAMP(3),
    "review_note" TEXT,
    "missing_at" TIMESTAMP(3),
    "scanned_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dlp_items_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "dlp_items_key_key" ON "dlp_items"("key");
CREATE INDEX "dlp_items_level_scanned_at_idx" ON "dlp_items"("level", "scanned_at" DESC);
CREATE INDEX "dlp_items_refs_idx" ON "dlp_items" USING GIN ("refs");

CREATE TABLE "dlp_scans" (
    "id" TEXT NOT NULL,
    "trigger" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'RUNNING',
    "started_by" TEXT,
    "total" INTEGER NOT NULL DEFAULT 0,
    "scanned" INTEGER NOT NULL DEFAULT 0,
    "skipped" INTEGER NOT NULL DEFAULT 0,
    "flagged" INTEGER NOT NULL DEFAULT 0,
    "failed" INTEGER NOT NULL DEFAULT 0,
    "error" TEXT,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMP(3),
    CONSTRAINT "dlp_scans_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "dlp_scans_started_at_idx" ON "dlp_scans"("started_at" DESC);

CREATE TABLE "dlp_rules" (
    "code" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "level" INTEGER NOT NULL DEFAULT 1,
    "regex" TEXT,
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "updated_by" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "dlp_rules_pkey" PRIMARY KEY ("code")
);

INSERT INTO "permissions" ("id", "key", "display_name", "description", "category") VALUES
  (gen_random_uuid()::text, 'security:monitor', 'Giám sát an ninh dữ liệu', 'Xem cảnh báo Wazuh và kết quả dò dữ liệu nhạy cảm, đánh dấu báo nhầm, chỉnh mẫu dò', 'admin')
ON CONFLICT ("key") DO NOTHING;
