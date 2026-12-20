import { useEffect, useLayoutEffect, useRef } from 'react'
import SleepingHamster from '../accounts/SleepingHamster'
import { money, signedThb, thb } from '../ledger/format'

export interface CardFigure { id: string; name: string; value: number; change: number; foreign?: { amount: number; currency: string } }

interface Props {
  cards: CardFigure[]
  selected: string
  readOnly?: boolean
  onSelect(id: string): void
  onAddAccount(): void
  onEditAccount(id: string): void
  onOpenAccount(id: string): void
}

/** Swipeable account cards. The card in the middle is always the selected one. */
export default function AccountCarousel({ cards, selected, readOnly, onSelect, onAddAccount, onEditAccount, onOpenAccount }: Props) {
  const scroller = useRef<HTMLDivElement>(null)
  const programmatic = useRef(false)
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined)

  const release = () => { clearTimeout(timer.current); timer.current = setTimeout(() => { programmatic.current = false }, 150) }
  const centre = (id: string, smooth: boolean) => {
    const container = scroller.current
    const node = container?.querySelector<HTMLElement>(`.account-card-wrap[data-account="${CSS.escape(id)}"]`)
    if (!container || !node) return
    const left = node.offsetLeft - (container.clientWidth - node.clientWidth) / 2
    if (Math.abs(container.scrollLeft - left) < 2) return
    // Far jumps go straight there; neighbours glide.
    const far = Math.abs(container.scrollLeft - left) > node.clientWidth * 1.5
    programmatic.current = true
    container.scrollTo({ left, behavior: smooth && !far ? 'smooth' : 'auto' })
    clearTimeout(timer.current)
    timer.current = setTimeout(() => { programmatic.current = false }, smooth && !far ? 900 : 120)
  }

  // First paint and every data change: keep the selected card in the middle without animation.
  useLayoutEffect(() => { centre(selected, false) }, [cards]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    const onResize = () => centre(selected, false)
    window.addEventListener('resize', onResize)
    return () => window.removeEventListener('resize', onResize)
  }, [selected]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { centre(selected, true) }, [selected]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => clearTimeout(timer.current), [])

  const pickCentred = () => {
    const container = scroller.current
    if (!container || programmatic.current) return
    const middle = container.scrollLeft + container.clientWidth / 2
    const manage = container.querySelector<HTMLElement>('[data-add-card]')
    if (manage && Math.abs(manage.offsetLeft + manage.clientWidth / 2 - middle) < Math.min(...[...container.querySelectorAll<HTMLElement>('[data-account]')].map(item => Math.abs(item.offsetLeft + item.clientWidth / 2 - middle)))) return
    const nearest = [...container.querySelectorAll<HTMLElement>('.account-card-wrap[data-account]')]
      .sort((a, b) => Math.abs(a.offsetLeft + a.clientWidth / 2 - middle) - Math.abs(b.offsetLeft + b.clientWidth / 2 - middle))[0]
    const id = nearest?.dataset.account
    if (id && id !== selected) onSelect(id)
  }
  const onScroll = () => {
    if (programmatic.current) { release(); return }
    clearTimeout(timer.current)
    timer.current = setTimeout(pickCentred, 120)
  }

  return <>
    <section aria-label="Accounts" className="account-carousel" onScroll={onScroll} ref={scroller}>
      {cards.map(card => {
        const active = card.id === selected
        return <div className="account-card-wrap" data-account={card.id} key={card.id}>
          <button aria-label={`${card.name}, ${thb(card.value)}`} aria-pressed={active} className={`account-card ${active ? 'selected' : ''}`} data-account={card.id} onClick={() => { onSelect(card.id); if (card.id !== 'all') onOpenAccount(card.id) }} type="button">
            {active && <SleepingHamster />}
            <span className="card-name">{card.name}</span>
            <strong className={`card-value ${card.value < 0 ? 'negative' : ''}`}>{thb(card.value)}</strong>
            <small className="card-foreign">{card.foreign ? money(card.foreign.amount, card.foreign.currency) : ' '}</small>
            <small className={`card-change ${card.change < -0.004 ? 'negative' : card.change > 0.004 ? 'positive' : ''}`}>{signedThb(card.change)} this month</small>
          </button>
          {!readOnly && card.id !== 'all' && <button aria-label={`Edit ${card.name}`} className="account-card-edit" onClick={() => onEditAccount(card.id)} type="button">✎</button>}
        </div>
      })}
      <button aria-label="Manage accounts" className="account-card add-account-card" data-add-card="true" disabled={readOnly} onClick={onAddAccount} type="button"><span>Manage accounts</span><small>Add, edit or delete</small></button>
    </section>
    <div aria-label="Select account" className="account-dots">{cards.map(card => <button aria-label={card.name} aria-current={card.id === selected} className={card.id === selected ? 'active' : ''} key={card.id} onClick={() => onSelect(card.id)} type="button" />)}<button aria-label="Manage accounts" onClick={onAddAccount} type="button" /></div>
  </>
}
