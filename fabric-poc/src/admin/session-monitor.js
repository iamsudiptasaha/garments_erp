import React, { useEffect, useRef, useState } from 'react';
import { Monitor, Smartphone, Tablet, Globe, RefreshCw } from 'lucide-react';
import { getAccessClient } from '../access/client.js';
import { RecordPageHeading } from '../fabric/record-page.js';
import { GridSearch, useGridSearch } from '../fabric/grid-toolbar.js';
import '../fabric/styles.css';
import '../admin/styles.css';
import './session-monitor.css';
const deviceNames = {
  computer: 'Computer',
  mobile: 'Mobile',
  tablet: 'Tablet',
  browser: 'Unidentified device',
};
const icons = {
  computer: Monitor,
  mobile: Smartphone,
  tablet: Tablet,
  browser: Globe,
};
const format = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kolkata',
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
const time = (value) =>
  value
    ? React.createElement('time', { dateTime: new Date(value).toISOString() }, format.format(value))
    : 'Not recorded';
const plural = (n) => `${n} session${n === 1 ? '' : 's'}`;
function Confirmation({ target, onConfirm, onClose }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current.showModal();
  }, []);
  const current = target.sessions.some((s) => s.current);
  return React.createElement(
    'dialog',
    {
      ref,
      className: 'fabric-dialog sm-confirm',
      'aria-labelledby': 'revoke-title',
      onClose,
    },
    React.createElement('p', { className: 'eyebrow' }, 'REVIEW SESSION REVOCATION'),
    React.createElement(
      'h1',
      { id: 'revoke-title' },
      target.all ? 'Revoke all sessions?' : 'Revoke this session?',
    ),
    React.createElement(
      'p',
      null,
      React.createElement('strong', null, target.employee.name),
      ' · ',
      target.employee.code,
    ),
    React.createElement(
      'ul',
      null,
      target.sessions.map((s) =>
        React.createElement(
          'li',
          { key: s.id },
          deviceNames[s.type],
          ' · ',
          s.os,
          ' · ',
          s.browser,
          s.current ? ' · This device' : '',
        ),
      ),
    ),
    React.createElement(
      'p',
      null,
      target.all
        ? `All ${plural(target.sessions.length)} for this employee will lose access.`
        : 'Only this session will lose access. Other sessions are unaffected.',
    ),
    current &&
      React.createElement(
        'p',
        { className: 'sm-warning' },
        'Includes This device. You will lose access here too.',
      ),
    React.createElement(
      'form',
      {
        method: 'dialog',
        className: 'editor-actions',
      },
      React.createElement(
        'button',
        {
          autoFocus: true,
          value: 'cancel',
        },
        'Cancel',
      ),
      React.createElement(
        'button',
        {
          className: 'sm-danger',
          value: 'confirm',
          onClick: () => onConfirm(target.sessions),
        },
        'Confirm revocation',
      ),
    ),
  );
}
export function SessionMonitor() {
  const client = getAccessClient();
  const [sessions, setSessions] = useState([]);
  const [employees, setEmployees] = useState([]);
  const [canRevoke, setCanRevoke] = useState(false);
  const [snapshotTime, setSnapshotTime] = useState(Date.now());
  const recent = (s) => s.status === 'valid' && s.active && snapshotTime - s.active <= 15 * 60000;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  async function refresh() {
    setBusy(true);
    setError('');
    try {
      const { data, error } = await client.rpc('erp_session_monitor');
      if (error) throw error;
      setEmployees(data.employees);
      setSessions(
        data.sessions.map((s) => ({
          ...s,
          login: Date.parse(s.login),
          active: s.active ? Date.parse(s.active) : null,
        })),
      );
      setCanRevoke(data.can_revoke);
      setSnapshotTime(Date.parse(data.now));
      setUpdated(format.format(new Date(data.now)) + ' IST');
    } catch (e) {
      setError(e.message);
      setSessions([]);
      setEmployees([]);
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    void refresh();
  }, []);
  const [search, setSearch] = useState('');
  const query = useGridSearch(search).trim().toLowerCase();
  const [status, setStatus] = useState('valid');
  const [device, setDevice] = useState('all');
  const [target, setTarget] = useState(null);
  const [notice, setNotice] = useState(
    'Showing valid sessions. Expired and revoked sessions are hidden.',
  );
  const [updated, setUpdated] = useState('—');
  const valid = sessions.filter((s) => s.status === 'valid');
  const filtered = sessions.filter((s) => {
    const e = employees.find((e) => e.id === s.employee);
    return (
      (status === 'all' || (status === 'recent' ? recent(s) : s.status === status)) &&
      (device === 'all' || s.type === device) &&
      `${e.name} ${e.code} ${e.role} ${deviceNames[s.type]} ${s.os} ${s.browser} ${s.ip}`
        .toLowerCase()
        .includes(query)
    );
  });
  const groups = employees
    .map((employee) => ({
      employee,
      rows: filtered.filter((s) => s.employee === employee.id),
    }))
    .filter((g) => g.rows.length);
  async function revoke() {
    setBusy(true);
    setError('');
    const chosen = target;
    setTarget(null);
    try {
      const { data, error } = await client.rpc('erp_revoke_sessions', {
        p_user_id: chosen.employee.id,
        p_session_id: chosen.all ? null : chosen.sessions[0].id,
      });
      if (error) throw error;
      setNotice(`${plural(data)} revoked.`);
      if (chosen.sessions.some((s) => s.current)) {
        await client.auth.signOut({ scope: 'local' });
        location.assign('/access.html');
      } else await refresh();
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy(false);
    }
  }
  return React.createElement(
    'section',
    {
      className: 'sm-page',
      'aria-busy': busy,
    },
    React.createElement(RecordPageHeading, {
      eyebrow: 'ADMINISTRATION',
      title: 'Session Monitor',
      description: 'Review employee sessions and revoke access by device.',
    }),
    React.createElement(
      'div',
      { className: 'sm-summary' },
      React.createElement(
        'div',
        null,
        React.createElement('strong', null, new Set(valid.map((s) => s.employee)).size),
        React.createElement('span', null, 'Logged-in users'),
      ),
      React.createElement(
        'div',
        null,
        React.createElement('strong', null, valid.length),
        React.createElement('span', null, 'Valid sessions'),
      ),
      React.createElement(
        'div',
        null,
        React.createElement('strong', null, valid.filter(recent).length),
        React.createElement(
          'span',
          null,
          'Recently active ',
          React.createElement('small', null, 'within 15 min'),
        ),
      ),
    ),
    React.createElement(
      'div',
      { className: 'sm-toolbar' },
      React.createElement(
        'label',
        { className: 'sm-search' },
        React.createElement('span', null, 'Search sessions'),
        React.createElement(GridSearch, {
          sheet: false,
          label: 'Search sessions',
          placeholder: 'Employee, device, browser or IP',
          value: search,
          onChange: setSearch,
        }),
      ),
      React.createElement(
        'label',
        null,
        React.createElement('span', { id: 'sm-status-label' }, 'Status'),
        React.createElement(
          'select',
          {
            'aria-labelledby': 'sm-status-label',
            value: status,
            onChange: (e) => setStatus(e.target.value),
          },
          React.createElement('option', { value: 'valid' }, 'Valid'),
          React.createElement('option', { value: 'recent' }, 'Recently active'),
          React.createElement('option', { value: 'all' }, 'All statuses'),
          React.createElement('option', { value: 'expired' }, 'Expired'),
          React.createElement('option', { value: 'revoked' }, 'Revoked'),
          React.createElement('option', { value: 'ended' }, 'Signed out'),
          React.createElement('option', { value: 'restricted' }, 'Setup / access restricted'),
        ),
      ),
      React.createElement(
        'label',
        null,
        React.createElement('span', { id: 'sm-device-label' }, 'Device'),
        React.createElement(
          'select',
          {
            'aria-labelledby': 'sm-device-label',
            value: device,
            onChange: (e) => setDevice(e.target.value),
          },
          React.createElement('option', { value: 'all' }, 'All devices'),
          Object.entries(deviceNames).map(([key, name]) =>
            React.createElement(
              'option',
              {
                key,
                value: key,
              },
              name,
            ),
          ),
        ),
      ),
      React.createElement(
        'button',
        {
          className: 'sm-refresh',
          disabled: busy,
          onClick: refresh,
        },
        React.createElement(RefreshCw, {
          size: 15,
          'aria-hidden': 'true',
        }),
        'Refresh',
      ),
    ),
    React.createElement(
      'div',
      { className: 'sm-result' },
      React.createElement('span', null, groups.length, ' employees · ', plural(filtered.length)),
      React.createElement('span', null, 'Last refreshed ', updated),
    ),
    React.createElement(
      'p',
      { className: 'sm-note' },
      'All times IST · Last-known activity does not mean online now. Summary counts cover all employees.',
    ),
    React.createElement(
      'div',
      { className: 'sm-groups' },
      groups.map(({ employee, rows }) => {
        const allValid = sessions.filter((s) => s.employee === employee.id && s.revocable);
        return React.createElement(
          'section',
          {
            className: 'sm-group',
            key: employee.id,
          },
          React.createElement(
            'header',
            { className: 'sm-employee' },
            React.createElement(
              'div',
              null,
              React.createElement('h2', null, employee.name),
              React.createElement(
                'p',
                null,
                employee.code,
                ' · ',
                employee.role,
                ' ',
                React.createElement(
                  'span',
                  null,
                  '· ',
                  plural(valid.filter((s) => s.employee === employee.id).length),
                  ' valid',
                ),
              ),
            ),
            React.createElement(
              'button',
              {
                disabled: busy || !canRevoke || !allValid.length,
                'aria-label': `Revoke all sessions for ${employee.name}`,
                onClick: () =>
                  setTarget({
                    employee,
                    sessions: allValid,
                    all: true,
                  }),
              },
              'Revoke all sessions',
            ),
          ),
          React.createElement(
            'div',
            {
              className: 'sm-column-head',
              'aria-hidden': 'true',
            },
            React.createElement('span', null, 'Device / browser'),
            React.createElement('span', null, 'Logged-in since'),
            React.createElement('span', null, 'Last-known active'),
            React.createElement('span', null, 'Last-known IP'),
            React.createElement('span', null, 'Status'),
            React.createElement('span', null, 'Action'),
          ),
          React.createElement(
            'ul',
            { className: 'sm-session-list' },
            rows.map((s) => {
              const Icon = icons[s.type];
              return React.createElement(
                'li',
                {
                  className: 'sm-session',
                  key: s.id,
                },
                React.createElement(
                  'div',
                  { className: 'sm-device' },
                  React.createElement(Icon, {
                    size: 21,
                    strokeWidth: 1.7,
                    'aria-hidden': 'true',
                  }),
                  React.createElement(
                    'div',
                    null,
                    React.createElement(
                      'strong',
                      null,
                      deviceNames[s.type],
                      s.current &&
                        React.createElement('span', { className: 'sm-this' }, 'This device'),
                    ),
                    React.createElement(
                      'p',
                      null,
                      React.createElement(Globe, {
                        size: 12,
                        'aria-hidden': 'true',
                      }),
                      s.os,
                      ' · ',
                      s.browser,
                    ),
                  ),
                ),
                React.createElement(
                  'div',
                  { className: 'sm-field' },
                  React.createElement('span', { className: 'sm-mobile-label' }, 'Logged-in since'),
                  time(s.login),
                ),
                React.createElement(
                  'div',
                  { className: 'sm-field' },
                  React.createElement(
                    'span',
                    { className: 'sm-mobile-label' },
                    'Last-known active',
                  ),
                  time(s.active),
                  React.createElement(
                    'small',
                    null,
                    s.active
                      ? `${Math.max(0, Math.round((snapshotTime - s.active) / 6e4))} min ago`
                      : 'Before activity tracking or no observed use',
                  ),
                ),
                React.createElement(
                  'div',
                  { className: 'sm-field sm-ip' },
                  React.createElement('span', { className: 'sm-mobile-label' }, 'Last-known IP'),
                  s.ip,
                ),
                React.createElement(
                  'div',
                  { className: 'sm-status-cell' },
                  React.createElement(
                    'span',
                    { className: `sm-status sm-${s.status}` },
                    s.status === 'valid'
                      ? 'Valid'
                      : s.status === 'expired'
                        ? 'Expired'
                        : s.status === 'revoked'
                          ? 'Revoked'
                          : s.status === 'restricted'
                            ? 'Access restricted'
                            : 'Signed out',
                  ),
                  recent(s) && React.createElement('small', null, 'Recently active'),
                ),
                React.createElement(
                  'button',
                  {
                    className: 'sm-row-action',
                    disabled: busy || !canRevoke || !s.revocable,
                    'aria-label': `Revoke ${employee.name} ${s.id} ${deviceNames[s.type]} session`,
                    onClick: () =>
                      setTarget({
                        employee,
                        sessions: [s],
                        all: false,
                      }),
                  },
                  s.revocable ? 'Revoke' : '—',
                ),
              );
            }),
          ),
        );
      }),
    ),
    !groups.length &&
      React.createElement(
        'div',
        { className: 'empty-state' },
        React.createElement('h2', null, 'No matching sessions'),
        React.createElement('p', null, 'Try another search, status or device filter.'),
        React.createElement(
          'button',
          {
            onClick: () => {
              setSearch('');
              setStatus('valid');
              setDevice('all');
            },
          },
          'Clear filters',
        ),
      ),
    React.createElement(
      'p',
      { className: 'sm-note' },
      'Device category, OS and browser are best-effort browser metadata. Exact model and device name may be unavailable. IP is last observed by the authentication service. Activity is observed ERP use, recorded at most every five minutes.',
    ),
    React.createElement(
      'p',
      {
        className: 'sm-notice',
        role: 'status',
      },
      notice,
    ),
    error && React.createElement('p', { role: 'alert' }, error),
    target &&
      React.createElement(Confirmation, {
        target,
        onConfirm: revoke,
        onClose: () => setTarget(null),
      }),
  );
}
