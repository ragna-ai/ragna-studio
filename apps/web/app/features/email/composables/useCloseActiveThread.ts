/** Otherwise the reading pane keeps showing an archived or trashed thread. */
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
