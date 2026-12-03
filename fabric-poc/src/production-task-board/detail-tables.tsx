import { useState } from 'react';
import { reachedStages, visitQuantity } from './detail-quantities.js';
import type { PartDetails } from './model';
export function ProductionQuantities({ details }: { details?: PartDetails }) {
  if (!details) return <p role="status">Loading size-wise production…</p>;
  const stages = reachedStages(details.visits);
  const variants = details.variants || [{ id: undefined, name: '' }];
  return (
    <>
      <p className="fine-print">
        Stock out only · latest visit to each reached stage. Earlier visits remain in Job history. —
        means uncleared or unrecorded.
      </p>
      <div
        className="detail-table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Size-wise production"
      >
        <table className="detail-table">
          <caption>Size-wise production</caption>
          <thead>
            <tr>
              <th scope="col">Variant</th>
              <th scope="col">Size</th>
              <th scope="col">Planned</th>
              {stages.map((stage) => (
                <th scope="col" key={stage.stageId}>
                  {stage.stage}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {variants.flatMap((variant) =>
              details.sizes.map((size) => (
                <tr key={`${variant.id || 'legacy'}:${size.id}`}>
                  <th scope="row">{variant.name || '—'}</th>
                  <th scope="row">{size.name}</th>
                  <td>{size.planned ?? '—'}</td>
                  {stages.map((stage) => (
                    <td key={stage.stageId}>
                      {visitQuantity(stage, size.id, 'outgoing', variant.id) ?? '—'}
                    </td>
                  ))}
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </>
  );
}
export function HistoricalQuantities({ details }: { details?: PartDetails }) {
  const [selected, select] = useState('');
  if (!details) return <p role="status">Loading Job quantities…</p>;
  const variants = details.variants || [{ id: undefined, name: '' }];
  const visit = details.visits.find((row) => row.id === selected) || details.visits.at(-1);
  return (
    <details className="detail-accordion" open>
      <summary>Size-wise Quantities</summary>
      <label className="detail-visit-label">
        Job / stage visit
        <select
          aria-label="Historical Job visit"
          value={visit?.id || ''}
          onChange={(event) => select(event.target.value)}
        >
          {details.visits.map((row, index) => (
            <option key={row.id} value={row.id}>
              {row.code} · {row.stage} · Visit {index + 1}
              {row.current ? ' · Current' : ''}
            </option>
          ))}
        </select>
      </label>
      <p className="fine-print">
        Uncleared or unavailable quantities display 0; missing historical snapshots remain
        unrecorded. Visits are never combined.
      </p>
      <div
        className="detail-table-wrap"
        tabIndex={0}
        role="region"
        aria-label="Historical size-wise quantities"
      >
        <table className="detail-table">
          <caption>Selected Job / stage visit</caption>
          <thead>
            <tr>
              {['Variant', 'Size', 'Planned', 'Stock In', 'Stock Out'].map((name) => (
                <th scope="col" key={name}>
                  {name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {variants.flatMap((variant) =>
              details.sizes.map((size) => (
                <tr key={`${variant.id || 'legacy'}:${size.id}`}>
                  <th scope="row">{variant.name || '—'}</th>
                  <th scope="row">{size.name}</th>
                  <td>{size.planned ?? '—'}</td>
                  {(['incoming', 'outgoing'] as const).map((direction) => {
                    const quantity = visitQuantity(visit, size.id, direction, variant.id);
                    return (
                      <td
                        key={direction}
                        data-recorded={quantity !== null}
                        title={
                          quantity === null
                            ? 'Uncleared or unrecorded; displayed as zero'
                            : 'Recorded quantity'
                        }
                      >
                        {quantity ?? 0}
                      </td>
                    );
                  })}
                </tr>
              )),
            )}
          </tbody>
        </table>
      </div>
    </details>
  );
}
