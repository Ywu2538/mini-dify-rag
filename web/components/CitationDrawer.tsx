import { splitHighlight } from '../lib/highlight.mjs';

export interface CitationDrawerProps {
  docName: string;
  fullText: string;
  charStart: number;
  charEnd: number;
  onClose?: () => void;
}

/** Module 4c Step 3: XSS-safe pure-text citation highlight drawer. */
export function CitationDrawer({ docName, fullText, charStart, charEnd, onClose }: CitationDrawerProps) {
  const { before, match, after } = splitHighlight(fullText, charStart, charEnd);
  return (
    <aside aria-label="原文引用高亮抽屉">
      <header>
        <code>{docName}</code>
        <span>char {charStart}..{charEnd}</span>
        {onClose ? <button type="button" aria-label="关闭引用抽屉" onClick={onClose}>关闭</button> : null}
      </header>
      <p>
        {before}
        <mark>{match}</mark>
        {after}
      </p>
    </aside>
  );
}

export { splitHighlight };
