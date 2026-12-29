'use client';

import { AttachmentPreview } from '@/components/AttachmentPreview';

import { displayDate } from '@/lib/display-date';

import { useEffect, useState } from 'react';
import { api } from '@/lib/api';
import { useAuthStore } from '@/lib/store';
import toast from 'react-hot-toast';
import { motion, AnimatePresence } from 'framer-motion';

const METHOD_LABELS: Record<string, string> = {
  CHI_DINH_THAU: 'Chỉ định thầu',
  CHAO_HANG_CANH_TRANH: 'Chào hàng cạnh tranh',
  DAU_THAU_RONG_RAI: 'Đấu thầu rộng rãi',
};

function normalizeAttachmentItem(att: unknown): { path: string; name: string; ghiChu?: string } | null {
  if (!att) return null;
  if (typeof att === 'string') {
    const raw = att.split('/').pop() || att;
    let name = raw;
    try { name = decodeURIComponent(raw); } catch {}
    return { path: att, name };
  }
  if (typeof att === 'object') {
    const rec = att as Record<string, unknown>;
    const path = String(rec.objectName || rec.path || rec.objectPath || '').trim();
    if (!path) return null;
    const rawName = String(rec.originalName || rec.fileName || path.split('/').pop() || path);
    let name = rawName;
    try { name = decodeURIComponent(rawName); } catch {}
    const ghiChu = rec.ghiChu ? String(rec.ghiChu) : undefined;
    return { path, name, ghiChu };
  }
  return null;
}

function normalizeAttachments(list: unknown): { path: string; name: string; ghiChu?: string }[] {
  const arr = Array.isArray(list) ? list : list ? [list] : [];
  return arr.map(normalizeAttachmentItem).filter((x): x is { path: string; name: string; ghiChu?: string } => x !== null);
}

function formatFieldValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  if (typeof val === 'string' || typeof val === 'number' || typeof val === 'boolean') return String(val);
  if (Array.isArray(val)) {
    return val
      .map(item => (item && typeof item === 'object' && 'citationSnapshot' in item ? String((item as any).citationSnapshot || '') : formatFieldValue(item)))
      .filter(Boolean)
      .join('; ');
  }
  if (typeof val === 'object') {
    const rec = val as Record<string, unknown>;
    return String(rec.citationSnapshot || rec.originalName || rec.fileName || rec.name || rec.label || '');
  }
  return '';
}

function displayFilename(path: string): string {
  const raw = String(path || '').split('/').pop() || String(path || '');
  try { return decodeURIComponent(raw); } catch { return raw; }
}

export default function HopDongPage() {
  const { activeView, user } = useAuthStore();
  const buyer = user?.role === 'ADMIN' ||
    user?.permissions?.some(permission => permission.startsWith('feature:')) ||
    (!user?.permissions?.length && user?.isInvestor);
  const isNT = activeView === 'nha-thau' || Boolean(user?.isContractor && !buyer);
  const [contracts, setContracts] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [previewPath, setPreviewPath] = useState<string | null>(null);
  const [searchTerm, setSearchTerm] = useState('');

  useEffect(() => {
    loadContracts();
  }, [activeView]);

  const loadContracts = async () => {
    setLoading(true);
    try {
      if (isNT) {
        const data = await api.getMyContracts();
        setContracts(data);
      } else {
        const data = await api.getCompletedContracts();
        setContracts(data);
      }
    } catch (err: any) {
      toast.error(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handlePreviewFile = (objectPath: string) => {
    setPreviewPath(objectPath);
  };

  const handleDownloadFile = async (objectPath: string) => {
    try {
      const { url } = isNT
        ? await api.getBidFileUrl(objectPath)
        : await api.getLCNTFileUrl(objectPath);
      window.open(url, '_blank');
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const handleDownloadPdf = async (stepId: string) => {
    try {
      const res = await api.downloadLCNTStepPdf(stepId);
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      const disposition = res.headers.get('Content-Disposition');
      let filename = 'hop-dong.pdf';
      if (disposition) {
        const utf8Match = disposition.match(/filename\*=UTF-8''(.+)/);
        if (utf8Match) filename = decodeURIComponent(utf8Match[1]);
      }
      a.download = filename;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast.error(err.message);
    }
  };

  const filtered = contracts.filter(c => {
    if (!searchTerm) return true;
    if (isNT) {
      const hopDongStep = c.steps?.find((s: any) => s.stepKey === 'HOP_DONG_THUC_HIEN');
      const hdData = (hopDongStep?.data || {}) as Record<string, any>;
      const contractNo = hdData.MaSoHD || hdData.SoHopDong || hdData.MaSoHopDong || '';
      const text = [c.tenGoiThau, c.tenChuDauTu, c.maThongBaoMoiThau, contractNo].filter(Boolean).join(' ');
      return text.toLowerCase().includes(searchTerm.toLowerCase());
    }
    const sel = c.contractorSelection || {};
    const stepData = (c.data || {}) as Record<string, any>;
    const contractNo = sel.soHopDong || stepData.SoHopDong || stepData.MaSoHD || stepData.MaSoHopDong || '';
    const text = [sel.tenGoiThau, sel.qdKhlcnt?.data?.TenDuAn || sel.qdKhlcnt?.data?.tenDuAn, contractNo].filter(Boolean).join(' ');
    return text.toLowerCase().includes(searchTerm.toLowerCase());
  });

  if (loading) {
    return (
      <div className="flex items-center justify-center h-64">
        <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary-600" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-heading font-bold text-gray-900">Hợp đồng</h1>
        <p className="mt-1 text-sm text-gray-500">
          {isNT ? 'Danh sách hợp đồng từ các gói thầu đã trúng thầu' : 'Danh sách các hợp đồng đã hoàn thành trong quy trình lựa chọn nhà thầu'}
        </p>
      </div>

      <div className="flex items-center gap-3">
        <input type="text" placeholder="Tìm kiếm theo tên gói thầu, dự án..."
          className="flex-1 border rounded-lg px-4 py-2.5 text-sm outline-none focus:ring-2 focus:ring-primary-500"
          value={searchTerm} onChange={e => setSearchTerm(e.target.value)} />
        <span className="text-sm text-gray-500 whitespace-nowrap">{filtered.length} hợp đồng</span>
      </div>

      {filtered.length === 0 ? (
        <div className="bg-white rounded-xl shadow-sm border p-8 text-center">
          <p className="text-gray-500">{searchTerm ? 'Không tìm thấy hợp đồng phù hợp' : 'Chưa có hợp đồng nào hoàn thành'}</p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map(item => {
            /* Normalize: for CDT item is ProcurementStep, for NT item is BidParticipation */
            if (isNT) {
              const hopDongStep = item.steps?.find((s: any) => s.stepKey === 'HOP_DONG_THUC_HIEN');
              const stepData = (hopDongStep?.data || {}) as Record<string, any>;
              const dataEntries = Object.entries(stepData)
                .filter(([k, v]) => !k.startsWith('_') && formatFieldValue(v) !== '');
              const goiThauStep = item.steps?.find((s: any) => s.stepKey === 'THONG_TIN_GOI_THAU');
              const goiThauData = (goiThauStep?.data || {}) as Record<string, any>;
              const contractNumber = stepData.MaSoHD || stepData.SoHopDong || stepData.MaSoHopDong || '';
              const contractValue = stepData.GiaHDBangSo || stepData.TongGiaTriHopDongBangSo || goiThauData.giaGoiThau || '';
              const attachments = normalizeAttachments(hopDongStep?.attachments);
              const isExpanded = expandedId === item.id;

              return (
                <div key={item.id} className="bg-white rounded-xl shadow-sm border overflow-hidden">
                  <div className="p-5 cursor-pointer hover:bg-gray-50 transition-colors"
                    onClick={() => setExpandedId(prev => prev === item.id ? null : item.id)}>
                    <div className="flex items-start justify-between">
                      <div className="flex-1 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <h3 className="font-semibold text-gray-900">{item.tenGoiThau || item.maThongBaoMoiThau || 'Hợp đồng'}</h3>
                          {contractNumber && (
                            <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-primary-50 text-primary-700 border border-primary-200">
                              Số HĐ: {contractNumber}
                            </span>
                          )}
                        </div>
                        <div className="flex flex-wrap gap-3 mt-2 text-sm text-gray-500">
                          <span>🏛 CĐT: {item.tenChuDauTu || '—'}</span>
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-sm font-medium bg-green-100 text-green-700">Trúng thầu</span>
                          {item.createdAt && (
                            <span>📅 Ngày tạo: {displayDate(item.createdAt, 'dd/MM/yyyy')}</span>
                          )}
                        </div>
                        {contractValue && (
                          <div className="flex flex-wrap gap-3 mt-1 text-sm text-gray-600">
                            <span>💰 {contractValue}</span>
                          </div>
                        )}
                      </div>
                      <span className={`text-gray-400 shrink-0 ml-2 transition-transform ${isExpanded ? 'rotate-90' : ''}`}>▶</span>
                    </div>
                  </div>

                  <AnimatePresence>
                    {isExpanded && (
                      <motion.div initial={{ height: 0, opacity: 0 }} animate={{ height: 'auto', opacity: 1 }}
                        exit={{ height: 0, opacity: 0 }} transition={{ duration: 0.2 }} className="overflow-hidden">
                        <div className="px-5 pb-5 border-t border-gray-100 pt-4 space-y-4">
                          {dataEntries.length > 0 && (
                            <div className="p-3 bg-gray-50 rounded-lg">
                              <p className="text-sm font-semibold text-gray-500 mb-2 uppercase tracking-wide">Thông tin hợp đồng</p>
                              <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1.5">
                                {dataEntries.map(([k, v]) => (
                                  <div key={k} className="flex text-sm">
                                    <span className="text-gray-500 shrink-0 w-44 truncate">{k}:</span>
                                    <span className="text-gray-900 font-medium truncate">{formatFieldValue(v)}</span>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {attachments.length > 0 && (
                            <div className="p-3 bg-gray-50 rounded-lg">
                              <p className="text-sm font-semibold text-gray-500 mb-2 uppercase tracking-wide">📎 File đính kèm</p>
                              <div className="space-y-1.5">
                                {attachments.map((att, i) => (
                                  <div key={i} className="flex items-center gap-2 text-sm">
                                    <span className="text-gray-600 truncate flex-1">{att.name}</span>
                                    <button onClick={() => handlePreviewFile(att.path)}
                                      className="text-sm text-slate-600 hover:text-slate-700 px-2 py-1 bg-slate-50 rounded">
                                      👁 Xem
                                    </button>
                                    <button onClick={() => handleDownloadFile(att.path)}
                                      className="text-sm text-green-600 hover:text-green-700 px-2 py-1 bg-green-50 rounded">
                                      📥 Tải
                                    </button>
                                  </div>
                                ))}
                              </div>
                            </div>
                          )}

                          {dataEntries.length === 0 && attachments.length === 0 && (
                            <p className="text-sm text-gray-400 italic">Chưa có dữ liệu hợp đồng</p>
                          )}
                        </div>
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              );
            }

            /* CDT view (original) */
            const step = item;
            const sel = step.contractorSelection || {};
            const qdData = sel.qdKhlcnt?.data || {};
            const stepData = (step.data || {}) as Record<string, any>;
            const dataEntries = Object.entries(stepData)
              .filter(([k, v]) => !k.startsWith('_') && formatFieldValue(v) !== '');
            const attachments = normalizeAttachments(stepData._attachments);
            const contractNumber = sel.soHopDong || stepData.SoHopDong || stepData.MaSoHD || stepData.MaSoHopDong || '';
            const contractorName = stepData.TenNhaThau || stepData.NhaThau || stepData.nhaThau || '';
            const contractValue = stepData.GiaGoiThau || stepData.GiaHDBangSo || stepData.GiaTriHopDongBangSo || stepData.giaTriHopDong || '';
            const isExpanded = expandedId === step.id;

            return (
              <div key={step.id} className="bg-white rounded-xl shadow-sm border overflow-hidden">
                <div
                  className="p-5 cursor-pointer hover:bg-gray-50 transition-colors"
                  onClick={() => setExpandedId(prev => prev === step.id ? null : step.id)}
                >
                  <div className="flex items-start justify-between">
                    <div className="flex-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <h3 className="font-semibold text-gray-900">{sel.tenGoiThau || 'Hợp đồng'}</h3>
                        {contractNumber && (
                          <span className="inline-flex items-center px-2 py-0.5 rounded text-xs font-semibold bg-primary-50 text-primary-700 border border-primary-200">
                            Số HĐ: {contractNumber}
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-3 mt-2 text-sm text-gray-500">
                        <span>📋 {qdData.TenDuAn || qdData.tenDuAn || sel.project?.tenDuAn || '—'}</span>
                        <span className="inline-flex items-center px-2 py-0.5 rounded text-sm font-medium bg-slate-100 text-slate-700">
                          {METHOD_LABELS[sel.procurementMethod] || sel.procurementMethod}
                        </span>
                        {step.completedAt && (
                          <span>✅ Hoàn thành: {displayDate(step.completedAt, 'dd/MM/yyyy HH:mm')}</span>
                        )}
                      </div>
                      {(contractorName || contractValue) && (
                        <div className="flex flex-wrap gap-3 mt-1 text-sm text-gray-600">
                          {contractorName && <span>🏢 NT: {contractorName}</span>}
                          {contractValue && <span>💰 {contractValue}</span>}
                        </div>
                      )}
                    </div>
                    <span className={`text-gray-400 shrink-0 ml-2 transition-transform ${isExpanded ? 'rotate-90' : ''}`}>▶</span>
                  </div>
                </div>

                <AnimatePresence>
                  {isExpanded && (
                    <motion.div
                      initial={{ height: 0, opacity: 0 }}
                      animate={{ height: 'auto', opacity: 1 }}
                      exit={{ height: 0, opacity: 0 }}
                      transition={{ duration: 0.2 }}
                      className="overflow-hidden"
                    >
                      <div className="px-5 pb-5 border-t border-gray-100 pt-4 space-y-4">
                        {/* Contract data */}
                        {dataEntries.length > 0 && (
                          <div className="p-3 bg-gray-50 rounded-lg">
                            <p className="text-sm font-semibold text-gray-500 mb-2 uppercase tracking-wide">Thông tin hợp đồng</p>
                            <div className="grid grid-cols-1 md:grid-cols-2 gap-x-4 gap-y-1.5">
                              {dataEntries.map(([k, v]) => (
                                <div key={k} className="flex text-sm">
                                  <span className="text-gray-500 shrink-0 w-44 truncate">{k}:</span>
                                  <span className="text-gray-900 font-medium truncate">{formatFieldValue(v)}</span>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}

                        {/* Attachments */}
                        {attachments.length > 0 && (
                          <div className="p-3 bg-gray-50 rounded-lg">
                            <p className="text-sm font-semibold text-gray-500 mb-2 uppercase tracking-wide">📎 File đính kèm</p>
                            <div className="space-y-1.5">
                              {attachments.map((att, i) => {
                                return (
                                  <div key={i} className="flex items-center gap-2 text-sm">
                                    <span className="text-gray-600 truncate flex-1">{att.name}</span>
                                    <button onClick={() => handlePreviewFile(att.path)}
                                      className="text-sm text-slate-600 hover:text-slate-700 px-2 py-1 bg-slate-50 rounded">
                                      👁 Xem
                                    </button>
                                    <button onClick={() => handleDownloadFile(att.path)}
                                      className="text-sm text-green-600 hover:text-green-700 px-2 py-1 bg-green-50 rounded">
                                      📥 Tải
                                    </button>
                                  </div>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Generated PDF */}
                        {step.attachmentPath && (
                          <div className="p-3 bg-gray-50 rounded-lg">
                            <p className="text-sm font-semibold text-gray-500 mb-2 uppercase tracking-wide">📄 File hợp đồng</p>
                            <div className="flex items-center gap-2">
                              <span className="text-sm text-gray-600 flex-1 truncate">{displayFilename(step.attachmentPath)}</span>
                              <button onClick={() => handlePreviewFile(step.attachmentPath)}
                                className="text-sm text-slate-600 hover:text-slate-700 px-2 py-1 bg-slate-50 rounded">
                                👁 Xem
                              </button>
                              <button onClick={() => handleDownloadPdf(step.id)}
                                className="text-sm text-green-600 hover:text-green-700 px-2 py-1 bg-green-50 rounded">
                                📥 Tải PDF
                              </button>
                            </div>
                          </div>
                        )}

                        {dataEntries.length === 0 && attachments.length === 0 && !step.attachmentPath && (
                          <p className="text-sm text-gray-400 italic">Không có dữ liệu chi tiết</p>
                        )}
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>
            );
          })}
        </div>
      )}

      {/* File preview */}
      <AnimatePresence>
        {previewPath && (
          <AttachmentPreview path={previewPath} source={isNT ? "bid" : "lcnt"} onClose={() => setPreviewPath(null)} />
        )}
      </AnimatePresence>
    </div>
  );
}
