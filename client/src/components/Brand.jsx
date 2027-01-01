export default function Brand({ light = false }) {
  return (
    <span className={'brand' + (light ? ' brand-light' : '')}>
      <svg className="brand-mark" viewBox="0 0 32 32" aria-hidden="true">
        <rect width="32" height="32" rx="6" />
        <path d="M9 17l5 5 9-11" fill="none" strokeWidth="3.2" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="brand-name">BriefReady</span>
    </span>
  );
}
