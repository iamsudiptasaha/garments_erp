import { useEffect, useRef, useState } from 'react';
import Select from 'react-select';
import { startPortalProduction } from './portal-data';

export type ItemLockConfirmation = {
  confirm_structure_lock: true;
  expected_structure_revision: string;
};
type Props = {
  data: Parameters<typeof startPortalProduction>[0];
  onSave: (data: Props['data']) => void;
  onClose: () => void;
  onSearchParts?: (search: string) => Promise<Props['data']>;
  onStart?: (part: string, employee: string, lock?: ItemLockConfirmation) => Promise<void>;
};
export function StartProduction({
  data: initialData,
  onSave,
  onClose,
  onStart,
  onSearchParts,
}: Props) {
  const [data, setData] = useState(initialData);
  const [search, setSearch] = useState('');
  useEffect(() => {
    if (!onSearchParts) return;
    let current = true;
    const timer = setTimeout(() => {
      void onSearchParts(search)
        .then((result) => {
          if (current) setData({ ...initialData, ...result });
        })
        .catch((cause) => {
          if (current) setError(cause.message);
        });
    }, 250);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [search, onSearchParts]);
  const dialog = useRef<HTMLDialogElement>(null);
  const [part, setPart] = useState('');
  const [employee, setEmployee] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [lockConfirmed, setLockConfirmed] = useState(false);
  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  const stage = [...data.stage].sort((a, b) => a.sort_order - b.sort_order)[0];
  const selectedItem = data.item.find(
    (item) => item.id === data.item_part.find((row) => row.id === part)?.item_id,
  );
  const lockRequired = !!onStart && !!stage?.locks_item_structure && !selectedItem?.is_locked;
  const options = data.item_part
    .filter(
      (p) =>
        !(data.production || []).some((r) => r.item_part_id === p.id) &&
        !data.job.some((j) => j.item_part_id === p.id),
    )
    .map((p) => ({
      value: p.id,
      label: `${data.item.find((i) => i.id === p.item_id)?.style_code || 'Item'} / ${data.part_list.find((n) => n.id === p.part_list_id)?.part || 'Part'} · all Variants`,
    }));
  return (
    <dialog
      ref={dialog}
      className="studio-modal"
      onCancel={onClose}
      aria-labelledby="start-production-title"
      style={{ width: 'min(540px,94vw)', padding: 28, borderRadius: 16 }}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          try {
            setBusy(true);
            if (lockRequired && !lockConfirmed) return;
            if (lockRequired && selectedItem?.structure_revision == null)
              throw Error('Reload before confirming the Item structure lock.');
            if (onStart)
              await onStart(
                part,
                employee,
                lockRequired
                  ? {
                      confirm_structure_lock: true,
                      expected_structure_revision: String(selectedItem?.structure_revision),
                    }
                  : undefined,
              );
            else onSave(startPortalProduction(data, part, employee));
          } catch (cause) {
            setError((cause as Error).message);
            setLockConfirmed(false);
          } finally {
            setBusy(false);
          }
        }}
      >
        <header className="operator-intro">
          <div>
            <h2 id="start-production-title">Start production</h2>
            <p>One task per item part. The first stage is {stage?.name || 'not configured'}.</p>
          </div>
        </header>
        <label className="operator-field">
          Item / part
          <Select
            unstyled
            onInputChange={(value) => setSearch(value)}
            classNamePrefix="operator-design"
            aria-label="Start item / part"
            isSearchable
            options={options}
            value={options.find((o) => o.value === part) || null}
            onChange={(o) => {
              setPart(o?.value || '');
              setLockConfirmed(false);
            }}
          />
        </label>
        <label className="operator-field">
          Started by
          <select
            aria-label="Started by"
            required
            value={employee}
            onChange={(e) => setEmployee(e.target.value)}
          >
            <option value="">Select your name…</option>
            {data.employee
              .filter((e) => e.is_active !== false)
              .map((e) => (
                <option key={e.id} value={e.id}>
                  {e.name || e.employee_name}
                </option>
              ))}
          </select>
        </label>
        <p className="fine-print">
          Sizes and planned pieces come from Items. No stage output is submitted until handover.
        </p>
        {lockRequired && part && (
          <>
            <p>
              Starting at Ready for Production permanently locks the entire Item’s structure and
              design, including all Variants, Parts, fabrics, colours, selected Lab Dips and design
              attachments. Rectification never unlocks it. Planned quantities, consumption, prices
              and permitted operational fields remain editable.
            </p>
            <label className="operator-field">
              <span>
                <input
                  type="checkbox"
                  checked={lockConfirmed}
                  disabled={busy}
                  onChange={(event) => setLockConfirmed(event.target.checked)}
                />{' '}
                I understand that the Item-wide structure lock is irreversible.
              </span>
            </label>
          </>
        )}
        {error && <p role="alert">{error}</p>}
        <footer className="operator-submit">
          <button type="button" className="outline-button" onClick={onClose}>
            Cancel
          </button>
          <button
            className="primary-button"
            disabled={busy || !part || !employee || !stage || (lockRequired && !lockConfirmed)}
            type="submit"
          >
            {lockRequired
              ? 'Start production & lock Item'
              : `Start at ${stage?.name || 'first stage'}`}
          </button>
        </footer>
      </form>
    </dialog>
  );
}
