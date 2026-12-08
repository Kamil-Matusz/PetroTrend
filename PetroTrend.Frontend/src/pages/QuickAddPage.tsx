import { useState, useSyncExternalStore, type ReactNode } from 'react'
import type { FuelPriceBatchRequest } from '../api/types'
import { FuelChip } from '../components/FuelChip'
import { PriceForm } from '../components/PriceForm'
import { describeError } from '../lib/errors'
import { formatDayNumeric, formatMoney, pluralRecords } from '../lib/format'
import { enqueue, flushOutbox, outboxSnapshot, subscribeOutbox, type Sent } from '../lib/outbox'
import './QuickAddPage.css'

type EntryState = 'sending' | 'failed' | 'saved' | 'rejected'

const MARKS: Record<EntryState, string> = { sending: '…', failed: '!', saved: '✓', rejected: '×' }

function savedDetail(entry: Extract<Sent, { status: 'saved' }>): string {
  const { created, updated } = entry.result
  return [
    created.length > 0 && `dodano ${created.length} ${pluralRecords(created.length)}`,
    updated.length > 0 && `nadpisano ${updated.length} ${pluralRecords(updated.length)}`,
  ]
    .filter(Boolean)
    .join(', ')
}

function Entry({
  request,
  state,
  title,
  detail,
}: {
  request: FuelPriceBatchRequest
  state: EntryState
  title: string
  detail: ReactNode
}) {
  const { date, source } = request.prices[0]

  return (
    <li className={`quick__item quick__item--${state}`}>
      <span className="quick__mark" aria-hidden="true">
        {MARKS[state]}
      </span>
      <div className="quick__body">
        <p className="quick__meta">
          <span className="num quick__date">{formatDayNumeric(date)}</span>
          {source && <span className="quick__source">{source}</span>}
        </p>
        <ul className="quick__prices">
          {request.prices.map((price) => (
            <li key={price.fuelSymbol}>
              <FuelChip symbol={price.fuelSymbol} />
              <span className="num quick__price">{formatMoney(price.price, price.currency)}</span>
            </li>
          ))}
        </ul>
      </div>
      <p className="quick__status">
        <span className="quick__status-title">{title}</span>
        <span className="quick__status-detail">{detail}</span>
      </p>
    </li>
  )
}

export function QuickAddPage() {
  const { queued, failures, sent } = useSyncExternalStore(subscribeOutbox, outboxSnapshot)
  const [formKey, setFormKey] = useState(0)

  const submit = (request: FuelPriceBatchRequest) => {
    enqueue(request)
    setFormKey((key) => key + 1)
  }

  const anyFailed = queued.some((item) => item.id in failures)

  return (
    <div className="quick">
      <div>
        <h1>Dodaj odczyty</h1>
        <p className="quick__lead">
          Odczyt trafia najpierw do przeglądarki, a na serwer idzie w tle. Nie musisz czekać, aż backend się obudzi.
          Możesz od razu dodać kolejny albo zamknąć stronę.
        </p>
      </div>

      <section className="panel quick__form">
        <PriceForm key={formKey} submitting={false} error={null} onSubmit={submit} />
      </section>

      {(queued.length > 0 || sent.length > 0) && (
        <section className="panel quick__log" aria-labelledby="quick-log-title" aria-live="polite">
          <div className="quick__log-head">
            <h2 id="quick-log-title" className="eyebrow">
              Wysyłka
            </h2>
            {anyFailed && (
              <button type="button" className="btn quick__retry" onClick={flushOutbox}>
                Wyślij ponownie
              </button>
            )}
          </div>
          <ul className="quick__list">
            {queued.map((item) =>
              item.id in failures ? (
                <Entry
                  key={item.id}
                  request={item.request}
                  state="failed"
                  title="Nie wysłano"
                  detail={
                    <>
                      {describeError(failures[item.id])}
                      <br />
                      Wyślemy przy następnym wejściu.
                    </>
                  }
                />
              ) : (
                <Entry
                  key={item.id}
                  request={item.request}
                  state="sending"
                  title="Wysyłanie"
                  detail="Serwer może się budzić."
                />
              ),
            )}
            {sent.map((entry) =>
              entry.status === 'saved' ? (
                <Entry key={entry.id} request={entry.request} state="saved" title="Zapisano" detail={savedDetail(entry)} />
              ) : (
                <Entry
                  key={entry.id}
                  request={entry.request}
                  state="rejected"
                  title="Odrzucono"
                  detail={describeError(entry.error)}
                />
              ),
            )}
          </ul>
        </section>
      )}
    </div>
  )
}
