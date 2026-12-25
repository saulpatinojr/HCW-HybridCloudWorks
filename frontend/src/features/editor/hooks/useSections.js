import { useState, useMemo, useCallback } from 'react';
import { codeLineFlags } from '@/lib/codeLines';
import { parseModulesFromMarkdown } from '@/lib/moduleParser';
import {
  alignedFrameContent,
  movedList,
  toggledFrameContent,
  withSectionContent,
} from './sectionEdits';

// ── Pure helpers (module-private) ────────────────────────────────────────────

const HEADING = /^#{1,6}\s+/;

// A section's text without the empty lines around it. The first line keeps its
// own indent, which can be part of its meaning (an indented code line).
function trimEmptyLines(text) {
  return text.replace(/^(?:[^\S\n]*\n)+/, '').trimEnd();
}

// The sections with the white space around each one kept beside its content:
// `lead` before the first, `tail` after each. joinSectionsToDraft puts it back.
function withGaps(sections) {
  return sections.map(({ raw, ...section }, position) => {
    const content = trimEmptyLines(raw);
    const start = content ? raw.indexOf(content) : raw.length;
    return {
      ...section,
      content,
      position,
      lead: raw.slice(0, start),
      tail: raw.slice(start + content.length),
      isLast: position === sections.length - 1,
    };
  });
}

/**
 * The article cut at its headings. A `#` line inside code is not a heading
 * (lib/codeLines.js), so a sample always stays whole.
 */
export function splitDraftIntoSections(text = '') {
  const source = String(text || '');
  const lines = source.split('\n');
  const inCode = codeLineFlags(lines);
  const headingIndexes = [];

  lines.forEach((line, index) => {
    if (HEADING.test(line) && !inCode[index]) headingIndexes.push(index);
  });

  if (headingIndexes.length === 0) {
    return withGaps([{ title: 'Body', level: 0, raw: source }]);
  }

  // Every line but the last gives its line break back to the piece it is in.
  const rawBetween = (start, end) =>
    lines.slice(start, end).join('\n') + (end < lines.length ? '\n' : '');

  const sections = headingIndexes.map((startIndex, position) => {
    const heading = lines[startIndex];
    const level = (heading.match(/^#+/) || [''])[0].length;
    const title = heading.replace(HEADING, '').trim() || `Section ${position + 1}`;
    const endIndex = headingIndexes[position + 1] ?? lines.length;
    return { title, level, raw: rawBetween(startIndex, endIndex) };
  });

  if (headingIndexes[0] > 0) {
    const before = rawBetween(0, headingIndexes[0]);
    if (before.trim()) sections.unshift({ title: 'Intro', level: 0, raw: before });
    else sections[0].raw = before + sections[0].raw;
  }
  return withGaps(sections);
}

// What goes between two sections: the white space they were cut at while they
// are still neighbours and the second still starts with a heading, and one
// empty line otherwise.
function gapBetween(section, next) {
  const together = next.position === section.position + 1 && HEADING.test(next.content);
  return together ? section.tail : '\n\n';
}

/**
 * The sections as one text again. Sections that were not changed give back
 * exactly the text they were cut from, except that an article of white space
 * only gives an empty text.
 */
export function joinSectionsToDraft(sections = []) {
  const kept = sections
    .map((s) => ({ ...s, content: trimEmptyLines(String(s.content || '')) }))
    .filter((s) => s.content);

  return kept
    .map((section, index) => {
      const next = kept[index + 1];
      const before = index === 0 ? section.lead || '' : '';
      const end = section.isLast ? section.tail : '';
      return before + section.content + (next ? gapBetween(section, next) : end);
    })
    .join('');
}

// A section put aside (hidden or deleted). It comes back at the end, so it
// does not keep the white space of its old place.
function setAside({ title, level, content }) {
  return { title, level, content };
}

const TEXT_FRAME_REGEX =
  /^<module\s+type="text"(?:\s+align="(left|right|all)")?\s*>([\s\S]*?)<\/module>\s*$/;

export function getSectionFrameDetails(sectionContent = '') {
  const content = String(sectionContent || '').trim();
  const lines = content.split('\n');
  const hasHeading = HEADING.test(lines[0] || '');
  const heading = hasHeading ? lines[0] : '';
  const body = hasHeading ? lines.slice(1).join('\n').trim() : content;
  const match = body.match(TEXT_FRAME_REGEX);

  if (!match) {
    return { isTextFrame: false, align: 'left', heading, body, frameContent: '', hasHeading };
  }

  return {
    isTextFrame: true,
    align: match[1] || 'left',
    heading,
    body,
    frameContent: match[2] || '',
    hasHeading,
  };
}

// ── Hook ──────────────────────────────────────────────────────────────────────

/**
 * Manages section-level state derived from the draft.
 *
 * @param {string}   draft     - Current markdown draft (owned by useEditorState)
 * @param {Function} setDraft  - Stable setter from useEditorState
 */
export function useSections(draft, setDraft) {
  const [selectedSectionIndex, setSelectedSectionIndex] = useState(0);
  const [disabledSections, setDisabledSections] = useState([]);
  const [deletedSections, setDeletedSections] = useState([]);

  const sections = useMemo(() => splitDraftIntoSections(draft), [draft]);

  // Clamp selectedSectionIndex when sections shrink (derived, no effect needed)
  const clampedIndex = Math.min(selectedSectionIndex, Math.max(0, sections.length - 1));
  const selectedSection = sections[clampedIndex] || null;

  const sectionFrameStates = useMemo(
    () => sections.map((s) => getSectionFrameDetails(s.content)),
    [sections]
  );

  const sectionModuleOffsets = useMemo(() => {
    const offsets = [];
    sections.reduce((acc, s) => {
      offsets.push(acc);
      const { modules } = parseModulesFromMarkdown(s.content);
      return acc + modules.length;
    }, 0);
    return offsets;
  }, [sections]);

  // ── Callbacks ──────────────────────────────────────────────────────────────

  const handleSectionSelect = useCallback((index) => {
    setSelectedSectionIndex(index);
  }, []);

  const reorderSections = useCallback(
    (fromIndex, toIndex) => {
      const next = movedList(sections, fromIndex, toIndex);
      if (next) {
        setDraft(joinSectionsToDraft(next));
        setSelectedSectionIndex(toIndex);
      }
    },
    [sections, setDraft]
  );

  const updateSectionAtIndex = useCallback(
    (sectionIndex, updatedContent) => {
      const next = sections.map((s, i) =>
        i === sectionIndex ? { ...s, content: updatedContent } : s
      );
      setDraft(joinSectionsToDraft(next));
      setSelectedSectionIndex(sectionIndex);
    },
    [sections, setDraft]
  );

  const updateSelectedSection = useCallback(
    (updatedContent) => {
      if (selectedSection) updateSectionAtIndex(clampedIndex, updatedContent);
    },
    [selectedSection, clampedIndex, updateSectionAtIndex]
  );

  const moveSelectedSection = useCallback(
    (direction) => {
      // reorderSections ignores a target outside the list.
      if (selectedSection) reorderSections(clampedIndex, clampedIndex + direction);
    },
    [reorderSections, selectedSection, clampedIndex]
  );

  const addSectionAfterSelected = useCallback(() => {
    const next = [...sections];
    const insertAt = selectedSection ? clampedIndex + 1 : next.length;
    next.splice(insertAt, 0, {
      title: 'New Section',
      level: 2,
      content: '## New Section\n\nWrite content here...',
    });
    setDraft(joinSectionsToDraft(next));
    setSelectedSectionIndex(insertAt);
  }, [sections, selectedSection, clampedIndex, setDraft]);

  const removeSelectedSection = useCallback(() => {
    if (selectedSection && sections.length > 1) {
      const next = sections.filter((_, i) => i !== clampedIndex);
      setDraft(joinSectionsToDraft(next));
      setSelectedSectionIndex(Math.max(0, clampedIndex - 1));
      setDeletedSections((prev) => [...prev, setAside(selectedSection)]);
    }
  }, [sections, selectedSection, clampedIndex, setDraft]);

  const restoreDeletedSection = useCallback(
    (delIdx) => {
      const toRestore = deletedSections[delIdx];
      if (toRestore) {
        const next = [...sections, toRestore];
        setDraft(joinSectionsToDraft(next));
        setSelectedSectionIndex(next.length - 1);
        setDeletedSections((prev) => prev.filter((_, i) => i !== delIdx));
      }
    },
    [deletedSections, sections, setDraft]
  );

  const disableSectionAtIndex = useCallback(
    (index) => {
      const toDisable = sections[index];
      if (toDisable) {
        const next = sections.filter((_, i) => i !== index);
        setDraft(joinSectionsToDraft(next));
        setSelectedSectionIndex(Math.max(0, index > 0 ? index - 1 : 0));
        setDisabledSections((prev) => [...prev, setAside(toDisable)]);
      }
    },
    [sections, setDraft]
  );

  const enableDisabledSection = useCallback(
    (disIdx) => {
      const toEnable = disabledSections[disIdx];
      if (toEnable) {
        const next = [...sections, toEnable];
        setDraft(joinSectionsToDraft(next));
        setSelectedSectionIndex(next.length - 1);
        setDisabledSections((prev) => prev.filter((_, i) => i !== disIdx));
      }
    },
    [disabledSections, sections, setDraft]
  );

  const toggleSelectedSectionTextFrame = useCallback(() => {
    if (selectedSection) {
      const content = toggledFrameContent(getSectionFrameDetails(selectedSection.content));
      setDraft(joinSectionsToDraft(withSectionContent(sections, clampedIndex, content)));
    }
  }, [sections, selectedSection, clampedIndex, setDraft]);

  const toggleSelectedSectionFrameAlign = useCallback(
    (align) => {
      if (!selectedSection) return;
      const details = getSectionFrameDetails(selectedSection.content);
      const content = alignedFrameContent(details, align);
      if (content !== null) {
        setDraft(joinSectionsToDraft(withSectionContent(sections, clampedIndex, content)));
      }
    },
    [sections, selectedSection, clampedIndex, setDraft]
  );

  return {
    sections,
    selectedSection,
    selectedSectionIndex: clampedIndex,
    sectionFrameStates,
    sectionModuleOffsets,
    disabledSections,
    deletedSections,
    handleSectionSelect,
    reorderSections,
    updateSectionAtIndex,
    updateSelectedSection,
    moveSelectedSection,
    addSectionAfterSelected,
    removeSelectedSection,
    restoreDeletedSection,
    disableSectionAtIndex,
    enableDisabledSection,
    toggleSelectedSectionTextFrame,
    toggleSelectedSectionFrameAlign,
  };
}
