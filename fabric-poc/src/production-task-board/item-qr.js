import React, { useEffect, useState } from 'react';
import { ProductionItemEditor } from './item-editor.js';
import { PortalTaskBoard } from './portal';
import { productionTasks } from './live.js';
import './item-qr.css';
const h = React.createElement;

// Authentication is handled exclusively by the shared WorkspaceGate.
export function ItemQRRouteGate({ children }) {
  if (/^[1-9][0-9]*$/.test(new URLSearchParams(location.search).get('qrItem') || ''))
    return children;
  return h(
    'main',
    { className: 'fabric-main' },
    h('h1', null, 'Item unavailable'),
    h('p', { role: 'alert' }, 'Invalid Item URL. Check the scanned link.'),
  );
}

export function ItemQRLanding({
  itemId,
  actor,
  data,
  can,
  error,
  ready,
  onRetry,
  onCommit,
  production,
}) {
  const [screen, setScreen] = useState(() =>
    location.hash === '#productionUpdateTaskStatus'
      ? 'tasks'
      : location.hash === '#itemActions'
        ? 'landing'
        : 'view',
  );
  useEffect(() => {
    const sync = () =>
      setScreen(
        location.hash === '#productionUpdateTaskStatus'
          ? 'tasks'
          : location.hash === '#itemActions'
            ? 'landing'
            : 'view',
      );
    window.addEventListener('hashchange', sync);
    window.addEventListener('popstate', sync);
    return () => {
      window.removeEventListener('hashchange', sync);
      window.removeEventListener('popstate', sync);
    };
  }, []);
  const open = (screen) => {
    location.hash =
      screen === 'tasks'
        ? 'productionUpdateTaskStatus'
        : screen === 'view'
          ? 'itemView'
          : 'itemActions';
    setScreen(screen);
  };
  if (error || !ready)
    return h(
      'section',
      null,
      h('p', { role: error ? 'alert' : 'status' }, error || 'Loading Item…'),
      error && h('button', { onClick: onRetry }, 'Retry'),
    );
  const item = data.item.find((row) => row.id === itemId);
  if (!item)
    return h(
      'section',
      { role: 'alert' },
      h('h1', null, 'Item unavailable'),
      h('p', null, 'Check the scanned Item link or ask your supervisor.'),
    );
  return h(
    'section',
    { className: 'item-qr-page' },
    h(
      'header',
      null,
      h('p', { className: 'eyebrow' }, 'PRODUCTION / ITEM'),
      h('h1', null, item.style_code),
      h('p', null, item.product_description || 'Item'),
      h('small', null, 'Item ID: ' + item.id),
    ),
    h(
      'nav',
      { 'aria-label': 'Item actions' },
      screen !== 'landing' && h('button', { onClick: () => open('landing') }, 'Back to Item'),
      h(
        'button',
        { disabled: !can('view', 'productionItems'), onClick: () => open('view') },
        'View Item',
      ),
      h(
        'button',
        { disabled: !can('view', 'productionJobs'), onClick: () => open('tasks') },
        'Update Tasks',
      ),
    ),
    screen === 'view' &&
      can('view', 'productionItems') &&
      h(ProductionItemEditor, {
        key: item.id,
        id: item.id,
        data,
        readOnly: true,
        canEditFiles: false,
        returnLabel: 'Back to Item',
        onClose: () => open('landing'),
      }),
    screen === 'tasks' &&
      can('view', 'productionJobs') &&
      h(PortalTaskBoard, {
        data,
        actor,
        mode: 'update',
        live: true,
        canEdit: can('edit', 'productionJobs'),
        liveTasks: productionTasks(data),
        onCommit,
        onImage: production.image,
        onOpenItem: can('view', 'productionItems') ? () => open('view') : undefined,
        itemScoped: true,
      }),
  );
}
