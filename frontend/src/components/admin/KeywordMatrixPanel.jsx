import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { Card, CardContent } from '@/components/ui/card';
import CardHeading, { SectionHeading } from '@/components/admin/shared/CardHeading';
import { Button } from '@/components/ui/button';
import { Plus, Save, RotateCcw } from 'lucide-react';
import { useToast } from '@/components/ui/use-toast';
import ConfirmModal from '@/components/admin/ConfirmModal';
import { useImagePrompts } from '@/hooks/useImagePrompts';
import {
  LiveTester,
  MatrixTable,
  ROW_CLASS,
  RowActions,
  deleteCopy,
  testKeywordMatrix,
} from './KeywordMatrixParts';

function slugify(s) {
  return String(s || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

function csvToList(s) {
  return String(s || '')
    .split(/[,\n]/)
    .map((v) => v.trim())
    .filter(Boolean);
}

function listToCsv(arr) {
  return Array.isArray(arr) ? arr.join(', ') : '';
}

const BLANK_SYN = { id: '', canonical: '', patternsCsv: '' };
const BLANK_AUG = { id: '', label: '', patternsCsv: '', directive: '' };

/**
 * The keyword matrix behind image prompts: synonym groups and augmentations,
 * edited in place, with a live tester to show what an article's text would match.
 */
export default function KeywordMatrixPanel() {
  const { toast } = useToast();
  const {
    fetchKeywordSynonyms,
    saveKeywordSynonym,
    deleteKeywordSynonym,
    fetchKeywordAugmentations,
    saveKeywordAugmentation,
    deleteKeywordAugmentation,
  } = useImagePrompts();

  const [synonyms, setSynonyms] = useState([]);
  const [augmentations, setAugmentations] = useState([]);
  const [synDraft, setSynDraft] = useState(BLANK_SYN);
  const [augDraft, setAugDraft] = useState(BLANK_AUG);
  const [testInput, setTestInput] = useState('');
  // The delete waiting on its confirmation (ADR 0033 §2: state, not a
  // browser dialog) — `{ kind: 'synonym' | 'augmentation', item }` — and
  // whether its request is running, which holds the modal open and busy
  // (AP-F12, #936).
  const [pendingDelete, setPendingDelete] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const reload = useCallback(async () => {
    const [syns, augs] = await Promise.all([fetchKeywordSynonyms(), fetchKeywordAugmentations()]);
    setSynonyms(syns);
    setAugmentations(augs);
  }, [fetchKeywordSynonyms, fetchKeywordAugmentations]);

  useEffect(() => {
    const timer = setTimeout(() => {
      reload();
    }, 0);
    return () => clearTimeout(timer);
  }, [reload]);

  // ---------- Synonyms ----------
  const handleSaveSyn = async () => {
    if (!synDraft.canonical.trim()) {
      toast({ title: 'Canonical tag required', variant: 'destructive' });
      return;
    }
    const id = synDraft.id || slugify(synDraft.canonical);
    const ok = await saveKeywordSynonym(id, {
      canonical: synDraft.canonical,
      patterns: csvToList(synDraft.patternsCsv),
    });
    if (ok) {
      toast({ title: 'Synonym group saved', description: synDraft.canonical });
      setSynDraft(BLANK_SYN);
      reload();
    }
  };

  const handleEditSyn = (s) => {
    setSynDraft({ id: s.id, canonical: s.canonical, patternsCsv: listToCsv(s.patterns) });
  };

  /** Ask before deleting a synonym group: the delete waits on the modal, not a browser dialog. */
  const handleDeleteSyn = (s) => setPendingDelete({ kind: 'synonym', item: s });

  // ---------- Augmentations ----------
  const handleSaveAug = async () => {
    if (!augDraft.label.trim() || !augDraft.directive.trim()) {
      toast({ title: 'Label and directive required', variant: 'destructive' });
      return;
    }
    const id = augDraft.id || slugify(augDraft.label);
    const ok = await saveKeywordAugmentation(id, {
      label: augDraft.label,
      patterns: csvToList(augDraft.patternsCsv),
      directive: augDraft.directive,
    });
    if (ok) {
      toast({ title: 'Augmentation saved', description: augDraft.label });
      setAugDraft(BLANK_AUG);
      reload();
    }
  };

  const handleEditAug = (a) => {
    setAugDraft({
      id: a.id,
      label: a.label,
      patternsCsv: listToCsv(a.patterns),
      directive: a.directive,
    });
  };

  /** Ask before deleting an augmentation: the delete waits on the modal, not a browser dialog. */
  const handleDeleteAug = (a) => setPendingDelete({ kind: 'augmentation', item: a });

  // ---------- The confirmed delete ----------

  /** Run the confirmed delete once, ignoring a second tap while it runs, then close the modal. */
  const confirmDelete = async () => {
    if (!pendingDelete || deleting) return;
    const { kind, item } = pendingDelete;
    setDeleting(true);
    try {
      const ok =
        kind === 'synonym'
          ? await deleteKeywordSynonym(item.id)
          : await deleteKeywordAugmentation(item.id);
      if (ok) {
        toast({ title: 'Deleted', description: deleteCopy(pendingDelete).name });
        reload();
      }
    } finally {
      setDeleting(false);
      setPendingDelete(null);
    }
  };

  // ---------- Live tester ----------
  const testResult = useMemo(
    () => testKeywordMatrix(testInput, synonyms, augmentations),
    [testInput, synonyms, augmentations]
  );

  return (
    <Card>
      <CardHeading
        title="Keyword Matrix"
        actions={
          <Button variant="outline" size="sm" onClick={reload}>
            <RotateCcw className="h-3.5 w-3.5 mr-1.5" /> Reload
          </Button>
        }
      >
        The matrix collapses messy article wording into canonical concepts and adds a scene
        directive when a keyword appears. It is applied, case-insensitively, to the title and
        summary of whatever is being illustrated, by every generator: the AI cover from the review
        queue and the change feed, the Submit URLs preview slots, curated news images, and a set
        sample from this page.
      </CardHeading>
      <CardContent className="space-y-8">
        {/* What saving a change does stays in view (#1951). */}
        <p className="text-sm text-muted-foreground">
          Saved changes apply to the next generation; images already made keep the prompt they were
          made with (shown on each image in the gallery).
        </p>

        {/* Live tester */}
        <LiveTester testInput={testInput} setTestInput={setTestInput} testResult={testResult} />

        {/* Synonyms */}
        <section>
          <div className="mb-3">
            <SectionHeading title="Synonyms" className="text-base">
              Collapse raw tags into one canonical word.
            </SectionHeading>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-[200px_minmax(0,1fr)_auto_auto] gap-2 mb-3">
            <input
              type="text"
              value={synDraft.canonical}
              onChange={(e) => setSynDraft((d) => ({ ...d, canonical: e.target.value }))}
              aria-label="Canonical word"
              placeholder="Canonical (e.g., Database)"
              className="px-3 py-2 rounded-lg border border-border bg-card text-sm"
            />
            <input
              type="text"
              value={synDraft.patternsCsv}
              onChange={(e) => setSynDraft((d) => ({ ...d, patternsCsv: e.target.value }))}
              aria-label="Synonym patterns, comma-separated"
              placeholder="patterns, comma-separated (aurora, mysql, postgres)"
              className="px-3 py-2 rounded-lg border border-border bg-card text-sm"
            />
            <Button
              onClick={handleSaveSyn}
              size="sm"
              aria-label={synDraft.id ? 'Save synonym group' : 'Add synonym group'}
            >
              {synDraft.id ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
            </Button>
            <Button
              onClick={() => setSynDraft(BLANK_SYN)}
              variant="outline"
              size="sm"
              disabled={!synDraft.id && !synDraft.canonical}
            >
              Clear
            </Button>
          </div>

          <MatrixTable
            headers={
              <>
                <th className="text-left p-2">Canonical</th>
                <th className="text-left p-2">Patterns</th>
                <th className="text-right p-2 w-32">Actions</th>
              </>
            }
            colSpan={3}
            isEmpty={synonyms.length === 0}
            emptyText="No synonym groups yet. Until you add one, no concepts are collapsed."
          >
            {synonyms.map((s) => (
              <tr key={s.id} className={ROW_CLASS}>
                <td className="p-2 font-semibold">{s.canonical}</td>
                <td className="p-2 text-xs text-muted-foreground">{s.patterns.join(', ')}</td>
                <RowActions
                  className="p-2 text-right space-x-1"
                  onEdit={() => handleEditSyn(s)}
                  onDelete={() => handleDeleteSyn(s)}
                  deleteLabel={`Delete synonym group ${s.canonical}`}
                />
              </tr>
            ))}
          </MatrixTable>
        </section>

        {/* Augmentations */}
        <section>
          <div className="mb-3">
            <SectionHeading title="Scene Augmentations" className="text-base">
              Add a scene directive to the prompt when a keyword appears.
            </SectionHeading>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-[160px_minmax(0,1fr)_minmax(0,1.5fr)_auto] gap-2 mb-3">
            <input
              type="text"
              value={augDraft.label}
              onChange={(e) => setAugDraft((d) => ({ ...d, label: e.target.value }))}
              aria-label="Augmentation label"
              placeholder="Label (e.g., kiro)"
              className="px-3 py-2 rounded-lg border border-border bg-card text-sm"
            />
            <input
              type="text"
              value={augDraft.patternsCsv}
              onChange={(e) => setAugDraft((d) => ({ ...d, patternsCsv: e.target.value }))}
              aria-label="Augmentation patterns, comma-separated"
              placeholder="patterns (kiro, aws kiro)"
              className="px-3 py-2 rounded-lg border border-border bg-card text-sm"
            />
            <textarea
              value={augDraft.directive}
              onChange={(e) => setAugDraft((d) => ({ ...d, directive: e.target.value }))}
              aria-label="Scene directive"
              placeholder="Directive: Include the Kiro icon prominently..."
              rows={2}
              className="px-3 py-2 rounded-lg border border-border bg-card text-sm"
            />
            <div className="flex flex-col gap-1">
              <Button
                onClick={handleSaveAug}
                size="sm"
                aria-label={augDraft.id ? 'Save augmentation' : 'Add augmentation'}
              >
                {augDraft.id ? <Save className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
              </Button>
              <Button
                onClick={() => setAugDraft(BLANK_AUG)}
                variant="outline"
                size="sm"
                disabled={!augDraft.id && !augDraft.label}
              >
                Clear
              </Button>
            </div>
          </div>

          <MatrixTable
            headers={
              <>
                <th className="text-left p-2 w-32">Label</th>
                <th className="text-left p-2 w-1/4">Patterns</th>
                <th className="text-left p-2">Directive</th>
                <th className="text-right p-2 w-32">Actions</th>
              </>
            }
            colSpan={4}
            isEmpty={augmentations.length === 0}
            emptyText="No augmentations yet. Until you add one, no directives are added."
          >
            {augmentations.map((a) => (
              <tr key={a.id} className={ROW_CLASS}>
                <td className="p-2 font-semibold align-top">{a.label}</td>
                <td className="p-2 text-xs text-muted-foreground align-top">
                  {a.patterns.join(', ')}
                </td>
                <td className="p-2 text-xs align-top">{a.directive}</td>
                <RowActions
                  className="p-2 text-right space-x-1 align-top"
                  onEdit={() => handleEditAug(a)}
                  onDelete={() => handleDeleteAug(a)}
                  deleteLabel={`Delete augmentation ${a.label}`}
                />
              </tr>
            ))}
          </MatrixTable>
        </section>
      </CardContent>

      <ConfirmModal
        open={pendingDelete !== null}
        title={pendingDelete ? deleteCopy(pendingDelete).title : ''}
        description="This applies to the next generation; images already made keep the prompt they were made with."
        confirmLabel="Delete"
        busy={deleting}
        busyLabel="Deleting…"
        onConfirm={confirmDelete}
        onCancel={() => setPendingDelete(null)}
      />
    </Card>
  );
}
