import { useEffect, useState } from 'react'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { supabase } from '../lib/supabase'
import { useProfile } from '../lib/useProfile'
import { shrinkPhoto } from '../lib/shrinkPhoto'
import ProofFiles from '../components/ProofFiles'

const CATEGORIES = ['Music & Records', 'Clothing & Patches', 'Art & Posters', 'Instruments & Gear', 'Zines & Books', 'Toys & Collectibles', 'Home & Oddities', 'Other']
const CONDITIONS = [
  ['new', 'New'],
  ['like_new', 'Like new'],
  ['good', 'Good'],
  ['fair', 'Fair'],
  ['for_parts', 'For parts / not working'],
]
const DURATIONS = [1, 3, 5, 7, 10, 14]
const MAX_PHOTOS = 8
const MAX_PHOTO_MB = 25 // before shrinking; the storage bucket allows 10 after
const PHOTO_TYPES = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

const EMPTY_FORM = {
  title: '', description: '', category: '', condition: '',
  startingPrice: '1.00', reservePrice: '', shippingPrice: '', startTime: '', days: '7',
}

const inputClass = 'w-full disabled:opacity-50 bg-[#1c1c1c] border border-[#333] rounded px-3 py-2 text-white focus:border-[#cc0000] focus:outline-none'

// Used for /sell/new, /sell/edit/:id, and /sell/new?from=:id to relist an item
export default function CreateListing() {
  const { id } = useParams()
  const [searchParams] = useSearchParams()
  const relistId = searchParams.get('from')
  const { profile, error } = useProfile()

  if (error) return <Notice title="Something went wrong">Couldn't load your account. Please refresh the page.</Notice>
  if (profile === undefined) return <p className="text-[#999]">Loading…</p>
  if (profile === null) {
    return (
      <Notice title="Sign in first">
        You need to <Link to="/login" className="text-[#cc0000] hover:underline">sign in</Link> to list an item.
      </Notice>
    )
  }
  if (profile.role === 'bidder') {
    return <Notice title="Sellers only">Your account can bid, but only approved sellers can list items.</Notice>
  }
  return id
    ? <LoadListing key={id} id={id} sellerId={profile.id} />
    : relistId ? <LoadListing key={`from-${relistId}`} id={relistId} sellerId={profile.id} relist />
    : <ListingForm key="new" sellerId={profile.id} />
}

function LoadListing({ id, sellerId, relist = false }) {
  const [listing, setListing] = useState(undefined) // null = not found
  const [loadError, setLoadError] = useState(false)

  useEffect(() => {
    let stale = false

    const load = async () => {
      const [item, reserve] = await Promise.all([
        supabase
          .from('listings')
          .select('id, title, description, images, category, condition, starting_price, shipping_price, bid_count, status, end_time')
          .eq('id', id)
          .eq('seller_id', sellerId)
          .maybeSingle(),
        supabase.rpc('get_reserve_price', { listing_id: id }),
      ])
      if (stale) return
      const error = item.error ?? reserve.error
      if (error && error.code !== '22P02') { // 22P02: not a valid id
        console.error('Could not load listing:', error)
        setLoadError(true)
        return
      }
      setListing(item.data ? { ...item.data, reserve_price: reserve.data } : null)
    }

    load()
    return () => { stale = true }
  }, [id, sellerId])

  if (loadError) return <Notice title="Something went wrong">Couldn't load this listing. Please refresh the page.</Notice>
  if (listing === undefined) return <p className="text-[#999]">Loading…</p>
  if (relist && listing && ['ended', 'cancelled'].includes(listing.status)) {
    return <ListingForm sellerId={sellerId} relistFrom={listing} />
  }
  if (relist || !listing || listing.status !== 'active' || new Date(listing.end_time) <= new Date()) {
    return (
      <Notice title={relist ? "Can't relist this" : "Can't edit this"}>
        {relist ? "Only your own unsold or cancelled items can be relisted." : "This listing has finished or isn't yours."} <Link to="/sell" className="text-[#cc0000] hover:underline">My listings</Link>
      </Notice>
    )
  }
  return <ListingForm sellerId={sellerId} listing={listing} />
}

// listing: the one being edited. relistFrom: a finished one to copy into a new listing.
function ListingForm({ sellerId, listing, relistFrom }) {
  const navigate = useNavigate()
  const pricesLocked = listing?.bid_count > 0
  const source = listing ?? relistFrom
  const [form, setForm] = useState(() => source ? {
    ...EMPTY_FORM,
    title: source.title,
    description: source.description ?? '',
    category: source.category ?? '',
    condition: source.condition ?? '',
    startingPrice: String(source.starting_price),
    reservePrice: String(source.reserve_price ?? ''),
    shippingPrice: String(source.shipping_price ?? ''),
  } : EMPTY_FORM)
  // { id, file, preview, url once uploaded }
  const [photos, setPhotos] = useState(() => (source?.images ?? []).map(url => ({ id: url, preview: url, url })))
  const [error, setError] = useState(null)
  const [saving, setSaving] = useState(false)
  const [published, setPublished] = useState(null)

  const setField = e => setForm(f => ({ ...f, [e.target.name]: e.target.value }))

  const addPhotos = (e) => {
    const files = [...e.target.files]
    e.target.value = '' // so the same file can be picked again after removing it
    const usable = files.filter(f => PHOTO_TYPES[f.type] && f.size <= MAX_PHOTO_MB * 1024 * 1024)
    const added = usable.slice(0, MAX_PHOTOS - photos.length)

    if (usable.length < files.length) setError(`Photos must be JPG, PNG or WebP and under ${MAX_PHOTO_MB} MB.`)
    else if (added.length < usable.length) setError(`You can add up to ${MAX_PHOTOS} photos.`)
    else setError(null)

    setPhotos([...photos, ...added.map(file => ({ id: crypto.randomUUID(), file, preview: URL.createObjectURL(file) }))])
  }

  const removePhoto = (photo) => {
    URL.revokeObjectURL(photo.preview)
    setPhotos(photos.filter(p => p.id !== photo.id))
  }

  const uploadPhoto = async (photo) => {
    if (photo.url) return photo // already uploaded by an earlier attempt
    const file = await shrinkPhoto(photo.file)
    const path = `${sellerId}/${photo.id}.${PHOTO_TYPES[file.type]}`
    const bucket = supabase.storage.from('listing-images')
    const { error } = await bucket.upload(path, file, { contentType: file.type })
    if (error) {
      console.error('Photo upload failed:', error)
      return photo
    }
    return { ...photo, url: bucket.getPublicUrl(path).data.publicUrl }
  }

  const handleSubmit = async (e) => {
    e.preventDefault()
    const start = form.startTime ? new Date(form.startTime) : new Date()
    if (form.startTime && start <= new Date()) {
      setError('The start time has already passed. Pick a later one, or clear it to start now.')
      return
    }
    if (!pricesLocked && form.reservePrice && Number(form.reservePrice) < Number(form.startingPrice)) {
      setError("The reserve price can't be lower than the starting price.")
      return
    }

    setSaving(true)
    setError(null)

    const uploaded = await Promise.all(photos.map(uploadPhoto))
    setPhotos(uploaded)
    if (uploaded.some(p => !p.url)) {
      setError('Some photos didn\'t upload. Please try again.')
      setSaving(false)
      return
    }

    const details = {
      title: form.title.trim(),
      description: form.description.trim() || null,
      category: form.category,
      condition: form.condition,
      images: uploaded.map(p => p.url),
    }
    const prices = { starting_price: form.startingPrice, reserve_price: form.reservePrice || null, shipping_price: form.shippingPrice }

    const { data: saved, error } = listing
      ? await supabase.from('listings').update(pricesLocked ? details : { ...details, ...prices }).eq('id', listing.id)
      : await supabase.from('listings').insert({
        ...details,
        ...prices,
        seller_id: sellerId,
        status: 'active',
        start_time: start.toISOString(),
        end_time: new Date(start.getTime() + Number(form.days) * 86400000).toISOString(),
      }).select('id').single()
    setSaving(false)
    if (error) {
      console.error('Could not save listing:', error)
      setError(`Couldn't save: ${error.message}`)
      return
    }
    if (listing) {
      navigate('/sell')
      return
    }

    uploaded.forEach(p => URL.revokeObjectURL(p.preview))
    if (relistFrom) await copyProof(sellerId, relistFrom.id, saved.id)
    setPublished({ id: saved.id, title: form.title.trim(), start: form.startTime ? start : null })
    setForm(EMPTY_FORM)
    setPhotos([])
  }

  if (published) {
    return (
      <Notice title={published.start ? "It's scheduled" : "It's live"}>
        <span className="text-white break-words">{published.title}</span>
        {published.start ? ` opens for bidding ${published.start.toLocaleString()}. Find it under Upcoming.` : ' is open for bidding.'}
        <span className="flex gap-4 mt-6">
          <Link to={`/listing/${published.id}`} className="text-[#cc0000] hover:underline">See it</Link>
          {relistFrom
            ? <Link to="/sell/new" className="text-[#cc0000] hover:underline">List another item</Link>
            : <button onClick={() => setPublished(null)} className="text-[#cc0000] hover:underline">List another item</button>}
        </span>
        <div className="mt-8 border-t border-[#333] pt-6">
          <h2 className="font-bold text-white mb-1">Proof of authenticity</h2>
          <p className="text-sm mb-3">Got a photo of the signing, or a letter from the band? Add it here. Only you and the site's admins can see it.</p>
          <ProofFiles sellerId={sellerId} listingId={published.id} canAdd canRemove />
        </div>
      </Notice>
    )
  }

  return (
    <div className="max-w-2xl mx-auto">
      <Heading>{listing ? 'Edit' : relistFrom ? 'Relist' : 'List an'} <span className="text-[#cc0000]">Item</span></Heading>
      <form onSubmit={handleSubmit}>
        <fieldset disabled={saving} className="space-y-5">
          <Field label="Title">
            <input name="title" required maxLength={100} pattern=".*\S.*" title="Enter a title" value={form.title} onChange={setField} className={inputClass} />
          </Field>

          <div>
            <p className="text-sm text-[#999] mb-1">Photos ({photos.length} of {MAX_PHOTOS}). The first one is the cover.</p>
            <div className="grid grid-cols-3 sm:grid-cols-4 gap-3">
              {photos.map((photo, i) => (
                <div key={photo.id} className="relative aspect-square bg-[#2a2a2a] rounded overflow-hidden border border-[#333]">
                  <img src={photo.preview} alt={`Item, view ${i + 1}`} className="w-full h-full object-cover" />
                  <button type="button" onClick={() => removePhoto(photo)} aria-label={`Remove photo ${i + 1}`}
                    className="absolute top-1 right-1 w-7 h-7 rounded bg-black/80 text-white hover:bg-[#cc0000]">×</button>
                </div>
              ))}
              {photos.length < MAX_PHOTOS && (
                <label className="aspect-square flex items-center justify-center rounded border border-dashed border-[#555] text-[#999] text-sm cursor-pointer hover:border-[#cc0000] hover:text-white focus-within:border-[#cc0000]">
                  + Add photos
                  <input type="file" multiple accept={Object.keys(PHOTO_TYPES).join(',')} onChange={addPhotos} className="sr-only" />
                </label>
              )}
            </div>
          </div>

          <Field label="Description">
            <textarea name="description" rows={5} maxLength={5000} value={form.description} onChange={setField} className={inputClass} />
          </Field>

          <div className="grid sm:grid-cols-2 gap-5">
            <Field label="Category">
              <select name="category" required value={form.category} onChange={setField} className={inputClass}>
                <option value="">Choose one</option>
                {CATEGORIES.map(c => <option key={c}>{c}</option>)}
              </select>
            </Field>
            <Field label="Condition">
              <select name="condition" required value={form.condition} onChange={setField} className={inputClass}>
                <option value="">Choose one</option>
                {CONDITIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </Field>
            <Field label="Starting price ($)">
              <input type="number" name="startingPrice" required disabled={pricesLocked} min="0.01" max="99999999" step="0.01" value={form.startingPrice} onChange={setField} className={inputClass} />
            </Field>
            <Field label="Reserve price ($, optional)" hint="The lowest price you'd accept. Bidders can't see it.">
              <input type="number" name="reservePrice" disabled={pricesLocked} min="0.01" max="99999999" step="0.01" value={form.reservePrice} onChange={setField} className={inputClass} />
            </Field>
            <Field label="Shipping price ($)" hint="Added to the winning bid. Enter 0 for free shipping. US addresses only.">
              <input type="number" name="shippingPrice" required disabled={pricesLocked} min="0" max="99999" step="0.01" value={form.shippingPrice} onChange={setField} className={inputClass} />
            </Field>
            {!listing && (
              <>
                <Field label="Start time (optional)" hint="Leave blank to start right away.">
                  <input type="datetime-local" name="startTime" value={form.startTime} onChange={setField} className={`${inputClass} scheme-dark`} />
                </Field>
                <Field label="Runs for">
                  <select name="days" value={form.days} onChange={setField} className={inputClass}>
                    {DURATIONS.map(d => <option key={d} value={d}>{d} day{d !== 1 && 's'}</option>)}
                  </select>
                </Field>
              </>
            )}
          </div>

          <p className="text-[#999] text-sm">
            {pricesLocked ? 'The prices are locked because this item has bids.'
              : listing ? "The start and end times can't be changed. Once someone bids, the prices are locked too."
              : 'Once someone bids, the prices and times are locked.'}
          </p>
          {error && <p role="alert" className="text-[#ff5555] text-sm">{error}</p>}
          <button type="submit"
            className="w-full bg-[#cc0000] hover:bg-red-700 disabled:opacity-50 text-white font-bold py-2 rounded uppercase tracking-wide transition-colors">
            {saving ? 'Saving…' : listing ? 'Save changes' : 'Publish'}
          </button>
        </fieldset>
      </form>
    </div>
  )
}

// Carries proof files over when an item is relisted. Any that fail simply
// don't show in the list the seller sees next.
async function copyProof(sellerId, fromId, toId) {
  const bucket = supabase.storage.from('listing-proofs')
  const { data, error } = await bucket.list(`${sellerId}/${fromId}`)
  if (error) {
    console.error('Could not read old proof:', error)
    return
  }
  const results = await Promise.all(data.map(f => bucket.copy(`${sellerId}/${fromId}/${f.name}`, `${sellerId}/${toId}/${f.name}`)))
  results.forEach(r => { if (r.error) console.error('Could not copy proof:', r.error) })
}

function Heading({ children }) {
  return (
    <h1 className="text-3xl font-display uppercase tracking-wide mb-6">
      {children}
    </h1>
  )
}

function Notice({ title, children }) {
  return (
    <div className="max-w-md mx-auto pt-12">
      <Heading>{title}</Heading>
      <div className="text-[#999]">{children}</div>
    </div>
  )
}

function Field({ label, hint, children }) {
  return (
    <label className="block">
      <span className="block text-sm text-[#999] mb-1">{label}</span>
      {children}
      {hint && <span className="block text-xs text-[#888] mt-1">{hint}</span>}
    </label>
  )
}
