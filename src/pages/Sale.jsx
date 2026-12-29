import { useCallback, useEffect, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProfile } from '../lib/useProfile'
import { money, SALE_STATUS, buyerStatus } from '../lib/format'
import ProofFiles from '../components/ProofFiles'

const CARRIERS = ['USPS', 'UPS', 'FedEx', 'DHL', 'Other']
const TRACKING_LINKS = {
  USPS: 'https://tools.usps.com/go/TrackConfirmAction?tLabels=',
  UPS: 'https://www.ups.com/track?tracknum=',
  FedEx: 'https://www.fedex.com/fedextrack/?trknbr=',
}
const STATES = 'AL AK AZ AR CA CO CT DE DC FL GA HI ID IL IN IA KS KY LA ME MD MA MI MN MS MO MT NE NV NH NJ NM NY NC ND OH OK OR PA PR RI SC SD TN TX UT VT VA WA WV WI WY'.split(' ')

const inputClass = 'w-full bg-[#111] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none'
const buttonClass = 'bg-[#cc0000] hover:bg-red-700 disabled:opacity-50 text-white font-bold px-5 py-2 rounded uppercase tracking-wide text-sm transition-colors'
const boxClass = 'bg-[#1c1c1c] border border-[#333] rounded-lg p-5 mb-6'

// Keyed by id so moving between sales starts fresh
export default function SalePage() {
  const { id } = useParams()
  const { profile, error } = useProfile()

  if (error) return <p className="text-[#999]">Couldn't load your account. Please refresh the page.</p>
  if (profile === undefined) return <p className="text-[#999]">Loading…</p>
  if (profile === null) {
    return <p className="text-[#999]"><Link to="/login" state={{ from: `/sale/${id}` }} className="text-[#cc0000] hover:underline">Sign in</Link> to see this sale.</p>
  }
  return <Sale key={id} listingId={id} profile={profile} />
}

function Sale({ listingId, profile }) {
  const [sale, setSale] = useState(undefined) // null = not found, or not theirs
  const [loadError, setLoadError] = useState(false)
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)
  const [editingAddress, setEditingAddress] = useState(false)

  const refresh = useCallback(async () => {
    const { data, error } = await supabase
      .from('sales')
      .select('*, buyer:profiles!buyer_id(display_name), seller:profiles!seller_id(display_name), address:sale_addresses(*)')
      .eq('listing_id', listingId)
      .maybeSingle()
    if (error && error.code !== '22P02') { // 22P02: not a valid id
      console.error('Could not load sale:', error)
      setLoadError(true)
      return
    }
    setLoadError(false)
    setSale(data ?? null)
  }, [listingId])

  useEffect(() => {
    refresh()
    const onVisible = () => { if (!document.hidden) refresh() }
    document.addEventListener('visibilitychange', onVisible)
    return () => document.removeEventListener('visibilitychange', onVisible)
  }, [refresh])

  if (sale === undefined) return <p className="text-[#999]">{loadError ? "Couldn't load this sale. Please refresh the page." : 'Loading…'}</p>
  if (sale === null) return <p className="text-[#999]">We can't find that sale on your account.</p>

  const isAdmin = profile.role === 'admin'
  const isSeller = profile.id === sale.seller_id
  const isBuyer = profile.id === sale.buyer_id
  const { status, address } = sale

  const call = async (fn, args) => {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc(fn, { p_sale_id: sale.id, ...args })
    if (error) {
      console.error('Could not update sale:', error)
      // P0001 is a message written for people in supabase-schema.sql
      setError(error.code === 'P0001' ? error.message : "That didn't save. Please check it and try again.")
    }
    await refresh()
    setBusy(false)
    return !error
  }
  const advance = (question, p_status) => { if (window.confirm(question)) call('advance_sale', { p_status }) }

  return (
    <div className="max-w-2xl mx-auto">
      <h1 className="text-3xl font-black break-words mb-1"><Link to={`/listing/${sale.listing_id}`} className="hover:underline">{sale.title}</Link></h1>
      <p className="text-[#999] text-sm mb-6">
        Sold by {sale.seller?.display_name ?? 'Anonymous'} to {sale.buyer?.display_name ?? 'Anonymous'} on {new Date(sale.created_at).toLocaleDateString()}
      </p>

      <Steps sale={sale} hidePayout={!isSeller && !isAdmin} />

      <section className={boxClass}>
        <h2 className="text-xl font-display uppercase tracking-wide mb-2">
          {isBuyer && !isAdmin ? buyerStatus(status) : SALE_STATUS[status]}
        </h2>
        <NextStep sale={sale} isBuyer={isBuyer} isSeller={isSeller} />

        {isBuyer && status === 'awaiting_payment' && (!address || editingAddress) && (
          <AddressForm address={address} busy={busy} onSave={async values => { if (await call('save_shipping_address', values)) setEditingAddress(false) }} />
        )}
        {(isSeller || isAdmin) && status === 'paid' && (
          <ShippingForm busy={busy} onSave={values => call('advance_sale', { p_status: 'shipped', ...values })} />
        )}
        {(isBuyer || isAdmin) && status === 'shipped' && (
          <button disabled={busy} className={buttonClass} onClick={() => advance('Has this item arrived safely?', 'delivered')}>
            {isBuyer ? 'I received it' : 'Mark delivered'}
          </button>
        )}
        {isAdmin && status === 'awaiting_payment' && (
          <button disabled={busy || !address} className={buttonClass} onClick={() => advance(`Has ${money(sale.total)} arrived and cleared? The seller will see the address and be told to ship.`, 'paid')}>Mark paid</button>
        )}
        {isAdmin && status === 'delivered' && (
          <button disabled={busy} className={buttonClass} onClick={() => advance("Have you sent the seller's money?", 'seller_paid')}>Mark seller paid</button>
        )}
        {isAdmin && ['awaiting_payment', 'paid'].includes(status) && (
          <button disabled={busy} className="block mt-4 text-sm text-[#999] hover:text-white underline disabled:opacity-50"
            onClick={() => advance(`Cancel this sale?${status === 'paid' ? " This doesn't refund the buyer. You need to do that yourself." : ''} The seller can list the item again. This can't be undone.`, 'cancelled')}>Cancel sale</button>
        )}
        {error && <p role="alert" className="text-[#ff5555] text-sm mt-3">{error}</p>}
      </section>

      <section className={boxClass}>
        <dl className="space-y-1">
          <Line label="Winning bid">{money(sale.item_price)}</Line>
          <Line label="Shipping">{Number(sale.shipping_price) ? money(sale.shipping_price) : 'Free'}</Line>
          <Line label="Total" strong>{money(sale.total)}</Line>
        </dl>
      </section>

      {address && !editingAddress && (
        <section className={boxClass}>
          <h2 className="font-bold mb-2">Ship to</h2>
          <address className="not-italic text-[#bbb] break-words">
            {address.full_name}<br />{address.line1}<br />{address.line2 && <>{address.line2}<br /></>}
            {address.city}, {address.state} {address.zip}
          </address>
          {isBuyer && status === 'awaiting_payment' && (
            <button onClick={() => setEditingAddress(true)} className="mt-3 text-sm text-[#cc0000] hover:underline">Change address</button>
          )}
        </section>
      )}

      {sale.tracking_number && (
        <section className={boxClass}>
          <h2 className="font-bold mb-2">Tracking</h2>
          <p className="text-[#bbb] break-all">
            {sale.carrier}:{' '}
            {TRACKING_LINKS[sale.carrier]
              ? <a href={TRACKING_LINKS[sale.carrier] + encodeURIComponent(sale.tracking_number)} target="_blank" rel="noreferrer" className="underline text-white">{sale.tracking_number}</a>
              : sale.tracking_number}
          </p>
        </section>
      )}

      {isAdmin && <Contacts saleId={sale.id} />}

      {(isSeller || isAdmin) && (
        <section className={boxClass}>
          <h2 className="font-bold mb-1">Proof of authenticity</h2>
          <p className="text-[#999] text-sm mb-3">Only the seller and the site's admins can see these files.</p>
          <ProofFiles sellerId={sale.seller_id} listingId={sale.listing_id} canAdd={isSeller} />
        </section>
      )}
    </div>
  )
}

function Steps({ sale, hidePayout }) {
  if (sale.status === 'cancelled') return null
  const steps = [['Sold', sale.created_at], ['Paid', sale.paid_at], ['Shipped', sale.shipped_at], ['Delivered', sale.delivered_at]]
  if (!hidePayout) steps.push(['Seller paid', sale.seller_paid_at])
  return (
    <ol className="flex gap-1 mb-6 text-xs">
      {steps.map(([label, date]) => (
        <li key={label} className={`flex-1 border-t-4 pt-2 ${date ? 'border-[#5fd35f] text-white' : 'border-[#333] text-[#999]'}`}>
          {label}
          {date && <span className="block text-[#999]">{new Date(date).toLocaleDateString([], { month: 'short', day: 'numeric' })}</span>}
        </li>
      ))}
    </ol>
  )
}

function NextStep({ sale, isBuyer, isSeller }) {
  const { status, address } = sale
  let text = ''
  if (status === 'cancelled') text = isSeller ? 'This sale was cancelled. You can list the item again from My Listings.' : 'This sale was cancelled.'
  else if (isBuyer) {
    text = {
      awaiting_payment: address ? "We'll email you about how to pay. You can change your address until then." : 'You won! Tell us where to send it.',
      paid: 'Your payment has cleared. The seller is getting your item ready to ship.',
      shipped: "Your item is on its way. Let us know once it's in your hands.",
      delivered: 'All done. Enjoy it!',
      seller_paid: 'All done. Enjoy it!',
    }[status]
  } else if (isSeller) {
    text = {
      awaiting_payment: "Don't ship yet. We'll show the buyer's address here once the payment has cleared.",
      paid: 'The payment has cleared. Ship the item to the address below, then enter the tracking number.',
      shipped: 'Waiting for the item to arrive.',
      delivered: 'The buyer has the item. Your payment is next.',
      seller_paid: "You've been paid. Thanks for selling with us!",
    }[status]
  } else {
    text = {
      awaiting_payment: address ? 'Waiting for the money to arrive.' : "The buyer hasn't added a shipping address yet.",
      paid: 'Waiting for the seller to ship.',
      shipped: 'Waiting for the buyer to confirm it arrived.',
      delivered: "The seller's money can be sent.",
      seller_paid: 'This sale is finished.',
    }[status]
  }
  return <p className="text-[#bbb] mb-4">{text}</p>
}

function AddressForm({ address, busy, onSave }) {
  const submit = (e) => {
    e.preventDefault()
    onSave(Object.fromEntries(new FormData(e.currentTarget)))
  }
  const field = (label, name, props) => (
    <label className="block">
      <span className="block text-sm text-[#999] mb-1">{label}</span>
      <input name={`p_${name}`} defaultValue={address?.[name] ?? ''} maxLength={100} className={inputClass} {...props} />
    </label>
  )
  const required = { required: true, pattern: '.*\\S.*' }
  return (
    <form onSubmit={submit} className="space-y-4">
      <p className="text-[#999] text-sm">We only ship within the US. The seller sees this address after you've paid.</p>
      {field('Full name', 'full_name', { ...required, autoComplete: 'name' })}
      {field('Address', 'line1', { ...required, autoComplete: 'address-line1' })}
      {field('Apartment, suite, etc. (optional)', 'line2', { autoComplete: 'address-line2' })}
      <div className="grid sm:grid-cols-3 gap-4">
        {field('City', 'city', { ...required, autoComplete: 'address-level2' })}
        <label className="block">
          <span className="block text-sm text-[#999] mb-1">State</span>
          <select name="p_state" required defaultValue={address?.state ?? ''} autoComplete="address-level1" className={inputClass}>
            <option value="">Choose</option>
            {STATES.map(s => <option key={s}>{s}</option>)}
          </select>
        </label>
        {field('ZIP code', 'zip', { required: true, pattern: '[0-9]{5}(-[0-9]{4})?', title: 'A 5-digit ZIP code', autoComplete: 'postal-code' })}
      </div>
      <button type="submit" disabled={busy} className={buttonClass}>{busy ? 'Saving…' : 'Save address'}</button>
    </form>
  )
}

function ShippingForm({ busy, onSave }) {
  const submit = (e) => {
    e.preventDefault()
    onSave(Object.fromEntries(new FormData(e.currentTarget)))
  }
  return (
    <form onSubmit={submit} className="grid sm:grid-cols-[8rem_1fr_auto] gap-3 items-end">
      <label className="block">
        <span className="block text-sm text-[#999] mb-1">Carrier</span>
        <select name="p_carrier" className={inputClass}>{CARRIERS.map(c => <option key={c}>{c}</option>)}</select>
      </label>
      <label className="block">
        <span className="block text-sm text-[#999] mb-1">Tracking number</span>
        <input name="p_tracking" required pattern=".*\S.*" maxLength={100} className={inputClass} />
      </label>
      <button type="submit" disabled={busy} className={buttonClass}>{busy ? 'Saving…' : 'Mark shipped'}</button>
    </form>
  )
}

function Contacts({ saleId }) {
  const [contacts, setContacts] = useState(null)

  useEffect(() => {
    let stale = false
    supabase.rpc('get_sale_contacts', { p_sale_id: saleId }).then(({ data, error }) => {
      if (error) console.error('Could not load contacts:', error)
      if (!stale) setContacts(data?.[0] ?? null)
    })
    return () => { stale = true }
  }, [saleId])

  if (!contacts) return null
  return (
    <section className={boxClass}>
      <h2 className="font-bold mb-2">Contacts (admins only)</h2>
      <p className="text-[#bbb] break-all">Buyer: <a href={`mailto:${contacts.buyer_email}`} className="underline">{contacts.buyer_email}</a></p>
      <p className="text-[#bbb] break-all">Seller: <a href={`mailto:${contacts.seller_email}`} className="underline">{contacts.seller_email}</a></p>
    </section>
  )
}

function Line({ label, strong, children }) {
  return (
    <div className={`flex justify-between gap-4 ${strong ? 'font-bold border-t border-[#333] pt-2 mt-2' : 'text-[#bbb]'}`}>
      <dt>{label}</dt><dd>{children}</dd>
    </div>
  )
}
