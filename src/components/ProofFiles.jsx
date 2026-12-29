import { useCallback, useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'

const TYPES = ['image/jpeg', 'image/png', 'image/webp', 'application/pdf']
const MAX_MB = 10
const bucket = () => supabase.storage.from('listing-proofs')

// Private files backing up an item's authenticity, seen only by its seller and admins
export default function ProofFiles({ sellerId, listingId, canAdd = false, canRemove = false }) {
  const folder = `${sellerId}/${listingId}`
  const [files, setFiles] = useState(null) // { name, path, url }
  const [error, setError] = useState(null)
  const [busy, setBusy] = useState(false)

  const load = useCallback(async () => {
    const { data, error } = await bucket().list(folder)
    if (error) {
      console.error('Could not load proof:', error)
      setError("Couldn't load the proof files. Please refresh the page.")
      return
    }
    if (data.length === 0) {
      setFiles([])
      return
    }
    const paths = data.map(f => `${folder}/${f.name}`)
    // The files are private, so each link only works for an hour
    const { data: links, error: linkError } = await bucket().createSignedUrls(paths, 3600)
    if (linkError) console.error('Could not make proof links:', linkError)
    setFiles(data.map((f, i) => ({ name: f.name.slice(9), path: paths[i], url: links?.[i]?.signedUrl })))
  }, [folder])

  useEffect(() => { load() }, [load])

  const add = async (e) => {
    const picked = [...e.target.files]
    e.target.value = ''
    const usable = picked.filter(f => TYPES.includes(f.type) && f.size <= MAX_MB * 1024 * 1024)
    setBusy(true)
    setError(null)
    const results = await Promise.all(usable.map(f =>
      bucket().upload(`${folder}/${crypto.randomUUID().slice(0, 8)}-${f.name.replace(/[^\w.-]+/g, '_').slice(-100)}`, f, { contentType: f.type })))
    const failed = results.filter(r => r.error)
    if (failed.length > 0) {
      console.error('Proof upload failed:', failed.map(r => r.error))
      setError("Some files didn't upload. Please try again.")
    } else if (usable.length < picked.length) {
      setError(`Files must be JPG, PNG, WebP or PDF and under ${MAX_MB} MB.`)
    }
    await load()
    setBusy(false)
  }

  const remove = async (file) => {
    if (!window.confirm(`Remove ${file.name}?`)) return
    setBusy(true)
    setError(null)
    const { data, error } = await bucket().remove([file.path])
    if (error || data.length === 0) {
      console.error('Could not remove proof:', error)
      setError("That file couldn't be removed. Proof is locked once an item has a bid.")
    }
    await load()
    setBusy(false)
  }

  return (
    <div>
      {files === null ? !error && <p className="text-[#999] text-sm">Loading…</p>
        : files.length === 0 ? <p className="text-[#999] text-sm">No proof added yet.</p>
        : (
          <ul className="divide-y divide-[#333]">
            {files.map(f => (
              <li key={f.path} className="flex items-center justify-between gap-4 py-2 text-sm">
                {f.url
                  ? <a href={f.url} target="_blank" rel="noreferrer" className="text-white underline break-all">{f.name}</a>
                  : <span className="break-all">{f.name}</span>}
                {canRemove && <button type="button" onClick={() => remove(f)} disabled={busy} className="text-[#999] hover:text-white disabled:opacity-50">Remove</button>}
              </li>
            ))}
          </ul>
        )}
      {canAdd && (
        <label className={`inline-block mt-3 border border-[#555] rounded px-3 py-1.5 text-sm text-white focus-within:border-white ${busy ? 'opacity-50' : 'cursor-pointer hover:border-white'}`}>
          {busy ? 'Saving…' : '+ Add proof'}
          <input type="file" multiple disabled={busy} accept={TYPES.join(',')} onChange={add} className="sr-only" />
        </label>
      )}
      {error && <p role="alert" className="text-[#ff5555] text-sm mt-2">{error}</p>}
    </div>
  )
}
