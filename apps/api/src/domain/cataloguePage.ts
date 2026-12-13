import { validationError } from './errors.js';
import { isUuid, validatePublicEventsQuery, type GeoCoordinates } from './validation.js';

export interface CataloguePage {
  limit: number;
  after?: { startsAt: Date; id: string; distance?: number };
  nearby?: GeoCoordinates;
  availableOnly: boolean;
}

export function cataloguePage(query: Record<string, unknown>): CataloguePage | undefined {
  const { limit, cursor } = query;
  if (limit === undefined && cursor === undefined) return undefined;
  if (typeof limit !== 'string' || !/^[1-9]\d{0,2}$/.test(limit) || Number(limit) > 100) {
    throw validationError('Choose a page size between 1 and 100.');
  }
  if (query.available !== undefined && query.available !== 'true' && query.available !== 'false') {
    throw validationError('Invalid availability filter.');
  }
  const nearby = validatePublicEventsQuery(query).userLocation ?? undefined;
  const page = { limit: Number(limit), nearby, availableOnly: query.available === 'true' };
  if (cursor === undefined) return page;
  if (typeof cursor === 'string' && cursor.length < 100) {
    const [date, id, km, extra] = cursor.split('|');
    const distance = km === undefined ? undefined : Number(km);
    if (nearby ? !km || !Number.isFinite(distance) : km !== undefined) {
      throw validationError('Invalid distance cursor.');
    }
    const startsAt = new Date(date ?? '');
    if (extra === undefined && isUuid(id) && Number.isFinite(startsAt.getTime()) &&
        startsAt.toISOString() === date) {
      return { ...page, after: { id, startsAt, distance } };
    }
  }
  throw validationError('Invalid catalogue cursor.');
}
