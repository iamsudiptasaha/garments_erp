// Item identity remains a string: bigint IDs must never pass through Number.
export function itemQRPath(id) {
  if (!/^[1-9][0-9]*$/.test(String(id))) throw Error('Invalid Item ID');
  return `/fabric.html?live=1&qrItem=${encodeURIComponent(id)}`;
}
export function itemQRURL(id, origin) {
  return new URL(itemQRPath(id), origin).href;
}
