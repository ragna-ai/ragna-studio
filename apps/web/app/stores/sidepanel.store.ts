import { defineStore } from 'pinia';

export type SidePanelView = 'chat-history';

export const useSidePanelStore = defineStore('side-panel', () => {
  // '' means closed.
  const view = useLocalStorage<SidePanelView | ''>('side-panel:view', '');

  const isOpen = computed(() => view.value !== '');

  function open(nextView: SidePanelView) {
    view.value = nextView;
  }

  function close() {
    view.value = '';
  }

  function toggle(nextView: SidePanelView) {
    view.value = view.value === nextView ? '' : nextView;
  }

  return {
    view,
    isOpen,
    open,
    close,
    toggle,
  };
});
