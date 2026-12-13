import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  ImageOff,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { Badge, Button, Modal, Skeleton, Textarea } from '@/design-system';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import {
  createPersonalizationSignedUrl,
  reviewPersonalizationProof,
  type AdminOrderRecord,
  type AdminPersonalizationRecord,
} from '@/services/admin/adminOrderService';
import { formatDateTime } from './orderFormatters';

export interface PersonalizationProofTabProps {
  orders: AdminOrderRecord[];
  onMutated: () => Promise<void> | void;
}

interface ProofQueueItem {
  order: AdminOrderRecord;
  proof: AdminPersonalizationRecord;
}

const STRUCTURED_REJECTION_REASONS = [
  'Blurry upload',
  'Aspect ratio mismatch',
  'Text overflow',
] as const;

export function PersonalizationProofTab({
  orders,
  onMutated,
}: PersonalizationProofTabProps) {
  const { role } = useAuth();
  const { showToast } = useToast();

  const canReviewProof = role === 'super_admin' || role === 'operations';

  const queueItems = useMemo<ProofQueueItem[]>(() => {
    const list: ProofQueueItem[] = [];
    for (const order of orders) {
      for (const proof of order.personalizations) {
        list.push({ order, proof });
      }
    }
    const priority: Record<AdminPersonalizationRecord['proof_status'], number> = {
      pending: 0,
      needs_revision: 1,
      approved: 2,
    };
    return list.sort((a, b) => priority[a.proof.proof_status] - priority[b.proof.proof_status]);
  }, [orders]);

  const [selectedProofId, setSelectedProofId] = useState<string | null>(null);
  const selectedItem = useMemo(() => {
    if (queueItems.length === 0) return null;
    return (
      queueItems.find((item) => item.proof.id === selectedProofId) ?? queueItems[0] ?? null
    );
  }, [queueItems, selectedProofId]);

  const [signedImageUrl, setSignedImageUrl] = useState<string | null>(null);
  const [isLoadingImage, setIsLoadingImage] = useState(false);
  const [zoomLevel, setZoomLevel] = useState(1);

  const [isApproving, setIsApproving] = useState(false);
  const [isRevisionModalOpen, setIsRevisionModalOpen] = useState(false);
  const [selectedReasonTag, setSelectedReasonTag] = useState<string>('Blurry upload');
  const [revisionDetails, setRevisionDetails] = useState('');
  const [isSubmittingRevision, setIsSubmittingRevision] = useState(false);

  const activePhotoPath = selectedItem?.proof.photo_storage_path ?? null;

  useEffect(() => {
    let active = true;
    setZoomLevel(1);

    async function loadSignedImage() {
      if (!activePhotoPath) {
        setSignedImageUrl(null);
        return;
      }
      setIsLoadingImage(true);
      try {
        const url = await createPersonalizationSignedUrl(activePhotoPath, 3600);
        if (active) {
          setSignedImageUrl(url);
        }
      } finally {
        if (active) {
          setIsLoadingImage(false);
        }
      }
    }

    void loadSignedImage();

    return () => {
      active = false;
    };
  }, [activePhotoPath]);

  const handleApprove = async () => {
    if (!selectedItem || !canReviewProof) return;
    setIsApproving(true);
    try {
      await reviewPersonalizationProof({
        personalizationId: selectedItem.proof.id,
        decision: 'approved',
      });
      showToast({
        title: 'Proof approved',
        description: `Order #${selectedItem.order.order_number} proof marked approved.`,
        variant: 'success',
      });
      await onMutated();
    } catch (err) {
      showToast({
        title: 'Approval failed',
        description: err instanceof Error ? err.message : 'Unable to approve proof.',
        variant: 'error',
      });
    } finally {
      setIsApproving(false);
    }
  };

  const openRevisionModal = () => {
    setSelectedReasonTag('Blurry upload');
    setRevisionDetails('');
    setIsRevisionModalOpen(true);
  };

  const handleSubmitRevision = async () => {
    if (!selectedItem || !canReviewProof) return;
    const composedReason = revisionDetails.trim()
      ? `${selectedReasonTag}: ${revisionDetails.trim()}`
      : selectedReasonTag;

    setIsSubmittingRevision(true);
    try {
      await reviewPersonalizationProof({
        personalizationId: selectedItem.proof.id,
        decision: 'needs_revision',
        reason: composedReason,
      });
      showToast({
        title: 'Revision requested',
        description: 'Customer notification queued to re-upload personalization.',
        variant: 'default',
      });
      setIsRevisionModalOpen(false);
      await onMutated();
    } catch (err) {
      showToast({
        title: 'Failed to request revision',
        description: err instanceof Error ? err.message : 'Unable to submit revision.',
        variant: 'error',
      });
    } finally {
      setIsSubmittingRevision(false);
    }
  };

  if (queueItems.length === 0) {
    return (
      <div className="rounded-sm border border-[#E2E8F0] bg-white px-6 py-12 text-center">
        <p className="text-sm font-semibold text-[#0F172A]">
          No personalization proofs in queue
        </p>
        <p className="mt-1 text-xs text-slate-500">
          Orders containing customer-uploaded photos or custom engravings will appear here.
        </p>
      </div>
    );
  }

  const activeProof = selectedItem!.proof;
  const activeOrder = selectedItem!.order;
  const customEntries = Object.entries(activeProof.custom_fields ?? {}).filter(
    ([, val]) => val !== null && val !== undefined && String(val).trim().length > 0,
  );

  return (
    <div className="grid gap-4 lg:grid-cols-12">
      {/* Queue Sidebar */}
      <div className="space-y-2 rounded-sm border border-[#E2E8F0] bg-white p-3 lg:col-span-4 xl:col-span-3">
        <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-2">
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
            Proof Items ({queueItems.length})
          </p>
        </div>
        <div className="max-h-[65dvh] space-y-2 overflow-y-auto pr-1">
          {queueItems.map(({ order, proof }) => {
            const isSelected = proof.id === activeProof.id;
            return (
              <button
                key={proof.id}
                type="button"
                onClick={() => setSelectedProofId(proof.id)}
                className={[
                  'w-full rounded-sm border p-3 text-left transition-colors',
                  isSelected
                    ? 'border-[#0F172A] bg-[#F8FAFC]'
                    : 'border-[#E2E8F0] bg-white hover:bg-[#F8FAFC]',
                ].join(' ')}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#0F172A] tabular-nums">
                    #{order.order_number}
                  </span>
                  {proof.proof_status === 'approved' ? (
                    <Badge variant="trust" className="text-[11px]">
                      Approved
                    </Badge>
                  ) : proof.proof_status === 'needs_revision' ? (
                    <Badge className="border-red-200 bg-red-50 text-[11px] text-red-700">
                      Revision
                    </Badge>
                  ) : (
                    <Badge className="border-amber-200 bg-amber-50 text-[11px] text-amber-800">
                      Pending
                    </Badge>
                  )}
                </div>
                <p className="mt-1 truncate text-xs font-medium text-slate-800">
                  {proof.product_title}
                </p>
                <p className="mt-0.5 truncate text-[11px] text-slate-500">
                  To: {proof.recipient_name ?? 'Recipient'} · {formatDateTime(order.created_at)}
                </p>
              </button>
            );
          })}
        </div>
      </div>

      {/* Split-Screen Proof Studio */}
      <div className="rounded-sm border border-[#E2E8F0] bg-white lg:col-span-8 xl:col-span-9">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#E2E8F0] bg-[#F8FAFC] px-5 py-3.5">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h3 className="text-sm font-semibold text-[#0F172A] tabular-nums">
                Order #{activeOrder.order_number} · {activeProof.product_title}
              </h3>
              <Badge variant="subtle">{activeProof.variant_label}</Badge>
            </div>
            <p className="mt-0.5 text-xs text-slate-500">
              Buyer: {activeOrder.buyer_name ?? activeOrder.buyer_email ?? 'Guest'}
            </p>
          </div>

          {canReviewProof ? (
            <div className="flex flex-wrap items-center gap-2">
              <Button
                variant="secondary"
                size="sm"
                onClick={openRevisionModal}
                disabled={isApproving}
              >
                <AlertTriangle className="h-4 w-4 text-amber-600" aria-hidden="true" />
                Needs Revision
              </Button>
              <Button
                variant="primary"
                size="sm"
                isLoading={isApproving}
                onClick={() => void handleApprove()}
              >
                <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
                Approve Proof
              </Button>
            </div>
          ) : (
            <Badge variant="subtle">Read-Only ({role})</Badge>
          )}
        </div>

        <div className="grid gap-0 divide-y divide-[#E2E8F0] md:grid-cols-2 md:divide-x md:divide-y-0">
          {/* Left Pane: Customer Specifications */}
          <div className="space-y-4 p-5">
            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Customer Personalization Specs
              </p>
              <dl className="mt-3 space-y-2.5 text-xs">
                <div className="flex justify-between gap-4 border-b border-[#E2E8F0] pb-2">
                  <dt className="text-slate-500">Recipient Name</dt>
                  <dd className="font-semibold text-[#0F172A]">
                    {activeProof.recipient_name ?? '—'}
                  </dd>
                </div>
                <div className="flex justify-between gap-4 border-b border-[#E2E8F0] pb-2">
                  <dt className="text-slate-500">Sender Name</dt>
                  <dd className="font-semibold text-[#0F172A]">
                    {activeProof.sender_name ?? '—'}
                  </dd>
                </div>
                {customEntries.map(([key, value]) => (
                  <div
                    key={key}
                    className="flex justify-between gap-4 border-b border-[#E2E8F0] pb-2"
                  >
                    <dt className="capitalize text-slate-500">{key.replace(/_/g, ' ')}</dt>
                    <dd className="max-w-[65%] break-words text-right font-medium text-[#0F172A]">
                      {typeof value === 'object' ? JSON.stringify(value) : String(value)}
                    </dd>
                  </div>
                ))}
              </dl>
            </div>

            <div>
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Gift Message / Card Copy
              </p>
              <div className="mt-2 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs leading-relaxed text-[#0F172A]">
                {activeProof.gift_message ? (
                  <p className="italic">“{activeProof.gift_message}”</p>
                ) : (
                  <p className="text-slate-400">No gift message provided.</p>
                )}
              </div>
            </div>

            {activeProof.proof_status === 'needs_revision' && activeProof.revision_reason && (
              <div className="rounded-sm border border-red-200 bg-red-50 p-3 text-xs text-red-800">
                <p className="font-semibold">Previous Revision Note:</p>
                <p className="mt-0.5">{activeProof.revision_reason}</p>
              </div>
            )}
          </div>

          {/* Right Pane: Signed High-Res Photo Viewer */}
          <div className="flex flex-col justify-between p-5">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                Uploaded Photo Verification
              </p>
              {signedImageUrl && (
                <div className="flex items-center gap-1.5">
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setZoomLevel((z) => Math.max(1, Number((z - 0.5).toFixed(1))))}
                    disabled={zoomLevel <= 1}
                    aria-label="Zoom out"
                  >
                    <ZoomOut className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <span className="px-1.5 text-xs font-medium text-slate-700 tabular-nums">
                    {zoomLevel}×
                  </span>
                  <Button
                    variant="secondary"
                    size="sm"
                    onClick={() => setZoomLevel((z) => Math.min(3, Number((z + 0.5).toFixed(1))))}
                    disabled={zoomLevel >= 3}
                    aria-label="Zoom in"
                  >
                    <ZoomIn className="h-3.5 w-3.5" aria-hidden="true" />
                  </Button>
                  <a
                    href={signedImageUrl}
                    download={`proof-${activeOrder.order_number}.jpg`}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex min-h-[44px] items-center gap-1.5 rounded-sm border border-[#E2E8F0] bg-white px-3 text-xs font-medium text-[#0F172A] hover:bg-[#F8FAFC]"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    Download
                  </a>
                </div>
              )}
            </div>

            <div className="flex h-80 items-center justify-center overflow-auto rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3">
              {isLoadingImage ? (
                <Skeleton className="h-full w-full" />
              ) : signedImageUrl ? (
                <img
                  src={signedImageUrl}
                  alt={`Customer upload for Order ${activeOrder.order_number}`}
                  style={{
                    transform: `scale(${zoomLevel})`,
                    transformOrigin: 'center center',
                  }}
                  className="max-h-full max-w-full object-contain transition-transform duration-150"
                />
              ) : (
                <div className="flex flex-col items-center gap-2 text-center text-xs text-slate-500">
                  <ImageOff className="h-7 w-7 text-slate-400" aria-hidden="true" />
                  <p>
                    {activeProof.photo_storage_path
                      ? 'Could not resolve signed image URL (local draft or expired path).'
                      : 'Text/engraving-only personalization (no photo uploaded).'}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Needs Revision Structured Modal */}
      <Modal
        isOpen={isRevisionModalOpen}
        onClose={() => setIsRevisionModalOpen(false)}
        title={`Request Proof Revision · #${activeOrder.order_number}`}
        description="Select a structured rejection reason. Customer will be notified to re-upload."
        maxWidthClass="max-w-lg"
      >
        <div className="space-y-4">
          <div className="space-y-2">
            <p className="text-xs font-semibold uppercase tracking-wider text-slate-600">
              Structured Reason
            </p>
            <div className="flex flex-wrap gap-2">
              {STRUCTURED_REJECTION_REASONS.map((reason) => {
                const active = selectedReasonTag === reason;
                return (
                  <button
                    key={reason}
                    type="button"
                    onClick={() => setSelectedReasonTag(reason)}
                    className={[
                      'min-h-[40px] rounded-sm border px-3 text-xs font-medium transition-colors',
                      active
                        ? 'border-[#0F172A] bg-[#0F172A] text-white'
                        : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-[#F8FAFC]',
                    ].join(' ')}
                  >
                    {reason}
                  </button>
                );
              })}
            </div>
          </div>

          <Textarea
            label="Additional Operator Guidance (Optional)"
            value={revisionDetails}
            onChange={(e) => setRevisionDetails(e.target.value)}
            placeholder="e.g., Please upload an uncropped portrait photo at least 1000px wide."
            rows={3}
          />

          <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-3">
            <Button
              variant="secondary"
              size="sm"
              onClick={() => setIsRevisionModalOpen(false)}
              disabled={isSubmittingRevision}
            >
              Cancel
            </Button>
            <Button
              variant="primary"
              size="sm"
              isLoading={isSubmittingRevision}
              onClick={() => void handleSubmitRevision()}
            >
              Send Revision Request
            </Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
