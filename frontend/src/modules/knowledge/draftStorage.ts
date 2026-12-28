/**
 * A browser-local editor draft belongs to one verified account, or to the
 * explicit guest scope. Auth state/session verification is the caller's job.
 * Never read, overwrite or migrate the old unscoped "draft-note" key: its
 * owner cannot be established from the old format.
 */
export type DraftForm = {
  title: string;
  content: string;
  tags: string;
  category: string;
  folderId?: string | null;
};

export const emptyDraft: Readonly<DraftForm> = Object.freeze({
  title: '', content: '', tags: '', category: 'general', folderId: null,
});
const PREFIX = 'mil1n:knowledge-hub:draft:v1:';
export const draftLimits = Object.freeze({
  title: 120, content: 250_000, tags: 4000, category: 160, folderId: 256,
});

type DraftStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;
const blank = (): DraftForm => ({ ...emptyDraft });

/** No unverified or malformed account identifier may fall through to guest. */
export function draftKey(accountId: string | null): string | null {
  if (accountId === null) return PREFIX + 'guest';
  if (typeof accountId !== 'string' || !accountId.length || accountId.length > 256 ||
      accountId.trim() !== accountId || /[\x00-\x1f\x7f]/.test(accountId)) return null;
  try { return PREFIX + 'account:' + encodeURIComponent(accountId); }
  catch { return null; }
}

/** Strict, bounded, safe projection. Keep user's exact text, never truncate it. */
export function normalizeDraft(value: unknown): DraftForm | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  const fields = ['title', 'content', 'tags', 'category'] as const;
  if (!fields.every(key => typeof row[key] === 'string' && row[key].length <= draftLimits[key])) return null;
  const folderId = row.folderId;
  if (folderId !== undefined && folderId !== null &&
      (typeof folderId !== 'string' || !folderId.length ||
        folderId.length > draftLimits.folderId || folderId.trim() !== folderId ||
        /[\x00-\x1f\x7f]/.test(folderId))) return null;
  return {
    title: row.title as string, content: row.content as string,
    tags: row.tags as string, category: row.category as string,
    folderId: folderId === undefined ? null : folderId as string | null,
  };
}

function getStorage(provided?: DraftStorage | null): DraftStorage | null {
  if (provided !== undefined) return provided;
  try { return globalThis.localStorage || null; }
  catch { return null; }
}

/** Corrupt/blocked storage yields a fresh empty editor, not cross-scope data.
 * Reading never mutates storage. No auth tokens or extra fields are retained.
 */
export function readDraft(accountId: string | null, provided?: DraftStorage | null): DraftForm {
  const key = draftKey(accountId), store = getStorage(provided);
  if (!key || !store) return blank();
  try {
    const raw = store.getItem(key);
    // Bound the parse as well as validated fields (JSON escapes can be 6 chars).
    if (!raw || raw.length > 1_600_000) return blank();
    return normalizeDraft(JSON.parse(raw)) ?? blank();
  } catch { return blank(); }
}

export function writeDraft(accountId: string | null, draft: DraftForm, provided?: DraftStorage | null): boolean {
  const key = draftKey(accountId), store = getStorage(provided);
  const normalized = normalizeDraft(draft);
  if (!key || !store || !normalized) return false;
  try {
    store.setItem(key, JSON.stringify(normalized));
    return true;
  } catch { return false; }
}

export function clearDraft(accountId: string | null, provided?: DraftStorage | null): boolean {
  const key = draftKey(accountId), store = getStorage(provided);
  if (!key || !store) return false;
  try { store.removeItem(key); return true; }
  catch { return false; }
}
