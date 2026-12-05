// Pick numbers are zero-based. Legacy drafts retain their original order.
export function draftRoundOrder(draft) {
  const order = draft?.turn_order || [];
  const round = Math.floor((draft?.current_pick || 0) / Math.max(1, order.length));
  return draft?.format === 'snake' && round % 2 === 1 ? [...order].reverse() : [...order];
}
export function currentDrafter(draft) {
  const order = draftRoundOrder(draft);
  return order.length ? order[draft.current_pick % order.length] : undefined;
}
