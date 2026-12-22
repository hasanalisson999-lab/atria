export const SEARCH_EVENT = "atria:search";
/** Opens the search window from anywhere. "/" and Ctrl+K do the same. */
export const openSearch = () => window.dispatchEvent(new Event(SEARCH_EVENT));
