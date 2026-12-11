'use client';

import { useEffect, useState } from 'react';
import toast from 'react-hot-toast';
import { api } from './api';

type RecallableRequest = {
  id: string;
  targetId: string;
  dossier?: { version: number } | null;
};

export const isPendingDocument = (status: string) =>
  ['PENDING_APPROVAL', 'PENDING_HEAD', 'PENDING_DIRECTOR'].includes(status);

export function useRecallApproval(pendingTargets: string) {
  const [requests, setRequests] = useState<RecallableRequest[]>([]);
  const [recallingId, setRecallingId] = useState<string | null>(null);

  useEffect(() => {
    let current = true;
    setRequests([]);
    if (pendingTargets) {
      api.getOutgoingApprovals().then(requests => {
        if (current) setRequests(requests);
      }).catch(() => undefined);
    }
    return () => { current = false; };
  }, [pendingTargets]);

  const recall = async (targetId: string, openEditor: () => void | Promise<void>) => {
    const request = requests.find(request => request.targetId === targetId);
    if (!request || recallingId) return;
    setRecallingId(targetId);
    try {
      await api.recallApprovalRequest(request.id, request.dossier?.version);
      setRequests(requests => requests.filter(item => item.id !== request.id));
      toast.success('Đã thu hồi hồ sơ để chỉnh sửa');
      await openEditor();
    } catch (error: any) {
      toast.error(error.message || 'Không thể thu hồi hồ sơ');
      api.getOutgoingApprovals().then(setRequests).catch(() => undefined);
    } finally {
      setRecallingId(null);
    }
  };

  return {
    canRecall: (targetId: string) => requests.some(request => request.targetId === targetId),
    recall,
    recallingId,
  };
}
