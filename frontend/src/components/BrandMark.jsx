export default function BrandMark({ className = '' }) {
  return (
    <span className={`brand-mark ${className}`.trim()} aria-hidden="true">
      <img className="brand-mark__dark" src="/logo-dark.png" alt="" width="498" height="400" />
      <img className="brand-mark__light" src="/logo-light.png" alt="" width="498" height="400" />
    </span>
  );
}
