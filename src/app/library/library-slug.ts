export function slugify(value: string): string {
  const normalized = value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('fr')
    .trim()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
  return normalized.length > 0 ? normalized : 'item';
}

export function workIdFor(library: string, titre: string): string {
  return `${library}-${slugify(titre)}`;
}

export function recitantIdFor(nom: string): string {
  return `recitant-${slugify(nom)}`;
}
