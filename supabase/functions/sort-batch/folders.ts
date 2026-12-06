/**
 * Filing (Task 21.2): turns the model's meta.folder / meta.new_folder into a
 * folder id, a proposal ("Ask me first") or new folders ("Just do it"). Only
 * the person's own (kind 'user') folders are targets; a path whose first part
 * is a smart folder's name (Ideas, People…) files nothing.
 */

/** Folders nest at most this deep (as src/lib/db/folders.ts MAX_FOLDER_DEPTH). */
export const MAX_FOLDER_DEPTH = 3;
/** Characters of one folder name. */
const NAME_MAX = 60;

/** A folder sorting may create (written by apply_item_meta). */
export interface PlannedFolder {
  id: string;
  name: string;
  parent_id: string | null;
}

type FolderRow = { id: string; name: string; parent_id: string | null };

/** The filing mode: settings.data.filing, 'off' when filing is switched off. */
export type FilingMode = 'off' | 'ask' | 'auto';

export interface ResolvedFolder {
  folder_id: string | null;
  /** The whole new path, kept in items.data.proposed_folder for a Suggestion. */
  proposed_folder: string | null;
  /** New folders, root first (only under 'auto'). */
  new_folders: PlannedFolder[];
}

const NONE: ResolvedFolder = { folder_id: null, proposed_folder: null, new_folders: [] };

const lower = (s: string) => s.toLowerCase();

/** A path's parts: trimmed, no empty parts, at most 3 levels. */
export function pathParts(path: string): string[] {
  return path
    .split('/')
    .map((p) => p.replace(/\s+/g, ' ').trim().slice(0, NAME_MAX))
    .filter(Boolean)
    .slice(0, MAX_FOLDER_DEPTH);
}

/** The folder a path names, matched case-insensitively from the top, or null. */
function find(folders: FolderRow[], parts: string[]): FolderRow | null {
  let parent: string | null = null;
  let found: FolderRow | null = null;
  for (const part of parts) {
    found =
      folders.find((f) => (f.parent_id ?? null) === parent && lower(f.name) === lower(part)) ??
      null;
    if (!found) return null;
    parent = found.id;
  }
  return found;
}

/** Every folder as a "/"-separated path from the top, sorted (for the prompt). */
export function folderPaths(folders: FolderRow[]): string[] {
  const byId = new Map(folders.map((f) => [f.id, f]));
  const pathOf = (f: FolderRow): string | null => {
    const names = [f.name];
    let parent = f.parent_id;
    while (parent) {
      const p = byId.get(parent);
      // A parent that is gone (or a cycle) leaves this folder out.
      if (!p || names.length >= MAX_FOLDER_DEPTH) return null;
      names.unshift(p.name);
      parent = p.parent_id;
    }
    return names.join('/');
  };
  return folders
    .map(pathOf)
    .filter((p): p is string => !!p)
    .sort((a, b) => a.localeCompare(b));
}

/**
 * Where the model's meta files a capture. An existing path (from folder, or a
 * new_folder that turns out to exist) gives its id. Otherwise the new path
 * (new_folder, else an unknown folder) becomes a proposal under 'ask', or new
 * folders under 'auto' (reusing the existing part of the path); an unknown
 * folder with no new_folder is dropped under 'auto'. 'off' files
 * nothing; so does a path under a smart folder's name.
 */
export function resolveFolder(
  meta: { folder: string; new_folder: string },
  folders: FolderRow[],
  smartNames: string[],
  mode: FilingMode,
): ResolvedFolder {
  if (mode === 'off') return NONE;
  const smart = new Set(smartNames.map(lower));
  const usable = (parts: string[]) => parts.length > 0 && !smart.has(lower(parts[0]!));

  const named = pathParts(meta.folder);
  if (usable(named)) {
    const hit = find(folders, named);
    if (hit) return { folder_id: hit.id, proposed_folder: null, new_folders: [] };
  } else if (named.length) {
    return NONE;
  }
  const fresh = pathParts(meta.new_folder);
  // An unknown `folder` is only ever proposed: under 'auto' it never creates one.
  if (!fresh.length && mode === 'auto') return NONE;
  const parts = fresh.length ? fresh : named;
  if (!usable(parts)) return NONE;
  const hit = find(folders, parts);
  if (hit) return { folder_id: hit.id, proposed_folder: null, new_folders: [] };

  // The part of the path that already exists keeps its own spelling.
  let parent: string | null = null;
  let depth = 0;
  const names: string[] = [];
  for (const part of parts) {
    const f = folders.find(
      (x) => (x.parent_id ?? null) === parent && lower(x.name) === lower(part),
    );
    if (!f) break;
    names.push(f.name);
    parent = f.id;
    depth += 1;
  }
  const missing = parts.slice(depth);
  if (mode === 'ask') {
    return { folder_id: null, proposed_folder: [...names, ...missing].join('/'), new_folders: [] };
  }
  const created: PlannedFolder[] = [];
  for (const name of missing) {
    const f = { id: crypto.randomUUID(), name, parent_id: parent };
    created.push(f);
    parent = f.id;
  }
  return { folder_id: parent, proposed_folder: null, new_folders: created };
}
