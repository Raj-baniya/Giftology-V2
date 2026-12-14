import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  BookOpen,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  Film,
  History,
  Lock,
  MessageCircle,
  Plus,
  Search,
  Settings,
  Trash2,
  Upload,
  XCircle,
} from 'lucide-react';
import { Badge, Button, Input, Modal, Skeleton, Textarea } from '@/design-system';
import { normalizeWhatsAppDigits } from '@/lib/whatsappEnquiry';
import { useAuth } from '@/app/providers/AuthProvider';
import { useToast } from '@/app/providers/ToastProvider';
import type { Json } from '@/types/database.types';
import { TelegramCommandCenterPanel } from '@/features/admin/components/settings/TelegramCommandCenterPanel';
import {
  deletePlayVideo,
  deleteSupportKnowledgeBase,
  fetchAdminActivityLogs,
  fetchAdminSettings,
  fetchPlayAdminData,
  fetchSupportKnowledgeBase,
  moderatePlayComment,
  uploadPlayMedia,
  upsertAdminSetting,
  upsertPlayVideo,
  upsertSupportKnowledgeBase,
  type AdminActivityLogEntry,
  type AdminFaqEntry,
  type AdminPlayVideo,
  type PlayCommentStatus,
} from '@/services/admin/adminSettingsService';

type SettingsTab = 'storefront' | 'faq' | 'play' | 'audit';

function slugify(value: string): string {
  return value
    .toLowerCase()
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function readJsonScalar(value: Json | undefined, fallback: string): string {
  if (value === undefined || value === null) return fallback;
  if (typeof value === 'string' || typeof value === 'number' || typeof value === 'boolean') {
    return String(value);
  }
  if (Array.isArray(value)) {
    return value.join(', ');
  }
  if (typeof value === 'object' && 'value' in value) {
    const inner = (value as Record<string, unknown>).value;
    if (inner !== undefined && inner !== null) return String(inner);
  }
  return JSON.stringify(value);
}

export function AdminSettingsPage() {
  const { role } = useAuth();
  const { showToast } = useToast();
  const queryClient = useQueryClient();

  const isSuperAdmin = role === 'super_admin';
  const [activeTab, setActiveTab] = useState<SettingsTab>('storefront');

  // --- Storefront & Cutoff Settings ---
  const settingsQuery = useQuery({
    queryKey: ['admin', 'settings'],
    queryFn: fetchAdminSettings,
  });

  const [freeShippingThreshold, setFreeShippingThreshold] = useState('999');
  const [sameDayCutoff, setSameDayCutoff] = useState('14:00');
  const [nextDayCutoff, setNextDayCutoff] = useState('18:00');
  const [blackoutDates, setBlackoutDates] = useState('');
  const [aiSpendCapUsd, setAiSpendCapUsd] = useState('50');
  const [telegramAlertsEnabled, setTelegramAlertsEnabled] = useState(true);
  const [isSavingCutoffs, setIsSavingCutoffs] = useState(false);

  const [checkoutMode, setCheckoutMode] = useState<'whatsapp_enquiry' | 'razorpay'>(
    'whatsapp_enquiry',
  );
  const [whatsappBusinessNumber, setWhatsappBusinessNumber] = useState('');
  const [isSavingCheckoutConfig, setIsSavingCheckoutConfig] = useState(false);

  const [customKey, setCustomKey] = useState('');
  const [customJson, setCustomJson] = useState('{}');
  const [customIsPublic, setCustomIsPublic] = useState(false);
  const [isSavingCustomSetting, setIsSavingCustomSetting] = useState(false);

  useEffect(() => {
    if (!settingsQuery.data) return;
    const map = new Map(settingsQuery.data.map((s) => [s.key, s.value]));
    if (map.has('free_shipping_threshold_inr')) {
      setFreeShippingThreshold(readJsonScalar(map.get('free_shipping_threshold_inr'), '999'));
    }
    if (map.has('same_day_cutoff_time')) {
      setSameDayCutoff(readJsonScalar(map.get('same_day_cutoff_time'), '14:00'));
    }
    if (map.has('next_day_cutoff_time')) {
      setNextDayCutoff(readJsonScalar(map.get('next_day_cutoff_time'), '18:00'));
    }
    if (map.has('holiday_blackout_dates')) {
      setBlackoutDates(readJsonScalar(map.get('holiday_blackout_dates'), ''));
    }
    if (map.has('ai_monthly_spend_cap_usd')) {
      setAiSpendCapUsd(readJsonScalar(map.get('ai_monthly_spend_cap_usd'), '50'));
    }
    if (map.has('telegram_alerts_enabled')) {
      const raw = map.get('telegram_alerts_enabled');
      setTelegramAlertsEnabled(raw === true || raw === 'true');
    }
    if (map.has('checkout_mode')) {
      const rawMode = readJsonScalar(map.get('checkout_mode'), 'whatsapp_enquiry');
      setCheckoutMode(rawMode === 'razorpay' ? 'razorpay' : 'whatsapp_enquiry');
    }
    if (map.has('whatsapp_business_number')) {
      setWhatsappBusinessNumber(readJsonScalar(map.get('whatsapp_business_number'), ''));
    }
  }, [settingsQuery.data]);

  const normalizedWhatsappPreview = useMemo(
    () => normalizeWhatsAppDigits(whatsappBusinessNumber),
    [whatsappBusinessNumber],
  );

  const handleSaveCheckoutConfig = async () => {
    if (!isSuperAdmin) return;
    if (
      whatsappBusinessNumber.trim().length > 0 &&
      (normalizedWhatsappPreview.length < 10 || normalizedWhatsappPreview.length > 15)
    ) {
      showToast({
        title: 'Invalid WhatsApp Business Number',
        description: 'Enter 10 to 15 digits including country code (e.g. 919876543210).',
        variant: 'error',
      });
      return;
    }

    setIsSavingCheckoutConfig(true);
    try {
      await Promise.all([
        upsertAdminSetting('checkout_mode', checkoutMode, true),
        upsertAdminSetting(
          'whatsapp_business_number',
          normalizedWhatsappPreview,
          true,
        ),
      ]);
      setWhatsappBusinessNumber(normalizedWhatsappPreview);
      showToast({
        title: 'Checkout & WhatsApp mode saved',
        description: `Storefront is now in ${
          checkoutMode === 'whatsapp_enquiry'
            ? 'WhatsApp Enquiry Mode'
            : 'Online Payment (Razorpay) Mode'
        }.`,
        variant: 'success',
      });
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] }),
        queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] }),
        queryClient.invalidateQueries({ queryKey: ['storefront', 'checkout-config'] }),
      ]);
    } catch (err) {
      showToast({
        title: 'Failed to save checkout settings',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSavingCheckoutConfig(false);
    }
  };

  const handleSaveOperationalSettings = async () => {
    if (!isSuperAdmin) return;
    setIsSavingCutoffs(true);
    try {
      const parsedDates = blackoutDates
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean);

      await Promise.all([
        upsertAdminSetting(
          'free_shipping_threshold_inr',
          Number(freeShippingThreshold) || 999,
          true,
        ),
        upsertAdminSetting('same_day_cutoff_time', sameDayCutoff || '14:00', true),
        upsertAdminSetting('next_day_cutoff_time', nextDayCutoff || '18:00', true),
        upsertAdminSetting('holiday_blackout_dates', parsedDates, true),
        upsertAdminSetting(
          'ai_monthly_spend_cap_usd',
          Number(aiSpendCapUsd) || 50,
          false,
        ),
        upsertAdminSetting('telegram_alerts_enabled', telegramAlertsEnabled, false),
      ]);

      showToast({
        title: 'Store & courier settings saved',
        description: 'All public/private keys updated & audit logged.',
        variant: 'success',
      });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    } catch (err) {
      showToast({
        title: 'Failed to save settings',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSavingCutoffs(false);
    }
  };

  const handleSaveCustomSetting = async () => {
    if (!isSuperAdmin || !customKey.trim()) return;
    let parsedValue: Json;
    try {
      parsedValue = JSON.parse(customJson) as Json;
    } catch {
      showToast({
        title: 'Invalid JSON payload',
        description: 'Enter valid JSON (e.g. {"enabled": true} or "text" or 500).',
        variant: 'error',
      });
      return;
    }

    setIsSavingCustomSetting(true);
    try {
      await upsertAdminSetting(customKey, parsedValue, customIsPublic);
      showToast({ title: `Saved setting "${customKey}"`, variant: 'success' });
      setCustomKey('');
      setCustomJson('{}');
      await queryClient.invalidateQueries({ queryKey: ['admin', 'settings'] });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'audit-logs'] });
    } catch (err) {
      showToast({
        title: 'Failed to save setting',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSavingCustomSetting(false);
    }
  };

  // --- Support KB / FAQ ---
  const faqQuery = useQuery({
    queryKey: ['admin', 'support-kb'],
    queryFn: fetchSupportKnowledgeBase,
  });
  const [faqSearch, setFaqSearch] = useState('');
  const [faqVisibilityFilter, setFaqVisibilityFilter] = useState<'all' | 'public' | 'private'>('all');
  const [faqModalOpen, setFaqModalOpen] = useState(false);
  const [editingFaq, setEditingFaq] = useState<AdminFaqEntry | null>(null);
  const [faqTitle, setFaqTitle] = useState('');
  const [faqSlug, setFaqSlug] = useState('');
  const [faqCategory, setFaqCategory] = useState('shipping');
  const [faqContent, setFaqContent] = useState('');
  const [faqPublic, setFaqPublic] = useState(true);
  const [isSavingFaq, setIsSavingFaq] = useState(false);

  const filteredFaqs = useMemo(() => {
    const q = faqSearch.trim().toLowerCase();
    return (faqQuery.data ?? []).filter((f) => {
      if (faqVisibilityFilter === 'public' && !f.is_public) return false;
      if (faqVisibilityFilter === 'private' && f.is_public) return false;
      if (!q) return true;
      return (
        f.title.toLowerCase().includes(q) ||
        f.category.toLowerCase().includes(q) ||
        f.content.toLowerCase().includes(q)
      );
    });
  }, [faqQuery.data, faqSearch, faqVisibilityFilter]);

  const openFaqModal = (entry: AdminFaqEntry | null) => {
    setEditingFaq(entry);
    setFaqTitle(entry?.title ?? '');
    setFaqSlug(entry?.slug ?? '');
    setFaqCategory(entry?.category ?? 'shipping');
    setFaqContent(entry?.content ?? '');
    setFaqPublic(entry?.is_public ?? true);
    setFaqModalOpen(true);
  };

  const handleSaveFaq = async () => {
    if (!faqTitle.trim() || !faqContent.trim()) {
      showToast({ title: 'Title and content are required', variant: 'error' });
      return;
    }
    setIsSavingFaq(true);
    try {
      await upsertSupportKnowledgeBase({
        id: editingFaq?.id,
        title: faqTitle,
        slug: faqSlug || slugify(faqTitle),
        category: faqCategory,
        content: faqContent,
        is_public: faqPublic,
      });
      showToast({
        title: editingFaq ? 'FAQ updated' : 'FAQ created',
        variant: 'success',
      });
      setFaqModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'support-kb'] });
    } catch (err) {
      showToast({
        title: 'Failed to save FAQ',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSavingFaq(false);
    }
  };

  // --- Giftology Play Admin ---
  const playQuery = useQuery({
    queryKey: ['admin', 'play'],
    queryFn: fetchPlayAdminData,
  });
  const [playModalOpen, setPlayModalOpen] = useState(false);
  const [editingVideo, setEditingVideo] = useState<AdminPlayVideo | null>(null);
  const [videoTitle, setVideoTitle] = useState('');
  const [videoUrl, setVideoUrl] = useState('');
  const [videoThumbUrl, setVideoThumbUrl] = useState('');
  const [videoProductId, setVideoProductId] = useState('');
  const [videoActive, setVideoActive] = useState(true);
  const [isUploadingPlayMedia, setIsUploadingPlayMedia] = useState(false);
  const [isSavingVideo, setIsSavingVideo] = useState(false);

  const openPlayModal = (video: AdminPlayVideo | null) => {
    setEditingVideo(video);
    setVideoTitle(video?.title ?? '');
    setVideoUrl(video?.video_url ?? '');
    setVideoThumbUrl(video?.thumbnail_url ?? '');
    setVideoProductId(video?.linked_product_id ?? '');
    setVideoActive(video?.is_active ?? true);
    setPlayModalOpen(true);
  };

  const handleUploadPlayFile = async (file: File | null, kind: 'video' | 'thumbnail') => {
    if (!file) return;
    setIsUploadingPlayMedia(true);
    try {
      const publicUrl = await uploadPlayMedia(file, kind);
      if (kind === 'video') setVideoUrl(publicUrl);
      else setVideoThumbUrl(publicUrl);
      showToast({ title: `Uploaded ${kind} to play-videos`, variant: 'success' });
    } catch (err) {
      showToast({
        title: 'Play media upload failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsUploadingPlayMedia(false);
    }
  };

  const handleSavePlayVideo = async () => {
    if (!videoTitle.trim() || !videoUrl.trim()) {
      showToast({ title: 'Title and video URL are required', variant: 'error' });
      return;
    }
    setIsSavingVideo(true);
    try {
      await upsertPlayVideo({
        id: editingVideo?.id,
        title: videoTitle,
        video_url: videoUrl,
        thumbnail_url: videoThumbUrl || null,
        linked_product_id: videoProductId || null,
        is_active: videoActive,
      });
      showToast({
        title: editingVideo ? 'Play video updated' : 'Play video created',
        variant: 'success',
      });
      setPlayModalOpen(false);
      await queryClient.invalidateQueries({ queryKey: ['admin', 'play'] });
    } catch (err) {
      showToast({
        title: 'Failed to save Play video',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    } finally {
      setIsSavingVideo(false);
    }
  };

  const handleModerateComment = async (
    commentId: string,
    status: PlayCommentStatus,
  ) => {
    try {
      await moderatePlayComment(commentId, status);
      showToast({ title: `Comment ${status}`, variant: 'success' });
      await queryClient.invalidateQueries({ queryKey: ['admin', 'play'] });
    } catch (err) {
      showToast({
        title: 'Comment moderation failed',
        description: err instanceof Error ? err.message : 'Unexpected error',
        variant: 'error',
      });
    }
  };

  // --- Immutable Audit Log Viewer ---
  const [auditPage, setAuditPage] = useState(1);
  const [auditActionFilter, setAuditActionFilter] = useState('');
  const [auditTableFilter, setAuditTableFilter] = useState('');
  const [expandedAuditEntry, setExpandedAuditEntry] =
    useState<AdminActivityLogEntry | null>(null);

  const auditQuery = useQuery({
    queryKey: [
      'admin',
      'audit-logs',
      auditPage,
      auditActionFilter,
      auditTableFilter,
    ],
    queryFn: () =>
      fetchAdminActivityLogs({
        page: auditPage,
        pageSize: 25,
        actionFilter: auditActionFilter,
        tableFilter: auditTableFilter,
      }),
  });

  const totalAuditPages = Math.max(
    1,
    Math.ceil((auditQuery.data?.totalCount ?? 0) / 25),
  );

  const tabs: Array<{ id: SettingsTab; label: string; icon: typeof Settings }> = [
    { id: 'storefront', label: 'Storefront & Cutoffs', icon: Settings },
    { id: 'faq', label: 'Private Ops & FAQ KB', icon: BookOpen },
    { id: 'play', label: 'Giftology Play Admin', icon: Film },
    { id: 'audit', label: 'Immutable Audit Logs', icon: History },
  ];

  return (
    <div className="min-h-full bg-[#F8FAFC] text-[#0F172A] space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-4 border-b border-[#E2E8F0] pb-4">
        <div>
          <p className="text-[11px] font-semibold uppercase tracking-widest text-slate-500">
            Infrastructure, Play & Governance
          </p>
          <h1 className="text-2xl font-bold tracking-tight text-[#0F172A]">
            Settings, Knowledge Base, Play & Audit
          </h1>
          <p className="text-xs text-slate-600 mt-0.5">
            Manage courier cutoffs, support KB, Giftology Play reels, and inspect immutable mutation diffs.
          </p>
        </div>
      </div>

      {/* Tabs */}
      <div className="flex flex-wrap gap-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => setActiveTab(tab.id)}
              className={[
                'inline-flex min-h-[42px] items-center gap-2 rounded-sm border px-3.5 text-xs font-semibold transition-colors',
                active
                  ? 'border-[#0F172A] bg-[#0F172A] text-white'
                  : 'border-[#E2E8F0] bg-white text-[#0F172A] hover:bg-slate-50',
              ].join(' ')}
            >
              <Icon className="h-4 w-4" aria-hidden="true" />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>

      {/* TAB 1: Storefront & Courier Cutoffs */}
      {activeTab === 'storefront' && (
        <div className="space-y-5">
          {!isSuperAdmin && (
            <div className="flex items-center gap-2 rounded-sm border border-amber-200 bg-amber-50 p-3.5 text-xs text-amber-900">
              <Lock className="h-4 w-4 shrink-0" />
              <span>
                Only <code>super_admin</code> can modify system settings via{' '}
                <code>admin_upsert_setting</code>. You are viewing in read-only mode ({role}).
              </span>
            </div>
          )}

          {settingsQuery.isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <div className="grid grid-cols-1 gap-5 lg:grid-cols-12">
              <div className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-4 lg:col-span-7">
                <div className="flex items-center justify-between">
                  <h2 className="text-sm font-bold text-[#0F172A]">
                    Storefront Shipping & Courier Cutoff Schedule
                  </h2>
                  <Badge variant="trust">Public + Private Boundary</Badge>
                </div>

                <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                  <Input
                    label="Free Shipping Threshold (₹) [Public]"
                    type="number"
                    min={0}
                    disabled={!isSuperAdmin}
                    value={freeShippingThreshold}
                    onChange={(e) => setFreeShippingThreshold(e.target.value)}
                  />
                  <Input
                    label="Same-Day Dispatch Cutoff (IST) [Public]"
                    type="time"
                    disabled={!isSuperAdmin}
                    value={sameDayCutoff}
                    onChange={(e) => setSameDayCutoff(e.target.value)}
                  />
                  <Input
                    label="Next-Day Courier Cutoff (IST) [Public]"
                    type="time"
                    disabled={!isSuperAdmin}
                    value={nextDayCutoff}
                    onChange={(e) => setNextDayCutoff(e.target.value)}
                  />
                  <Input
                    label="Monthly AI Spend Cap (USD) [Private]"
                    type="number"
                    min={0}
                    disabled={!isSuperAdmin}
                    value={aiSpendCapUsd}
                    onChange={(e) => setAiSpendCapUsd(e.target.value)}
                  />
                </div>

                <Input
                  label="Holiday Blackout Dates (comma-separated YYYY-MM-DD) [Public]"
                  disabled={!isSuperAdmin}
                  value={blackoutDates}
                  onChange={(e) => setBlackoutDates(e.target.value)}
                  placeholder="2026-10-20, 2026-11-01"
                />

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold text-[#0F172A]">
                  <input
                    type="checkbox"
                    disabled={!isSuperAdmin}
                    checked={telegramAlertsEnabled}
                    onChange={(e) => setTelegramAlertsEnabled(e.target.checked)}
                    className="h-4 w-4 accent-[#0F172A]"
                  />
                  <span>Enable Telegram Operational Alerts [Private]</span>
                </label>

                {isSuperAdmin && (
                  <div className="flex justify-end pt-1">
                    <Button
                      variant="primary"
                      isLoading={isSavingCutoffs}
                      onClick={() => void handleSaveOperationalSettings()}
                    >
                      Save Operational Settings
                    </Button>
                  </div>
                )}
              </div>

              {/* Storefront Checkout & WhatsApp Enquiry Mode */}
              <div className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-4 lg:col-span-5">
                <div className="flex items-center justify-between gap-2">
                  <h2 className="inline-flex items-center gap-1.5 text-sm font-bold text-[#0F172A]">
                    <MessageCircle className="h-4 w-4 text-[#214E3E]" aria-hidden="true" />
                    <span>Storefront Checkout &amp; WhatsApp Enquiry</span>
                  </h2>
                  <Badge variant="trust">Public Toggle</Badge>
                </div>

                <div className="space-y-2">
                  <span className="block text-[11px] font-semibold uppercase tracking-wider text-[#475569]">
                    Active Checkout Mode
                  </span>
                  <div className="grid grid-cols-1 gap-2">
                    <label
                      className={`flex cursor-pointer items-start gap-2.5 rounded-sm border p-3 text-xs ${
                        checkoutMode === 'whatsapp_enquiry'
                          ? 'border-[#0F172A] bg-[#F8FAFC]'
                          : 'border-[#E2E8F0] bg-white'
                      }`}
                    >
                      <input
                        type="radio"
                        name="storefrontCheckoutMode"
                        value="whatsapp_enquiry"
                        disabled={!isSuperAdmin}
                        checked={checkoutMode === 'whatsapp_enquiry'}
                        onChange={() => setCheckoutMode('whatsapp_enquiry')}
                        className="mt-0.5 accent-[#0F172A]"
                      />
                      <div>
                        <p className="font-semibold text-[#0F172A]">
                          WhatsApp Enquiry Mode
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          Shoppers save cart &amp; contact leads, then continue directly to WhatsApp.
                        </p>
                      </div>
                    </label>

                    <label
                      className={`flex cursor-pointer items-start gap-2.5 rounded-sm border p-3 text-xs ${
                        checkoutMode === 'razorpay'
                          ? 'border-[#0F172A] bg-[#F8FAFC]'
                          : 'border-[#E2E8F0] bg-white'
                      }`}
                    >
                      <input
                        type="radio"
                        name="storefrontCheckoutMode"
                        value="razorpay"
                        disabled={!isSuperAdmin}
                        checked={checkoutMode === 'razorpay'}
                        onChange={() => setCheckoutMode('razorpay')}
                        className="mt-0.5 accent-[#0F172A]"
                      />
                      <div>
                        <p className="font-semibold text-[#0F172A]">
                          Online Payment (Razorpay) Mode
                        </p>
                        <p className="text-[11px] text-[#64748B]">
                          Full 3-step UPI, Card &amp; Netbanking checkout flow with product WhatsApp enquiry intact.
                        </p>
                      </div>
                    </label>
                  </div>
                </div>

                <Input
                  label="WhatsApp Business Number (E.164 digits without +)"
                  disabled={!isSuperAdmin}
                  value={whatsappBusinessNumber}
                  onChange={(e) => setWhatsappBusinessNumber(e.target.value)}
                  placeholder="919876543210"
                />

                <div className="rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-3 py-2 text-[11px] text-[#475569]">
                  <span className="font-semibold text-[#0F172A]">Live link preview: </span>
                  <span className="font-mono break-all">
                    {normalizedWhatsappPreview
                      ? `https://wa.me/${normalizedWhatsappPreview}`
                      : 'No number saved yet (falls back to VITE_WHATSAPP_NUMBER or contact picker)'}
                  </span>
                </div>

                {isSuperAdmin && (
                  <div className="flex justify-end pt-1">
                    <Button
                      variant="primary"
                      isLoading={isSavingCheckoutConfig}
                      onClick={() => void handleSaveCheckoutConfig()}
                    >
                      Save Checkout &amp; WhatsApp Settings
                    </Button>
                  </div>
                )}
              </div>

              {/* Phase 5D Unified Telegram Command Center */}
              <div className="lg:col-span-12">
                <TelegramCommandCenterPanel />
              </div>

              {/* Raw Key-Value Registry */}
              <div className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3 lg:col-span-12">
                <h2 className="text-sm font-bold text-[#0F172A]">
                  All Configuration Keys ({settingsQuery.data?.length ?? 0})
                </h2>

                {isSuperAdmin && (
                  <div className="grid grid-cols-1 gap-3 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3 sm:grid-cols-12">
                    <div className="sm:col-span-3">
                      <Input
                        label="Setting Key"
                        value={customKey}
                        onChange={(e) => setCustomKey(e.target.value)}
                        placeholder="cod_enabled"
                      />
                    </div>
                    <div className="sm:col-span-5">
                      <Input
                        label="JSON Value"
                        value={customJson}
                        onChange={(e) => setCustomJson(e.target.value)}
                        placeholder='{"enabled": true}'
                      />
                    </div>
                    <div className="flex items-end sm:col-span-2">
                      <label className="flex min-h-[44px] w-full cursor-pointer items-center gap-2 rounded-sm border border-[#E2E8F0] bg-white px-3 text-xs font-medium">
                        <input
                          type="checkbox"
                          checked={customIsPublic}
                          onChange={(e) => setCustomIsPublic(e.target.checked)}
                          className="h-4 w-4 accent-[#0F172A]"
                        />
                        <span>Public</span>
                      </label>
                    </div>
                    <div className="flex items-end sm:col-span-2">
                      <Button
                        variant="primary"
                        fullWidth
                        isLoading={isSavingCustomSetting}
                        onClick={() => void handleSaveCustomSetting()}
                      >
                        Upsert Key
                      </Button>
                    </div>
                  </div>
                )}

                <div className="overflow-x-auto rounded-sm border border-[#E2E8F0]">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-[#F8FAFC] uppercase tracking-wider text-slate-600">
                      <tr>
                        <th className="px-3 py-2.5 font-semibold">Key</th>
                        <th className="px-3 py-2.5 font-semibold">Visibility</th>
                        <th className="px-3 py-2.5 font-semibold">JSON Value</th>
                        <th className="px-3 py-2.5 font-semibold">Updated</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-[#E2E8F0]">
                      {(settingsQuery.data ?? []).map((row) => (
                        <tr key={row.id}>
                          <td className="px-3 py-2 font-mono font-semibold text-[#0F172A]">
                            {row.key}
                          </td>
                          <td className="px-3 py-2">
                            <Badge variant={row.is_public ? 'trust' : 'subtle'}>
                              {row.is_public ? 'Public' : 'Private'}
                            </Badge>
                          </td>
                          <td className="px-3 py-2 font-mono text-[11px] text-slate-700">
                            {JSON.stringify(row.value)}
                          </td>
                          <td className="px-3 py-2 tabular-nums text-slate-500">
                            {new Date(row.updated_at).toLocaleString('en-IN')}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* TAB 2: Private Ops & FAQ Knowledge Base */}
      {activeTab === 'faq' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 flex-1">
              <div className="relative min-w-[220px] flex-1 max-w-sm">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  value={faqSearch}
                  onChange={(e) => setFaqSearch(e.target.value)}
                  placeholder="Search FAQ or private ops SOP..."
                  className="pl-9"
                />
              </div>
              <select
                value={faqVisibilityFilter}
                onChange={(e) =>
                  setFaqVisibilityFilter(
                    e.target.value as 'all' | 'public' | 'private',
                  )
                }
                className="min-h-[44px] rounded-sm border border-[#E2E8F0] bg-white px-3 text-xs font-medium"
              >
                <option value="all">All Entries</option>
                <option value="public">Public Customer FAQ</option>
                <option value="private">Private Ops Playbook</option>
              </select>
            </div>
            <Button variant="primary" size="sm" onClick={() => openFaqModal(null)}>
              <Plus className="h-4 w-4" />
              New KB Article
            </Button>
          </div>

          {faqQuery.isLoading ? (
            <Skeleton className="h-32 w-full" />
          ) : (
            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              {filteredFaqs.map((faq) => (
                <div
                  key={faq.id}
                  className="flex flex-col justify-between rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-2.5"
                >
                  <div className="space-y-1.5">
                    <div className="flex items-start justify-between gap-2">
                      <p className="font-semibold text-sm text-[#0F172A]">
                        {faq.title}
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <Badge variant="default">{faq.category}</Badge>
                        <Badge variant={faq.is_public ? 'trust' : 'brand'}>
                          {faq.is_public ? 'Public FAQ' : 'Private Ops'}
                        </Badge>
                      </div>
                    </div>
                    <p className="font-mono text-[11px] text-slate-500">
                      /{faq.slug}
                    </p>
                    <p className="text-xs leading-relaxed text-slate-700 line-clamp-3">
                      {faq.content}
                    </p>
                  </div>
                  <div className="flex justify-end gap-2 border-t border-[#E2E8F0] pt-2">
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => openFaqModal(faq)}
                    >
                      Edit
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      onClick={() =>
                        void deleteSupportKnowledgeBase(faq.id).then(() =>
                          queryClient.invalidateQueries({
                            queryKey: ['admin', 'support-kb'],
                          }),
                        )
                      }
                    >
                      Delete
                    </Button>
                  </div>
                </div>
              ))}
              {filteredFaqs.length === 0 && (
                <div className="col-span-full rounded-sm border border-[#E2E8F0] bg-white p-8 text-center text-sm text-slate-500">
                  No knowledge base entries found.
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* TAB 3: Giftology Play Admin */}
      {activeTab === 'play' && (
        <div className="space-y-5">
          {playQuery.isLoading ? (
            <Skeleton className="h-44 w-full" />
          ) : (
            <>
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-bold text-[#0F172A]">
                  Play Reels ({playQuery.data?.videos.length ?? 0})
                </h2>
                <Button variant="primary" size="sm" onClick={() => openPlayModal(null)}>
                  <Plus className="h-4 w-4" />
                  Add Play Video
                </Button>
              </div>

              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
                {(playQuery.data?.videos ?? []).map((video) => (
                  <div
                    key={video.id}
                    className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3"
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <p className="truncate font-semibold text-sm text-[#0F172A]">
                          {video.title}
                        </p>
                        <p className="truncate text-xs text-slate-500">
                          Linked: {video.linked_product_title || 'None'}
                        </p>
                      </div>
                      <Badge variant={video.is_active ? 'trust' : 'subtle'}>
                        {video.is_active ? 'Live' : 'Hidden'}
                      </Badge>
                    </div>
                    <div className="flex items-center gap-4 rounded-sm bg-[#F8FAFC] px-3 py-2 text-xs tabular-nums text-slate-700">
                      <span>Likes: {video.likes_count}</span>
                      <span>Shares: {video.shares_count}</span>
                    </div>
                    <div className="flex justify-end gap-2">
                      <Button
                        variant="secondary"
                        size="sm"
                        onClick={() => openPlayModal(video)}
                      >
                        Edit
                      </Button>
                      <button
                        type="button"
                        onClick={() =>
                          void deletePlayVideo(video.id).then(() =>
                            queryClient.invalidateQueries({
                              queryKey: ['admin', 'play'],
                            }),
                          )
                        }
                        className="rounded p-2 text-rose-600 hover:bg-rose-50"
                        title="Delete video"
                      >
                        <Trash2 className="h-4 w-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>

              <div className="rounded-sm border border-[#E2E8F0] bg-white p-4 space-y-3">
                <h2 className="text-sm font-bold text-[#0F172A]">
                  Play Comments Moderation ({playQuery.data?.comments.length ?? 0})
                </h2>
                <div className="divide-y divide-[#E2E8F0]">
                  {(playQuery.data?.comments ?? []).map((comment) => (
                    <div
                      key={comment.id}
                      className="flex flex-wrap items-center justify-between gap-3 py-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="font-semibold text-[#0F172A]">
                            {comment.author_name}
                          </span>
                          <span className="text-slate-500">
                            on <strong>{comment.video_title}</strong>
                          </span>
                          <Badge
                            variant={
                              comment.moderation_status === 'approved'
                                ? 'trust'
                                : comment.moderation_status === 'rejected'
                                  ? 'brand'
                                  : 'default'
                            }
                          >
                            {comment.moderation_status}
                          </Badge>
                        </div>
                        <p className="text-sm text-slate-700">{comment.body}</p>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            void handleModerateComment(comment.id, 'approved')
                          }
                        >
                          <CheckCircle2 className="h-3.5 w-3.5 text-emerald-700" />
                          Approve
                        </Button>
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() =>
                            void handleModerateComment(comment.id, 'rejected')
                          }
                        >
                          <XCircle className="h-3.5 w-3.5 text-rose-600" />
                          Reject
                        </Button>
                      </div>
                    </div>
                  ))}
                  {(playQuery.data?.comments ?? []).length === 0 && (
                    <p className="py-6 text-center text-xs text-slate-500">
                      No Play comments to moderate.
                    </p>
                  )}
                </div>
              </div>
            </>
          )}
        </div>
      )}

      {/* TAB 4: Immutable Audit Log Viewer */}
      {activeTab === 'audit' && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 rounded-sm border border-[#E2E8F0] bg-white p-3.5 sm:grid-cols-3">
            <Input
              value={auditActionFilter}
              onChange={(e) => {
                setAuditActionFilter(e.target.value);
                setAuditPage(1);
              }}
              placeholder="Filter by action (e.g. toggle_variant)..."
            />
            <select
              value={auditTableFilter}
              onChange={(e) => {
                setAuditTableFilter(e.target.value);
                setAuditPage(1);
              }}
              className="min-h-[44px] rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm"
            >
              <option value="">All Tables</option>
              <option value="products">products</option>
              <option value="product_variants">product_variants</option>
              <option value="product_media">product_media</option>
              <option value="gift_tags">gift_tags</option>
              <option value="product_gift_tags">product_gift_tags</option>
              <option value="collections">collections</option>
              <option value="collection_products">collection_products</option>
              <option value="hamper_templates">hamper_templates</option>
              <option value="profiles">profiles</option>
              <option value="reviews">reviews</option>
              <option value="coupons">coupons</option>
              <option value="settings">settings</option>
              <option value="support_knowledge_base">support_knowledge_base</option>
              <option value="play_videos">play_videos</option>
              <option value="play_comments">play_comments</option>
              <option value="orders">orders</option>
              <option value="refunds">refunds</option>
            </select>
            <div className="flex items-center justify-end gap-2 text-xs tabular-nums text-slate-600">
              <span>
                Total: <strong>{auditQuery.data?.totalCount ?? 0}</strong> entries
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={auditPage <= 1}
                onClick={() => setAuditPage((p) => Math.max(1, p - 1))}
              >
                <ChevronLeft className="h-4 w-4" />
              </Button>
              <span>
                Page {auditPage} / {totalAuditPages}
              </span>
              <Button
                variant="secondary"
                size="sm"
                disabled={auditPage >= totalAuditPages}
                onClick={() => setAuditPage((p) => Math.min(totalAuditPages, p + 1))}
              >
                <ChevronRight className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {auditQuery.isLoading ? (
            <Skeleton className="h-48 w-full" />
          ) : (
            <div className="overflow-x-auto rounded-sm border border-[#E2E8F0] bg-white">
              <table className="w-full text-left text-xs">
                <thead className="sticky top-0 border-b border-[#E2E8F0] bg-[#F8FAFC] uppercase tracking-wider text-slate-600">
                  <tr>
                    <th className="px-4 py-3 font-semibold">Timestamp</th>
                    <th className="px-4 py-3 font-semibold">Actor</th>
                    <th className="px-4 py-3 font-semibold">Action</th>
                    <th className="px-4 py-3 font-semibold">Target</th>
                    <th className="px-4 py-3 text-right font-semibold">State Diff</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-[#E2E8F0]">
                  {(auditQuery.data?.items ?? []).map((entry) => (
                    <tr key={entry.id} className="hover:bg-slate-50/70">
                      <td className="px-4 py-2.5 tabular-nums text-slate-600">
                        {new Date(entry.created_at).toLocaleString('en-IN')}
                      </td>
                      <td className="px-4 py-2.5">
                        <p className="font-semibold text-[#0F172A]">
                          {entry.actor_name}
                        </p>
                        <p className="text-[11px] text-slate-500">
                          {entry.actor_role || 'staff'}
                        </p>
                      </td>
                      <td className="px-4 py-2.5 font-mono font-semibold text-[#0F172A]">
                        {entry.action}
                      </td>
                      <td className="px-4 py-2.5">
                        <Badge variant="default">{entry.target_table}</Badge>
                        {entry.target_id && (
                          <span className="ml-1.5 font-mono text-[11px] text-slate-500">
                            {entry.target_id.slice(0, 8)}…
                          </span>
                        )}
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Button
                          variant="secondary"
                          size="sm"
                          onClick={() => setExpandedAuditEntry(entry)}
                        >
                          <Eye className="h-3.5 w-3.5" />
                          Inspect Diff
                        </Button>
                      </td>
                    </tr>
                  ))}
                  {(auditQuery.data?.items ?? []).length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="px-4 py-10 text-center text-sm text-slate-500"
                      >
                        No audit log entries match the current filter.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* FAQ Modal */}
      <Modal
        isOpen={faqModalOpen}
        onClose={() => setFaqModalOpen(false)}
        title={editingFaq ? 'Edit Knowledge Base Article' : 'New Knowledge Base Article'}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3">
          <Input
            label="Title"
            value={faqTitle}
            onChange={(e) => {
              setFaqTitle(e.target.value);
              if (!editingFaq) setFaqSlug(slugify(e.target.value));
            }}
          />
          <div className="grid grid-cols-2 gap-3">
            <Input
              label="Slug"
              value={faqSlug}
              onChange={(e) => setFaqSlug(e.target.value)}
            />
            <Input
              label="Category"
              value={faqCategory}
              onChange={(e) => setFaqCategory(e.target.value)}
              placeholder="shipping | personalization | refunds"
            />
          </div>
          <Textarea
            label="Article Content"
            rows={5}
            value={faqContent}
            onChange={(e) => setFaqContent(e.target.value)}
          />
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={faqPublic}
              onChange={(e) => setFaqPublic(e.target.checked)}
              className="h-4 w-4 accent-[#0F172A]"
            />
            <span>Public (visible to AI Support Concierge & customers)</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setFaqModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={isSavingFaq}
              onClick={() => void handleSaveFaq()}
            >
              Save Article
            </Button>
          </div>
        </div>
      </Modal>

      {/* Play Video Modal */}
      <Modal
        isOpen={playModalOpen}
        onClose={() => setPlayModalOpen(false)}
        title={editingVideo ? 'Edit Play Video' : 'Add Giftology Play Video'}
        maxWidthClass="max-w-xl"
      >
        <div className="space-y-3">
          <Input
            label="Reel Title"
            value={videoTitle}
            onChange={(e) => setVideoTitle(e.target.value)}
          />
          <Input
            label="Video URL *"
            value={videoUrl}
            onChange={(e) => setVideoUrl(e.target.value)}
            placeholder="https://.../reel.mp4"
          />
          <div className="flex flex-wrap gap-2">
            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-semibold">
              <Upload className="h-3.5 w-3.5" />
              <span>
                {isUploadingPlayMedia ? 'Uploading...' : 'Upload MP4/WebM'}
              </span>
              <input
                type="file"
                accept="video/mp4,video/webm"
                className="hidden"
                onChange={(e) =>
                  void handleUploadPlayFile(e.target.files?.[0] ?? null, 'video')
                }
              />
            </label>
            <label className="inline-flex min-h-[38px] cursor-pointer items-center gap-2 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-xs font-semibold">
              <Upload className="h-3.5 w-3.5" />
              <span>Upload Thumbnail</span>
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="hidden"
                onChange={(e) =>
                  void handleUploadPlayFile(
                    e.target.files?.[0] ?? null,
                    'thumbnail',
                  )
                }
              />
            </label>
          </div>
          <Input
            label="Thumbnail URL"
            value={videoThumbUrl}
            onChange={(e) => setVideoThumbUrl(e.target.value)}
          />
          <div>
            <label className="mb-1.5 block text-sm font-medium text-[#0F172A]">
              Linked Shoppable Product
            </label>
            <select
              value={videoProductId}
              onChange={(e) => setVideoProductId(e.target.value)}
              className="min-h-[44px] w-full rounded-sm border border-[#E2E8F0] bg-white px-3 text-sm"
            >
              <option value="">No linked product</option>
              {(playQuery.data?.products ?? []).map((p) => (
                <option key={p.id} value={p.id}>
                  {p.title}
                </option>
              ))}
            </select>
          </div>
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-semibold">
            <input
              type="checkbox"
              checked={videoActive}
              onChange={(e) => setVideoActive(e.target.checked)}
              className="h-4 w-4 accent-[#0F172A]"
            />
            <span>Active on Giftology Play Feed</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setPlayModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="primary"
              isLoading={isSavingVideo}
              onClick={() => void handleSavePlayVideo()}
            >
              Save Video
            </Button>
          </div>
        </div>
      </Modal>

      {/* Audit Log Before/After Diff Modal */}
      <Modal
        isOpen={Boolean(expandedAuditEntry)}
        onClose={() => setExpandedAuditEntry(null)}
        title={
          expandedAuditEntry
            ? `Audit Snapshot — ${expandedAuditEntry.action}`
            : 'Audit Snapshot'
        }
        maxWidthClass="max-w-4xl"
      >
        {expandedAuditEntry && (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-3 rounded-sm border border-[#E2E8F0] bg-[#F8FAFC] p-3 text-xs sm:grid-cols-4">
              <div>
                <p className="text-slate-500">Actor</p>
                <p className="font-semibold text-[#0F172A]">
                  {expandedAuditEntry.actor_name}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Role</p>
                <p className="font-semibold text-[#0F172A]">
                  {expandedAuditEntry.actor_role || '—'}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Table</p>
                <p className="font-mono font-semibold text-[#0F172A]">
                  {expandedAuditEntry.target_table}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Timestamp</p>
                <p className="tabular-nums text-[#0F172A]">
                  {new Date(expandedAuditEntry.created_at).toLocaleString('en-IN')}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-rose-700">
                  Before State
                </p>
                <pre className="max-h-72 overflow-auto rounded-sm border border-[#E2E8F0] bg-[#0F172A] p-3 text-[11px] text-rose-200">
                  {expandedAuditEntry.before_state
                    ? JSON.stringify(expandedAuditEntry.before_state, null, 2)
                    : 'null (created)'}
                </pre>
              </div>
              <div className="space-y-1.5">
                <p className="text-xs font-semibold uppercase tracking-wider text-emerald-700">
                  After State
                </p>
                <pre className="max-h-72 overflow-auto rounded-sm border border-[#E2E8F0] bg-[#0F172A] p-3 text-[11px] text-emerald-200">
                  {expandedAuditEntry.after_state
                    ? JSON.stringify(expandedAuditEntry.after_state, null, 2)
                    : 'null (deleted)'}
                </pre>
              </div>
            </div>

            {(expandedAuditEntry.ip_address || expandedAuditEntry.user_agent) && (
              <p className="text-[11px] text-slate-500">
                IP: {expandedAuditEntry.ip_address || '—'} · UA:{' '}
                {expandedAuditEntry.user_agent || '—'}
              </p>
            )}
          </div>
        )}
      </Modal>
    </div>
  );
}
