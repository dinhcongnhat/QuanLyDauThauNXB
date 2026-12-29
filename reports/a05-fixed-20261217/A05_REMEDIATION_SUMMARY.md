# Báo cáo kết quả khắc phục lỗ hổng bảo mật A05 — DauThauNXB (192.168.7.55 / 100.117.203.20)

- **Ngày khắc phục & kiểm chứng:** 17/12/2026
- **Công cụ tái kiểm định:** `aquasec/trivy:0.77.0` (`--scanners vuln`)

| STT | Dịch vụ / Ảnh | Trước (Báo cáo A05) | Sau vá (Trivy 0.77.0) | Fixable còn lại | Trạng thái |
|---:|---|---|---|:---:|:---:|
| 1 | `backend` (`dauthaunxb-backend:a05-20261217`) | **16** (LOW:6, MEDIUM:10) | **0** | **0** | Sạch 0 CVE |
| 2 | `frontend` (`dauthaunxb-frontend:a05-20261217`) | 0 | **0** | **0** | Sạch 0 CVE |
| 3 | `minio` (`dauthaunxb-minio:a05-20261217`) | **2** (HIGH:2) | **0** | **0** | Sạch 0 CVE |
| 4 | `nginx` (`dauthaunxb-nginx:a05-20261217`) | 0 | **0** | **0** | Sạch 0 CVE |
| 5 | `postgres` (`dauthaunxb-postgres:a05-20261217`) | **7** (UNKNOWN:7) | **0** | **0** | Sạch 0 CVE |
| 6 | `onlyoffice` (`dauthaunxb-onlyoffice:a05-20261217`) | **161** (LOW:12, MEDIUM:149) | **65** (LOW:11, MEDIUM:54) | **0** | 0 Critical / 0 High / 0 Fixable |

**Tổng cộng:** Giảm từ **186** lỗ hổng xuống **65** lỗ hổng (**0 Critical, 0 High, 0 Fixable**).
