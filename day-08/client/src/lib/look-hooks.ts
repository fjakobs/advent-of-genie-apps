import { useState } from 'react';
import { useNavigate } from 'react-router';
import { api, errorMessage, type Look } from './api';
import { useStore } from './store-context';

/** Applies a look's outfit to the fitting room and opens it. */
export function useOpenInFittingRoom() {
  const { setSelection } = useStore();
  const navigate = useNavigate();
  return (look: { item_ids: string[]; hairstyle_id: string | null; occasion?: string; id?: string }) => {
    setSelection((s) => ({
      ...s,
      itemIds: look.item_ids,
      hairstyleId: look.hairstyle_id,
      lockedItemIds: [],
      hairLocked: false,
      occasion: look.occasion || s.occasion,
      lookId: look.id ?? null,
    }));
    void navigate('/');
  };
}

export function useLookActions() {
  const { setLooks } = useStore();
  const [error, setError] = useState<string | null>(null);
  async function patch(look: Look, p: { liked?: boolean; favorite?: boolean }) {
    setLooks((prev) => prev.map((l) => (l.id === look.id ? { ...l, ...p } : l)));
    try {
      const updated = await api.updateLook(look.id, p);
      setLooks((prev) => prev.map((l) => (l.id === updated.id ? updated : l)));
    } catch (err) {
      setLooks((prev) => prev.map((l) => (l.id === look.id ? look : l)));
      setError(errorMessage(err));
    }
  }
  async function remove(look: Look) {
    try {
      await api.deleteLook(look.id);
      setLooks((prev) => prev.filter((l) => l.id !== look.id));
    } catch (err) {
      setError(errorMessage(err));
    }
  }
  return { patch, remove, error };
}

