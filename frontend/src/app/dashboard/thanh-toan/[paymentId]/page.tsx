'use client';

import { AttachmentPreview } from '@/components/AttachmentPreview';

import { displayDate } from '@/lib/display-date';

import { useEffect, useState, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import Link from 'next/link';
import { api } from '@/lib/api';
import toast from 'react-hot-toast';
import { ZipDownloadModal } from '@/components/ZipDownloadModal';
import { WorkflowArrowStepper } from '@/components/WorkflowDocumentUI';
import {
  getPaymentTemplateFieldKeys,
  getWorkflowDisplayEntries,
  normalizeWorkflowAttachments,
} from '@/lib/workflow-template-api';

const PACKAGE_TYPE_LABELS: Record<string, string> = {
  GOI_THAU_TU_VAN: 'Gói thầu tư vấn',
  GOI_THAU_PHI_TU_VAN: 'Gói thầu phi tư vấn',
  GOI_THAU_TRIEN_KHAI: 'Gói thầu triển khai',
};

const STEP_STATUS_LABELS: Record<string, string> = {
  NOT_STARTED: 'Chưa bắt đầu',
  IN_PROGRESS: 'Đang thực hiện',
  COMPLETED: 'Hoàn thành',
};
const STEP_STATUS_COLORS: Record<string, string> = {
  NOT_STARTED: 'bg-gray-100 text-gray-600',
  IN_PROGRESS: 'bg-yellow-100 text-yellow-700',
  COMPLETED: 'bg-green-100 text-green-700',
};

// Steps that are attachment-only (no template file)
const ATTACHMENT_ONLY = new Set(['bang_tien_do_cung_cap']);

export default function PaymentDetailPage() {
  const params = useParams();
  const router = useRouter();
  const paymentId = params.paymentId as string;

  const [payment, setPayment] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [selectedStepId, setSelectedStepId] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [uploadStepId, setUploadStepId] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  const [generating, setGenerating] = useState<string | null>(null);
  const [showZipModal, setShowZipModal] = useState(false);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [selectedTemplateKeys, setSelectedTemplateKeys] = useState<string[]>([]);

  const loadPayment = useCallback(async () => {
    try {
      const data = await api.getPayment(paymentId);
      setPayment(data);
    } catch (err: any) { toast.error(err.message); }
    finally { setLoading(false); }
  }, [paymentId]);

  useEffect(() => { loadPayment(); }, [loadPayment]);

  useEffect(() => {
    if (!selectedStepId) {
      setSelectedTemplateKeys([]);
      return;
    }
    let active = true;
    getPaymentTemplateFieldKeys(selectedStepId)
      .then((keys) => {
        if (active) setSelectedTemplateKeys(keys);
      })
      .catch(() => {
        if (active) setSelectedTemplateKeys([]);
      });
    return () => {
      active = false;
    };
  }, [selectedStepId]);

  const handleUploadFile = async (stepId: string, file: File) => {
    setUploading(true);
    try {
      await api.uploadPaymentAttachment(stepId, file);
      toast.success('Đã tải lên: ' + file.name);
      await loadPayment();
    } catch (err: any) { toast.error(err.message); }
    finally { setUploading(false); }
  };

  const handleDeleteAttachment = async (stepId: string, path: string) => {
    if (!confirm('Bạn có chắc chắn muốn xóa file đính kèm này không?')) return;
    try {
      await api.deletePaymentAttachment(stepId, path);
      toast.success('Đã xóa file đính kèm');
      await loadPayment();
    } catch (err: any) { toast.error(err.message); }
  };

  const handleGenerateDocx = async (stepId: string) => {
    setGenerating(stepId);
    try {
      await api.generatePaymentDocx(stepId);
      toast.success('Đã tạo file DOCX');
      await loadPayment();
    } catch (err: any) { toast.error(err.message); }
    finally { setGenerating(null); }
  };

  const handleDownloadDocx = async (stepId: string) => {
    try {
      const res = await api.downloadPaymentStepDocx(stepId);
      if (!res.ok) { toast.error('Lỗi tải file'); return; }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const disposition = res.headers.get('Content-Disposition');
      let filename = 'document.docx';
      if (disposition) {
        const utf8Match = disposition.match(/filename\*=UTF-8''(.+)/);
        if (utf8Match) filename = decodeURIComponent(utf8Match[1]);
      }
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) { toast.error(err.message); }
  };

  const handlePreviewGeneratedDocx = async (step: any) => {
    setGenerating(step.id);
    try {
      let objectPath = String(step.attachmentPath || '');
      if (!objectPath) {
        const generated = await api.generatePaymentDocx(step.id);
        objectPath = generated.objectName;
        await loadPayment();
      }
      if (!objectPath) throw new Error('Không tạo được file DOCX');
      setPreviewPath(objectPath);
    } catch (err: any) {
      toast.error(err.message || 'Không thể xem file DOCX');
    } finally {
      setGenerating(null);
    }
  };

  const handlePreviewFile = (objectPath: string) => setPreviewPath(objectPath);

  const triggerFileUpload = (stepId: string) => {
    setUploadStepId(stepId);
    fileInputRef.current?.click();
  };

  const onFileSelected = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file && uploadStepId) handleUploadFile(uploadStepId, file);
    e.target.value = '';
    setUploadStepId(null);
  };

  const getAttachments = (step: any): any[] => {
    return normalizeWorkflowAttachments(step?.data?._attachments);
  };

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
      </div>
    );
  }

  if (!payment) {
    return (
      <div className="text-center py-12">
        <p className="text-gray-500">Không tìm thấy hồ sơ thanh toán</p>
        <button onClick={() => router.push('/dashboard/thanh-toan')}
          className="mt-3 text-primary-600 hover:text-primary-700">← Quay lại</button>
      </div>
    );
  }

  const paymentSteps = Array.isArray(payment.steps) ? payment.steps : [];
  const completedCount = paymentSteps.filter((s: any) => s.status === 'COMPLETED').length;
  const progress = paymentSteps.length
    ? (completedCount / paymentSteps.length) * 100
    : 0;
  const nextStep = paymentSteps.find((s: any) => s.status !== 'COMPLETED');
  const tenGoiThau = payment.contractorSelection?.tenGoiThau || 'N/A';
  const qdData = payment.contractorSelection?.qdKhlcnt?.data || {};
  const selData = payment.contractorSelection?.data || {};

  // Extract contract info from LCNT hop_dong step data (loaded from contractorSelection)
  const hopDongFields = (() => {
    const lcntHopDong = payment.contractorSelection?.steps?.[0]?.data || {};
    const d = { ...lcntHopDong };
    return {
      nhaThau: d.NhaThau || selData.NhaThau || '',
      chuDauTu: d.ChuDauTu || qdData.chuDauTu || '',
      tenDuAn: d.TenDuAn || qdData.tenDuAn || '',
      giaHD: d.GiaHDBangSo || d.GiaTriHopDongBangSo || '',
      thoiGianThucHien: d.ThoiGianThucHienHD || '',
      loaiHopDong: d.LoaiHopDong || '',
    };
  })();

  return (
    <div className="space-y-6">
      <input ref={fileInputRef} type="file" className="hidden" onChange={onFileSelected}
        accept=".doc,.docx,.pdf,.xlsx,.xls,.jpg,.jpeg,.png,.zip,.rar" />

      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <div className="flex items-center gap-3">
            <button onClick={() => router.push('/dashboard/thanh-toan')}
              className="text-sm text-primary-600 hover:text-primary-700 flex items-center gap-1">
              ← Quay lại
            </button>
          </div>
          <h1 className="text-heading font-bold text-gray-900 mt-1">{tenGoiThau}</h1>
          <div className="flex items-center gap-3 mt-1 flex-wrap">
            <span className="inline-flex items-center px-2.5 py-0.5 rounded-full text-sm font-medium bg-slate-100 text-slate-700">
              {PACKAGE_TYPE_LABELS[payment.contractPackageType] || payment.contractPackageType}
            </span>
            {payment.maSoHD && (
              <span className="text-sm text-gray-500">HĐ: {payment.maSoHD}</span>
            )}
            <span className="text-sm text-gray-500">
              {completedCount}/{paymentSteps.length} bước hoàn thành
            </span>
          </div>
        </div>
        <div className="text-right flex flex-col items-end gap-2">
          <div>
            <span className="text-heading font-bold text-primary-600">{Math.round(progress)}%</span>
            <p className="text-sm text-gray-500">Tiến độ</p>
          </div>
          {nextStep && (
            <Link href={`/dashboard/thanh-toan/${paymentId}/step/${nextStep.id}`} className="btn-primary">
              {completedCount ? 'Tiếp tục' : 'Bắt đầu'}: {nextStep.title}
            </Link>
          )}
          {paymentSteps.length > 0 && paymentSteps.every((s: any) => s.status === 'COMPLETED') && (
            <button onClick={() => setShowZipModal(true)}
              className="px-4 py-2 bg-primary-600 text-white rounded-lg text-sm font-medium hover:bg-primary-700 flex items-center gap-2">
              📦 Tải toàn bộ file
            </button>
          )}
        </div>
      </div>

      {/* Contract Info from LCNT */}
      <div className="bg-white rounded-xl shadow-sm border p-5">
        <div className="flex justify-between items-center mb-3">
          <h3 className="text-sm font-semibold text-gray-700 flex items-center gap-2">
            📋 Thông tin hợp đồng lựa chọn nhà thầu
          </h3>
          <Link
            href={`/dashboard/lua-chon-nha-thau/${payment.contractorSelectionId}`}
            className="text-sm text-slate-600 hover:text-slate-800 font-medium bg-slate-50 px-2 py-1 rounded transition-colors"
          >
            Xem chi tiết LCNT →
          </Link>
        </div>
        <div className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-2 text-sm">
          {hopDongFields.tenDuAn && (
            <div className="flex gap-2"><span className="text-gray-500 shrink-0 w-36">Dự án:</span><span className="text-gray-900 font-medium">{hopDongFields.tenDuAn}</span></div>
          )}
          <div className="flex gap-2"><span className="text-gray-500 shrink-0 w-36">Gói thầu:</span><span className="text-gray-900 font-medium">{tenGoiThau}</span></div>
          {hopDongFields.chuDauTu && (
            <div className="flex gap-2"><span className="text-gray-500 shrink-0 w-36">Chủ đầu tư:</span><span className="text-gray-900 font-medium">{hopDongFields.chuDauTu}</span></div>
          )}
          {hopDongFields.nhaThau && (
            <div className="flex gap-2"><span className="text-gray-500 shrink-0 w-36">Nhà thầu:</span><span className="text-gray-900 font-medium">{hopDongFields.nhaThau}</span></div>
          )}
          {hopDongFields.giaHD && (
            <div className="flex gap-2"><span className="text-gray-500 shrink-0 w-36">Giá trị HĐ:</span><span className="text-gray-900 font-medium">{Number(hopDongFields.giaHD).toLocaleString('vi-VN')} đồng</span></div>
          )}
          {hopDongFields.loaiHopDong && (
            <div className="flex gap-2"><span className="text-gray-500 shrink-0 w-36">Loại HĐ:</span><span className="text-gray-900 font-medium">{hopDongFields.loaiHopDong}</span></div>
          )}
          {hopDongFields.thoiGianThucHien && (
            <div className="flex gap-2"><span className="text-gray-500 shrink-0 w-36">Thời gian TH:</span><span className="text-gray-900 font-medium">{hopDongFields.thoiGianThucHien}</span></div>
          )}
          {payment.maSoHD && (
            <div className="flex gap-2"><span className="text-gray-500 shrink-0 w-36">Mã số HĐ:</span><span className="text-gray-900 font-medium">{payment.maSoHD}</span></div>
          )}
        </div>
      </div>

      {/* Steps Timeline */}
      <WorkflowArrowStepper
        title={`Tiến trình thanh toán · ${Math.round(progress)}%`}
        stages={paymentSteps.map((step: any, idx: number) => {
          const prevCompleted = idx === 0 || paymentSteps[idx - 1]?.status === 'COMPLETED';
          return {
            label: step.title,
            number: step.stepOrder,
            status: step.status === 'COMPLETED' ? 'completed' : step.status === 'IN_PROGRESS' ? 'active' : 'pending',
            selected: selectedStepId === step.id,
            disabled: step.status === 'NOT_STARTED' && !prevCompleted,
            meta: STEP_STATUS_LABELS[step.status],
            onClick: () => setSelectedStepId(selectedStepId === step.id ? null : step.id),
          };
        })}
      />

      {/* Step Detail Inline */}
      {selectedStepId && (() => {
        const step = paymentSteps.find((s: any) => s.id === selectedStepId);
        if (!step) return null;
        const isAttachment = ATTACHMENT_ONLY.has(step.stepKey);
        const isCompleted = step.status === 'COMPLETED';
        const stepIdx = paymentSteps.findIndex((s: any) => s.id === selectedStepId);
        const prevCompleted = stepIdx === 0 || paymentSteps[stepIdx - 1]?.status === 'COMPLETED';
        const canWork = prevCompleted && !isCompleted;
        const attachments = getAttachments(step);
        const stepData = (step.data || {}) as Record<string, any>;
        const dataEntries = getWorkflowDisplayEntries(
          stepData,
          selectedTemplateKeys,
        );

        return (
          <div className="bg-white rounded-xl shadow-sm border overflow-hidden">
            {/* Step detail header */}
            <div className="px-6 py-4 bg-gray-50 border-b flex items-center justify-between">
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-semibold text-gray-900">{step.title}</h2>
                  <span className={`text-sm px-2 py-0.5 rounded-full font-medium ${STEP_STATUS_COLORS[step.status]}`}>
                    {STEP_STATUS_LABELS[step.status]}
                  </span>
                </div>
                {step.completedAt && (
                  <p className="text-sm text-gray-400 mt-1">
                    Hoàn thành: {displayDate(step.completedAt, 'dd/MM/yyyy HH:mm')}
                  </p>
                )}
              </div>
              <Link href={`/dashboard/thanh-toan/${paymentId}/step/${step.id}`}
                className="px-4 py-2 bg-primary-600 text-white rounded-lg text-sm hover:bg-primary-700 font-medium">
                📝 Mở chi tiết
              </Link>
            </div>

            <div className="p-6 space-y-4">
              {/* Data preview */}
              {dataEntries.length > 0 && (
                <div>
                  <p className="text-sm font-medium text-gray-500 mb-2">Dữ liệu đã nhập:</p>
                  <div className="bg-gray-50 rounded-lg p-4 grid grid-cols-1 md:grid-cols-2 gap-2">
                    {dataEntries.slice(0, 12).map((entry) => (
                      <div key={entry.key} className="flex gap-2 text-sm">
                        <span className="text-gray-500 min-w-40 shrink-0">{entry.label}:</span>
                        <span className="text-gray-900 font-medium break-words">{entry.value}</span>
                      </div>
                    ))}
                    {dataEntries.length > 12 && (
                      <p className="text-sm text-gray-400 col-span-2">... và {dataEntries.length - 12} trường khác</p>
                    )}
                  </div>
                </div>
              )}

              {/* Quick actions */}
              <div className="flex items-center gap-2 flex-wrap">
                {!isAttachment && (
                  <>
                    <button
                      onClick={() => void handlePreviewGeneratedDocx(step)}
                      disabled={generating === step.id}
                      className="px-3 py-1.5 bg-primary-600 text-white rounded-lg text-sm hover:bg-primary-700 disabled:opacity-50"
                    >
                      {generating === step.id ? '⏳ Đang tạo...' : '👁 Xem DOCX'}
                    </button>
                    <button onClick={() => handleDownloadDocx(step.id)}
                      className="px-3 py-1.5 bg-primary-600 text-white rounded-lg text-sm hover:bg-primary-700">
                      📥 Tải DOCX
                    </button>
                  </>
                )}
                {canWork && (
                  <button onClick={() => triggerFileUpload(step.id)}
                    disabled={uploading}
                    className="px-3 py-1.5 bg-primary-500 text-white rounded-lg text-sm hover:bg-primary-600 disabled:opacity-50">
                    {uploading ? '⏳ Đang tải...' : '📤 Tải file lên'}
                  </button>
                )}
                {isCompleted && (
                  <button
                    onClick={async () => {
                      try {
                        await api.reopenPaymentStep(step.id);
                        toast.success('Đã mở lại bước để chỉnh sửa');
                        await loadPayment();
                      } catch (err: any) {
                        toast.error(err.message || 'Không thể mở lại bước');
                      }
                    }}
                    className="px-3 py-1.5 bg-slate-700 text-white rounded-lg text-sm hover:bg-slate-700 font-medium"
                  >
                    🔄 Mở lại để sửa
                  </button>
                )}
              </div>

              {/* Attachments */}
              {attachments.length > 0 && (
                <div>
                  <p className="text-sm font-medium text-gray-500 mb-2">Đính kèm ({attachments.length}):</p>
                  <div className="space-y-1">
                    {attachments.map((att: any, i: number) => (
                      <div key={i} className="bg-gray-50 rounded-lg px-4 py-2 flex items-center justify-between">
                        <span className="text-sm text-gray-600 truncate">{att.fileName}</span>
                        <div className="flex gap-2 shrink-0 ml-2">
                          <button onClick={() => handlePreviewFile(att.path)}
                            className="text-sm text-slate-600 hover:text-slate-700 font-medium">Xem</button>
                          {canWork && (
                            <button onClick={() => handleDeleteAttachment(step.id, att.path)}
                              className="text-sm text-red-600 hover:text-red-700 font-medium">Xóa</button>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </div>
        );
      })()}

      {/* ZIP Download Modal */}
      <ZipDownloadModal
        open={showZipModal}
        onClose={() => setShowZipModal(false)}
        loadPreview={() => api.getPaymentZipPreview(paymentId)}
        downloadZip={() => api.downloadPaymentZip(paymentId)}
      />
      {previewPath && (
        <AttachmentPreview path={previewPath} source="payment" onClose={() => setPreviewPath(null)} />
      )}
    </div>
  );
}
