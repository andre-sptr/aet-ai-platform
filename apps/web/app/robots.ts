import type { MetadataRoute } from 'next';
import { buildRobots } from '../lib/metadata';

export const dynamic = 'force-static';

export default function robots(): MetadataRoute.Robots {
  return buildRobots();
}
