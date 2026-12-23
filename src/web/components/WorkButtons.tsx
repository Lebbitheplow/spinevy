import type { AuthorRef, Status } from '../../shared/types.ts';
import { useLibraryActions } from '../api.ts';
import { coverById } from './Cover.tsx';

interface Work { key: string; title: string; coverId: number | null; state: Status | null; itemId?: string | null; copies?: number }

const CHOICES = [['have', 'Have'], ['want', 'Want'], ['skip', 'Skip']] as const;

/** Marks a title without needing a particular edition. Pressing the active choice clears it. */
export function WorkButtons({ work, author }: { work: Work; author: AuthorRef | null }) {
  const { add, remove } = useLibraryActions();
  // Shown as pressed at once; the library catches up a moment later.
  const state = add.isPending ? add.variables.status : remove.isPending ? null : work.state;
  const owned = work.state === 'have';
  const choose = (status: 'have' | 'want' | 'skip') => {
    if (work.state === status && work.itemId) { remove.mutate({ id: work.itemId, title: work.title }); return; }
    const isWork = /^OL\d+W$/.test(work.key);
    add.mutate({
      status, title: work.title, authorKey: author?.key ?? null, authorName: author?.name ?? '',
      coverUrl: coverById(work.coverId), ...(isWork ? { workKey: work.key } : { isbn13: work.key }),
    });
  };
  return (
    <div className="work-buttons" role="group" aria-label={`Mark ${work.title}`}>
      {CHOICES.map(([status, label]) => (
        <button key={status} className={`mark mark-${status}`} aria-pressed={state === status}
          disabled={add.isPending || remove.isPending || (owned && (status !== 'have' || (work.copies ?? 1) > 1))
            || (work.state === status && !work.itemId)}
          onClick={() => choose(status)}>
          {label}{status === 'have' && (work.copies ?? 0) > 1 ? ` ${work.copies}` : ''}
        </button>
      ))}
    </div>
  );
}
