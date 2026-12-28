import { describe, expect, it } from 'vitest';
import { clearDraft, draftKey, emptyDraft, normalizeDraft, readDraft, writeDraft, draftLimits, type DraftForm } from '../frontend/src/modules/knowledge/draftStorage';
import { templateDraft, templates } from '../frontend/src/modules/knowledge/templates';
import { TemplatesPanel } from '../frontend/src/modules/knowledge/TemplatesPanel';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

function memoryStorage() {
  const values = new Map<string, string>();
  const touched: string[] = [];
  return {
    values, touched,
    getItem(key: string) { touched.push(key); return values.get(key) ?? null; },
    setItem(key: string, value: string) { touched.push(key); values.set(key, value); },
    removeItem(key: string) { touched.push(key); values.delete(key); },
  };
}
const draft = (title: string): DraftForm => ({ ...emptyDraft, title, content: '# Exact\n\n text ', tags: 'one, two', category: 'project', folderId: 'f-1' });

describe('isolated local editor storage', () => {
  it('keeps guest and two accounts separate, including guest-looking account IDs', () => {
    const store = memoryStorage();
    expect(writeDraft(null, draft('Guest'), store)).toBe(true);
    expect(writeDraft('alice', draft('Alice'), store)).toBe(true);
    expect(writeDraft('guest', draft('Other'), store)).toBe(true);
    expect(readDraft(null, store).title).toBe('Guest');
    expect(readDraft('alice', store).title).toBe('Alice');
    expect(readDraft('guest', store).title).toBe('Other');
    expect(readDraft('new-account', store)).toEqual(emptyDraft);
    expect(clearDraft('alice', store)).toBe(true);
    expect(readDraft('alice', store)).toEqual(emptyDraft);
    expect(readDraft(null, store).title).toBe('Guest');
    expect(readDraft('guest', store).title).toBe('Other');
  });

  it('never accesses or migrates the old unscoped draft', () => {
    const store = memoryStorage();
    const legacy = JSON.stringify(draft('Legacy owner unknown'));
    store.values.set('draft-note', legacy);
    expect(readDraft(null, store)).toEqual(emptyDraft);
    expect(readDraft('alice', store)).toEqual(emptyDraft);
    writeDraft('alice', draft('New'), store);
    clearDraft('alice', store);
    clearDraft(null, store);
    expect(store.values.get('draft-note')).toBe(legacy);
    expect(store.touched).not.toContain('draft-note');
  });

  it('rejects invalid IDs without any accidental guest fallback or key collision', () => {
    const store = memoryStorage();
    for (const id of ['', ' ', '\u0000', 'a'.repeat(257), '\ud800']) {
      expect(draftKey(id)).toBeNull();
      expect(writeDraft(id, draft('Do not write'), store)).toBe(false);
      expect(readDraft(id, store)).toEqual(emptyDraft);
      expect(clearDraft(id, store)).toBe(false);
    }
    expect(store.touched).toEqual([]);
    expect(draftKey('a:b')).not.toBe(draftKey('a%3Ab'));
    expect(draftKey('Артём')).not.toBe(draftKey(null));
  });

  it('validates fields without truncation, rejects oversized data, strips extra fields', () => {
    const store = memoryStorage();
    const input = { ...draft('Test'), token: 'never save credential', extra: { bad: true } };
    expect(writeDraft('alice', input, store)).toBe(true);
    const raw = store.values.get(draftKey('alice')!)!;
    expect(raw).not.toContain('token');
    expect(raw).not.toContain('extra');
    expect(readDraft('alice', store)).toEqual(draft('Test'));
    expect(normalizeDraft({ ...input, folderId: null })?.folderId).toBeNull();
    expect(normalizeDraft({ ...input, folderId: 42 })).toBeNull();
    expect(normalizeDraft({ ...input, tags: [] })).toBeNull();
    expect(normalizeDraft({ ...input, title: 'x'.repeat(draftLimits.title + 1) })).toBeNull();
    expect(writeDraft('alice', { ...draft('Too long'), content: 'x'.repeat(draftLimits.content + 1) }, store)).toBe(false);
    expect(readDraft('alice', store)).toEqual(draft('Test'));
  });

  it('corrupt data is neither trusted nor silently deleted; blocked/quota storage does not throw', () => {
    const store = memoryStorage(), key = draftKey('alice')!;
    store.values.set(key, '{invalid JSON}');
    expect(readDraft('alice', store)).toEqual(emptyDraft);
    expect(store.values.get(key)).toBe('{invalid JSON}');
    const fail = () => { throw new Error('Storage disabled'); };
    const denied = { getItem: fail, setItem: fail, removeItem: fail };
    expect(readDraft('alice', denied)).toEqual(emptyDraft);
    expect(writeDraft('alice', draft('Blocked'), denied)).toBe(false);
    expect(clearDraft('alice', denied)).toBe(false);
    expect(readDraft(null, null)).toEqual(emptyDraft);
    expect(writeDraft(null, draft('Unavailable'), null)).toBe(false);
  });

  it('returns fresh empty copies and does not retain previous folder on a new scope', () => {
    const store = memoryStorage();
    const first = readDraft('alice', store);
    first.title = 'Mutation';
    first.folderId = 'other-folder';
    expect(readDraft('alice', store)).toEqual(emptyDraft);
    expect(readDraft('bob', store).folderId).toBeNull();
    expect(emptyDraft.title).toBe('');
  });
});

describe('Knowledge Hub writing templates', () => {
  it('provides six independent valid drafts, each with a fresh object and no invented data', () => {
    expect(templates.map(template => template.id)).toEqual(['blank', 'work', 'study', 'project', 'journal', 'meeting']);
    for (const template of templates) {
      const first = templateDraft(template.id)!;
      expect(normalizeDraft(first)).toEqual(first);
      expect(first.folderId).toBeNull();
      first.content += ' changed';
      expect(templateDraft(template.id)?.content).toBe(template.draft.content);
    }
    expect(templateDraft('blank')).toEqual(emptyDraft);
    expect(templateDraft('unknown')).toBeNull();
    expect(templateDraft('meeting')?.content).toContain('| Action | Owner | Due |');
  });

  it('renders all template choices without invoking onPick automatically', () => {
    let calls = 0;
    const html = renderToStaticMarkup(createElement(TemplatesPanel, { onPick: () => { calls++; } }));
    expect(calls).toBe(0);
    for (const item of templates) expect(html).toContain(item.label);
    expect(html.match(/type="button"/g)).toHaveLength(6);
    expect(html).toContain('does not publish a note');
  });
});
