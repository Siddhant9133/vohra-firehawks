/** The firehawk: a diving hawk whose wing is three flames. */
export function Mark({ size = 34 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path fill="var(--ember)" d="M1 5c15 0 25 6 31 17l-1 9C22 23 13 20 6 21 3 16 1 11 1 5ZM8 26c9-1 17 3 23 10l-2 7c-6-5-11-6-17-5-2-4-4-8-4-12ZM15 43c5-1 9 0 13 4l-6 8c-3-3-6-7-7-12Z" />
      <path fill="currentColor" fillRule="evenodd" d="M35 14c9-6 20-4 26 5l3 9c-3-1-5-2-7-2-3 0-5 2-7 5-3 13-13 24-31 29 9-8 13-15 14-24 0-8-3-15 2-22Zm13 5 9 2c-2-3-5-4-9-2Z" />
    </svg>
  )
}
export const Brand = () => (
  <span className="brand">
    <Mark />
    <span>Vohra <b>Firehawks</b></span>
  </span>
)
