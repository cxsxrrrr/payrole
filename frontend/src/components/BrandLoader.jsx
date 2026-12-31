/**
 * Loader de marca: la P aparece y las cuatro rayas de colores se dibujan y
 * fluyen de arriba a abajo en cascada, como una gota de tinta que recorre el logo.
 */
export default function BrandLoader({ size = 'md', className = '' }) {
  return (
    <span className={`brand-loader brand-loader--${size} ${className}`.trim()} aria-hidden="true">
      <svg viewBox="0 0 160 130" focusable="false" role="presentation">
        <path
          className="brand-loader__p"
          d="M 66 3 H 121 C 143 3 158 16 158 40 C 158 67 143 88 116 88 H 111 L 99 66 H 108 C 120 66 127 59 127 48 C 127 37 120 30.6 108 30.6 H 80.5 L 66 3 Z"
        />
        <g className="brand-loader__stripes">
          <path
            className="brand-loader__stripe brand-loader__stripe--cyan"
            pathLength="1"
            d="M 7.5 -4 L 34 74 C 38 90 40 110 40.5 134"
          />
          <path
            className="brand-loader__stripe brand-loader__stripe--green"
            pathLength="1"
            d="M 24 -4 L 92 134"
          />
          <path
            className="brand-loader__stripe brand-loader__stripe--yellow"
            pathLength="1"
            d="M 40.5 -4 L 108.5 134"
          />
          <path
            className="brand-loader__stripe brand-loader__stripe--red"
            pathLength="1"
            d="M 57 -4 L 125 134"
          />
        </g>
      </svg>
    </span>
  );
}
