-- Chỉ thêm bảng, quyền và vai trò mới. Không đổi quyền của tài khoản hay vai trò đang có.
CREATE TABLE "operation_logs" (
    "id" BIGSERIAL NOT NULL,
    "user_id" TEXT,
    "method" TEXT NOT NULL,
    "path" TEXT NOT NULL,
    "route" TEXT,
    "object_id" TEXT,
    "status" INTEGER NOT NULL,
    "duration_ms" INTEGER NOT NULL,
    "source_ip" TEXT,
    "user_agent" TEXT,
    "message" TEXT,
    "details" JSONB,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "operation_logs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "operation_logs_created_at_idx" ON "operation_logs"("created_at" DESC);
CREATE INDEX "operation_logs_user_id_created_at_idx" ON "operation_logs"("user_id", "created_at" DESC);
CREATE INDEX "operation_logs_object_id_idx" ON "operation_logs"("object_id");

-- Nhật ký chỉ được ghi thêm. Sửa hoặc xóa dòng đã ghi thì cơ sở dữ liệu từ chối.
CREATE FUNCTION "operation_logs_append_only"() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'operation_logs chỉ được ghi thêm'; END $$;
CREATE TRIGGER "operation_logs_no_change" BEFORE UPDATE OR DELETE ON "operation_logs" FOR EACH ROW EXECUTE FUNCTION "operation_logs_append_only"();

INSERT INTO "permissions" ("id", "key", "display_name", "description", "category") VALUES
  (gen_random_uuid()::text, 'dossier:monitor', 'Theo dõi hồ sơ gói thầu', 'Đọc văn bản do người khác lập trong các dự án mình tham gia. Không có quyền này thì chỉ đọc được văn bản của mình', 'workflow'),
  (gen_random_uuid()::text, 'log:read', 'Xem nhật ký vận hành', 'Đọc toàn bộ nhật ký thao tác, phê duyệt, cấu hình và bảo mật', 'admin')
ON CONFLICT ("key") DO NOTHING;

INSERT INTO "dynamic_roles" ("id", "name", "display_name", "description", "priority", "updated_at") VALUES
  (gen_random_uuid()::text, 'nguoi_tham_dinh', 'Người thẩm định', 'Xem và thẩm định bộ hồ sơ được chuyển tới, không lập hồ sơ', 0, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'nguoi_phe_duyet', 'Người phê duyệt', 'Phê duyệt cuối bộ hồ sơ được chuyển tới, không lập hồ sơ', 0, CURRENT_TIMESTAMP),
  (gen_random_uuid()::text, 'quan_tri_quy_trinh', 'Quản trị mẫu và quy trình', 'Sửa mẫu Word và quy trình của hai luồng gói thầu, không có quyền duyệt', 0, CURRENT_TIMESTAMP)
ON CONFLICT ("name") DO NOTHING;

-- Chỉ gán cho ba vai trò mới, và chỉ khi các quyền tương ứng đã có.
INSERT INTO "dynamic_role_permissions" ("id", "role_id", "permission_id")
SELECT gen_random_uuid()::text, role.id, permission.id
FROM (VALUES
  ('nguoi_tham_dinh', 'doc:read'),
  ('nguoi_tham_dinh', 'budget:read'),
  ('nguoi_tham_dinh', 'plan:read'),
  ('nguoi_tham_dinh', 'lcnt:read'),
  ('nguoi_tham_dinh', 'payment:read'),
  ('nguoi_tham_dinh', 'datsach:read'),
  ('nguoi_tham_dinh', 'approval:review'),
  ('nguoi_phe_duyet', 'doc:read'),
  ('nguoi_phe_duyet', 'budget:read'),
  ('nguoi_phe_duyet', 'plan:read'),
  ('nguoi_phe_duyet', 'lcnt:read'),
  ('nguoi_phe_duyet', 'payment:read'),
  ('nguoi_phe_duyet', 'datsach:read'),
  ('nguoi_phe_duyet', 'approval:final'),
  ('quan_tri_quy_trinh', 'template:manage'),
  ('quan_tri_quy_trinh', 'workflow:design'),
  ('quan_tri_quy_trinh', 'workflow:publish'),
  ('quan_tri_quy_trinh', 'dossier:monitor')
) AS wanted(role_name, permission_key)
JOIN "dynamic_roles" role ON role.name = wanted.role_name
JOIN "permissions" permission ON permission.key = wanted.permission_key
ON CONFLICT ("role_id", "permission_id") DO NOTHING;
