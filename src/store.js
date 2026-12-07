// localStorage can be missing or throw (private mode, sandboxed frames), so wrap it.
export const store = {
  get(key) {
    try { return localStorage.getItem(key); } catch { return null; }
  },
  set(key, value) {
    try { localStorage.setItem(key, value); } catch { /* best score just won't persist */ }
  },
};
