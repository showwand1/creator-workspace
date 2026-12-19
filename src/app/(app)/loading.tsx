// Shows instantly while a page loads (Doherty threshold: never leave the person waiting with no feedback).
export default function Loading() {
  return (
    <div className="grid">
      {[0, 1, 2].map((i) => (
        <div key={i} className="skeleton" style={{ gridColumn: i === 0 ? 'span 12' : 'span 6', height: i === 0 ? 120 : 260 }} />
      ))}
    </div>
  )
}
