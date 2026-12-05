import { lazy, Suspense } from 'react';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { FileText, Puzzle, Settings, LayoutDashboard } from 'lucide-react';
import { SaveBar } from './SaveBar';
import { ContentTab } from './ContentTab';
import { ModulesTab } from './ModulesTab';
import { MetadataTab } from './MetadataTab';
import { BoardTab } from './BoardTab';
import { useEditor } from '../context/EditorContext';

// Lazy-load the preview panel — ReactMarkdown + InlineModules are heavy and
// only needed once the editor is open.
const PreviewPanel = lazy(() =>
  import('./PreviewPanel').then((m) => ({ default: m.PreviewPanel }))
);

// The editor and its preview. From 1024px up they are two columns, the
// preview on the right. Below that the preview used to be hidden, so a phone
// or a narrow window had no preview and no diff at all (#2064); now it sits
// under the editor in a box of its own height, and each part scrolls on its
// own.
const EDITOR_BODY = 'flex flex-1 flex-col overflow-hidden lg:flex-row';
const PREVIEW_PANE =
  'flex h-[45vh] shrink-0 flex-col overflow-hidden border-t border-border lg:h-auto lg:w-80 lg:border-l lg:border-t-0 xl:w-96';

// A tab's button. On a phone it has less padding and no icon: with both, the
// four did not fit in one line, and Board was off the side of the screen.
const TAB =
  'h-8 px-2 text-xs data-[state=active]:bg-muted data-[state=active]:text-foreground data-[state=active]:shadow-none rounded-md sm:px-3';
const TAB_ICON = 'mr-1.5 hidden h-3.5 w-3.5 sm:inline';

export function EditorLayout({ navigate }) {
  const { loading, loadError, activeTab, setActiveTab } = useEditor();

  if (loading) {
    return (
      <div className="flex items-center justify-center h-screen text-muted-foreground text-sm">
        Loading…
      </div>
    );
  }

  if (loadError) {
    return (
      <div className="flex items-center justify-center h-screen">
        <div className="text-center space-y-2 max-w-md px-4">
          <p className="text-destructive font-medium">Failed to load document</p>
          <p className="text-sm text-muted-foreground">{loadError}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col h-screen overflow-hidden bg-background">
      {/* Sticky top bar */}
      <SaveBar navigate={navigate} />

      {/* Two columns from 1024px up; below that the preview sits under the editor */}
      <div className={EDITOR_BODY}>
        {/* Left (or top): tabbed editor panel */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          <Tabs value={activeTab} onValueChange={setActiveTab} className="h-full flex flex-col">
            <div className="sticky top-0 z-10 bg-background border-b border-border px-4 pt-3 pb-0">
              <TabsList className="w-full justify-start h-9 bg-transparent p-0 gap-1">
                <TabsTrigger value="content" className={TAB}>
                  <FileText className={TAB_ICON} />
                  Content
                </TabsTrigger>
                <TabsTrigger value="modules" className={TAB}>
                  <Puzzle className={TAB_ICON} />
                  Modules
                </TabsTrigger>
                <TabsTrigger value="metadata" className={TAB}>
                  <Settings className={TAB_ICON} />
                  Metadata
                </TabsTrigger>
                <TabsTrigger value="board" className={TAB}>
                  <LayoutDashboard className={TAB_ICON} />
                  Board
                </TabsTrigger>
              </TabsList>
            </div>

            <TabsContent value="content" className="flex-1 p-4 mt-0">
              <ContentTab />
            </TabsContent>
            <TabsContent value="modules" className="flex-1 p-4 mt-0">
              <ModulesTab />
            </TabsContent>
            <TabsContent value="metadata" className="flex-1 p-4 mt-0">
              <MetadataTab />
            </TabsContent>
            <TabsContent value="board" className="flex-1 p-4 mt-0">
              <BoardTab />
            </TabsContent>
          </Tabs>
        </div>

        {/* Right (or below): persistent preview panel (lazy-loaded) */}
        <section aria-label="Preview" className={PREVIEW_PANE}>
          <Suspense
            fallback={
              <div className="flex items-center justify-center h-full text-muted-foreground text-xs">
                Loading preview…
              </div>
            }
          >
            <PreviewPanel />
          </Suspense>
        </section>
      </div>
    </div>
  );
}
