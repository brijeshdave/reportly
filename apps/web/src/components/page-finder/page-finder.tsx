// Author: Brijesh Dave <https://github.com/brijeshdave>
// Find a page: a small box in the top bar, and Ctrl+K anywhere, opening a list in the
// middle of the screen that goes where you choose.
import { useSuspenseQuery } from "@tanstack/react-query";
import { useNavigate } from "@tanstack/react-router";
import { Search } from "lucide-react";
import { type KeyboardEvent, useEffect, useId, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";

import { type FinderItem, findPages, finderPages } from "@/components/page-finder/finder-items.js";
import { cn } from "@/lib/cn.js";
import { sessionQuery } from "@/lib/queries.js";

const RECENT_KEY = "reportly.finder.recent";
const RECENT = 5;

function readRecent(): string[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(stored) ? stored.filter((id) => typeof id === "string") : [];
  } catch {
    return [];
  }
}
function remember(id: string): void {
  try {
    const next = [id, ...readRecent().filter((other) => other !== id)].slice(0, RECENT);
    localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    // Only a convenience.
  }
}

const isMac = () => /Mac|iPhone|iPad/.test(navigator.platform);

export function PageFinder() {
  const { data: session } = useSuspenseQuery(sessionQuery);
  const [open, setOpen] = useState(false);
  // With no company picked every switch reads as off, and this one is not about a company.
  const on = session.companyId === null || session.modules.pageSearch;

  useEffect(() => {
    if (!on) return;
    const onKey = (event: globalThis.KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey) return;
      if (event.key.toLowerCase() !== "k") return;
      // The browser's own is its address bar.
      event.preventDefault();
      setOpen((now) => !now);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [on]);

  if (!on) return null;
  return (
    <>
      <button
        type="button"
        aria-label="Find a page"
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        onClick={() => setOpen(true)}
        className="flex h-9 shrink-0 items-center gap-2 rounded-xl border border-border bg-background px-2.5 text-sm text-muted-foreground hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring md:w-56"
      >
        <Search className="h-4 w-4 shrink-0" aria-hidden />
        <span className="hidden flex-1 text-left md:block">Find a page</span>
        <kbd className="hidden rounded border border-border px-1.5 text-xs md:block">
          {isMac() ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>
      {open ? <Finder onClose={() => setOpen(false)} /> : null}
    </>
  );
}

function Finder({ onClose }: { onClose: () => void }) {
  const { data: session } = useSuspenseQuery(sessionQuery);
  const navigate = useNavigate();
  const listId = useId();
  const listRef = useRef<HTMLUListElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const pages = useMemo(() => finderPages(session), [session]);
  const recent = useMemo(
    () =>
      readRecent().flatMap((id) => {
        const page = pages.find((p) => p.id === id);
        return page ? [page] : [];
      }),
    [pages],
  );
  const typed = query.trim() !== "";
  const rest = pages.filter((page) => !recent.includes(page));
  const shown = typed ? findPages(query, session) : [...recent, ...rest];

  // Back to where the reader was, unless opening a page has moved the focus on.
  useEffect(() => {
    const before = document.activeElement;
    return () => {
      if (before instanceof HTMLElement && before.isConnected) before.focus();
    };
  }, []);
  useEffect(() => {
    const row = listRef.current?.querySelector('[aria-selected="true"]');
    row?.scrollIntoView?.({ block: "nearest" });
  }, [active, query]);

  const go = ({ id, target }: FinderItem) => {
    remember(id);
    onClose();
    void navigate({
      to: target.to,
      search: target.tab ? { tab: target.tab } : {},
      hash: target.hash,
    });
  };
  const onKeyDown = (event: KeyboardEvent) => {
    const last = shown.length - 1;
    if (event.key === "Escape") onClose();
    else if (event.key === "ArrowDown") setActive((at) => (at >= last ? 0 : at + 1));
    else if (event.key === "ArrowUp") setActive((at) => (at <= 0 ? Math.max(last, 0) : at - 1));
    else if (event.key === "Enter") {
      const item = shown[active];
      if (item) go(item);
    } else if (event.key !== "Tab") return;
    // Tab as well: the box is the only stop here, and the page behind is covered.
    event.preventDefault();
    event.stopPropagation();
  };

  return createPortal(
    <div className="fixed inset-0 z-[70] flex items-start justify-center p-4 pt-[12vh]">
      <div className="absolute inset-0 bg-foreground/30" onClick={onClose} aria-hidden />
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Find a page"
        className="relative flex max-h-[70vh] w-full max-w-xl flex-col overflow-hidden rounded-2xl border border-border bg-card shadow-xl"
      >
        <div className="flex items-center gap-3 border-b border-border px-4">
          <Search className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
          <input
            autoFocus
            role="combobox"
            aria-label="Page or setting"
            aria-expanded="true"
            aria-controls={listId}
            aria-activedescendant={shown[active] ? `${listId}-${active}` : undefined}
            autoComplete="off"
            spellCheck={false}
            placeholder="Type a page, tab or setting"
            className="h-12 w-full bg-transparent text-sm focus-visible:outline-none"
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
            onKeyDown={onKeyDown}
          />
        </div>
        <ul
          ref={listRef}
          id={listId}
          role="listbox"
          aria-label="Pages"
          className="overflow-y-auto p-2"
        >
          {shown.map((item, i) => {
            const Icon = item.icon;
            return (
              <li key={item.id} role="presentation">
                {!typed && recent.length > 0 && (i === 0 || i === recent.length) ? (
                  <p className="px-3 pb-1 pt-2 text-xs font-medium text-muted-foreground">
                    {i === 0 ? "Recent" : "All pages"}
                  </p>
                ) : null}
                <div
                  id={`${listId}-${i}`}
                  role="option"
                  aria-selected={i === active}
                  // Moved, not entered: a list scrolling under a still mouse is not a choice.
                  onMouseMove={() => setActive(i)}
                  onClick={() => go(item)}
                  className={cn(
                    "flex cursor-pointer items-center gap-3 rounded-lg px-3 py-2 text-sm",
                    i === active && "bg-muted",
                  )}
                >
                  {Icon ? (
                    <Icon className="h-4 w-4 shrink-0 text-muted-foreground" aria-hidden />
                  ) : null}
                  <span className="min-w-0 flex-1 truncate font-medium">{item.label}</span>
                  <span className="max-w-[55%] truncate text-xs text-muted-foreground">
                    {item.where}
                  </span>
                </div>
              </li>
            );
          })}
        </ul>
        {typed && shown.length === 0 ? (
          <p className="px-5 pb-5 pt-2 text-sm text-muted-foreground" role="status">
            Nothing you can open matches that.
          </p>
        ) : null}
        <p className="hidden border-t border-border px-4 py-2 text-xs text-muted-foreground sm:block">
          ↑ ↓ to move, Enter to open, Esc to close
        </p>
      </div>
    </div>,
    document.body,
  );
}
