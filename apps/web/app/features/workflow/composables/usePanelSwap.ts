import type { Ref } from 'vue';

export interface PanelSwap<Kind extends string> {
  /** The panel to render: it stays mounted while it slides out after closing. */
  mountedPanel: Ref<Kind | null>;
  /** True while one panel replaces another, so neither slides out or in. */
  isSwitchingPanels: Ref<boolean>;
}

/**
 * Panels share one Sheet slot. Swapping one for another unmounts the old
 * panel at once, so nothing slides out and back in.
 */
export function usePanelSwap<Kind extends string>(
  activePanel: Ref<Kind | null>,
): PanelSwap<Kind> {
  const mountedPanel = ref<Kind | null>(null) as Ref<Kind | null>;
  const isSwitchingPanels = ref(false);

  watch(activePanel, (panel, previousPanel) => {
    isSwitchingPanels.value = panel !== null && previousPanel !== null;
    if (panel) {
      mountedPanel.value = panel;
    }
  });

  return { mountedPanel, isSwitchingPanels };
}
