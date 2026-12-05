import { GridSearch, useGridSearch } from '../fabric/grid-toolbar.js';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ProductionStudio, type PortalBoardOptions } from './studio';
import { portalTasks, savePortalTasks } from './portal-data';
import styles from './studio.css?inline';
import type { Task } from './model';
import { StartProduction, type ItemLockConfirmation } from './start-production';
import { followWorkspaceLink } from '../access/workspace-routes.js';

// Keep isolated component styles, using the portal palette in portal/floor modes.
const portalPalette: Record<string, string> = {
  '#7862da': '#357fb7',
  '#6c54ca': '#286c9e',
  '#9d89ed': '#7bbcf1',
  '#f1effa': '#edf5fd',
  '#ede4ff': '#e0effd',
  '#8b75dc': '#357fb7',
  '#343746': '#243e53',
  '#9295a5': '#7a90a3',
  '#e9eaf0': '#dce6f0',
  '#f5f5f9': '#edf4fb',
  '#ecebf2': '#dbe6f1',
  '#fcfcfe': '#f8fbfe',
};
const portalStyles = styles
  .replaceAll(':root', ':host')
  .replace(/#[0-9a-f]{6}(?:[0-9a-f]{2})?\b/gi, (color) => {
    const base = color.slice(0, 7).toLowerCase();
    const r = parseInt(base.slice(1, 3), 16),
      g = parseInt(base.slice(3, 5), 16),
      b = parseInt(base.slice(5, 7), 16);
    // Recolour violet surfaces and accents, preserving semantic red/amber/green.
    const blue =
      b > r && r > g && b - g > 12
        ? g > 220
          ? '#edf5fd'
          : g > 180
            ? '#d1e8fa'
            : g > 130
              ? '#7a90a3'
              : '#357fb7'
        : base;
    return (portalPalette[base] || blue) + color.slice(7);
  });
type Props = {
  data: Parameters<typeof portalTasks>[0];
  actor: string;
  mode: 'board' | 'update' | 'floor';
  canEdit: boolean;
  itemScoped?: boolean;
  canCreate?: boolean;
  onCreate?: (data: Parameters<typeof portalTasks>[0]) => void;
  onSave: (data: Parameters<typeof portalTasks>[0]) => void;
  live?: boolean;
  preferenceClient?: PortalBoardOptions['preferenceClient'];
  liveTasks?: Task[];
  onImage?: (id: string) => Promise<string>;
  onLoadPart?: (id: string) => Promise<Task>;
  onOpenItem?: (id: string) => void;
  onCommit?: (before: Task[], after: Task[]) => Promise<Task[]>;
  remote?: PortalBoardOptions['remote'];
  onOpenFloor?: (url: string) => void;
  onSearchParts?: (search: string) => Promise<Props['data']>;
  onStart?: (part: string, employee: string, lock?: ItemLockConfirmation) => Promise<void>;
};
export function PortalTaskBoard({
  data,
  actor,
  mode,
  canEdit,
  itemScoped,
  canCreate = false,
  onCreate,
  onSave,
  live,
  preferenceClient,
  liveTasks,
  onCommit,
  onStart,
  onOpenFloor,
  onImage,
  onLoadPart,
  onOpenItem,
  remote,
  onSearchParts,
}: Props) {
  const [starting, setStarting] = useState(false);
  const [taskSearch, setTaskSearch] = useState('');
  const taskQuery = useGridSearch(taskSearch);
  const queryHandler = useRef(remote?.onQuery);
  queryHandler.current = remote?.onQuery;
  useEffect(() => {
    if (mode === 'update') queryHandler.current?.({ search: taskQuery, filters: [], sorting: [] });
  }, [mode, taskQuery]);
  const [generation, setGeneration] = useState(0);
  const host = useRef<HTMLDivElement>(null);
  const [shadow, setShadow] = useState<ShadowRoot | null>(null);
  useLayoutEffect(() => {
    if (host.current)
      setShadow(host.current.shadowRoot || host.current.attachShadow({ mode: 'open' }));
  }, []);
  const portal: PortalBoardOptions = {
    tasks: live
      ? (liveTasks || []).map((t) => ({
          ...t,
          resolveImage:
            t.imageAttachmentId && onImage ? () => onImage(t.imageAttachmentId!) : undefined,
        }))
      : portalTasks(data),
    live,
    preferenceClient,
    onCommit,
    onLoadPart,
    onOpenItem,
    remote,
    actor,
    mode,
    canEdit,
    itemScoped,
    onSave: (tasks) => onSave(savePortalTasks(data, tasks)),
  };
  const floorUrl = `/fabric.html?${live ? 'live=1&' : ''}floor=1&task=${encodeURIComponent(portal.tasks.find((t) => t.currentJobId)?.productionId || portal.tasks.find((t) => t.currentJobId)?.id || '')}#productionUpdateTaskStatus`;
  return (
    <div ref={host} data-production-workspace="true">
      {shadow &&
        createPortal(
          <>
            <style>
              {portalStyles}
              {`
      :host {display:block; min-width:0; font-family:Inter,system-ui,sans-serif;}
      .studio-shell {grid-template-columns:minmax(0,1fr);height:calc(100dvh - 135px);min-height:620px;}
      .studio-sidebar,.topbar {display:none;}
      .page-heading {padding-top:24px;}
      .operator-page {min-height:0;}
      .operator-page-main {padding-top:20px;}
      .operator-nav {display:none;}
      .operator-page,.handover-form,.operator-field,.operator-context strong,
      .operator-intro h2,.operator-step h3,.size-entry-grid strong,
      .size-entry-grid input,.operator-field select,.operator-field textarea,
      .operator-design__single-value,.operator-design__input-container,
      .operator-design__input-container input,.operator-design__option,
      .variant-entry header strong {color:#243e53;}
      .operator-intro p,.operator-step p,.operator-context span,
      .operator-context small,.operator-step > span,.operator-submit p,
      .variant-entry header span,.size-entry-grid small,
      .operator-page-label span,.handover-form .eyebrow,
      .operator-design__placeholder {color:#6c8598;}
      .operator-page {background:#f8fbfe;}
      .operator-context,.variant-entry header {background:#edf4fb;border-color:#dce6f0;}
      .handover-form,.variant-entry,.operator-submit,
      .operator-field select,.operator-field textarea,.size-entry-grid input,
      .operator-design__control {border-color:#dce6f0;}
      .operator-icon,.operator-step > b {color:#357fb7;background:#e7f2fd;}
      .size-entry-grid input:focus {outline-color:#7bbcf1;border-color:#357fb7;}
      .operator-design__option--is-selected {color:#fff;background:#357fb7;}
      .operator-design__option--is-focused {background:#edf5fd;}

      .studio-modal {max-height:90dvh;}
      .task-drawer .fabric-line {padding:16px;background:#f1f6fb;border:1px solid #dce6f0;border-radius:10px;}
      .task-drawer .fabric-fields {display:grid;grid-template-columns:repeat(auto-fit,minmax(min(210px,100%),1fr));gap:12px;}
      .task-drawer .fabric-fields dt {font-size:11px;color:#728a9d;}
      .task-drawer .fabric-fields dd {margin:4px 0 0;font-size:12px;color:#243e53;overflow-wrap:anywhere;}
      .task-drawer .fabric-line h3 {font-size:17px;margin:0 0 16px;}
      .task-drawer .primary {background:#357fb7;color:#fff;}
      .task-drawer .primary:hover {background:#286c9e;}
      .task-drawer .form-error {color:#ad4f43;background:#fff0ed;padding:10px;}

      /* The detail record uses exact ERP text/status tokens, rather than the
         legacy Studio violet-to-blue approximation. */
      .task-drawer,.drawer-heading h2,.drawer-heading p,.detail-fields > label > span,
      .detail-fields .cell-editor,.detail-subtitle,.detail-accordion > summary {color:#243e53;}
      .detail-fields > label,.drawer-section-label,.task-drawer .fine-print {color:#728a9d;}
      .drawer-tabs button.active {color:#357fb7;border-color:#357fb7;}
      .task-drawer .status-pill {--tone:#226b9b!important;background:#dcedfc;}
      .task-drawer .status-pill[data-status="In process"] {--tone:#226b9b!important;background:#dcedfc;}
      .task-drawer .status-pill[data-status="Complete"] {--tone:#33724f!important;background:#e5f3ea;}
      .task-drawer .status-pill[data-status="Redo"],.task-drawer .status-pill[data-status="Disputed"] {--tone:#a35237!important;background:#fff0e9;}

    `}
            </style>
            {mode === 'board' && canCreate && (
              <div style={{ textAlign: 'right', padding: '10px 20px' }}>
                <button className="primary-button" onClick={() => setStarting(true)}>
                  + Start production
                </button>
              </div>
            )}
            {starting && (
              <StartProduction
                data={data}
                onSearchParts={onSearchParts}
                onStart={
                  onStart
                    ? async (part, employee, lock) => {
                        await onStart(part, employee, lock);
                        setStarting(false);
                        setGeneration((v) => v + 1);
                      }
                    : undefined
                }
                onClose={() => setStarting(false)}
                onSave={(next) => {
                  if (!canCreate || !onCreate) return;
                  onCreate(next);
                  setStarting(false);
                  setGeneration((v) => v + 1);
                }}
              />
            )}
            {mode === 'update' && !itemScoped && (
              <div style={{ textAlign: 'right', padding: '10px 20px' }}>
                <a
                  href={floorUrl}
                  onClick={(event) =>
                    followWorkspaceLink(event, onOpenFloor && (() => onOpenFloor(floorUrl)))
                  }
                >
                  Open standalone floor form ↗
                </a>
              </div>
            )}
            {remote && mode === 'update' && (
              <GridSearch
                label="Find production task"
                value={taskSearch}
                onChange={setTaskSearch}
              />
            )}
            {remote && (
              <div className="fabric-actions" aria-label="Production pages">
                <span role="status">
                  {remote.total} matching Item Parts ·{' '}
                  {remote.offset + (portal.tasks.length ? 1 : 0)}–
                  {remote.offset + portal.tasks.length}. Groups apply to this page.
                </span>
                <button
                  disabled={remote.busy || remote.offset === 0}
                  onClick={() => remote.onPage(Math.max(0, remote.offset - 50))}
                >
                  Previous
                </button>
                <button
                  disabled={remote.busy || !remote.hasNext}
                  onClick={() => remote.onPage(remote.offset + 50)}
                >
                  Next
                </button>
              </div>
            )}
            <ProductionStudio key={`${actor}:${mode}:${generation}`} portal={portal} />
          </>,
          shadow,
        )}
    </div>
  );
}
