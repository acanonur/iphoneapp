/**
 * What counts as one place on the internet.
 *
 * With IPv6 a single phone has billions of addresses to pick from, so there it
 * is the network that counts and not the address.
 */
export function neighbourhood(address: string): string {
  if (!address.includes(':') || address.includes('.')) return address;

  const [head = [], tail] = address.split('::').map((part) => part.split(':').filter(Boolean));
  // "::" stands for as many zeros as are missing.
  const zeros = tail ? Array<string>(Math.max(0, 8 - head.length - tail.length)).fill('0') : [];
  return [...head, ...zeros, ...(tail ?? [])].slice(0, 4).join(':');
}
