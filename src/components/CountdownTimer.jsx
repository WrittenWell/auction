import { useEffect, useState } from 'react'

function getTimeLeft(endTime) {
  const diff = new Date(endTime) - new Date()
  if (diff <= 0) return null
  const d = Math.floor(diff / 86400000)
  const h = Math.floor((diff % 86400000) / 3600000)
  const m = Math.floor((diff % 3600000) / 60000)
  const s = Math.floor((diff % 60000) / 1000)
  return { d, h, m, s, urgent: diff < 300000 } // urgent = under 5 min
}

export default function CountdownTimer({ endTime, compact = false, doneLabel = 'Ended' }) {
  const [timeLeft, setTimeLeft] = useState(() => getTimeLeft(endTime))

  useEffect(() => {
    const id = setInterval(() => setTimeLeft(getTimeLeft(endTime)), 1000)
    return () => clearInterval(id)
  }, [endTime])

  if (!timeLeft) return <span className="text-[#cc0000] font-bold text-sm">{doneLabel}</span>

  const { d, h, m, s, urgent } = timeLeft
  const color = urgent ? 'text-[#cc0000]' : 'text-[#f5c518]'

  if (compact) {
    const display = d > 0 ? `${d}d ${h}h` : h > 0 ? `${h}h ${m}m` : `${m}m ${s}s`
    return <span className={`font-bold text-sm font-mono ${color}`}>{display}</span>
  }

  return (
    <div className="flex gap-3">
      {d > 0 && <Unit value={d} label="days" urgent={urgent} />}
      <Unit value={h} label="hrs" urgent={urgent} />
      <Unit value={m} label="min" urgent={urgent} />
      <Unit value={s} label="sec" urgent={urgent} />
    </div>
  )
}

function Unit({ value, label, urgent }) {
  return (
    <div className="text-center">
      <div className={`text-2xl font-black font-mono leading-none ${urgent ? 'text-[#cc0000]' : 'text-white'}`}>
        {String(value).padStart(2, '0')}
      </div>
      <div className="text-[#666] text-xs uppercase tracking-wide">{label}</div>
    </div>
  )
}
