import { useMemo, useState } from 'react'
import type { Holding, Price } from '../bridge/types'
import { FX_HOLDING, fxRate, positions, profit, quoteAt, valueSeries, type Pricing, type Scope } from '../ledger/engine'
import { money, quantity, shortDate, signedThb, thb } from '../ledger/format'
import { localDateValue } from '../transactions/time'

type Period = '1M' | '3M' | 'YTD' | '1Y' | 'All'
const periods: Period[] = ['1M', '3M', 'YTD', '1Y', 'All']

interface Props {
  scope: Scope
  end: string
  pricing: Pricing
  holdings: Holding[]
  readOnly?: boolean
  onSavePrices(prices: Price[]): Promise<void>
}

/** Periods end with the viewed month: 1M is that month, 3M the last three months, and so on. */
function periodStart(period: Period, end: string, pricing: Pricing): string {
  if (period === 'YTD') return `${end.slice(0, 4)}-01-01`
  if (period === 'All') return pricing.legs.reduce((min, leg) => leg.date < min ? leg.date : min, end)
  const [year, month] = end.split('-').map(Number)
  return localDateValue(new Date(year, month - 1 - (period === '1M' ? 0 : period === '3M' ? 2 : 11), 1))
}

/** Profit of the tracked holdings in the selected card (All = everything). */
export default function ProfitView({ scope, end, pricing, holdings, readOnly, onSavePrices }: Props) {
  const [period, setPeriod] = useState<Period>('1M')
  const [inputs, setInputs] = useState<Record<string, string>>({})
  const [saving, setSaving] = useState(false)
  const start = periodStart(period, end, pricing)
  const summary = useMemo(() => profit(scope, start, end, pricing), [scope, start, end, pricing])
  const list = useMemo(() => positions(scope, end, pricing).filter(item => Math.abs(item.qty) > 1e-9 || Math.abs(item.costThb) > 0.005), [scope, end, pricing])
  const series = useMemo(() => valueSeries(scope, start, end, pricing), [scope, start, end, pricing])
  const priceable = holdings.filter(holding => holding.trackProfit && !holding.archived && holding.unit !== '' && (scope === 'all' || holding.accountId === scope))
  const needsFx = holdings.some(holding => !holding.archived && holding.priceCurrency.toUpperCase() === 'USD' && (scope === 'all' || holding.accountId === scope))
  const priceRows = [...(needsFx ? [{ id: FX_HOLDING, label: 'USD/THB', currency: 'THB' }] : []), ...priceable.map(holding => ({ id: holding.holdingId, label: holding.name, currency: holding.priceCurrency }))]
  const today = localDateValue()
  const latest = (id: string) => {
    if (id === FX_HOLDING) { const rate = fxRate(today, pricing); const saved = pricing.prices.filter(price => price.holdingId === FX_HOLDING).sort((a, b) => b.date.localeCompare(a.date))[0]; return rate ? { price: rate, currency: 'THB', date: saved?.date ?? today } : undefined }
    return quoteAt(id, today, pricing)
  }
  const rate = fxRate(today, pricing)
  const priceInput = (id: string) => inputs[id] ?? (id === FX_HOLDING && rate ? String(Number(rate.toFixed(6))) : '')
  const filled = priceRows.filter(row => Number(inputs[row.id]) > 0)
  const hasInput = priceRows.some(row => (inputs[row.id] ?? '').trim().length > 0)
  const save = async () => {
    if (!filled.length) return
    setSaving(true)
    try {
      await onSavePrices(filled.map(row => ({ date: today, holdingId: row.id, price: Number(inputs[row.id]), priceCurrency: row.currency, source: 'manual' as const })))
      setInputs({})
    } finally { setSaving(false) }
  }
  const line = (label: string, value: number) => <div className="profit-line"><span>{label}</span><b className={value < -0.004 ? 'negative' : value > 0.004 ? 'positive' : ''}>{signedThb(value)}</b></div>

  return <section className="profit-view" aria-label="Profit">
    <div className="segmented small" role="tablist" aria-label="Period">{periods.map(item => <button aria-selected={period === item} className={period === item ? 'active' : ''} key={item} onClick={() => setPeriod(item)} role="tab" type="button">{item}</button>)}</div>
    <section className="profit-card">
      <small>Total return · {shortDate(start)} – {shortDate(end)}</small>
      <strong className={summary.totalReturn < -0.004 ? 'negative' : ''}>{signedThb(summary.totalReturn)}</strong>
      {line('Realized', summary.realized)}
      {line('Unrealized change', summary.unrealizedChange)}
      {line('Dividends & interest', summary.dividends)}
      <div className="profit-line total-unrealized"><span>Unrealized now</span><b>{signedThb(summary.unrealized)}</b></div>
    </section>
    {series.length > 1 && <ValueChart points={series} />}
    <h2 className="section-title">Holdings</h2>
    {!list.length && <p className="empty-note">No tracked holdings here. Turn on “Track profit” for a holding in Settings → Accounts &amp; holdings.</p>}
    <div className="holding-list">{list.map(item => <div className="holding-row" key={item.holding.holdingId}>
      <span className={`ticker asset-${item.holding.unit === '' ? 'cash' : 'asset'}`}>{(item.holding.unit === '' ? item.holding.priceCurrency : item.holding.name).slice(0, 4).toUpperCase()}</span>
      <span className="holding-copy"><strong>{item.holding.unit === '' ? `${item.holding.priceCurrency} cash` : item.holding.name}</strong><small>{quantity(item.qty)} {item.holding.unit === '' ? item.holding.priceCurrency : item.holding.unit} · avg {thb(item.avgCostThb)}</small></span>
      <span className="holding-number"><b className={item.valueThb < 0 ? 'negative' : ''}>{thb(item.valueThb)}</b><small className={item.unrealizedThb < -0.004 ? 'negative' : item.unrealizedThb > 0.004 ? 'positive' : ''}>{signedThb(item.unrealizedThb)} · {item.percent >= 0 ? '+' : '−'}{Math.abs(item.percent).toFixed(1)}%</small></span>
    </div>)}</div>
    {priceRows.length > 0 && <>
      <h2 className="section-title">Update prices</h2>
      <div className="price-list">{priceRows.map(row => {
        const quote = latest(row.id)
        return <label className="price-row" key={row.id}>
          <span><strong>{row.label}</strong><small>{quote ? `${money(quote.price, quote.currency)} · ${shortDate(quote.date)}` : 'No price yet'}</small></span>
          <input aria-label={`${row.label} price`} disabled={readOnly} inputMode="decimal" placeholder={row.id === FX_HOLDING ? rate ? 'New rate' : 'Enter USD/THB rate' : 'New price'} value={priceInput(row.id)} onChange={event => setInputs(current => ({ ...current, [row.id]: event.target.value }))} />
        </label>
      })}</div>
      {!hasInput && <p className="price-hint">Type a new price for any holding, then save.</p>}
      <button className="primary-action wide" disabled={readOnly || saving || !filled.length} onClick={() => void save()} type="button">{saving ? 'Saving…' : 'Save prices'}</button>
    </>}
  </section>
}

function ValueChart({ points }: { points: { date: string; value: number }[] }) {
  const width = 340, height = 150, left = 8, right = 8, top = 12, bottom = 12
  const values = points.map(point => point.value)
  const min = Math.min(...values), max = Math.max(...values)
  const span = max - min || Math.abs(max) || 1
  const times = points.map(point => Date.parse(`${point.date}T00:00:00Z`))
  const t0 = times[0], t1 = times[times.length - 1] || t0 + 1
  const x = (time: number) => left + (time - t0) / ((t1 - t0) || 1) * (width - left - right)
  const y = (value: number) => top + (1 - (value - min) / span) * (height - top - bottom)
  const path = points.map((point, index) => `${index ? 'L' : 'M'}${x(times[index]).toFixed(1)},${y(point.value).toFixed(1)}`).join(' ')
  const last = points[points.length - 1]
  return <figure className="value-chart" aria-label={`Value from ${thb(points[0].value)} to ${thb(last.value)}`}>
    <div className="chart-scale"><span>High {thb(max, 0)}</span><span>Value of tracked holdings</span></div>
    <svg viewBox={`0 0 ${width} ${height}`} preserveAspectRatio="none" role="img" aria-hidden="true">
      <line className="chart-grid" x1={left} x2={width - right} y1={top} y2={top} />
      <line className="chart-grid" x1={left} x2={width - right} y1={height - bottom} y2={height - bottom} />
      <path className="chart-line" d={path} vectorEffect="non-scaling-stroke" />
      <circle className="chart-dot" cx={x(times[times.length - 1])} cy={y(last.value)} r="3.5" />
    </svg>
    <figcaption><span>{shortDate(points[0].date)}</span><span>Low {thb(min, 0)}</span><span>{shortDate(last.date)}</span></figcaption>
  </figure>
}
