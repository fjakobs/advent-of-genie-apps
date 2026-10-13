// Typed API client for the Secret Santa backend.

export type GiftStatus = 'not_started' | 'brainstorming' | 'purchased' | 'wrapped' | 'ready';

export interface Me {
  email: string;
  name: string;
}

export interface ExchangeSummary {
  id: string;
  name: string;
  giftBudget: string | null;
  exchangeDate: string | null;
  instructions: string | null;
  organizerEmail: string;
  joinCode: string;
  status: 'open' | 'drawn';
  createdAt: string;
  drawnAt: string | null;
  isOrganizer: boolean;
  participantCount: number;
}

export interface WishlistItem {
  id: string;
  title: string;
  url: string | null;
  notes: string | null;
  createdAt?: string;
}

export interface ParticipantView {
  id: string;
  displayName: string;
  email: string | null;
  preferences: string | null;
  wishlistCount: number;
  giftStatus: GiftStatus | null;
  isMe: boolean;
}

export interface ExclusionView {
  id: string;
  giverId: string;
  receiverId: string;
  giverName: string;
  receiverName: string;
}

export interface Message {
  sender: 'santa' | 'giftee';
  body: string;
  createdAt: string;
}

export interface Assignment {
  recipient: { id: string; displayName: string; preferences: string | null };
  recipientWishlist: WishlistItem[];
  giftStatus: GiftStatus;
}

export interface ExchangeDetail {
  exchange: Omit<ExchangeSummary, 'isOrganizer' | 'participantCount'>;
  isOrganizer: boolean;
  me: {
    id: string;
    email: string;
    displayName: string;
    preferences: string | null;
  } | null;
  participants: ParticipantView[];
  exclusions: ExclusionView[];
  myWishlist: WishlistItem[];
  myAssignment: Assignment | null;
  threads: {
    asSanta: { recipientName: string; messages: Message[] } | null;
    asGiftee: { messages: Message[] } | null;
  };
}

export interface JoinPreview {
  id: string;
  name: string;
  giftBudget: string | null;
  exchangeDate: string | null;
  instructions: string | null;
  organizerEmail: string;
  joinCode: string;
  status: 'open' | 'drawn';
  alreadyJoined: boolean;
  isOrganizer: boolean;
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function req<T>(url: string, init?: RequestInit): Promise<T> {
  const res = await fetch(url, {
    ...init,
    headers: {
      ...(init?.body ? { 'Content-Type': 'application/json' } : {}),
      ...init?.headers,
    },
  });
  if (res.status === 204) return undefined as T;
  const data: unknown = await res.json().catch(() => ({}));
  if (!res.ok) {
    const message =
      (data && typeof data === 'object' && 'error' in data ? String((data as { error?: unknown }).error) : '') ||
      'Request failed.';
    throw new ApiError(res.status, message);
  }
  return data as T;
}

export const api = {
  whoami: () => req<Me>('/api/whoami'),
  listExchanges: () => req<ExchangeSummary[]>('/api/exchanges'),
  createExchange: (body: {
    name: string;
    giftBudget?: string;
    exchangeDate?: string;
    instructions?: string;
    organizerName?: string;
  }) => req<ExchangeSummary>('/api/exchanges', { method: 'POST', body: JSON.stringify(body) }),
  seedSample: () => req<{ id: string }>('/api/sample', { method: 'POST' }),
  getExchange: (id: string) => req<ExchangeDetail>(`/api/exchanges/${id}`),
  deleteExchange: (id: string) => req<void>(`/api/exchanges/${id}`, { method: 'DELETE' }),
  joinPreview: (code: string) => req<JoinPreview>(`/api/join/${code}`),
  join: (code: string, body: { displayName: string; preferences?: string }) =>
    req<{ exchangeId: string }>(`/api/join/${code}`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  updateMe: (id: string, body: { displayName: string; preferences?: string }) =>
    req<{ ok: true }>(`/api/exchanges/${id}/me`, { method: 'PUT', body: JSON.stringify(body) }),
  addWishlistItem: (id: string, body: { title: string; url?: string; notes?: string }) =>
    req<WishlistItem>(`/api/exchanges/${id}/wishlist`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteWishlistItem: (id: string, itemId: string) =>
    req<void>(`/api/exchanges/${id}/wishlist/${itemId}`, { method: 'DELETE' }),
  addExclusion: (id: string, body: { giverId: string; receiverId: string; mutual: boolean }) =>
    req<{ ok: true }>(`/api/exchanges/${id}/exclusions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  deleteExclusion: (id: string, exclusionId: string) =>
    req<void>(`/api/exchanges/${id}/exclusions/${exclusionId}`, { method: 'DELETE' }),
  draw: (id: string) => req<{ ok: boolean; reason?: string }>(`/api/exchanges/${id}/draw`, { method: 'POST' }),
  resetDraw: (id: string) => req<{ ok: true }>(`/api/exchanges/${id}/reset-draw`, { method: 'POST' }),
  setGiftStatus: (id: string, status: GiftStatus) =>
    req<{ ok: true }>(`/api/exchanges/${id}/gift-status`, {
      method: 'PUT',
      body: JSON.stringify({ status }),
    }),
  sendMessage: (id: string, body: { role: 'santa' | 'giftee'; body: string }) =>
    req<Message>(`/api/exchanges/${id}/messages`, { method: 'POST', body: JSON.stringify(body) }),
};

export const GIFT_STATUS_META: Record<GiftStatus, { label: string; emoji: string; chip: string }> = {
  not_started: { label: 'Not started', emoji: '🎯', chip: 'chip' },
  brainstorming: { label: 'Brainstorming', emoji: '💭', chip: 'chip' },
  purchased: { label: 'Purchased', emoji: '🛍️', chip: 'chip-green' },
  wrapped: { label: 'Wrapped', emoji: '🎀', chip: 'chip-green' },
  ready: { label: 'Ready to give', emoji: '🎁', chip: 'chip-gold' },
};

export const GIFT_STATUS_ORDER: GiftStatus[] = ['not_started', 'brainstorming', 'purchased', 'wrapped', 'ready'];
