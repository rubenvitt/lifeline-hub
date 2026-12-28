import type { QueryClient } from '@tanstack/react-query';
import { WARTEN_MS } from './useTafelSteht';

/**
 * Liest nach dem Konflikt `e` eine Liste frisch, um zu sagen, was jetzt gilt. Solange ist die Sache
 * gesperrt; darum gilt `e` selbst, wenn die Liste nicht kommt. Ohne Netz hielte der Abruf sonst an, bis
 * es wieder da ist.
 */
export async function readFrisch<T>(
  queryClient: QueryClient,
  abruf: { queryKey: readonly unknown[]; queryFn: () => Promise<T> },
  e: unknown,
): Promise<T> {
  let uhr: ReturnType<typeof setTimeout> | undefined;
  const zuSpaet = new Promise<never>((_, nein) => {
    uhr = setTimeout(() => nein(e), WARTEN_MS);
  });
  try {
    return await Promise.race([queryClient.fetchQuery({ ...abruf, staleTime: 0 }), zuSpaet]);
  } catch {
    throw e;
  } finally {
    clearTimeout(uhr);
  }
}
