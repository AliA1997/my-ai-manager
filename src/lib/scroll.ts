/** Scrolls the panel a node sits in to its end. The page itself never moves, so a stacked phone layout stays put. */
export function scrollPanelToEnd(node: Element | null): void {
  const panel = node?.closest('[role="tabpanel"]');
  if (panel) panel.scrollTop = panel.scrollHeight;
}
