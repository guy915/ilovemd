const SHEETS = 18
/** Small, fixed turns: a pile that a person made */
const TURNS = [0, 1.6, -1.2, 0.7, -2.4, 1.1, 2.8, -0.6, -1.8, 0.4, 2.1, -2.9, 1.4, -0.9, 3.4, -1.5, 0.8, -3.2]
const STOCK = ['', '', 'is-pink', '', '', 'is-blue', '', '', '', 'is-pink', '', '', 'is-blue', '', 'is-pink', '', '', '']

/** A tall pile of paper. The sheets land on it while it scrolls into view. */
export default function PaperPile() {
  return (
    <div aria-hidden="true" className="pile">
      <div className="pile-desk">
        {Array.from({ length: SHEETS }, (_, i) => (
          <span key={i} className={STOCK[i]} style={{ '--i': i, '--turn': `${TURNS[i]}deg` } as React.CSSProperties} />
        ))}
      </div>
    </div>
  )
}
