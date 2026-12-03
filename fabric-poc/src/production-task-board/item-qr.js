import React, { useEffect, useState } from 'react';
import { getAccessClient } from '../access/client.js';
import { ProductionItemEditor } from './item-editor.js';
import { PortalTaskBoard } from './portal';
import { productionTasks } from './live.js';
import './item-qr.css';
const h = React.createElement;

// This gate runs before App starts loading any business records.
export function ItemQRSessionGate({ children }) {
  const [status, setStatus] = useState(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let active = true;
    let timer;
    if (!/^[1-9][0-9]*$/.test(new URLSearchParams(location.search).get('qrItem') || '')) {
      setError('Invalid Item URL. Check the scanned link.');
      return;
    }
    const client = getAccessClient();
    async function check() {
      try {
        const { data, error } = await client.rpc('erp_bind_qr_session');
        if (!active) return;
        if (error) throw error;
        if (!data?.ready) {
          const returnTo = location.pathname + location.search + location.hash;
          location.replace('/access.html?fresh=1&returnTo=' + encodeURIComponent(returnTo));
          return;
        }
        setStatus(data);
        clearTimeout(timer);
        timer = setTimeout(
          () => void check(),
          Math.max(1, Math.min(60000, Date.parse(data.expiresAt) - Date.now())),
        );
      } catch (cause) {
        if (active) {
          setStatus(null);
          setError(cause.message);
        }
      }
    }
    void check();
    const focus = () => void check();
    window.addEventListener('focus', focus);
    return () => {
      active = false;
      clearTimeout(timer);
      window.removeEventListener('focus', focus);
    };
  }, []);
  if (error)
    return h(
      'main',
      { className: 'fabric-main' },
      h('h1', null, 'QR access unavailable'),
      h('p', { role: 'alert' }, error),
      h('a', { href: location.href }, 'Retry'),
    );
  return status
    ? children
    : h('main', { className: 'fabric-main', role: 'status' }, 'Checking daily QR access…');
}

export function ItemQRLanding({ itemId, data, can, error, ready, onRetry, onCommit, production }) {
  const [screen, setScreen] = useState(() =>
    location.hash === '#productionUpdateTaskStatus'
      ? 'tasks'
      : location.hash === '#itemView'
        ? 'view'
        : 'landing',
  );
  useEffect(() => {
    const sync = () =>
      setScreen(
        location.hash === '#productionUpdateTaskStatus'
          ? 'tasks'
          : location.hash === '#itemView'
            ? 'view'
            : 'landing',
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
      screen === 'tasks' ? 'productionUpdateTaskStatus' : screen === 'view' ? 'itemView' : '';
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
        actor: data._qr?.employeeId,
        mode: 'update',
        live: true,
        canEdit: can('edit', 'productionJobs'),
        liveTasks: productionTasks(data),
        onCommit,
        onImage: production.image,
        onOpenItem: can('view', 'productionItems') ? () => open('view') : undefined,
        authenticatedEmployee: data._qr?.employeeLabel,
        itemScoped: true,
      }),
  );
}
