import { useLayoutEffect, useRef } from "react";
import type { Block, OutputContent } from "../api/types";
import { Sources } from "./bits";
import { Icon } from "./Icon";

type Path = (string | number)[];

/** Present only while the founder is editing. */
export interface Editor {
  set: (path: Path, value: string) => void;
  remove: (path: Path) => void;
  add: (path: Path, blank: unknown) => void;
}
export interface Steps { done: string[]; toggle: (step: string) => void }

/** Copies the content, then changes the value (or list) found at `path`. */
export function change(content: OutputContent, path: Path, edit: (parent: any, key: string | number) => void): OutputContent {
  const next = structuredClone(content);
  let node: any = next;
  for (const key of path.slice(0, -1)) node = node[key];
  edit(node, path[path.length - 1]);
  return next;
}

export function Text({ children, path, editor }: { children: string; path: Path; editor?: Editor }) {
  const ref = useRef<HTMLSpanElement>(null);
  // The browser owns the text while typing, so React only writes it when the value differs.
  useLayoutEffect(() => {
    if (ref.current && ref.current.textContent !== children) ref.current.textContent = children;
  });
  if (!editor) return <>{children}</>;
  return (
    <span key="edit" ref={ref} contentEditable="plaintext-only" suppressContentEditableWarning role="textbox" aria-label="Edit text" tabIndex={0}
      className="inline-block min-w-16" onBlur={(e) => editor.set(path, e.currentTarget.textContent ?? "")} />
  );
}

function Remove({ editor, path }: { editor?: Editor; path: Path }) {
  if (!editor) return null;
  return <button type="button" className="ml-2 inline-grid size-8 shrink-0 place-items-center rounded-full align-middle text-flag hover:bg-flag/10" aria-label="Remove this line" onClick={() => editor.remove(path)}><Icon name="close" size={16} /></button>;
}

function Add({ editor, path, blank, label = "Add a line" }: { editor?: Editor; path: Path; blank: unknown; label?: string }) {
  if (!editor) return null;
  return <button type="button" className="chip mt-3 font-ui text-15" onClick={() => editor.add(path, blank)}><Icon name="plus" size={16} />{label}</button>;
}

/** The number in front of a step. Once the document is in use, pressing it ticks the step off. */
export function Tick({ n, step, steps }: { n: number; step: string; steps?: Steps }) {
  if (!steps) return <span className="tick cursor-default">{n}</span>;
  const done = steps.done.includes(step);
  return (
    <label className="tick">
      <input type="checkbox" checked={done} onChange={() => steps.toggle(step)} aria-label={`Done: ${step}`} />
      {done ? <svg aria-hidden="true" width="16" height="13" viewBox="0 0 16 13"><path d="m2 7 4 4 8-9" fill="none" stroke="currentColor" strokeWidth="2.5" /></svg> : n}
    </label>
  );
}

export function HowList({ how, editor, steps }: { how: string[]; editor?: Editor; steps?: Steps }) {
  return (
    <div className="doc">
      <ol>
        {how.map((step, i) => (
          <li key={i} className={steps?.done.includes(step) ? "done" : ""}>
            <Tick n={i + 1} step={step} steps={steps} />
            <div className="min-w-0 flex-1 pt-0.5"><span className="step-text"><Text path={["how", i]} editor={editor}>{step}</Text></span><Remove editor={editor} path={["how", i]} /></div>
          </li>
        ))}
      </ol>
      <Add editor={editor} path={["how"]} blank="New step" label="Add a step" />
    </div>
  );
}

function BlockView({ block, at, editor, steps }: { block: Block; at: Path; editor?: Editor; steps?: Steps }) {
  const text = (value: string, ...path: Path) => <Text path={[...at, ...path]} editor={editor}>{value}</Text>;
  switch (block.type) {
    case "heading":
      return <h3>{text(block.text, "text")}</h3>;
    case "text":
      return <div><p>{text(block.text, "text")}</p><Sources ids={block.cites} /></div>;
    case "list":
      return (
        <div>
          <ul className="dash">{block.items.map((item, i) => <li key={i}>{text(item, "items", i)}<Remove editor={editor} path={[...at, "items", i]} /></li>)}</ul>
          <Add editor={editor} path={[...at, "items"]} blank="New line" />
        </div>
      );
    case "steps":
      return (
        <div>
          <ol>
            {block.items.map((s, i) => (
              <li key={i} className={steps?.done.includes(s.title) ? "done" : ""}>
                <Tick n={i + 1} step={s.title} steps={steps} />
                <div className="min-w-0 flex-1 pt-0.5">
                  <strong className="step-text font-semibold">{text(s.title, "items", i, "title")}</strong><Remove editor={editor} path={[...at, "items", i]} />
                  <p>{text(s.detail, "items", i, "detail")}</p>
                  <Sources ids={s.cites} />
                </div>
              </li>
            ))}
          </ol>
          <Add editor={editor} path={[...at, "items"]} blank={{ title: "New step", detail: "What you need for it" }} label="Add a step" />
        </div>
      );
    case "canvas":
      return (
        <div className="canvas">
          {block.cells.map((cell, i) => (
            <div key={cell.area} className={`area-${cell.area}`} style={{ "--area": cell.area } as React.CSSProperties}>
              <h4>{cell.title}</h4>
              <ul>{cell.items.map((item, j) => <li key={j}>{text(item, "cells", i, "items", j)}<Remove editor={editor} path={[...at, "cells", i, "items", j]} /></li>)}</ul>
              <Add editor={editor} path={[...at, "cells", i, "items"]} blank="New line" label="Add" />
            </div>
          ))}
        </div>
      );
    case "table":
      return (
        <div>
          <div className="overflow-x-auto" tabIndex={0} role="group" aria-label="Table, scrolls sideways on small screens">
            <table>
              <thead><tr>{block.head.map((h) => <th key={h} scope="col">{h}</th>)}</tr></thead>
              <tbody>
                {block.rows.map((row, i) => (
                  <tr key={i}>{row.map((cell, j) => <td key={j}>{text(cell, "rows", i, j)}{j === row.length - 1 && <Remove editor={editor} path={[...at, "rows", i]} />}</td>)}</tr>
                ))}
              </tbody>
            </table>
          </div>
          <Add editor={editor} path={[...at, "rows"]} blank={block.head.map(() => "New")} label="Add a row" />
        </div>
      );
  }
}

export function DocumentBody({ blocks, editor, steps }: { blocks: Block[]; editor?: Editor; steps?: Steps }) {
  return <div className="doc">{blocks.map((b, i) => <BlockView key={i} block={b} at={["blocks", i]} editor={editor} steps={steps} />)}</div>;
}
