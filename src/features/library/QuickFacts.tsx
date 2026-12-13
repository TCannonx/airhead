import { useLiveQuery } from 'dexie-react-hooks';
import { useState } from 'react';
import { Link } from 'react-router';
import { maskValue } from '../../lib/brain/secretFact';
import { useAuth } from '../../lib/auth/context';
import { useDb } from '../../lib/db/context';
import { copyFact, createFact, factValue, isSecretFact, topFacts } from '../../lib/db/facts';
import type { Item } from '../../lib/schemas/records';
import { Button } from '../../ui/Button';
import { Section } from '../../ui/GroupedList';
import { Sheet } from '../../ui/Sheet';
import { TextField } from '../../ui/TextField';
import { Toast } from '../../ui/Toast';
import { Toggle } from '../../ui/Toggle';
import { useReveal } from './useReveal';

/**
 * One quick fact as a tile (Task 21.5). A tap copies the value; a secret tile
 * shows •••• until tapped, then shows the value for 10 s and copies it.
 */
export function FactTile({ fact, onCopied }: { fact: Item; onCopied: (ok: boolean) => void }) {
  const db = useDb();
  const secret = isSecretFact(fact);
  const [shown, reveal] = useReveal();
  const value = secret && !shown ? maskValue(factValue(fact)) : factValue(fact);
  return (
    <button
      type="button"
      onClick={() => {
        if (secret) reveal();
        void copyFact(db, fact.id).then(
          () => onCopied(true),
          () => onCopied(false),
        );
      }}
      className="flex min-h-16 min-w-0 flex-col items-start justify-center rounded-card border border-border/60 bg-surface px-3 py-2 text-left transition hover:bg-fill/60 active:bg-fill"
    >
      <span className="w-full truncate text-footnote text-fg-muted">{fact.title}</span>
      <span className="w-full truncate font-mono text-body">{value}</span>
    </button>
  );
}

/** New quick fact: a label, a value and whether it is secret. */
export function NewFactSheet({ open, onClose }: { open: boolean; onClose: () => void }) {
  const db = useDb();
  const { user } = useAuth();
  const [label, setLabel] = useState('');
  const [value, setValue] = useState('');
  const [secret, setSecret] = useState(false);
  const close = () => {
    setLabel('');
    setValue('');
    setSecret(false);
    onClose();
  };
  const ok = !!label.trim() && !!value.trim();
  const save = async () => {
    if (!user || !ok) return;
    await createFact(db, user.id, { label, value: value.trim(), secret });
    close();
  };
  return (
    <Sheet
      open={open}
      onClose={close}
      title="New quick fact"
      footer={
        <div className="flex w-full justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button variant="primary" disabled={!ok} onClick={() => void save()}>
            Save
          </Button>
        </div>
      }
    >
      <div className="grid gap-4">
        <TextField
          label="Label"
          placeholder="Office door code"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
        />
        <TextField label="Value" value={value} onChange={(e) => setValue(e.target.value)} />
        <Toggle
          label="Secret"
          hint="Hidden until tapped, and never sent to the AI."
          checked={secret}
          onChange={setSecret}
        />
      </div>
    </Sheet>
  );
}

/** Quick facts on the Library front page: the 4 most used, New and All facts. */
export function QuickFacts() {
  const db = useDb();
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const facts = useLiveQuery(() => db.items.where('type').equals('fact').toArray(), [db]);
  if (!facts) return null;
  const top = topFacts(facts);
  return (
    <Section
      title="Quick facts"
      label="Quick facts"
      action={
        <Link
          to="/library/facts"
          className="inline-flex min-h-11 items-center px-1 text-footnote font-semibold text-accent"
        >
          All facts
        </Link>
      }
    >
      <div className="grid grid-cols-2 gap-2">
        {top.map((f) => (
          <FactTile
            key={f.id}
            fact={f}
            onCopied={(ok) => setToast(ok ? 'Copied' : 'Couldn’t copy. Open All facts instead.')}
          />
        ))}
        <button
          type="button"
          onClick={() => setAdding(true)}
          className="flex min-h-16 items-center justify-center rounded-card border border-dashed border-border px-3 text-footnote font-semibold text-accent"
        >
          New quick fact
        </button>
      </div>
      <NewFactSheet open={adding} onClose={() => setAdding(false)} />
      {toast && <Toast message={toast} duration={2000} onDismiss={() => setToast(null)} />}
    </Section>
  );
}
