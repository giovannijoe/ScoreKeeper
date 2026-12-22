/** Keep the displayed and copied address intact, allowing a line break at the domain on narrow screens. */
export function EmailAddress({ address }: { address: string }) {
  const at = address.lastIndexOf('@');
  return <span className="email-address">{at < 0 ? address : <>{address.slice(0, at)}<wbr />{address.slice(at)}</>}</span>;
}
