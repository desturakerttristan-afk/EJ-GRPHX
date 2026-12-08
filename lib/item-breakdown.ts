const ITEM_BREAKDOWN_PREFIX = '[[ej-grphx-item-breakdown:v1]]';

export const PRODUCT_SIZES = [
  'Infant 0-3M', 'Infant 3-6M', 'Infant 6-12M', 'Infant 12-18M', 'Infant 18-24M',
  '2T', '3T', '4T', '5T', '6T',
  'Youth 2XS', 'Youth XS', 'Youth S', 'Youth M', 'Youth L', 'Youth XL',
  'Adult 2XS', 'Adult XS', 'Adult S', 'Adult M', 'Adult L', 'Adult XL',
  'Adult 2XL', 'Adult 3XL', 'Adult 4XL', 'Adult 5XL', 'Adult 6XL',
  'Adult 7XL', 'Adult 8XL', 'Adult 9XL', 'Adult 10XL',
  'One Size', 'No Size', 'Custom',
];

export type ItemBreakdownEntry = {
  label: string;
  jerseyNumber: string;
  size: string;
  customSize: string;
  color: string;
  quantity: number;
};

export type ItemBreakdown = {
  entries: ItemBreakdownEntry[];
  notes: string;
};

function decodeEntry(value: unknown): ItemBreakdownEntry | null {
  if (!value || typeof value !== 'object') return null;
  const entry = value as Record<string, unknown>;
  const quantity = typeof entry.quantity === 'number'
    ? entry.quantity
    : typeof entry.quantity === 'string' && /^[1-9]\d*$/.test(entry.quantity)
      ? Number(entry.quantity)
      : NaN;
  if (typeof entry.label !== 'string' || !Number.isSafeInteger(quantity) || quantity <= 0) {
    return null;
  }

  if (['jerseyNumber', 'size', 'customSize', 'color'].some((key) => entry[key] !== undefined && typeof entry[key] !== 'string')) {
    return null;
  }
  if (['jerseyNumber', 'size', 'customSize', 'color'].some((key) => key in entry)) {
    return {
      label: entry.label,
      jerseyNumber: typeof entry.jerseyNumber === 'string' ? entry.jerseyNumber : '',
      size: typeof entry.size === 'string' ? entry.size : 'No Size',
      customSize: typeof entry.customSize === 'string' ? entry.customSize : '',
      color: typeof entry.color === 'string' ? entry.color : '',
      quantity,
    };
  }

  if (typeof entry.details === 'string') {
    const parts = entry.details.split(' · ');
    const first = parts[0]?.trim() || '';
    const jerseyNumber = first.startsWith('#') ? first.slice(1) : '';
    const sizeText = jerseyNumber ? parts[1]?.trim() || '' : first;
    const color = (jerseyNumber ? parts.slice(2) : parts.slice(1)).join(' · ').trim();
    const standardSize = PRODUCT_SIZES.includes(sizeText) && sizeText !== 'Custom';
    return {
      label: entry.label,
      jerseyNumber,
      size: standardSize ? sizeText : 'Custom',
      customSize: standardSize ? '' : sizeText,
      color,
      quantity,
    };
  }

  return null;
}

export function parseItemBreakdownDescription(description: string | null): ItemBreakdown | null {
  if (!description?.startsWith(ITEM_BREAKDOWN_PREFIX)) return null;

  try {
    const value: unknown = JSON.parse(description.slice(ITEM_BREAKDOWN_PREFIX.length));
    if (!value || typeof value !== 'object') return null;
    const breakdown = value as { notes?: unknown; entries?: unknown };
    if ((breakdown.notes !== undefined && typeof breakdown.notes !== 'string') || !Array.isArray(breakdown.entries)) return null;
    const entries = breakdown.entries.map(decodeEntry);
    if (entries.some((entry) => entry === null)) return null;
    return { entries: entries as ItemBreakdownEntry[], notes: typeof breakdown.notes === 'string' ? breakdown.notes : '' };
  } catch {
    return null;
  }
}

export function getItemDescriptionNotes(description: string | null): string {
  if (!description?.startsWith(ITEM_BREAKDOWN_PREFIX)) return description || '';
  return parseItemBreakdownDescription(description)?.notes || '';
}

export function encodeItemBreakdownDescription(entries: ItemBreakdownEntry[], notes: string): string {
  return `${ITEM_BREAKDOWN_PREFIX}${JSON.stringify({ entries, notes })}`;
}

export function parseItemBreakdownFormValue(value: FormDataEntryValue | null):
  | { entries: ItemBreakdownEntry[] }
  | { error: string }
  | null {
  if (value === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(String(value));
  } catch {
    return { error: 'The item breakdown could not be read. Please review it and try again.' };
  }
  if (!Array.isArray(parsed) || parsed.length === 0 || parsed.length > 100) {
    return { error: 'Add between 1 and 100 size or variant rows, or turn off the breakdown to enter a quantity manually.' };
  }

  const entries: ItemBreakdownEntry[] = [];
  let totalQuantity = 0;
  for (const entry of parsed) {
    if (!entry || typeof entry !== 'object') {
      return { error: 'Each breakdown row needs details and a positive quantity.' };
    }
    const label = typeof entry.label === 'string' ? entry.label.trim() : '';
    const jerseyNumber = typeof entry.jerseyNumber === 'string' ? entry.jerseyNumber.trim() : '';
    const size = typeof entry.size === 'string' ? entry.size.trim() : '';
    const customSize = typeof entry.customSize === 'string' ? entry.customSize.trim() : '';
    const color = typeof entry.color === 'string' ? entry.color.trim() : '';
    const quantity = Number(entry.quantity);
    if (
      label.length > 100 ||
      jerseyNumber.length > 10 ||
      !PRODUCT_SIZES.includes(size) ||
      (size === 'Custom' && (!customSize || customSize.length > 40)) ||
      (size !== 'Custom' && customSize !== '') ||
      color.length > 60 ||
      !Number.isSafeInteger(quantity) ||
      quantity <= 0
    ) {
      return { error: 'Each breakdown row needs a size, a positive whole quantity, and valid optional name, jersey number, and color values.' };
    }
    totalQuantity += quantity;
    if (!Number.isSafeInteger(totalQuantity)) {
      return { error: 'The total item quantity is too large.' };
    }
    entries.push({ label, jerseyNumber, size, customSize, color, quantity });
  }
  return { entries };
}

export function formatItemDescription(description: string | null): string {
  const breakdown = parseItemBreakdownDescription(description);
  if (!breakdown) return description?.startsWith(ITEM_BREAKDOWN_PREFIX) ? '' : description || '';

  const lines = breakdown.entries.map((entry) => {
    const size = entry.size === 'Custom' ? entry.customSize : entry.size;
    return `${entry.quantity} × ${[
      entry.label,
      entry.jerseyNumber ? `#${entry.jerseyNumber}` : '',
      size,
      entry.color,
    ].filter(Boolean).join(' · ')}`;
  });
  return [
    breakdown.notes,
    breakdown.notes ? '' : null,
    `Breakdown (${breakdown.entries.reduce((total, entry) => total + entry.quantity, 0)} items):`,
    ...lines,
  ].filter((line): line is string => line !== null).join('\n');
}
