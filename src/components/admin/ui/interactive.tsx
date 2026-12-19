"use client";

import {
  useCallback,
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { Button } from "./buttons";
import { useToast } from "./toast";

export { ConfirmDialog, Drawer, Sheet } from "./dialogs";

export function EditorSectionPicker({
  sections,
  active,
  onJump,
}: {
  sections: readonly { id: string; label: string }[];
  active: string;
  onJump: (id: string) => void;
}) {
  return (
    <details
      className="adm-editor-section-picker"
      onKeyDown={(event) => {
        if (event.key !== "Escape" || !event.currentTarget.open) return;
        event.preventDefault();
        event.currentTarget.open = false;
        event.currentTarget.querySelector("summary")?.focus();
      }}
    >
      <summary>
        Sections ({sections.find(({ id }) => id === active)?.label ?? sections[0]?.label})
        <span aria-hidden="true">▾</span>
      </summary>
      <ul>
        {sections.map(({ id, label }) => (
          <li key={id}>
            <a
              href={`#${id}`}
              aria-current={active === id ? "location" : undefined}
              onClick={(event) => {
                if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
                event.preventDefault();
                const picker = event.currentTarget.closest("details");
                if (picker) picker.open = false;
                onJump(id);
              }}
            >
              {label}
            </a>
          </li>
        ))}
      </ul>
    </details>
  );
}

function revealTab(list: HTMLDivElement, tab: HTMLButtonElement | null | undefined) {
  if (tab && list.scrollWidth > list.clientWidth) {
    const edge = list.getBoundingClientRect().left + list.clientLeft;
    const { left, right } = tab.getBoundingClientRect();
    // Move only this strip. scrollIntoView could also move the page vertically.
    if (left < edge) {
      list.scrollLeft += left - edge;
    } else if (right > edge + list.clientWidth) {
      list.scrollLeft += right - edge - list.clientWidth;
    }
  }
}

export type TabItem = { id: string; label: string; ariaLabel?: string; content: ReactNode };
export function Tabs({
  items,
  activeId,
  onChange,
  label,
  stripAction,
  disabled,
  renderPanels,
}: {
  items: readonly TabItem[];
  activeId: string;
  onChange: (id: string) => void;
  label: string;
  stripAction?: ReactNode;
  disabled?: boolean;
  renderPanels?: (panels: ReadonlyArray<{ id: string; content: ReactNode }>) => ReactNode;
}) {
  const generated = useId().replaceAll(":", "");
  const refs = useRef<(HTMLButtonElement | null)[]>([]);
  const tabList = useRef<HTMLDivElement>(null);
  const [overflow, setOverflow] = useState({ start: false, end: false });
  const activeIndex = items.findIndex((item) => item.id === activeId);
  const listId = `${generated}-tabs`;
  const syncOverflow = useCallback((list: HTMLDivElement) => {
    const maxScroll = list.scrollWidth - list.clientWidth;
    const scrolled = Math.abs(list.scrollLeft);
    const start = maxScroll > 1 && scrolled > 1;
    const end = maxScroll - scrolled > 1;
    setOverflow((current) =>
      current.start === start && current.end === end ? current : { start, end },
    );
  }, []);

  useLayoutEffect(() => {
    const list = tabList.current;
    const activeTab = refs.current[activeIndex];
    if (!list || !activeTab || list.scrollWidth <= list.clientWidth) return;
    if (typeof activeTab.scrollIntoView === "function") {
      const options = { block: "nearest", inline: "nearest", container: "nearest" } as const;
      activeTab.scrollIntoView(options);
    }
    revealTab(list, activeTab);
    syncOverflow(list);
  }, [activeId, activeIndex, syncOverflow]);

  useEffect(() => {
    const list = tabList.current;
    if (!list) return;
    const measure = () => syncOverflow(list);
    measure();
    if (typeof ResizeObserver === "undefined") return;
    const observer = new ResizeObserver(measure);
    observer.observe(list);
    for (const tab of list.children) observer.observe(tab);
    return () => observer.disconnect();
  }, [items.length, syncOverflow]);

  function scrollTabs(towardEnd: boolean) {
    const list = tabList.current;
    if (!list || !(towardEnd ? overflow.end : overflow.start)) return;
    const forward = getComputedStyle(list).direction === "rtl" ? -1 : 1;
    list.scrollBy({ left: list.clientWidth * 0.8 * forward * (towardEnd ? 1 : -1) });
  }

  const select = (index: number) => {
    const item = items[index];
    if (!item) return;
    onChange(item.id);
    const tab = refs.current[index];
    if (tabList.current) revealTab(tabList.current, tab);
    tab?.focus({ preventScroll: true });
  };

  const panels = items.map((item) => ({
    id: item.id,
    content: (
      <div
        key={item.id}
        id={`${generated}-panel-${item.id}`}
        role="tabpanel"
        aria-labelledby={`${generated}-tab-${item.id}`}
        tabIndex={0}
        hidden={activeId !== item.id}
      >
        {item.content}
      </div>
    ),
  }));

  return (
    <div className="admin-ui-tabs admin-kit-tabs">
      <div className="admin-ui-tabs__strip" inert={disabled}>
        {overflow.start ? (
          <button
            type="button"
            className="admin-ui-tabs__scroll"
            aria-label="Scroll to earlier tabs"
            aria-controls={listId}
            onClick={() => scrollTabs(false)}
          >
            <span aria-hidden="true">‹</span>
          </button>
        ) : null}
        <div
          ref={tabList}
          id={listId}
          role="tablist"
          aria-label={label}
          data-overflow-start={overflow.start ? "" : undefined}
          data-overflow-end={overflow.end ? "" : undefined}
          onScroll={(event) => syncOverflow(event.currentTarget)}
        >
          {items.map((item, index) => (
            <button
              key={item.id}
              ref={(element) => {
                refs.current[index] = element;
              }}
              id={`${generated}-tab-${item.id}`}
              type="button"
              role="tab"
              aria-label={item.ariaLabel}
              aria-selected={activeId === item.id}
              aria-controls={`${generated}-panel-${item.id}`}
              tabIndex={activeId === item.id ? 0 : -1}
              onClick={() => onChange(item.id)}
              onKeyDown={(event) => {
                if (event.key === "ArrowRight") {
                  event.preventDefault();
                  select((index + 1) % items.length);
                } else if (event.key === "ArrowLeft") {
                  event.preventDefault();
                  select((index - 1 + items.length) % items.length);
                } else if (event.key === "Home") {
                  event.preventDefault();
                  select(0);
                } else if (event.key === "End") {
                  event.preventDefault();
                  select(items.length - 1);
                }
              }}
            >
              {item.label}
            </button>
          ))}
        </div>
        {overflow.end ? (
          <button
            type="button"
            className="admin-ui-tabs__scroll"
            aria-label="Scroll to later tabs"
            aria-controls={listId}
            onClick={() => scrollTabs(true)}
          >
            <span aria-hidden="true">›</span>
          </button>
        ) : null}
        {stripAction}
      </div>
      {renderPanels ? renderPanels(panels) : panels.map(({ content }) => content)}
    </div>
  );
}

export function ToastButton({ message, children }: { message: string; children: ReactNode }) {
  const notify = useToast();
  return (
    <Button type="button" onClick={() => notify(message)}>
      {children}
    </Button>
  );
}
