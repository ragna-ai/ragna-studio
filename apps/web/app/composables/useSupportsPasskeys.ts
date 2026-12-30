export function useSupportsPasskeys(): Ref<boolean> {
  const supported = ref(false);
  onMounted(() => {
    supported.value = 'PublicKeyCredential' in window;
  });
  return supported;
}
