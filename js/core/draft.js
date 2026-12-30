/* Unsaved typing is kept on this device, like an email draft, until it is saved or discarded. */
const K = 'gm-draft-';
export const getDraft = (key) => { try { return JSON.parse(localStorage.getItem(K + key)); } catch { return null; } };
export const setDraft = (key, value) => { try { localStorage.setItem(K + key, JSON.stringify(value)); } catch { /* storage full or blocked */ } };
export const delDraft = (key) => { try { localStorage.removeItem(K + key); } catch { /* blocked */ } };
