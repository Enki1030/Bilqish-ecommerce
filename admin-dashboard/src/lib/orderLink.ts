export function linkedOrder(search: string) {
  const value = new URLSearchParams(search).get('order') ?? '';
  return /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value) ? value : '';
}
