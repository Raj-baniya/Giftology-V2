import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bell, Calendar, Pencil, Plus, Sparkles, Trash2 } from 'lucide-react';
import { Badge, Button, Input, Modal, Skeleton } from '@/design-system';
import { useToast } from '@/app/providers';
import {
  createGiftReminder,
  deleteGiftReminder,
  fetchGiftReminders,
  updateGiftReminder,
  type GiftReminderInput,
  type GiftReminderRecord,
} from '@/services/accountService';

const EMPTY_REMINDER: GiftReminderInput = {
  recipient_name: '',
  relationship: '',
  occasion: 'Birthday',
  event_date: '',
  budget_tier: '₹1,000 – ₹2,500',
  notify_days_before: [14, 7, 2],
};

function computeDaysUntilNextOccurrence(isoDate: string): number {
  const parts = isoDate.split('-').map(Number);
  if (parts.length !== 3 || !parts[1] || !parts[2]) return 0;
  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  let target = new Date(now.getFullYear(), parts[1] - 1, parts[2]);
  if (target < today) {
    target = new Date(now.getFullYear() + 1, parts[1] - 1, parts[2]);
  }
  return Math.round((target.getTime() - today.getTime()) / (24 * 3600 * 1000));
}

function formatMonthDay(isoDate: string): string {
  const d = new Date(isoDate);
  if (Number.isNaN(d.getTime())) return isoDate;
  return new Intl.DateTimeFormat('en-IN', {
    day: 'numeric',
    month: 'short',
  }).format(d);
}

export function CalendarTab({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [form, setForm] = useState<GiftReminderInput>(EMPTY_REMINDER);

  const { data: reminders = [], isLoading } = useQuery({
    queryKey: ['account-reminders', userId],
    queryFn: () => fetchGiftReminders(userId),
  });

  const saveMutation = useMutation({
    mutationFn: () =>
      editingId
        ? updateGiftReminder(userId, editingId, form)
        : createGiftReminder(userId, form),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['account-reminders', userId] });
      setModalOpen(false);
      setEditingId(undefined);
      setForm(EMPTY_REMINDER);
      showToast({
        title: editingId ? 'Reminder updated' : 'Celebration added to calendar',
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Could not save reminder',
        description: err.message,
        variant: 'error',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (id: string) => deleteGiftReminder(userId, id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['account-reminders', userId] });
      showToast({ title: 'Reminder removed', variant: 'default' });
    },
  });

  const openCreate = () => {
    setEditingId(undefined);
    setForm(EMPTY_REMINDER);
    setModalOpen(true);
  };

  const openEdit = (r: GiftReminderRecord) => {
    setEditingId(r.id);
    setForm({
      recipient_name: r.recipient_name,
      relationship: r.relationship ?? '',
      occasion: r.occasion,
      event_date: r.event_date,
      budget_tier: r.budget_tier ?? '',
      notify_days_before: r.notify_days_before,
    });
    setModalOpen(true);
  };

  if (isLoading) {
    return (
      <div className="space-y-3">
        <Skeleton className="h-28 w-full" />
        <Skeleton className="h-28 w-full" />
      </div>
    );
  }

  const sortedReminders = [...reminders].sort(
    (a, b) =>
      computeDaysUntilNextOccurrence(a.event_date) -
      computeDaysUntilNextOccurrence(b.event_date),
  );

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Never miss a birthday or anniversary — reminders trigger 14, 7, and 2 days ahead.
        </p>
        <Button variant="primary" size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add Celebration</span>
        </Button>
      </div>

      {sortedReminders.length === 0 ? (
        <div className="rounded-sm border border-hairline bg-surface p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-brand">
            <Calendar className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="font-serif text-xl font-medium text-ink">
            Your gifting calendar is clear
          </h2>
          <p className="text-sm text-muted">
            Save upcoming birthdays, anniversaries, and housewarmings so we can nudge you in time.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {sortedReminders.map((r) => {
            const daysAway = computeDaysUntilNextOccurrence(r.event_date);
            return (
              <article
                key={r.id}
                className="rounded-sm border border-hairline bg-surface p-5 flex flex-col justify-between gap-4"
              >
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Badge variant={daysAway <= 14 ? 'brand' : 'subtle'}>
                      {daysAway === 0
                        ? 'Today'
                        : daysAway === 1
                          ? 'Tomorrow'
                          : `In ${daysAway} days`}
                    </Badge>
                    <span className="text-xs font-medium text-muted">
                      {formatMonthDay(r.event_date)}
                    </span>
                  </div>

                  <div>
                    <h3 className="font-serif text-lg font-medium text-ink">
                      {r.recipient_name}’s {r.occasion}
                    </h3>
                    <p className="text-xs text-muted">
                      {[r.relationship, r.budget_tier].filter(Boolean).join(' · ') ||
                        'Personal occasion'}
                    </p>
                  </div>

                  <p className="inline-flex items-center gap-1.5 text-xs text-trust">
                    <Bell className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>
                      Alerts {r.notify_days_before.join(', ')} days before
                    </span>
                  </p>
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2 border-t border-hairline pt-3">
                  <Link
                    to={`/gift-finder?occasion=${encodeURIComponent(r.occasion.toLowerCase())}`}
                  >
                    <Button variant="secondary" size="sm">
                      <Sparkles className="h-3.5 w-3.5" aria-hidden="true" />
                      <span>Find Gift</span>
                    </Button>
                  </Link>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Edit reminder"
                      onClick={() => openEdit(r)}
                    >
                      <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      aria-label="Delete reminder"
                      onClick={() => deleteMutation.mutate(r.id)}
                    >
                      <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                    </Button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Gift Reminder' : 'Add Gifting Celebration'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <Input
            label="Recipient Name"
            value={form.recipient_name}
            onChange={(e) =>
              setForm((f) => ({ ...f, recipient_name: e.target.value }))
            }
            placeholder="e.g. Mom, Kabir"
            required
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Occasion"
              value={form.occasion}
              onChange={(e) => setForm((f) => ({ ...f, occasion: e.target.value }))}
              placeholder="Birthday, Anniversary, Diwali"
              required
            />
            <Input
              label="Relationship (Optional)"
              value={form.relationship ?? ''}
              onChange={(e) =>
                setForm((f) => ({ ...f, relationship: e.target.value }))
              }
              placeholder="Mother, Partner, Best Friend"
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              type="date"
              label="Event Date"
              value={form.event_date}
              onChange={(e) =>
                setForm((f) => ({ ...f, event_date: e.target.value }))
              }
              required
            />
            <Input
              label="Budget Tier (Optional)"
              value={form.budget_tier ?? ''}
              onChange={(e) =>
                setForm((f) => ({ ...f, budget_tier: e.target.value }))
              }
              placeholder="₹1,000 – ₹2,500"
            />
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={saveMutation.isPending}
            >
              Save Reminder
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
