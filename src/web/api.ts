import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { AppStatus, Item, LibraryStats, Recommendations } from '../shared/types.ts';
import { showToast } from './components/Toast.tsx';

export class ApiError extends Error {
  readonly status: number;
  constructor(message: string, status: number) { super(message); this.status = status; }
}

/** Fires when the server no longer knows this session, so the app can show the sign-in page. */
export const signedOut = new EventTarget();

export async function api<T>(path: string, method = 'GET', body?: unknown): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`/api${path}`, {
      method, ...(body === undefined ? {} : { body: JSON.stringify(body), headers: { 'Content-Type': 'application/json' } }),
    });
  } catch {
    throw new ApiError('Cannot reach Spinevy. Check that it is still running.', 0);
  }
  const data = (await res.json().catch(() => null)) as (T & { error?: string }) | null;
  if (res.status === 401 && !path.startsWith('/auth/')) signedOut.dispatchEvent(new Event('signed-out'));
  if (!res.ok || data === null) throw new ApiError(data?.error ?? `Request failed (${res.status}).`, res.status);
  return data;
}

export const useStatus = () => useQuery({ queryKey: ['status'], queryFn: () => api<AppStatus>('/status'), staleTime: Infinity });
/** Shelves and rooms already in use, offered while typing a new one. */
export const usePlaces = () => useQuery({ queryKey: ['library', 'places'], queryFn: () => api<string[]>('/items/places') });
export const useStats = () => useQuery({ queryKey: ['library', 'stats'], queryFn: () => api<LibraryStats>('/items/stats') });

export type ItemInput = Partial<Pick<Item,
  'isbn13' | 'workKey' | 'title' | 'authorKey' | 'authorName' | 'coverUrl' | 'condition' | 'paidCents' | 'targetCents' | 'location' | 'notes'
>> & Pick<Item, 'status'>;

/** Every change to the library goes through here, so all open views refresh together. */
export function useLibraryActions() {
  const client = useQueryClient();
  const refresh = () => client.invalidateQueries({ queryKey: ['library'] });
  const onError = (error: Error) => showToast(error.message);
  const add = useMutation({ mutationFn: (item: ItemInput) => api<Item>('/items', 'POST', item), onSuccess: refresh, onError });
  const change = useMutation({
    mutationFn: ({ id, ...changes }: Partial<Item> & { id: string }) => api<Item>(`/items/${id}`, 'PATCH', changes),
    onSuccess: refresh, onError,
  });
  const remove = useMutation({
    mutationFn: (item: { id: string; title: string }) => api(`/items/${item.id}`, 'DELETE'),
    onSuccess: (_, item) => {
      showToast(`Removed ${item.title}`, {
        label: 'Undo',
        run: () => { api(`/items/${item.id}/restore`, 'POST').then(refresh, onError); },
      });
      return refresh();
    },
    onError,
  });
  return { add, change, remove };
}

const ASK_AGAIN = 2500;

/** The list is made on the server while this waits; it is only ever slow the very first time. */
export const useRecommendations = (shuffle = 0) => useQuery({
  queryKey: ['library', 'recommendations', shuffle], queryFn: () => api<Recommendations>(`/recommendations?shuffle=${shuffle}`),
  placeholderData: keepPreviousData, refetchInterval: (q) => (q.state.data?.state === 'building' ? ASK_AGAIN : false),
});
