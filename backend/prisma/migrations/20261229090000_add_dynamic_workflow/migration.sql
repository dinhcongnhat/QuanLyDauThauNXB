-- Quy trình động: chỉ THÊM bảng, chỉ mục và trigger mới. Không sửa hay xóa bảng,
-- cột, dữ liệu cũ. Tắt tính năng bằng cờ; không cần và không nên gỡ các bảng này.

-- CreateTable
CREATE TABLE "wf_templates" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "retired" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wf_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_template_versions" (
    "id" TEXT NOT NULL,
    "template_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "object_path" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "analysis" JSONB NOT NULL,
    "origin" TEXT NOT NULL DEFAULT 'UPLOAD',
    "note" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wf_template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_fields" (
    "id" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 1,
    "definition" JSONB NOT NULL,
    "retired" BOOLEAN NOT NULL DEFAULT false,
    "updated_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wf_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_workflows" (
    "id" TEXT NOT NULL,
    "workspace" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "case_type" TEXT NOT NULL,
    "project_id" TEXT,
    "base_release_id" TEXT,
    "draft" JSONB NOT NULL,
    "draft_revision" INTEGER NOT NULL DEFAULT 1,
    "retired" BOOLEAN NOT NULL DEFAULT false,
    "created_by" TEXT NOT NULL,
    "updated_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wf_workflows_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_releases" (
    "id" TEXT NOT NULL,
    "workflow_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "manifest" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "note" TEXT NOT NULL,
    "draft_revision" INTEGER NOT NULL,
    "published_by" TEXT NOT NULL,
    "published_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wf_releases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_activations" (
    "id" TEXT NOT NULL,
    "workspace" TEXT NOT NULL,
    "case_type" TEXT NOT NULL,
    "scope_kind" TEXT NOT NULL,
    "scope_key" TEXT NOT NULL,
    "release_id" TEXT NOT NULL,
    "exclusive" BOOLEAN NOT NULL DEFAULT false,
    "effective_from" TIMESTAMP(3) NOT NULL,
    "effective_to" TIMESTAMP(3),
    "reason" TEXT NOT NULL,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_by" TEXT,
    "ended_at" TIMESTAMP(3),

    CONSTRAINT "wf_activations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_flags" (
    "id" TEXT NOT NULL,
    "workspace" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "scope_key" TEXT NOT NULL,
    "case_type" TEXT NOT NULL,
    "enabled" BOOLEAN NOT NULL DEFAULT false,
    "reason" TEXT NOT NULL,
    "updated_by" TEXT NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "wf_flags_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_cases" (
    "id" TEXT NOT NULL,
    "workspace" TEXT NOT NULL,
    "case_type" TEXT NOT NULL,
    "release_id" TEXT NOT NULL,
    "project_id" TEXT,
    "parent_id" TEXT,
    "adjusts_id" TEXT,
    "title" TEXT NOT NULL,
    "source_type" TEXT,
    "source_id" TEXT,
    "source_row" TEXT,
    "cycle" INTEGER NOT NULL DEFAULT 1,
    "attempt" INTEGER NOT NULL DEFAULT 1,
    "open_key" TEXT,
    "source" JSONB,
    "author" JSONB NOT NULL,
    "data" JSONB NOT NULL DEFAULT '{}',
    "provenance" JSONB NOT NULL DEFAULT '{}',
    "completed" JSONB NOT NULL DEFAULT '[]',
    "current_step" TEXT,
    "status" TEXT NOT NULL DEFAULT 'IN_PROGRESS',
    "outcome" TEXT,
    "lock_version" INTEGER NOT NULL DEFAULT 1,
    "data_revision" INTEGER NOT NULL DEFAULT 1,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "finished_at" TIMESTAMP(3),

    CONSTRAINT "wf_cases_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_case_revisions" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "step_key" TEXT,
    "data" JSONB NOT NULL,
    "provenance" JSONB NOT NULL,
    "release_id" TEXT NOT NULL,
    "reason" TEXT,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wf_case_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_artifacts" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "step_key" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "file_name" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "object_path" TEXT NOT NULL,
    "sha256" TEXT NOT NULL,
    "template_version_id" TEXT,
    "data_revision" INTEGER NOT NULL,
    "input_hash" TEXT,
    "meta" JSONB,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "superseded_at" TIMESTAMP(3),

    CONSTRAINT "wf_artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_bundles" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "revision" INTEGER NOT NULL,
    "data_revision" INTEGER NOT NULL,
    "items" JSONB NOT NULL,
    "hash" TEXT NOT NULL,
    "submitted_by" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wf_bundles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_tasks" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "bundle_id" TEXT NOT NULL,
    "step_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "permission" TEXT,
    "assignee_id" TEXT NOT NULL,
    "sender_id" TEXT NOT NULL,
    "after_reject" BOOLEAN NOT NULL DEFAULT false,
    "status" TEXT NOT NULL DEFAULT 'PENDING',
    "decision" TEXT,
    "comment" TEXT,
    "decided_by" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "decided_at" TIMESTAMP(3),

    CONSTRAINT "wf_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_events" (
    "id" BIGSERIAL NOT NULL,
    "case_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "step_key" TEXT,
    "from_status" TEXT,
    "to_status" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "reason" TEXT,
    "payload" JSONB,
    "correlation_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wf_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_config_events" (
    "id" BIGSERIAL NOT NULL,
    "action" TEXT NOT NULL,
    "target" TEXT NOT NULL,
    "target_id" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "actor_id" TEXT NOT NULL,
    "actor_name" TEXT NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wf_config_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_outbox" (
    "id" TEXT NOT NULL,
    "dedupe_key" TEXT NOT NULL,
    "kind" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "available_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMP(3),
    "last_error" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wf_outbox_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_commands" (
    "id" TEXT NOT NULL,
    "actor_id" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "key" TEXT NOT NULL,
    "request_hash" TEXT NOT NULL,
    "response" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wf_commands_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wf_legacy_links" (
    "id" TEXT NOT NULL,
    "case_id" TEXT NOT NULL,
    "legacy_type" TEXT NOT NULL,
    "legacy_id" TEXT NOT NULL,
    "artifact_id" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "wf_legacy_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "wf_templates_code_key" ON "wf_templates"("code");

-- CreateIndex
CREATE UNIQUE INDEX "wf_template_versions_object_path_key" ON "wf_template_versions"("object_path");

-- CreateIndex
CREATE INDEX "wf_template_versions_sha256_idx" ON "wf_template_versions"("sha256");

-- CreateIndex
CREATE UNIQUE INDEX "wf_template_versions_template_id_version_key" ON "wf_template_versions"("template_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "wf_template_versions_template_id_sha256_key" ON "wf_template_versions"("template_id", "sha256");

-- CreateIndex
CREATE UNIQUE INDEX "wf_fields_key_key" ON "wf_fields"("key");

-- CreateIndex
CREATE INDEX "wf_workflows_case_type_idx" ON "wf_workflows"("case_type");

-- CreateIndex
CREATE INDEX "wf_workflows_project_id_idx" ON "wf_workflows"("project_id");

-- CreateIndex
CREATE UNIQUE INDEX "wf_workflows_workspace_code_key" ON "wf_workflows"("workspace", "code");

-- CreateIndex
CREATE UNIQUE INDEX "wf_releases_workflow_id_version_key" ON "wf_releases"("workflow_id", "version");

-- CreateIndex
CREATE INDEX "wf_activations_workspace_case_type_scope_kind_scope_key_idx" ON "wf_activations"("workspace", "case_type", "scope_kind", "scope_key");

-- CreateIndex
CREATE UNIQUE INDEX "wf_flags_workspace_name_scope_key_case_type_key" ON "wf_flags"("workspace", "name", "scope_key", "case_type");

-- CreateIndex
CREATE UNIQUE INDEX "wf_cases_open_key_key" ON "wf_cases"("open_key");

-- CreateIndex
CREATE INDEX "wf_cases_project_id_case_type_idx" ON "wf_cases"("project_id", "case_type");

-- CreateIndex
CREATE INDEX "wf_cases_created_by_status_idx" ON "wf_cases"("created_by", "status");

-- CreateIndex
CREATE INDEX "wf_cases_source_type_source_id_idx" ON "wf_cases"("source_type", "source_id");

-- CreateIndex
CREATE INDEX "wf_cases_release_id_idx" ON "wf_cases"("release_id");

-- CreateIndex
CREATE UNIQUE INDEX "wf_case_revisions_case_id_revision_key" ON "wf_case_revisions"("case_id", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "wf_artifacts_object_path_key" ON "wf_artifacts"("object_path");

-- CreateIndex
CREATE INDEX "wf_artifacts_case_id_superseded_at_idx" ON "wf_artifacts"("case_id", "superseded_at");

-- CreateIndex
CREATE UNIQUE INDEX "wf_artifacts_case_id_code_revision_key" ON "wf_artifacts"("case_id", "code", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "wf_bundles_case_id_revision_key" ON "wf_bundles"("case_id", "revision");

-- CreateIndex
CREATE INDEX "wf_tasks_assignee_id_status_idx" ON "wf_tasks"("assignee_id", "status");

-- CreateIndex
CREATE INDEX "wf_tasks_case_id_status_idx" ON "wf_tasks"("case_id", "status");

-- CreateIndex
CREATE INDEX "wf_events_case_id_id_idx" ON "wf_events"("case_id", "id");

-- CreateIndex
CREATE INDEX "wf_config_events_target_target_id_idx" ON "wf_config_events"("target", "target_id");

-- CreateIndex
CREATE UNIQUE INDEX "wf_outbox_dedupe_key_key" ON "wf_outbox"("dedupe_key");

-- CreateIndex
CREATE INDEX "wf_outbox_processed_at_available_at_idx" ON "wf_outbox"("processed_at", "available_at");

-- CreateIndex
CREATE INDEX "wf_commands_created_at_idx" ON "wf_commands"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "wf_commands_actor_id_resource_key_key" ON "wf_commands"("actor_id", "resource", "key");

-- CreateIndex
CREATE INDEX "wf_legacy_links_case_id_idx" ON "wf_legacy_links"("case_id");

-- CreateIndex
CREATE UNIQUE INDEX "wf_legacy_links_legacy_type_legacy_id_key" ON "wf_legacy_links"("legacy_type", "legacy_id");

-- AddForeignKey
ALTER TABLE "wf_template_versions" ADD CONSTRAINT "wf_template_versions_template_id_fkey" FOREIGN KEY ("template_id") REFERENCES "wf_templates"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_workflows" ADD CONSTRAINT "wf_workflows_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_workflows" ADD CONSTRAINT "wf_workflows_base_release_id_fkey" FOREIGN KEY ("base_release_id") REFERENCES "wf_releases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_releases" ADD CONSTRAINT "wf_releases_workflow_id_fkey" FOREIGN KEY ("workflow_id") REFERENCES "wf_workflows"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_activations" ADD CONSTRAINT "wf_activations_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "wf_releases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_cases" ADD CONSTRAINT "wf_cases_release_id_fkey" FOREIGN KEY ("release_id") REFERENCES "wf_releases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_cases" ADD CONSTRAINT "wf_cases_project_id_fkey" FOREIGN KEY ("project_id") REFERENCES "projects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_cases" ADD CONSTRAINT "wf_cases_parent_id_fkey" FOREIGN KEY ("parent_id") REFERENCES "wf_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_cases" ADD CONSTRAINT "wf_cases_adjusts_id_fkey" FOREIGN KEY ("adjusts_id") REFERENCES "wf_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_case_revisions" ADD CONSTRAINT "wf_case_revisions_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "wf_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_artifacts" ADD CONSTRAINT "wf_artifacts_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "wf_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_bundles" ADD CONSTRAINT "wf_bundles_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "wf_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_tasks" ADD CONSTRAINT "wf_tasks_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "wf_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_tasks" ADD CONSTRAINT "wf_tasks_bundle_id_fkey" FOREIGN KEY ("bundle_id") REFERENCES "wf_bundles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_events" ADD CONSTRAINT "wf_events_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "wf_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wf_legacy_links" ADD CONSTRAINT "wf_legacy_links_case_id_fkey" FOREIGN KEY ("case_id") REFERENCES "wf_cases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- ── Ràng buộc nghiệp vụ mà Prisma không mô tả được ──
-- Một phạm vi chỉ có một bản đang dùng không thời hạn.
CREATE UNIQUE INDEX "wf_activations_open_key" ON "wf_activations"("workspace", "case_type", "scope_kind", "scope_key") WHERE "effective_to" IS NULL;
-- Một hồ sơ chỉ có một nhiệm vụ duyệt đang chờ.
CREATE UNIQUE INDEX "wf_tasks_pending_key" ON "wf_tasks"("case_id") WHERE "status" = 'PENDING';
-- Mỗi thành phần đơn chỉ có một bản sinh hiện hành.
CREATE UNIQUE INDEX "wf_artifacts_current_rendered_key" ON "wf_artifacts"("case_id", "code") WHERE "superseded_at" IS NULL AND "kind" = 'RENDERED';

ALTER TABLE "wf_workflows" ADD CONSTRAINT "wf_workflows_workspace_check" CHECK ("workspace" IN ('INVESTOR', 'CONTRACTOR'));
ALTER TABLE "wf_activations" ADD CONSTRAINT "wf_activations_scope_check" CHECK ("scope_kind" IN ('PACKAGE', 'PROJECT', 'PROCUREMENT_TYPE', 'WORKSPACE'));
ALTER TABLE "wf_activations" ADD CONSTRAINT "wf_activations_period_check" CHECK ("effective_to" IS NULL OR "effective_to" >= "effective_from");
ALTER TABLE "wf_flags" ADD CONSTRAINT "wf_flags_name_check" CHECK ("name" IN ('ADMIN_UI', 'SIMULATION', 'SHADOW', 'CREATE'));
ALTER TABLE "wf_cases" ADD CONSTRAINT "wf_cases_status_check" CHECK ("status" IN ('IN_PROGRESS', 'IN_REVIEW', 'REWORK', 'COMPLETED', 'CANCELLED'));
ALTER TABLE "wf_tasks" ADD CONSTRAINT "wf_tasks_status_check" CHECK ("status" IN ('PENDING', 'DONE', 'CANCELLED'));

-- ── Bản ghi bất biến: bản phát hành, phiên bản mẫu, lịch sử ──
CREATE FUNCTION "wf_reject_change"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'WF_IMMUTABLE: % không cho phép %', TG_TABLE_NAME, TG_OP USING ERRCODE = 'restrict_violation';
END $$;

CREATE TRIGGER "wf_releases_immutable" BEFORE UPDATE OR DELETE ON "wf_releases" FOR EACH ROW EXECUTE FUNCTION "wf_reject_change"();
CREATE TRIGGER "wf_template_versions_immutable" BEFORE UPDATE OR DELETE ON "wf_template_versions" FOR EACH ROW EXECUTE FUNCTION "wf_reject_change"();
CREATE TRIGGER "wf_case_revisions_immutable" BEFORE UPDATE OR DELETE ON "wf_case_revisions" FOR EACH ROW EXECUTE FUNCTION "wf_reject_change"();
CREATE TRIGGER "wf_bundles_immutable" BEFORE UPDATE OR DELETE ON "wf_bundles" FOR EACH ROW EXECUTE FUNCTION "wf_reject_change"();
CREATE TRIGGER "wf_events_immutable" BEFORE UPDATE OR DELETE ON "wf_events" FOR EACH ROW EXECUTE FUNCTION "wf_reject_change"();
CREATE TRIGGER "wf_config_events_immutable" BEFORE UPDATE OR DELETE ON "wf_config_events" FOR EACH ROW EXECUTE FUNCTION "wf_reject_change"();
CREATE TRIGGER "wf_legacy_links_immutable" BEFORE UPDATE OR DELETE ON "wf_legacy_links" FOR EACH ROW EXECUTE FUNCTION "wf_reject_change"();

-- Tệp đã lưu chỉ được đánh dấu đã thay thế, không đổi nội dung hay mã băm.
CREATE FUNCTION "wf_artifact_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD."superseded_at" IS NOT NULL
     OR (to_jsonb(NEW) - 'superseded_at') IS DISTINCT FROM (to_jsonb(OLD) - 'superseded_at') THEN
    RAISE EXCEPTION 'WF_IMMUTABLE: tệp hồ sơ chỉ được đánh dấu đã thay thế' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "wf_artifacts_guard" BEFORE UPDATE OR DELETE ON "wf_artifacts" FOR EACH ROW EXECUTE FUNCTION "wf_artifact_guard"();

-- Hồ sơ không được xóa; hồ sơ đã kết thúc không được mở lại hay sửa dữ liệu.
CREATE FUNCTION "wf_case_guard"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'WF_IMMUTABLE: hồ sơ không được xóa' USING ERRCODE = 'restrict_violation';
  END IF;
  IF OLD."status" IN ('COMPLETED', 'CANCELLED') THEN
    RAISE EXCEPTION 'WF_IMMUTABLE: hồ sơ đã kết thúc' USING ERRCODE = 'restrict_violation';
  END IF;
  IF NEW."created_by" IS DISTINCT FROM OLD."created_by" OR NEW."project_id" IS DISTINCT FROM OLD."project_id"
     OR NEW."source_id" IS DISTINCT FROM OLD."source_id" OR NEW."case_type" IS DISTINCT FROM OLD."case_type" THEN
    RAISE EXCEPTION 'WF_IMMUTABLE: không đổi được danh tính hồ sơ' USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER "wf_cases_guard" BEFORE UPDATE OR DELETE ON "wf_cases" FOR EACH ROW EXECUTE FUNCTION "wf_case_guard"();
