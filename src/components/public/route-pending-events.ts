export const ROUTE_PENDING_CANCEL_EVENT = "fte-route-navigation-cancel";

export function cancelRoutePendingNavigation() {
  window.dispatchEvent(new Event(ROUTE_PENDING_CANCEL_EVENT));
}
