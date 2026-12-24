/**
 * Returns to `/mail` when the open thread leaves the list (archived or trashed):
 * the reading pane would otherwise keep showing it.
 */
export function useCloseActiveThread(
  activeThreadId: MaybeRefOrGetter<string | null>,
): (threadId: string) => void {
  const router = useRouter();
  const route = useRoute();

  return (threadId) => {
    if (threadId !== toValue(activeThreadId)) return;
    router.push({ path: '/mail', query: { ...route.query } });
  };
}
