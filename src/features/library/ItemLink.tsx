import { Link } from 'react-router';
import { Icon } from '../../app/Icon';

/** One row of the item list or search results: title on the left, kind on the right. */
export function ItemLink({ to, title, kind }: { to: string; title: string; kind: string }) {
  return (
    <li>
      <Link
        to={to}
        className="flex min-h-11 items-center gap-3 px-4 py-2.5 transition outline-none hover:bg-fill/60 focus-visible:bg-fill active:bg-fill"
      >
        <span className="min-w-0 flex-1 truncate text-body">{title || '(untitled)'}</span>
        <span className="max-w-[45%] shrink-0 truncate text-footnote text-fg-muted">{kind}</span>
        <Icon name="chevron-right" className="size-4 shrink-0 text-fg-subtle" />
      </Link>
    </li>
  );
}
