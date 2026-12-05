// Statute corpus and lexical search. The corpus (data/corpus.json) holds the sections of
// eight Nigerian statutes, one record per section, with its official text and source link.
import { readFileSync } from 'node:fs';
import MiniSearch from 'minisearch';

export type Section = {
  id: string; // e.g. "police-act:35"
  statute: string; // key, e.g. "police-act"
  statuteShort: string; // "Police Act 2020"
  statuteName: string;
  jurisdiction: string;
  section: number;
  title: string;
  titleDerived?: boolean;
  text: string;
  url: string;
};

type Chunk = { id: string; sectionId: string; statute: string; statuteShort: string; title: string; text: string };

// The corpus is parsed and indexed on first use, not at import: building the index takes
// about half a second, which must not land in a host's startup budget (Cloudflare Workers).
// Node reads data/corpus.json from disk; another host can hand in the text with setCorpusSource.
let source: () => string = () => readFileSync(new URL('../data/corpus.json', import.meta.url), 'utf8');

/** Replace where the corpus JSON comes from. Call before the first search. */
export function setCorpusSource(load: () => string) {
  source = load;
}

type Loaded = {
  sections: Section[];
  byId: Map<string, Section>;
  chunkById: Map<string, Chunk>;
  index: MiniSearch<Chunk>;
};
let loaded: Loaded | null = null;

function corpus(): Loaded {
  if (loaded) return loaded;
  const sections: Section[] = JSON.parse(source());
  const chunks = sections.filter((s) => !NON_RETRIEVABLE.test(s.title.trim())).flatMap(chunk);
  const index = new MiniSearch<Chunk>({
    fields: ['text', 'title', 'statuteShort'],
    storeFields: ['sectionId', 'statute'],
    searchOptions: { boost: { title: 3 }, prefix: true, fuzzy: 0.15, combineWith: 'OR' },
  });
  index.addAll(chunks);
  loaded = { sections, byId: new Map(sections.map((s) => [s.id, s])), chunkById: new Map(chunks.map((c) => [c.id, c])), index };
  return loaded;
}

/** Build the index now (e.g. while the welcome greeting plays) so the first answer is not slowed. */
export function warmCorpus(): void {
  corpus();
}

export function allSections(): Section[] {
  return corpus().sections;
}

export function getSection(id: string): Section | undefined {
  return corpus().byId.get(id);
}

/** Long sections are split at subsection boundaries so a match points at the right part. */
function chunk(s: Section): Chunk[] {
  const base = { sectionId: s.id, statute: s.statute, statuteShort: s.statuteShort, title: s.title };
  if (s.text.length <= 1400) return [{ id: `${s.id}#0`, ...base, text: s.text }];
  const out: Chunk[] = [];
  let buf = '';
  for (const part of s.text.split(/\n(?=\(\d{1,2}\) )/)) {
    if (buf && (buf + part).length > 1400) {
      out.push({ id: `${s.id}#${out.length}`, ...base, text: buf.trim() });
      buf = '';
    }
    buf += (buf ? '\n' : '') + part;
  }
  if (buf.trim()) out.push({ id: `${s.id}#${out.length}`, ...base, text: buf.trim() });
  return out;
}

// Definition and citation sections match almost any query; keep them out of retrieval.
const NON_RETRIEVABLE = /^(interpretations?|citation|short title|definitions?)$/i;

export type Hit = { section: Section; score: number };

/** Best sections for one or more queries, merged per section. */
export function search(queries: string[], limit = 6): Hit[] {
  const { index, chunkById, byId } = corpus();
  const agg = new Map<string, number>();
  for (const q of queries) {
    if (!q?.trim()) continue;
    for (const r of index.search(q).slice(0, 40)) {
      const sid = chunkById.get(r.id)!.sectionId;
      const prev = agg.get(sid);
      agg.set(sid, prev === undefined ? r.score : Math.max(prev, r.score) + Math.min(prev, r.score) * 0.3);
    }
  }
  return [...agg.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, limit)
    .map(([id, score]) => ({ section: byId.get(id)!, score }));
}
