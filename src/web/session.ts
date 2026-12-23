import { useQuery, useQueryClient } from '@tanstack/react-query';
import type { User } from '../shared/types.ts';
import { api } from './api.ts';
import { forget } from './remember.ts';

export const useMe = () => useQuery({ queryKey: ['me'], queryFn: () => api<{ user: User | null }>('/auth/me'), staleTime: Infinity });

/** Empties everything cached, so nobody sees the last person's library on a shared device. */
export function useSwitchUser() {
  const client = useQueryClient();
  return (user: User | null) => { forget(); client.removeQueries({ predicate: (q) => q.queryKey[0] !== 'me' }); client.setQueryData(['me'], { user }); };
}
