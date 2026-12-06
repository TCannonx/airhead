import { assertEquals } from 'jsr:@std/assert@1.0.19';
import { folderPaths, resolveFolder } from './folders.ts';

const WORK = 'f0000000-0000-4000-8000-000000000001';
const CLIENTS = 'f0000000-0000-4000-8000-000000000002';
const HOME = 'f0000000-0000-4000-8000-000000000003';
const folders = [
  { id: WORK, name: 'Work', parent_id: null },
  { id: CLIENTS, name: 'Clients', parent_id: WORK },
  { id: HOME, name: 'Home', parent_id: null },
];
const SMART = ['People', 'Ideas', 'Reading list', 'Meetings'];
const meta = (folder: string, new_folder = '') => ({ folder, new_folder });

Deno.test('an existing path is matched case-insensitively', () => {
  assertEquals(resolveFolder(meta('work/CLIENTS'), folders, SMART, 'ask'), {
    folder_id: CLIENTS,
    proposed_folder: null,
    new_folders: [],
  });
  assertEquals(resolveFolder(meta(' Home '), folders, SMART, 'auto').folder_id, HOME);
  // A "new" folder that already exists is just filed into.
  assertEquals(resolveFolder(meta('', 'home'), folders, SMART, 'auto').folder_id, HOME);
});

Deno.test('a smart folder name is never a target', () => {
  const none = { folder_id: null, proposed_folder: null, new_folders: [] };
  assertEquals(resolveFolder(meta('Ideas'), folders, SMART, 'auto'), none);
  assertEquals(resolveFolder(meta('', 'reading list/Books'), folders, SMART, 'auto'), none);
  assertEquals(resolveFolder(meta('People', 'Work/Anna'), folders, SMART, 'ask'), none);
});

Deno.test('a new folder under ask becomes proposed_folder', () => {
  assertEquals(resolveFolder(meta('', 'work/ Suppliers '), folders, SMART, 'ask'), {
    folder_id: null,
    proposed_folder: 'Work/Suppliers',
    new_folders: [],
  });
  // An unknown folder is treated as a new one, but only ever proposed.
  assertEquals(resolveFolder(meta('Garden'), folders, SMART, 'ask').proposed_folder, 'Garden');
});

Deno.test('under auto an unknown folder with no new_folder is dropped, never created', () => {
  assertEquals(resolveFolder(meta('Garden'), folders, SMART, 'auto'), {
    folder_id: null,
    proposed_folder: null,
    new_folders: [],
  });
});

Deno.test('under auto it becomes new folders with their parent chain', () => {
  const r = resolveFolder(meta('', 'Home/Garden/Shed'), folders, SMART, 'auto');
  assertEquals(
    r.new_folders.map((f) => f.name),
    ['Garden', 'Shed'],
  );
  assertEquals(r.new_folders[0]!.parent_id, HOME);
  assertEquals(r.new_folders[1]!.parent_id, r.new_folders[0]!.id);
  assertEquals([r.folder_id, r.proposed_folder], [r.new_folders[1]!.id, null]);
});

Deno.test('a path deeper than 3 is cut to 3 levels', () => {
  assertEquals(
    resolveFolder(meta('', 'Work/Clients/Acme/2026/Q3'), folders, SMART, 'ask').proposed_folder,
    'Work/Clients/Acme',
  );
  const r = resolveFolder(meta('', 'A/B/C/D'), folders, SMART, 'auto');
  assertEquals(
    r.new_folders.map((f) => f.name),
    ['A', 'B', 'C'],
  );
});

Deno.test('filing off files nothing', () => {
  assertEquals(resolveFolder(meta('Work', 'Home/Garden'), folders, SMART, 'off'), {
    folder_id: null,
    proposed_folder: null,
    new_folders: [],
  });
});

Deno.test('folder paths for the prompt, from the top, sorted', () => {
  assertEquals(folderPaths(folders), ['Home', 'Work', 'Work/Clients']);
  // A folder whose parent is gone is left out.
  assertEquals(folderPaths([{ id: 'x', name: 'Lost', parent_id: 'missing' }]), []);
});
