export const useChatStore = defineStore('chat', () => {
  const recentChatsHidden = useLocalStorage('chat:recent-hidden', false);

  return {
    recentChatsHidden,
  };
});
