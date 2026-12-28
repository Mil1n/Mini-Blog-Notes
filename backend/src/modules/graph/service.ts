import { prisma } from '../../db.js';

export const GRAPH_LIMITS = {
  nodes: 500, contentPerNote: 64_000, contentTotal: 2_000_000,
  referencesPerNote: 200, edges: 4000, issues: 1000,
} as const;

export type GraphNode = { id: string; title: string; category: string; draft: boolean };
type GraphInput = GraphNode & { content?: string; contentTruncated?: boolean };
export type GraphEdge = { source: string; target: string; count: number };
export type GraphIssue = {
  source: string; label: string; kind: 'missing' | 'ambiguous' | 'partial' | 'invalid';
  count: number; candidates?: string[];
};
type Truncation = 'notes' | 'content' | 'references' | 'edges' | 'issues';
type WikiReference = { label: string; targetId?: string; malformed?: boolean };
export const titleKey = (value: string) => value.normalize('NFKC').trim().toLowerCase();

export function parseWikiLinks(content: string, limit: number = GRAPH_LIMITS.referencesPerNote): { references: WikiReference[]; truncated: boolean } {
  const references: WikiReference[] = [];
  // The label may itself contain a pipe. Stable links split at the first pipe.
  // Limit raw syntax length and number of matches per note to bound graph work.
  for (const match of content.matchAll(/\[\[([^\[\]\r\n]{1,260})\]\]/g)) {
    const raw = match[1].trim();
    if (!raw) continue;
    if (references.length >= limit) return { references, truncated: true };
    const separator = raw.indexOf('|');
    if (separator < 0) {
      references.push({ label: raw.slice(0, 120), ...(raw.length > 120 ? { malformed: true } : {}) });
      continue;
    }
    const targetId = raw.slice(0, separator).trim();
    const label = raw.slice(separator + 1).trim();
    if (!/^[a-zA-Z0-9_-]{1,128}$/.test(targetId) || !label || label.length > 120) {
      references.push({ label: raw.slice(0, 120), malformed: true });
    } else references.push({ label, targetId });
  }
  return { references, truncated: false };
}

export function buildGraph(input: GraphInput[], totalNotes = input.length) {
  const truncation = new Set<Truncation>();
  const notes = input.slice(0, GRAPH_LIMITS.nodes);
  const titleIndex = new Map<string, string[]>(), ids = new Set(notes.map(note => note.id));
  const total = Math.max(totalNotes, input.length);
  const partialLibrary = total > notes.length;
  if (partialLibrary) truncation.add('notes');
  for (const note of notes) {
    const key = titleKey(note.title);
    const previous = titleIndex.get(key) || [];
    previous.push(note.id);
    titleIndex.set(key, previous);
  }
  const edges = new Map<string, GraphEdge>(), issues = new Map<string, GraphIssue>();
  let contentRemaining: number = GRAPH_LIMITS.contentTotal;
  let scannedNotes = 0, resolvedReferences = 0, issueReferences = 0;
  for (const source of notes) {
    if (source.content === undefined) { truncation.add('content'); continue; }
    const cap = Math.min(contentRemaining, GRAPH_LIMITS.contentPerNote);
    if (cap === 0 && source.content.length) { truncation.add('content'); continue; }
    const content = source.content.slice(0, cap);
    if (source.content.length > cap || source.contentTruncated) truncation.add('content');
    contentRemaining -= content.length;
    scannedNotes++;
    const parsed = parseWikiLinks(content);
    if (parsed.truncated) truncation.add('references');
    for (const link of parsed.references) {
      let target: string | undefined;
      let kind: GraphIssue['kind'] = 'missing';
      let candidates: string[] | undefined;
      if (link.malformed) kind = 'invalid';
      else if (link.targetId) {
        if (ids.has(link.targetId)) target = link.targetId;
        else if (partialLibrary) kind = 'partial';
      } else {
        const matches = titleIndex.get(titleKey(link.label)) || [];
        if (matches.length > 1) { kind = 'ambiguous'; candidates = matches.slice(0, 12); }
        // A unique title in a bounded projection may have an unseen duplicate.
        // Do not guess its target if any note title is outside the graph window.
        else if (partialLibrary) { kind = 'partial'; if (matches.length) candidates = matches; }
        else if (matches.length === 1) target = matches[0];
      }
      if (target) {
        resolvedReferences++;
        const key = JSON.stringify([source.id, target]), prior = edges.get(key);
        if (prior) prior.count++;
        else if (edges.size < GRAPH_LIMITS.edges) edges.set(key, { source: source.id, target, count: 1 });
        else truncation.add('edges');
      } else {
        issueReferences++;
        const key = JSON.stringify([source.id, link.label, kind, link.targetId || '']);
        const prior = issues.get(key);
        if (prior) prior.count++;
        else if (issues.size < GRAPH_LIMITS.issues) issues.set(key, { source: source.id, label: link.label, kind, count: 1, ...(candidates ? { candidates } : {}) });
        else truncation.add('issues');
      }
    }
  }
  const nodes: GraphNode[] = notes.map(({ id, title, category, draft }) => ({ id, title: title.slice(0, 120), category: category.slice(0, 120), draft }));
  return {
    nodes, edges: [...edges.values()], issues: [...issues.values()], totalNotes: total,
    truncated: truncation.size > 0, truncation: [...truncation], limits: GRAPH_LIMITS,
    stats: { scannedNotes, resolvedReferences, issueReferences },
  };
}

export async function getGraph(authorId: string) {
  if (typeof authorId !== 'string' || !authorId) throw Error('Author required');
  // Both metadata and every content batch are scoped to active notes of the
  // authenticated author. Missing IDs are never looked up in anyone else's notes.
  const where = { authorId, deletedAt: null };
  const [total, metadata] = await Promise.all([
    prisma.note.count({ where }),
    prisma.note.findMany({
      where, take: GRAPH_LIMITS.nodes + 1,
      orderBy: [{ updatedAt: 'desc' }, { id: 'asc' }],
      select: { id: true, title: true, category: true, draft: true },
    }),
  ]);
  const notes: GraphInput[] = metadata.slice(0, GRAPH_LIMITS.nodes);
  let remaining: number = GRAPH_LIMITS.contentTotal;
  for (let start = 0; start < notes.length && remaining > 0; start += 20) {
    const chunk = notes.slice(start, start + 20);
    const rows = await prisma.note.findMany({
      where: { ...where, id: { in: chunk.map(note => note.id) } },
      select: { id: true, content: true },
    });
    const text = new Map(rows.map(note => [note.id, note.content]));
    for (const note of chunk) {
      const content = text.get(note.id);
      if (content === undefined || remaining <= 0) continue;
      const cap = Math.min(remaining, GRAPH_LIMITS.contentPerNote);
      note.content = content.slice(0, cap);
      note.contentTruncated = content.length > cap;
      remaining -= note.content.length;
    }
  }
  return buildGraph(notes, Math.max(total, metadata.length));
}
