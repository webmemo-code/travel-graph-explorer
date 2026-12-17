import { useEffect, type RefObject } from 'react';

/** Which swipe card is in view: the far end counts as the last card even when it can't reach the start. */
function cardInView(el: HTMLElement): number {
  const first = el.firstElementChild as HTMLElement | null;
  if (!first) return 0;
  const step = first.offsetWidth + parseFloat(getComputedStyle(el).columnGap || '0');
  const end = el.scrollLeft + el.clientWidth >= el.scrollWidth - 2;
  return end ? el.children.length - 1 : Math.round(el.scrollLeft / Math.max(step, 1));
}

function scrollToCard(el: HTMLElement, i: number, smooth: boolean) {
  const card = el.children[i] as HTMLElement | undefined;
  const first = el.firstElementChild as HTMLElement | null;
  if (!card || !first) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  el.scrollTo({ left: card.offsetLeft - first.offsetLeft, behavior: smooth && !reduce ? 'smooth' : 'auto' });
}

/**
 * Labelled tabs under the phone's swipeable panels (#170): they say which panels
 * there are, show the one in view, and switch by tap or keyboard as well as by swipe.
 * `active` lives in the caller so the row comes back on the same card after a
 * details sheet closes (the cards unmount while it is open).
 */
export function CardDots({
  cards,
  labels,
  active,
  onActive,
}: {
  cards: RefObject<HTMLDivElement | null>;
  labels: string[];
  active: number;
  onActive: (i: number) => void;
}) {
  const count = labels.length;
  useEffect(() => {
    const el = cards.current;
    if (!el) return;
    // Back on the card that was in view before the cards unmounted, without an animation.
    if (active > 0) scrollToCard(el, Math.min(active, count - 1), false);
    const onScroll = () => onActive(cardInView(el));
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => el.removeEventListener('scroll', onScroll);
    // Restore once per mount; `active` changes on every scroll.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cards, count]);
  if (count < 2) return null;
  return (
    <nav className="card-dots" aria-label="Panels">
      {labels.map((l, i) => (
        <button
          key={l}
          className={i === active ? 'on' : ''}
          aria-current={i === active || undefined}
          data-card={i}
          onClick={() => {
            onActive(i);
            if (cards.current) scrollToCard(cards.current, i, true);
          }}
        >
          {l}
        </button>
      ))}
    </nav>
  );
}
