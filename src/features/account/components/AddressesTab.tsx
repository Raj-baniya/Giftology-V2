import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MapPin, Pencil, Plus, Trash2 } from 'lucide-react';
import { Badge, Button, Input, Modal, Skeleton } from '@/design-system';
import { useToast } from '@/app/providers';
import { isValidIndianPincode } from '@/lib/pincodeSla';
import {
  deleteDeliveryAddress,
  fetchDeliveryAddresses,
  setDefaultDeliveryAddress,
  upsertDeliveryAddress,
  type DeliveryAddressInput,
  type DeliveryAddressRecord,
} from '@/services/accountService';

const EMPTY_FORM: DeliveryAddressInput = {
  label: 'Home',
  recipient_name: '',
  recipient_phone: '',
  street_line_1: '',
  street_line_2: '',
  landmark: '',
  city: '',
  state: '',
  pincode: '',
  is_default: false,
};

export function AddressesTab({ userId }: { userId: string }) {
  const queryClient = useQueryClient();
  const { showToast } = useToast();

  const [modalOpen, setModalOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | undefined>(undefined);
  const [form, setForm] = useState<DeliveryAddressInput>(EMPTY_FORM);

  const { data: addresses = [], isLoading } = useQuery({
    queryKey: ['account-addresses', userId],
    queryFn: () => fetchDeliveryAddresses(userId),
  });

  const saveMutation = useMutation({
    mutationFn: () => upsertDeliveryAddress(userId, form, editingId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['account-addresses', userId] });
      setModalOpen(false);
      setEditingId(undefined);
      setForm(EMPTY_FORM);
      showToast({
        title: editingId ? 'Address updated' : 'Address saved',
        variant: 'success',
      });
    },
    onError: (err: Error) => {
      showToast({
        title: 'Could not save address',
        description: err.message,
        variant: 'error',
      });
    },
  });

  const deleteMutation = useMutation({
    mutationFn: (addressId: string) => deleteDeliveryAddress(userId, addressId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['account-addresses', userId] });
      showToast({ title: 'Address removed', variant: 'default' });
    },
  });

  const defaultMutation = useMutation({
    mutationFn: (addressId: string) => setDefaultDeliveryAddress(userId, addressId),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['account-addresses', userId] });
      showToast({ title: 'Default address updated', variant: 'success' });
    },
  });

  const openCreate = () => {
    setEditingId(undefined);
    setForm({ ...EMPTY_FORM, is_default: addresses.length === 0 });
    setModalOpen(true);
  };

  const openEdit = (addr: DeliveryAddressRecord) => {
    setEditingId(addr.id);
    setForm({
      label: addr.label,
      recipient_name: addr.recipient_name,
      recipient_phone: addr.recipient_phone,
      street_line_1: addr.street_line_1,
      street_line_2: addr.street_line_2 ?? '',
      landmark: addr.landmark ?? '',
      city: addr.city,
      state: addr.state,
      pincode: addr.pincode,
      is_default: addr.is_default,
    });
    setModalOpen(true);
  };

  if (isLoading) {
    return (
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Skeleton className="h-44 w-full" />
        <Skeleton className="h-44 w-full" />
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">
          Save recipient addresses for 1-click gifting checkout.
        </p>
        <Button variant="primary" size="sm" onClick={openCreate}>
          <Plus className="h-4 w-4" aria-hidden="true" />
          <span>Add Address</span>
        </Button>
      </div>

      {addresses.length === 0 ? (
        <div className="rounded-sm border border-hairline bg-surface p-8 text-center space-y-3">
          <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-subtle text-brand">
            <MapPin className="h-6 w-6" aria-hidden="true" />
          </div>
          <h2 className="font-serif text-xl font-medium text-ink">No saved addresses</h2>
          <p className="text-sm text-muted">
            Add Home, Office, or a loved one’s address for faster future checkouts.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          {addresses.map((addr) => (
            <article
              key={addr.id}
              className="rounded-sm border border-hairline bg-surface p-5 flex flex-col justify-between gap-4"
            >
              <div className="space-y-1.5">
                <div className="flex items-center justify-between gap-2">
                  <span className="font-serif text-base font-medium text-ink">
                    {addr.label}
                  </span>
                  {addr.is_default && <Badge variant="trust">Default</Badge>}
                </div>
                <p className="text-sm font-medium text-ink">{addr.recipient_name}</p>
                <p className="text-xs leading-relaxed text-muted">
                  {addr.street_line_1}
                  {addr.street_line_2 ? `, ${addr.street_line_2}` : ''}
                  {addr.landmark ? ` (Near ${addr.landmark})` : ''}
                  <br />
                  {addr.city}, {addr.state} — {addr.pincode}
                </p>
                <p className="text-xs text-muted">Phone: {addr.recipient_phone}</p>
              </div>

              <div className="flex flex-wrap items-center gap-2 border-t border-hairline pt-3">
                {!addr.is_default && (
                  <Button
                    variant="subtle"
                    size="sm"
                    onClick={() => defaultMutation.mutate(addr.id)}
                  >
                    Set Default
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => openEdit(addr)}
                >
                  <Pencil className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Edit</span>
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => deleteMutation.mutate(addr.id)}
                >
                  <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>Delete</span>
                </Button>
              </div>
            </article>
          ))}
        </div>
      )}

      <Modal
        isOpen={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editingId ? 'Edit Saved Address' : 'Add Delivery Address'}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!isValidIndianPincode(form.pincode)) {
              showToast({
                title: 'Enter a valid 6-digit Indian pincode',
                variant: 'error',
              });
              return;
            }
            saveMutation.mutate();
          }}
          className="space-y-4"
        >
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Label (e.g. Home, Mom’s Place)"
              value={form.label}
              onChange={(e) => setForm((f) => ({ ...f, label: e.target.value }))}
              required
            />
            <Input
              label="6-Digit Pincode"
              inputMode="numeric"
              maxLength={6}
              value={form.pincode}
              onChange={(e) =>
                setForm((f) => ({
                  ...f,
                  pincode: e.target.value.replace(/\D/g, '').slice(0, 6),
                }))
              }
              required
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Recipient Name"
              value={form.recipient_name}
              onChange={(e) =>
                setForm((f) => ({ ...f, recipient_name: e.target.value }))
              }
              required
            />
            <Input
              type="tel"
              label="Recipient Phone"
              value={form.recipient_phone}
              onChange={(e) =>
                setForm((f) => ({ ...f, recipient_phone: e.target.value }))
              }
              required
            />
          </div>

          <Input
            label="Street Address"
            value={form.street_line_1}
            onChange={(e) =>
              setForm((f) => ({ ...f, street_line_1: e.target.value }))
            }
            required
          />

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="Area / Locality (Optional)"
              value={form.street_line_2 ?? ''}
              onChange={(e) =>
                setForm((f) => ({ ...f, street_line_2: e.target.value }))
              }
            />
            <Input
              label="Landmark (Optional)"
              value={form.landmark ?? ''}
              onChange={(e) =>
                setForm((f) => ({ ...f, landmark: e.target.value }))
              }
            />
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input
              label="City"
              value={form.city}
              onChange={(e) => setForm((f) => ({ ...f, city: e.target.value }))}
              required
            />
            <Input
              label="State"
              value={form.state}
              onChange={(e) => setForm((f) => ({ ...f, state: e.target.value }))}
              required
            />
          </div>

          <label className="flex min-h-[44px] items-center gap-2.5 text-sm text-ink cursor-pointer">
            <input
              type="checkbox"
              checked={Boolean(form.is_default)}
              onChange={(e) =>
                setForm((f) => ({ ...f, is_default: e.target.checked }))
              }
              className="h-4 w-4 accent-brand"
            />
            <span>Make this my default delivery address</span>
          </label>

          <div className="flex justify-end gap-2 pt-2">
            <Button variant="secondary" onClick={() => setModalOpen(false)}>
              Cancel
            </Button>
            <Button
              type="submit"
              variant="primary"
              isLoading={saveMutation.isPending}
            >
              Save Address
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
