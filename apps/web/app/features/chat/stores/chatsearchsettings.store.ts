import { defineStore } from 'pinia';

export const useChatSearchSettingsStore = defineStore(
  'chat-search-settings',
  () => {
    const caseSensitive = useLocalStorage('chat-search-case-sensitive', false);

    return {
      caseSensitive,
    };
  },
);
