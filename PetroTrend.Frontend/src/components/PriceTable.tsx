import type { FuelPriceResponse, SortDirection, SortProperty } from '../api/types'
import { FUEL_SYMBOLS } from '../api/types'
import { FUEL_META } from '../lib/fuel'
import { formatDayNumeric, formatMoney, formatStamp } from '../lib/format'
import { FuelChip } from './FuelChip'
import './PriceTable.css'

type PriceTableProps = {
  rows: FuelPriceResponse[]
  sort?: SortProperty
  direction?: SortDirection
  onSort?: (property: SortProperty) => void
  onEdit?: (row: FuelPriceResponse) => void
  onDelete?: (row: FuelPriceResponse) => void
  showStamp?: boolean
}

function SortHeader({
  property,
  label,
  sort,
  direction,
  onSort,
}: {
  property: SortProperty
  label: string
  sort?: SortProperty
  direction?: SortDirection
  onSort?: (property: SortProperty) => void
}) {
  if (!onSort) return <th scope="col">{label}</th>

  const active = sort === property
  return (
    <th scope="col" aria-sort={active ? (direction === 'asc' ? 'ascending' : 'descending') : 'none'}>
      <button type="button" className={`ptable__sort${active ? ' ptable__sort--on' : ''}`} onClick={() => onSort(property)}>
        {label}
        <span aria-hidden="true">{active ? (direction === 'asc' ? '▲' : '▼') : '↕'}</span>
      </button>
    </th>
  )
}

type ReadingGroup = {
  key: string
  rows: FuelPriceResponse[]
}

/**
 * One group per day, source and currency, kept in first-appearance order so the date sort
 * survives. A price sort keeps every row on its own, since regrouping would break that order.
 */
function groupReadings(rows: FuelPriceResponse[], grouped: boolean): ReadingGroup[] {
  if (!grouped) return rows.map((row) => ({ key: row.id, rows: [row] }))

  const groups = new Map<string, FuelPriceResponse[]>()
  for (const row of rows) {
    const key = `${row.date}|${row.source ?? ''}|${row.currency}`
    groups.set(key, [...(groups.get(key) ?? []), row])
  }

  const fuelOrder = (row: FuelPriceResponse) => FUEL_SYMBOLS.indexOf(row.fuelSymbol)
  return [...groups].map(([key, members]) => ({
    key,
    rows: members.sort((a, b) => fuelOrder(a) - fuelOrder(b)),
  }))
}

export function PriceTable({ rows, sort, direction, onSort, onEdit, onDelete, showStamp = false }: PriceTableProps) {
  const editable = Boolean(onEdit || onDelete)
  const groups = groupReadings(rows, sort !== 'price')

  return (
    <div className="ptable__scroll">
      <table className="ptable">
        <thead>
          <tr>
            <SortHeader property="date" label="Data" sort={sort} direction={direction} onSort={onSort} />
            <th scope="col">Źródło</th>
            <th scope="col">Paliwo</th>
            <SortHeader property="price" label="Cena" sort={sort} direction={direction} onSort={onSort} />
            {showStamp && <th scope="col">Zapisano</th>}
            {editable && <th scope="col" className="ptable__actions-head">Akcje</th>}
          </tr>
        </thead>
        {groups.map((group) => (
          <tbody key={group.key} className="ptable__group">
            {group.rows.map((row, index) => (
              <tr key={row.id} style={{ '--grade': FUEL_META[row.fuelSymbol].color } as React.CSSProperties}>
                {index === 0 && (
                  <>
                    <th scope="rowgroup" rowSpan={group.rows.length} className="num ptable__day">
                      {formatDayNumeric(row.date)}
                    </th>
                    <td rowSpan={group.rows.length} className="ptable__source">
                      {row.source || <span className="ptable__void">-</span>}
                    </td>
                  </>
                )}
                <td className="ptable__fuel">
                  <FuelChip symbol={row.fuelSymbol} />
                </td>
                <td className="num ptable__price">{formatMoney(row.price, row.currency)}</td>
                {showStamp && <td className="num ptable__stamp">{formatStamp(row.createdAt)}</td>}
                {editable && (
                  <td className="ptable__actions">
                    {onEdit && (
                      <button type="button" className="ptable__action" onClick={() => onEdit(row)}>
                        Edytuj
                      </button>
                    )}
                    {onDelete && (
                      <button type="button" className="ptable__action ptable__action--danger" onClick={() => onDelete(row)}>
                        Usuń
                      </button>
                    )}
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        ))}
      </table>
    </div>
  )
}
