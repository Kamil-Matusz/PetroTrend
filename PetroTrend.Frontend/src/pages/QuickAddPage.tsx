import { useState, useSyncExternalStore } from 'react'
import type { FuelPriceBatchRequest } from '../api/types'
import { PriceForm } from '../components/PriceForm'
import { describeError } from '../lib/errors'
import { formatDayNumeric, pluralRecords } from '../lib/format'
import { enqueue, flushOutbox, outboxSnapshot, subscribeOutbox, type Sent } from '../lib/outbox'
import './QuickAddPage.css'

function label(request: FuelPriceBatchRequest): string {
  const first = request.prices[0]
  const symbols = request.prices.map((p) => p.fuelSymbol).join(' · ')
  return `${symbols} · ${first.currency} · ${formatDayNumeric(first.date)}`
}

function savedText(entry: Extract<Sent, { status: 'saved' }>): string {
  const { created, updated } = entry.result
  const parts = [
    created.length > 0 && `dodano ${created.length} ${pluralRecords(created.length)}`,
    updated.length > 0 && `nadpisano ${updated.length} ${pluralRecords(updated.length)}`,
  ].filter(Boolean)
  return `Zapisano: ${parts.join(', ')}.`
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
        <section className="panel quick__log" aria-label="Wysyłka odczytów" aria-live="polite">
          <ul>
            {queued.map((item) => (
              <li key={item.id} className="quick__item">
                <span className="quick__what num">{label(item.request)}</span>
                {item.id in failures ? (
                  <span className="quick__status quick__status--failed">
                    Nie wysłano: {describeError(failures[item.id])} Wyślemy przy następnym wejściu.
                  </span>
                ) : (
                  <span className="quick__status">Wysyłanie… serwer może się budzić.</span>
                )}
              </li>
            ))}
            {sent.map((entry) => (
              <li key={entry.id} className="quick__item">
                <span className="quick__what num">{label(entry.request)}</span>
                {entry.status === 'saved' ? (
                  <span className="quick__status quick__status--saved">{savedText(entry)}</span>
                ) : (
                  <span className="quick__status quick__status--failed">Odrzucono: {describeError(entry.error)}</span>
                )}
              </li>
            ))}
          </ul>
          {anyFailed && (
            <button type="button" className="btn quick__retry" onClick={flushOutbox}>
              Wyślij ponownie
            </button>
          )}
        </section>
      )}
    </div>
  )
}
